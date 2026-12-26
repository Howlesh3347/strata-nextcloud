<?php
declare(strict_types=1);

namespace OCA\Strata\Service;

use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;
use OCP\Lock\ILockingProvider;
use OCP\Lock\LockedException;

class JobService {
    private IDBConnection $db;
    private StorageService $storage;
    private AccessService $access;
    private DeckService $deck;
    /** @var string[] what was left out of the last patch, and why */
    public array $notes = [];

    public function __construct(IDBConnection $db, StorageService $storage, AccessService $access, DeckService $deck, private ILockingProvider $locks, private Together $together) {
        $this->deck = $deck;
        $this->db = $db;
        $this->storage = $storage;
        $this->access = $access;
    }

    // ---- Templates ----

    public function listTemplates(bool $includeProcessed = false): array {
        $qb = $this->db->getQueryBuilder();
        $cols = ['slot_id', 'label', 'firm_json', 'source_filename', 'synced_date', 'updated_at'];
        if ($includeProcessed) {
            $cols[] = 'processed_json';
        }
        $qb->select(...$cols)->from('strata_templates')->orderBy('label', 'ASC');
        $res = $qb->executeQuery();
        $rows = $res->fetchAll();
        $res->closeCursor();
        $out = [];
        foreach ($rows as $r) {
            $slotId = (string)$r['slot_id'];
            $item = [
                'slot_id' => $slotId,
                'label' => (string)$r['label'],
                'firm' => $r['firm_json'] ? json_decode((string)$r['firm_json'], true) : null,
                'source_filename' => $r['source_filename'] ? (string)$r['source_filename'] : null,
                'has_source' => $this->storage->getTemplateSource($slotId) !== null,
                'synced_date' => $r['synced_date'] ? (string)$r['synced_date'] : '',
                'updated_at' => (int)$r['updated_at'],
            ];
            if ($includeProcessed && isset($r['processed_json'])) {
                $item['processed'] = json_decode((string)$r['processed_json'], true);
            }
            $out[] = $item;
        }
        return $out;
    }

    public function getTemplate(string $slotId): ?array {
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')->from('strata_templates')
            ->where($qb->expr()->eq('slot_id', $qb->createNamedParameter($slotId)));
        $res = $qb->executeQuery();
        $r = $res->fetch();
        $res->closeCursor();
        if (!$r) {
            return null;
        }
        return [
            'slot_id' => (string)$r['slot_id'],
            'label' => (string)$r['label'],
            'firm' => $r['firm_json'] ? json_decode((string)$r['firm_json'], true) : null,
            'processed' => json_decode((string)$r['processed_json'], true),
            'source_filename' => $r['source_filename'] ? (string)$r['source_filename'] : null,
            'has_source' => $this->storage->getTemplateSource((string)$r['slot_id']) !== null,
            'synced_date' => $r['synced_date'] ? (string)$r['synced_date'] : '',
            'updated_at' => (int)$r['updated_at'],
        ];
    }

    /**
     * Called just before a template changes. Jobs whose Word file was made from it keep a copy of it, so their report
     * never shifts under them. New jobs get the new one.
     */
    private function keepForJobs(string $slotId): void {
        $q = $this->db->getQueryBuilder();
        $q->select('id')->from('strata_word')
            ->where($q->expr()->eq('slot_id', $q->createNamedParameter($slotId)))
            ->andWhere($q->expr()->orX($q->expr()->isNull('tpl_ver'), $q->expr()->eq('tpl_ver', $q->createNamedParameter(''))));
        $r = $q->executeQuery();
        $ids = array_column($r->fetchAll(), 'id');
        $r->closeCursor();
        $tpl = $ids ? $this->getTemplate($slotId) : null;
        $docx = $tpl ? $this->storage->getTemplateSource($slotId) : null;
        if (!$tpl || $docx === null) {
            return;
        }
        $json = (string)json_encode($tpl);
        $ver = substr(sha1($json . sha1($docx)), 0, 20);
        $this->storage->putTemplateVersion($ver, 'json', $json);
        $this->storage->putTemplateVersion($ver, 'docx', $docx);
        foreach ($ids as $id) {
            $u = $this->db->getQueryBuilder();
            $u->update('strata_word')->set('tpl_ver', $u->createNamedParameter($ver))->where($u->expr()->eq('id', $u->createNamedParameter((int)$id, IQueryBuilder::PARAM_INT)));
            $u->executeStatement();
        }
    }

    /** The template version a job is held to, or '' for the current one. */
    public function templateVersion(string $jobId, string $slotId): string {
        $q = $this->db->getQueryBuilder();
        $q->select('tpl_ver')->from('strata_word')
            ->where($q->expr()->eq('job_id', $q->createNamedParameter($jobId)))
            ->andWhere($q->expr()->eq('slot_id', $q->createNamedParameter($slotId)));
        $r = $q->executeQuery();
        $v = $r->fetchOne();
        $r->closeCursor();
        return (string)($v ?: '');
    }

    /** The template a job works with: the version it started with, or the current one. */
    public function jobTemplate(string $jobId, string $slotId): ?array {
        $v = $this->templateVersion($jobId, $slotId);
        $old = $v !== '' ? json_decode((string)$this->storage->getTemplateVersion($v, 'json'), true) : null;
        return is_array($old) ? $old : $this->getTemplate($slotId);
    }

    public function jobTemplateSource(string $jobId, string $slotId): ?string {
        $v = $this->templateVersion($jobId, $slotId);
        return ($v !== '' ? $this->storage->getTemplateVersion($v, 'docx') : null) ?? $this->storage->getTemplateSource($slotId);
    }

    public function upsertProcessedTemplate(array $tpl): array {
        $slotId = preg_replace('/[^a-z0-9_-]+/', '-', strtolower(trim((string)($tpl['id'] ?? $tpl['slot_id'] ?? ''))));
        $slotId = trim((string)$slotId, '-');
        if ($slotId === '' || empty($tpl['page']) || empty($tpl['wordmap'])) {
            throw new \InvalidArgumentException('Invalid Processed Template (.tpl.json): missing id, page, or wordmap.');
        }
        $label = trim((string)($tpl['label'] ?? $slotId));
        $synced = (string)($tpl['synced'] ?? ($tpl['wordmap']['synced'] ?? ''));
        $firm = isset($tpl['firm']) && is_array($tpl['firm']) ? json_encode($tpl['firm']) : null;
        $processed = json_encode([
            'id' => $slotId,
            'label' => $label,
            'synced' => $synced,
            'rev' => (string)($tpl['rev'] ?? ''),
            'page' => (string)$tpl['page'],
            'wordmap' => $tpl['wordmap'],
        ]);
        $now = time();
        $existing = $this->getTemplate($slotId);
        if ($existing) {
            $this->keepForJobs($slotId);
            $qb = $this->db->getQueryBuilder();
            $qb->update('strata_templates')
                ->set('label', $qb->createNamedParameter($label))
                ->set('processed_json', $qb->createNamedParameter($processed))
                ->set('synced_date', $qb->createNamedParameter($synced))
                ->set('updated_at', $qb->createNamedParameter($now, IQueryBuilder::PARAM_INT))
                ->where($qb->expr()->eq('slot_id', $qb->createNamedParameter($slotId)));
            if ($firm !== null) {
                $qb->set('firm_json', $qb->createNamedParameter($firm));
            }
            $qb->executeStatement();
        } else {
            $qb = $this->db->getQueryBuilder();
            $qb->insert('strata_templates')->values([
                'slot_id' => $qb->createNamedParameter($slotId),
                'label' => $qb->createNamedParameter($label),
                'firm_json' => $qb->createNamedParameter($firm),
                'processed_json' => $qb->createNamedParameter($processed),
                'source_filename' => $qb->createNamedParameter(null, IQueryBuilder::PARAM_NULL),
                'synced_date' => $qb->createNamedParameter($synced),
                'updated_at' => $qb->createNamedParameter($now, IQueryBuilder::PARAM_INT),
            ]);
            $qb->executeStatement();
        }
        return $this->getTemplate($slotId);
    }

    public function setTemplateSource(string $slotId, string $filename, string $bytes): array {
        $existing = $this->getTemplate($slotId);
        if (!$existing) {
            throw new \InvalidArgumentException('Upload the Processed Template (.tpl.json) for this slot first.');
        }
        $safeName = $this->storage->sanitizeName($filename);
        if ($this->storage->getTemplateSource($slotId) !== $bytes) {
            $this->keepForJobs($slotId);
        }
        $this->storage->putTemplateSource($slotId, $bytes);
        $qb = $this->db->getQueryBuilder();
        $qb->update('strata_templates')
            ->set('source_filename', $qb->createNamedParameter($safeName))
            ->set('updated_at', $qb->createNamedParameter(time(), IQueryBuilder::PARAM_INT))
            ->where($qb->expr()->eq('slot_id', $qb->createNamedParameter($slotId)));
        $qb->executeStatement();
        return $this->getTemplate($slotId);
    }

    public function deleteTemplateSource(string $slotId): void {
        $this->keepForJobs($slotId);
        $this->storage->deleteTemplateSource($slotId);
        $qb = $this->db->getQueryBuilder();
        $qb->update('strata_templates')
            ->set('source_filename', $qb->createNamedParameter(null, IQueryBuilder::PARAM_NULL))
            ->set('updated_at', $qb->createNamedParameter(time(), IQueryBuilder::PARAM_INT))
            ->where($qb->expr()->eq('slot_id', $qb->createNamedParameter($slotId)));
        $qb->executeStatement();
    }

    public function deleteTemplate(string $slotId): void {
        $this->keepForJobs($slotId);
        $this->storage->deleteTemplateSource($slotId);
        $qb = $this->db->getQueryBuilder();
        $qb->delete('strata_templates')
            ->where($qb->expr()->eq('slot_id', $qb->createNamedParameter($slotId)));
        $qb->executeStatement();
    }

    // ---- Jobs ----

    private function nextJobId(): string {
        $year = date('Y');
        $prefix = "ST-{$year}-";
        $qb = $this->db->getQueryBuilder();
        $qb->select('id')->from('strata_jobs')
            ->where($qb->expr()->like('id', $qb->createNamedParameter($prefix . '%')));
        $res = $qb->executeQuery();
        $rows = $res->fetchAll();
        $res->closeCursor();
        $max = 0;
        foreach ($rows as $r) {
            $n = (int)substr((string)$r['id'], strlen($prefix));
            if ($n > $max) {
                $max = $n;
            }
        }
        // the number of a deleted job is not given again: a card, a chat or a browser may still know it
        $cfg = \OCP\Server::get(\OCP\IAppConfig::class);
        $next = max($max, $cfg->getValueInt('strata', 'last_job_' . $year, 0)) + 1;
        $cfg->setValueInt('strata', 'last_job_' . $year, $next);
        return sprintf('%s%04d', $prefix, $next);
    }

    public function listJobs(): array {
        $qb = $this->db->getQueryBuilder();
        $qb->select('id', 'address', 'slot_id', 'version', 'created_by', 'created_at', 'updated_by', 'updated_at', 'card_id')
            ->from('strata_jobs')
            ->orderBy('updated_at', 'DESC');
        $res = $qb->executeQuery();
        $rows = $res->fetchAll();
        $res->closeCursor();

        // Aggregate doc counts and upload sizes per job
        $dqb = $this->db->getQueryBuilder();
        $dqb->select('job_id', 'size_bytes')->from('strata_docs');
        $dres = $dqb->executeQuery();
        $docStats = [];
        while ($dr = $dres->fetch()) {
            $jid = (string)$dr['job_id'];
            if (!isset($docStats[$jid])) {
                $docStats[$jid] = ['count' => 0, 'bytes' => 0];
            }
            $docStats[$jid]['count']++;
            $docStats[$jid]['bytes'] += (int)$dr['size_bytes'];
        }
        $dres->closeCursor();

        $out = [];
        foreach ($rows as $r) {
            $jid = (string)$r['id'];
            $st = $docStats[$jid] ?? ['count' => 0, 'bytes' => 0];
            $cardId = $r['card_id'] !== null ? (int)$r['card_id'] : null;
            $cardFiles = $cardId !== null ? $this->deck->files($cardId) : [];
            $out[] = [
                'id' => $jid,
                'address' => (string)$r['address'],
                'slot_id' => (string)$r['slot_id'],
                'version' => (int)$r['version'],
                'created_by' => (string)$r['created_by'],
                'created_by_name' => $this->access->displayName((string)$r['created_by']),
                'created_at' => (int)$r['created_at'],
                'updated_by' => (string)$r['updated_by'],
                'updated_at' => (int)$r['updated_at'],
                'doc_count' => $st['count'],
                'upload_bytes' => $st['bytes'],
                'card_id' => $cardId,
                'card_files' => count($cardFiles),
                'card_bytes' => array_sum(array_column($cardFiles, 'size_bytes')),
            ];
        }
        return $out;
    }

    public function createJob(string $uid, string $address, string $slotId, ?array $initialOff = null, ?int $cardId = null, string $projectNo = ''): array {
        $id = $this->nextJobId();
        $now = time();
        $addr = trim($address);
        $slot = trim($slotId);
        if ($slot === '') {
            $tpls = $this->listTemplates(false);
            $slot = $tpls[0]['slot_id'] ?? 'engineering-report';
        }
        $fields = new \stdClass();
        if ($addr !== '') {
            $fields = ['address' => ['v' => $addr, 'c' => 'g']];
        }
        $firm = $this->getTemplate($slot)['firm'] ?? [];
        $pre = is_array($firm) ? trim((string)($firm['prefix'] ?? '')) : '';
        $projectNo = trim($projectNo);
        if ($pre !== '' && stripos($projectNo, $pre) === 0 && strlen($projectNo) > strlen($pre)) {
            $projectNo = ltrim(substr($projectNo, strlen($pre)), " -\u{2013}"); // the template writes the firm's letters itself
        }
        if ($projectNo !== '') {
            $fields = (array)$fields + ['project_no' => ['v' => trim($projectNo), 'c' => 'g']];
        }
        $fill = [
            'hub' => $slot,
            'version' => 1,
            'job' => ['id' => $id, 'address' => $addr],
            'f' => $fields,
            'src' => new \stdClass(),
            'fig' => new \stdClass(),
        ];
        $state = ['fig' => new \stdClass()];
        if ($initialOff !== null) {
            $state['off'] = array_values(array_unique(array_map('strval', $initialOff)));
        }
        $qb = $this->db->getQueryBuilder();
        $qb->insert('strata_jobs')->values([
            'id' => $qb->createNamedParameter($id),
            'address' => $qb->createNamedParameter($addr),
            'slot_id' => $qb->createNamedParameter($slot),
            'card_id' => $qb->createNamedParameter($cardId, $cardId === null ? IQueryBuilder::PARAM_NULL : IQueryBuilder::PARAM_INT),
            'fill_json' => $qb->createNamedParameter(json_encode($fill)),
            'state_json' => $qb->createNamedParameter(json_encode($state)),
            'blocks_json' => $qb->createNamedParameter(json_encode(new \stdClass())),
            'version' => $qb->createNamedParameter(1, IQueryBuilder::PARAM_INT),
            'created_by' => $qb->createNamedParameter($uid),
            'created_at' => $qb->createNamedParameter($now, IQueryBuilder::PARAM_INT),
            'updated_by' => $qb->createNamedParameter($uid),
            'updated_at' => $qb->createNamedParameter($now, IQueryBuilder::PARAM_INT),
        ]);
        $qb->executeStatement();
        return $this->getJob($id);
    }

    public function getJob(string $jobId): ?array {
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')->from('strata_jobs')
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($jobId)));
        $res = $qb->executeQuery();
        $r = $res->fetch();
        $res->closeCursor();
        if (!$r) {
            return null;
        }
        return [
            'id' => (string)$r['id'],
            'address' => (string)$r['address'],
            'slot_id' => (string)$r['slot_id'],
            'fill' => $r['fill_json'] ? json_decode((string)$r['fill_json'], true) : [],
            'state' => $r['state_json'] ? json_decode((string)$r['state_json'], true) : ['off' => [], 'fig' => []],
            'blocks' => $r['blocks_json'] ? json_decode((string)$r['blocks_json'], true) : [],
            'version' => (int)$r['version'],
            'created_by' => (string)$r['created_by'],
            'created_by_name' => $this->access->displayName((string)$r['created_by']),
            'created_at' => (int)$r['created_at'],
            'updated_by' => (string)$r['updated_by'],
            'updated_at' => (int)$r['updated_at'],
            'template_ver' => $this->templateVersion((string)$r['id'], (string)$r['slot_id']),
            'card_id' => $r['card_id'] !== null ? (int)$r['card_id'] : null,
            'docs' => $this->listDocs($jobId),
        ];
    }

    public function getVersion(string $jobId): ?array {
        $qb = $this->db->getQueryBuilder();
        $qb->select('id', 'version', 'updated_by', 'updated_at', 'address', 'slot_id')
            ->from('strata_jobs')
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($jobId)));
        $res = $qb->executeQuery();
        $r = $res->fetch();
        $res->closeCursor();
        if (!$r) {
            return null;
        }
        return [
            'id' => (string)$r['id'],
            'version' => (int)$r['version'],
            'updated_by' => (string)$r['updated_by'],
            'updated_at' => (int)$r['updated_at'],
            'address' => (string)$r['address'],
            'slot_id' => (string)$r['slot_id'],
        ];
    }

    /** One change to a job at a time: the page, a colleague and the Analysis Module can all save in the same moment. */
    public function patchJob(string $jobId, array $payload, string $actor): ?array {
        $k = 'strata/job/' . $jobId;
        for ($i = 0; ; $i++) {
            try {
                $this->locks->acquireLock($k, ILockingProvider::LOCK_EXCLUSIVE);
                break;
            } catch (LockedException $e) {
                if ($i > 100) {
                    throw new \RuntimeException('This job is being saved by someone else. Try again in a moment.');
                }
                usleep(50000);
            }
        }
        try {
            return $this->patchNow($jobId, $payload, $actor);
        } finally {
            $this->locks->releaseLock($k, ILockingProvider::LOCK_EXCLUSIVE);
        }
    }

    /** The places a template has: [names of the text blocks, names of the sections and parts]. */
    private function places(string $jobId, string $slotId): array {
        $page = (string)($this->jobTemplate($jobId, $slotId)['processed']['page'] ?? $this->jobTemplate($jobId, $slotId)['page'] ?? '');
        preg_match_all('/data-k="([^"]+)"/', $page, $k);
        preg_match_all('/data-id="([^"]+)"/', $page, $i);
        return [array_values(array_unique($k[1])), array_values(array_unique($i[1]))];
    }

    private function patchNow(string $jobId, array $payload, string $actor): ?array {
        $this->notes = [];
        $job = $this->getJob($jobId);
        if (!$job) {
            return null;
        }
        $fill = is_array($job['fill']) ? $job['fill'] : [];
        $state = is_array($job['state']) ? $job['state'] : ['off' => [], 'fig' => []];
        $blocks = is_array($job['blocks']) ? $job['blocks'] : [];
        $address = $job['address'];
        $slotId = $job['slot_id'];

        if (isset($payload['address']) && is_string($payload['address']) && !(is_array($state['rv'] ?? null) && !empty($payload['win']) && isset($payload['had'], $state['rv']['f:address']) && (int)$state['rv']['f:address'][0] > (int)$payload['had'] && $state['rv']['f:address'][1] !== $payload['win'])) {
            $newAddr = trim($payload['address']);
            $prevAddr = $address;
            $address = $newAddr;
            $fill['job'] = array_merge(is_array($fill['job'] ?? null) ? $fill['job'] : [], ['id' => $jobId, 'address' => $address]);
            if ($newAddr !== '') {
                if (!isset($fill['f']) || !is_array($fill['f'])) {
                    $fill['f'] = [];
                }
                $curFAddr = isset($fill['f']['address']['v']) ? trim((string)$fill['f']['address']['v']) : '';
                if ($curFAddr === '' || $curFAddr === 'XFullAddressX' || $curFAddr === $prevAddr) {
                    $fill['f']['address'] = array_merge(is_array($fill['f']['address'] ?? null) ? $fill['f']['address'] : [], ['v' => $newAddr, 'c' => 'g']);
                }
            }
        }
        if (isset($payload['slot_id']) && is_string($payload['slot_id']) && trim($payload['slot_id']) !== '') {
            $slotId = trim($payload['slot_id']);
        }
        // Every piece remembers the version it was last changed in, and by which window. A window says which version it knows:
        // what somebody else changed after that never gets older words over it. The window is told, and puts both together.
        $rv = is_array($state['rv'] ?? null) ? $state['rv'] : [];
        $win = isset($payload['win']) && is_string($payload['win']) ? mb_substr($payload['win'], 0, 40) : '';
        $had = $win !== '' && isset($payload['had']) ? (int)$payload['had'] : PHP_INT_MAX;
        $newVer = $job['version'] + 1;
        $seq = $win !== '' && isset($payload['seq']) ? (int)$payload['seq'] : 0;
        $late = static function (string $k) use (&$rv, $had, $win, $seq): bool {
            $r = $rv[$k] ?? null;
            // also: something this same window sent earlier, held up on the way, and now arriving after its newer words
            return is_array($r) && ($r[1] !== $win ? (int)$r[0] > $had : $win !== '' && $seq > 0 && (int)($r[2] ?? 0) > $seq);
        };
        $mark = static function (string $k) use (&$rv, $newVer, $win, $seq): void {
            $rv[$k] = $seq ? [$newVer, $win, $seq] : [$newVer, $win];
        };
        $stale = [];
        $staleF = [];
        if (isset($payload['state']) && is_array($payload['state'])) {
            $in = $payload['state'];
            unset($in['check'], $in['rv']); // findings come from the assistant only: a window may still hold older ones
            $wasS = is_array($payload['wasS'] ?? null) ? $payload['wasS'] : [];
            foreach ($in as $k => $v) {
                $k = (string)$k;
                if ($k === 'fig' || in_array($k, ['wb', 'wv', 'wl', 'wf', 'wkey', 'wd'], true)) {
                    continue;
                }
                if ($late('s:' . $k)) {
                    $in[$k] = Together::merge($wasS[$k] ?? null, $v, $state[$k] ?? null);
                }
                $mark('s:' . $k);
            }
            if (isset($in['fig']) && is_array($in['fig'])) {
                // one picture at a time, so two people adding pictures keep each other's
                $fig = is_array($state['fig'] ?? null) ? $state['fig'] : [];
                foreach ($in['fig'] as $k => $v) {
                    if ($v === null) {
                        unset($fig[$k]);
                    } elseif (is_array($v)) {
                        $fig[$k] = $v;
                    }
                }
                $in['fig'] = $fig ?: new \stdClass();
            }
            $state = array_merge($state, $in);
        }
        if (isset($payload['blocks']) && is_array($payload['blocks'])) {
            foreach ($payload['blocks'] as $k => $html) {
                if (!is_string($html)) {
                    continue;
                }
                $nk = $this->normalizeBlockKey((string)$k);
                if ($late('b:' . $nk)) {
                    $stale[] = $nk;
                    continue;
                }
                $blocks[$nk] = PatchGuard::clean($html);
                $mark('b:' . $nk);
            }
        }
        if (isset($payload['fill']) && is_array($payload['fill'])) {
            foreach (is_array($payload['fill']['f'] ?? null) ? $payload['fill']['f'] : [] as $k => $v) {
                if ($late('f:' . $k) && ($fill['f'][$k]['v'] ?? null) !== ($v['v'] ?? null)) {
                    $staleF[] = (string)$k;
                    unset($payload['fill']['f'][$k]);
                } else {
                    $mark('f:' . $k);
                }
            }
            $fill = $this->mergeFill($fill, $payload['fill']);
            if (!empty($payload['fill']['f']['address']['v']) && is_string($payload['fill']['f']['address']['v'])) {
                $fa = trim($payload['fill']['f']['address']['v']);
                if ($fa !== '' && $fa !== 'XFullAddressX') {
                    $address = $fa;
                    $fill['job'] = array_merge(is_array($fill['job'] ?? null) ? $fill['job'] : [], ['id' => $jobId, 'address' => $address]);
                }
            }
        }

        // AI patch format: {patch: {f, blocks, src, fig, opt, off, open, offWhy, docs, job, tag}}
        if (isset($payload['patch']) && is_array($payload['patch'])) {
            $p = $payload['patch'];
            $file = !empty($p['strata_save']);
            if ($file && is_array($p['state'] ?? null)) {
                // a save file made here: what is hidden, taken out or picked comes back too
                foreach (['off', 'keep', 'opt'] as $k) {
                    if (is_array($p['state'][$k] ?? null)) {
                        $state[$k] = $p['state'][$k];
                    }
                }
            }
            if (!$file) {
                [$p, $this->notes] = PatchGuard::check($p, ...$this->places($jobId, $slotId));
            }
            $fill = $this->mergeFill($fill, $p);
            foreach (['f' => 'f:', 'blocks' => 'b:'] as $part => $pre) {
                foreach (is_array($p[$part] ?? null) ? array_keys($p[$part]) : [] as $k) {
                    $mark($pre . ($part === 'blocks' ? $this->normalizeBlockKey((string)$k) : $k));
                }
            }
            foreach (['off' => ['off', 'keep'], 'open' => ['off', 'keep'], 'opt' => ['opt'], 'state' => ['off', 'keep', 'opt']] as $part => $ks) {
                foreach (isset($p[$part]) ? $ks : [] as $k) {
                    $mark('s:' . $k);
                }
            }
            // open windows watch this to know that the change came from outside and still has to reach the Word file
            if (array_diff(array_keys($p), ['check', 'tag', 't', 'version', 'hub', 'slot'])) {
                $state['ai'] = (int)($state['ai'] ?? 0) + 1;
            }
            if (!empty($p['job']['address']) && is_string($p['job']['address'])) {
                $address = trim($p['job']['address']);
            } elseif (!empty($p['f']['address']['v']) && is_string($p['f']['address']['v'])) {
                $fa = trim($p['f']['address']['v']);
                if ($fa !== '' && $fa !== 'XFullAddressX') {
                    $address = $fa;
                }
            }
            if ($address !== '') {
                $fill['job'] = array_merge(is_array($fill['job'] ?? null) ? $fill['job'] : [], ['id' => $jobId, 'address' => $address]);
            }
            if (isset($p['blocks']) && is_array($p['blocks'])) {
                if (!isset($state['stamp']) || !is_array($state['stamp'])) {
                    $state['stamp'] = [];
                }
                foreach ($p['blocks'] as $k => $html) {
                    if (is_string($html)) {
                        $nk = $this->normalizeBlockKey((string)$k);
                        $blocks[$nk] = PatchGuard::clean($html);
                        if (!empty($p['tag'])) {
                            $state['stamp'][$nk] = ['tag' => (string)$p['tag'], 't' => time() * 1000, 'w' => 'written'];
                        }
                    }
                }
            }
            if (isset($p['opt']) && is_array($p['opt'])) {
                $state['opt'] = array_merge(is_array($state['opt'] ?? null) ? $state['opt'] : [], $p['opt']);
            }
            if (isset($p['check']) && is_array($p['check'])) {
                $state['check'] = $p['check'] + ['t' => time(), 'tag' => is_string($p['tag'] ?? null) ? mb_substr($p['tag'], 0, 60) : ''];
            }
            if (isset($p['off']) && is_array($p['off'])) {
                $state['off'] = array_values(array_unique(array_merge(is_array($state['off'] ?? null) ? $state['off'] : [], $p['off'])));
                $state['keep'] = array_values(array_diff(is_array($state['keep'] ?? null) ? $state['keep'] : [], $p['off']));
            }
            if (isset($p['open']) && is_array($p['open'])) {
                $curOff = is_array($state['off'] ?? null) ? $state['off'] : [];
                $state['off'] = array_values(array_diff($curOff, $p['open']));
                $state['keep'] = array_values(array_diff(is_array($state['keep'] ?? null) ? $state['keep'] : [], $p['open']));
            }
            if (isset($p['fig']) && is_array($p['fig'])) {
                if (!isset($state['fig']) || !is_array($state['fig'])) {
                    $state['fig'] = [];
                }
                foreach ($p['fig'] as $fid => $fg) {
                    if (is_array($fg) && !empty($fg['img'])) {
                        // a new picture from the AI takes the place of the earlier one, with its own crop and marks
                        unset($state['fig'][$fid]);
                    }
                    if (is_array($fg) && isset($fg['crop'])) {
                        $state['fig'][$fid] = array_merge(is_array($state['fig'][$fid] ?? null) ? $state['fig'][$fid] : [], ['crop' => $fg['crop']]);
                    }
                }
            }
        }

        $state['rv'] = $rv ?: new \stdClass();
        $now = time();
        $updatedBy = !empty($payload['updated_by']) && is_string($payload['updated_by']) ? trim($payload['updated_by']) : $actor;

        $qb = $this->db->getQueryBuilder();
        $qb->update('strata_jobs')
            ->set('address', $qb->createNamedParameter($address))
            ->set('slot_id', $qb->createNamedParameter($slotId))
            ->set('fill_json', $qb->createNamedParameter(json_encode($fill)))
            ->set('state_json', $qb->createNamedParameter(json_encode($state)))
            ->set('blocks_json', $qb->createNamedParameter(json_encode($blocks)))
            ->set('version', $qb->createNamedParameter($newVer, IQueryBuilder::PARAM_INT))
            ->set('updated_by', $qb->createNamedParameter($updatedBy))
            ->set('updated_at', $qb->createNamedParameter($now, IQueryBuilder::PARAM_INT))
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($jobId)));
        $qb->executeStatement();

        $out = $this->getJob($jobId);
        return $out !== null && ($stale || $staleF) ? $out + ['stale' => $stale, 'staleF' => $staleF] : $out;
    }

    private function normalizeBlockKey(string $k): string {
        $low = strtolower(trim($k));
        if ($low === 'concl' || $low === 'conclusions') {
            return 'c-main';
        }
        return $k;
    }

    private function mergeFill(array $base, array $patch): array {
        foreach (['f', 'src', 'fig', 'opt', 'offWhy', 'job', 'firm'] as $mapKey) {
            if (isset($patch[$mapKey]) && is_array($patch[$mapKey])) {
                $cur = isset($base[$mapKey]) && is_array($base[$mapKey]) ? $base[$mapKey] : [];
                $base[$mapKey] = array_merge($cur, $patch[$mapKey]);
            }
        }
        foreach (['hub', 'version', 'tag', 't', 'slot', 'docs', 'off', 'open'] as $scalarKey) {
            if (array_key_exists($scalarKey, $patch)) {
                $base[$scalarKey] = $patch[$scalarKey];
            }
        }
        return $base;
    }

    public function deleteJob(string $jobId): bool {
        $this->together->forget($jobId);
        $this->storage->deleteJobFolder($jobId);
        $dqb = $this->db->getQueryBuilder();
        $dqb->delete('strata_docs')->where($dqb->expr()->eq('job_id', $dqb->createNamedParameter($jobId)));
        $dqb->executeStatement();
        $wqb = $this->db->getQueryBuilder();
        $wqb->delete('strata_word')->where($wqb->expr()->eq('job_id', $wqb->createNamedParameter($jobId)));
        $wqb->executeStatement();
        $qb = $this->db->getQueryBuilder();
        $qb->delete('strata_jobs')->where($qb->expr()->eq('id', $qb->createNamedParameter($jobId)));
        return $qb->executeStatement() > 0;
    }

    // ---- Documents & Purge ----

    public function listDocs(string $jobId): array {
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')->from('strata_docs')
            ->where($qb->expr()->eq('job_id', $qb->createNamedParameter($jobId)))
            ->orderBy('uploaded_at', 'DESC');
        $res = $qb->executeQuery();
        $rows = $res->fetchAll();
        $res->closeCursor();
        $own = array_map(static fn ($r) => [
            'id' => (string)$r['id'],
            'job_id' => (string)$r['job_id'],
            'filename' => (string)$r['filename'],
            'kind' => (string)$r['kind'],
            'mime' => (string)$r['mime'],
            'size_bytes' => (int)$r['size_bytes'],
            'uploaded_by' => (string)$r['uploaded_by'],
            'uploaded_at' => (int)$r['uploaded_at'],
        ], $rows);
        $cardId = $this->cardOf($jobId);
        $card = $cardId === null ? [] : array_map(fn (array $f) => ['job_id' => $jobId, 'kind' => $this->guessKind($f['filename'])] + $f, $this->deck->files($cardId));
        return array_merge($card, $own);
    }

    public function cardOf(string $jobId): ?int {
        $r = $this->db->executeQuery('SELECT `card_id` FROM `*PREFIX*strata_jobs` WHERE `id` = ?', [$jobId])->fetchOne();
        return $r === false || $r === null ? null : (int)$r;
    }

    public function guessKind(string $filename): string {
        $n = strtolower($filename);
        if (preg_match('/\.(eml|msg)$|e-?mail|instruction|job/', $n)) return 'email';
        if (preg_match('/\bp\.?o\b|purchase|work ?order|\bwo\b|order/', $n)) return 'po';
        if (preg_match('/inspect|safety ?culture|mitti|site ?(report|visit|audit)|audit/', $n)) return 'inspection';
        if (preg_match('/aerial|nearmap|google|globe|satellite|map/', $n)) return 'aerial';
        if (preg_match('/report|assessment|quote|invoice|letter|survey/', $n)) return 'reports';
        if (preg_match('/\.(jpe?g|png|heic|webp)$/', $n)) return 'photos';
        return 'other';
    }

    public function addDoc(string $jobId, string $uid, string $filename, string $mime, string $bytes, ?string $kind = null): array {
        $cardId = $this->cardOf($jobId);
        $saved = $cardId === null ? null : $this->deck->add($cardId, $filename, $bytes);
        if ($saved !== null) {
            return ['job_id' => $jobId, 'kind' => $this->guessKind($saved['filename'])] + $saved;
        }
        $docId = 'doc_' . bin2hex(random_bytes(8));
        $safe = $this->storage->sanitizeName($filename);
        $storageName = $docId . '_' . $safe;
        $this->storage->putJobDoc($jobId, $storageName, $bytes);
        $k = ($kind && trim($kind) !== '') ? trim($kind) : $this->guessKind($safe);
        $now = time();
        $qb = $this->db->getQueryBuilder();
        $qb->insert('strata_docs')->values([
            'id' => $qb->createNamedParameter($docId),
            'job_id' => $qb->createNamedParameter($jobId),
            'filename' => $qb->createNamedParameter($safe),
            'kind' => $qb->createNamedParameter($k),
            'mime' => $qb->createNamedParameter($mime !== '' ? $mime : 'application/octet-stream'),
            'size_bytes' => $qb->createNamedParameter(strlen($bytes), IQueryBuilder::PARAM_INT),
            'storage_name' => $qb->createNamedParameter($storageName),
            'uploaded_by' => $qb->createNamedParameter($uid),
            'uploaded_at' => $qb->createNamedParameter($now, IQueryBuilder::PARAM_INT),
        ]);
        $qb->executeStatement();
        return [
            'id' => $docId,
            'job_id' => $jobId,
            'filename' => $safe,
            'kind' => $k,
            'mime' => $mime,
            'size_bytes' => strlen($bytes),
            'uploaded_by' => $uid,
            'uploaded_at' => $now,
        ];
    }

    public function getDocWithBytes(string $jobId, string $docId): ?array {
        if (str_starts_with($docId, 'card_')) {
            $cardId = $this->cardOf($jobId);
            return $cardId === null ? null : $this->deck->read($cardId, $docId);
        }
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')->from('strata_docs')
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($docId)))
            ->andWhere($qb->expr()->eq('job_id', $qb->createNamedParameter($jobId)));
        $res = $qb->executeQuery();
        $r = $res->fetch();
        $res->closeCursor();
        if (!$r) {
            return null;
        }
        $bytes = $this->storage->getJobDoc($jobId, (string)$r['storage_name']);
        if ($bytes === null) {
            return null;
        }
        return [
            'filename' => (string)$r['filename'],
            'mime' => (string)$r['mime'],
            'bytes' => $bytes,
        ];
    }

    public function deleteDoc(string $jobId, string $docId): bool {
        if (str_starts_with($docId, 'card_')) {
            $cardId = $this->cardOf($jobId);
            return $cardId !== null && $this->deck->remove($cardId, $docId);
        }
        $qb = $this->db->getQueryBuilder();
        $qb->select('storage_name')->from('strata_docs')
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($docId)))
            ->andWhere($qb->expr()->eq('job_id', $qb->createNamedParameter($jobId)));
        $res = $qb->executeQuery();
        $r = $res->fetch();
        $res->closeCursor();
        if (!$r) {
            return false;
        }
        $this->storage->deleteJobDoc($jobId, (string)$r['storage_name']);
        $del = $this->db->getQueryBuilder();
        $del->delete('strata_docs')
            ->where($del->expr()->eq('id', $del->createNamedParameter($docId)))
            ->andWhere($del->expr()->eq('job_id', $del->createNamedParameter($jobId)));
        return $del->executeStatement() > 0;
    }

    public function purgeJobDocs(string $jobId, ?array $docIds = null): array {
        $qb = $this->db->getQueryBuilder();
        $qb->select('id', 'storage_name', 'size_bytes')->from('strata_docs')
            ->where($qb->expr()->eq('job_id', $qb->createNamedParameter($jobId)));
        $res = $qb->executeQuery();
        $rows = $res->fetchAll();
        $res->closeCursor();
        $freed = 0;
        $count = 0;
        foreach ($rows as $r) {
            $id = (string)$r['id'];
            if ($docIds !== null && !in_array($id, $docIds, true)) {
                continue;
            }
            $this->storage->deleteJobDoc($jobId, (string)$r['storage_name']);
            $del = $this->db->getQueryBuilder();
            $del->delete('strata_docs')->where($del->expr()->eq('id', $del->createNamedParameter($id)));
            $del->executeStatement();
            $freed += (int)$r['size_bytes'];
            $count++;
        }
        return ['purged_count' => $count, 'freed_bytes' => $freed];
    }

    public function purgeGlobal(?array $jobIds = null, ?int $olderThanDays = null): array {
        $jobs = $this->listJobs();
        $cutoff = ($olderThanDays !== null && $olderThanDays > 0) ? (time() - ($olderThanDays * 86400)) : null;
        $totalCount = 0;
        $totalBytes = 0;
        $affectedJobs = 0;
        foreach ($jobs as $j) {
            $jid = $j['id'];
            if ($jobIds !== null && count($jobIds) > 0 && !in_array($jid, $jobIds, true)) {
                continue;
            }
            if ($cutoff !== null && $j['updated_at'] > $cutoff) {
                continue;
            }
            if ($j['doc_count'] === 0) {
                continue;
            }
            $r = $this->purgeJobDocs($jid);
            $totalCount += $r['purged_count'];
            $totalBytes += $r['freed_bytes'];
            if ($r['purged_count'] > 0) {
                $affectedJobs++;
            }
        }
        return [
            'affected_jobs' => $affectedJobs,
            'purged_count' => $totalCount,
            'freed_bytes' => $totalBytes,
        ];
    }
}
