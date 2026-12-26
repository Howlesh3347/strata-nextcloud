<?php
declare(strict_types=1);

namespace OCA\Strata\Service;

use OCA\Strata\Word\Docx;
use OCA\Strata\Word\Engine;
use OCA\Strata\Word\Para;
use OCA\Strata\Word\Review;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\Http\Client\IClientService;
use OCP\IAppConfig;
use OCP\IDBConnection;
use OCP\IURLGenerator;
use OCP\Lock\ILockingProvider;
use OCP\Lock\LockedException;
use Psr\Log\LoggerInterface;

/** The report's Word file, and the online editor that works on a coloured copy of it. */
class WordService {
    private const KEEP_VIEWS = 172800;
    private const KEEP_VIEWS_LONG = 3600;
    /** Change this whenever strata-editor-plugin changes: browsers and Cloudflare keep a copy per address. */
    private const LINK_VERSION = '9.17.0-s2';

    public function __construct(
        private IDBConnection $db,
        private JobService $jobs,
        private StorageService $storage,
        private IAppConfig $config,
        private IClientService $http,
        private IURLGenerator $urls,
        private ILockingProvider $locks,
        private LoggerInterface $log,
    ) {
        // a report with hundreds of photographs needs more room than one request normally gets
        $m = (string)ini_get('memory_limit');
        if ($m !== '-1' && \OCP\Util::computerFileSize($m === '' ? '512M' : $m) < 1024 ** 3) {
            @ini_set('memory_limit', '1024M');
        }
    }

    // ---- set-up ----

    /** @return array{url:string,inside:string,self:string,secret:string} */
    private function cfg(): array {
        $g = fn (string $k) => rtrim($this->config->getValueString('strata', $k, ''), '/');
        $url = $g('word_url');
        return ['url' => $url, 'inside' => $g('word_inside') ?: $url, 'self' => $g('word_self'), 'secret' => $this->config->getValueString('strata', 'word_secret', '')];
    }

    public function editorUrl(): string {
        $c = $this->cfg();
        return $c['secret'] !== '' ? $c['url'] : '';
    }

    public function settings(): array {
        $c = $this->cfg();
        return ['url' => $c['url'], 'inside' => $c['inside'], 'self' => $c['self'], 'has_secret' => $c['secret'] !== ''];
    }

    public function saveSettings(array $in): array {
        foreach (['url' => 'word_url', 'inside' => 'word_inside', 'self' => 'word_self'] as $k => $key) {
            if (isset($in[$k]) && is_string($in[$k])) {
                $v = trim($in[$k]);
                if ($v !== '' && !preg_match('~^https?://[^\s/]+~i', $v)) {
                    throw new \InvalidArgumentException('Web addresses start with https:// or http://');
                }
                $this->config->setValueString('strata', $key, rtrim($v, '/'));
            }
        }
        if (!empty($in['secret']) && is_string($in['secret'])) {
            $this->config->setValueString('strata', 'word_secret', trim($in['secret']), sensitive: true);
        }
        return $this->settings();
    }

    /** Is the editor there, and does it accept our key? */
    public function check(): string {
        try {
            $r = $this->command(['c' => 'version']);
        } catch (\Throwable $e) {
            return 'The editor did not answer: ' . $e->getMessage();
        }
        return match ($r['error'] ?? -1) {
            0 => 'ok ' . ($r['version'] ?? ''),
            6 => 'The editor answered, but the shared key does not match.',
            default => 'The editor answered with error ' . ($r['error'] ?? '?') . '.',
        };
    }

    // ---- signed messages ----

    private static function b64(string $s): string {
        return rtrim(strtr(base64_encode($s), '+/', '-_'), '=');
    }

    private function sign(array $payload): string {
        $h = self::b64('{"alg":"HS256","typ":"JWT"}') . '.' . self::b64((string)json_encode($payload));
        return $h . '.' . self::b64(hash_hmac('sha256', $h, $this->cfg()['secret'], true));
    }

    private function verify(string $jwt): ?array {
        $p = explode('.', $jwt);
        if (count($p) !== 3 || $this->cfg()['secret'] === '') {
            return null;
        }
        if (!hash_equals(self::b64(hash_hmac('sha256', $p[0] . '.' . $p[1], $this->cfg()['secret'], true)), $p[2])) {
            return null;
        }
        $d = json_decode((string)base64_decode(strtr($p[1], '-_', '+/')), true);
        if (!is_array($d) || (isset($d['exp']) && $d['exp'] < time() - 60)) {
            return null;
        }
        return $d;
    }

    private function pass(string $jobId, string $key): string {
        return hash_hmac('sha256', 'word|' . $jobId . '|' . $key, $this->cfg()['secret']);
    }

    public function passOk(string $jobId, string $key, string $t): bool {
        return $this->cfg()['secret'] !== '' && hash_equals($this->pass($jobId, $key), $t);
    }

    private function link(string $route, string $jobId, string $key): string {
        $path = $this->urls->linkToRoute('strata.word.' . $route, ['jobId' => $jobId, 'key' => $key, 't' => $this->pass($jobId, $key)]);
        $self = $this->cfg()['self'];
        return $self !== '' ? $self . $path : $this->urls->getAbsoluteURL($path);
    }

    private function post(string $path, array $body): array {
        $body['token'] = $this->sign($body);
        $r = $this->http->newClient()->post($this->cfg()['inside'] . $path, [
            'json' => $body,
            'headers' => ['Accept' => 'application/json'],
            'timeout' => 90,
            'nextcloud' => ['allow_local_address' => true],
        ]);
        $d = json_decode((string)$r->getBody(), true);
        return is_array($d) ? $d : [];
    }

    private function command(array $c): array {
        return $this->post('/command', $c);
    }

    private function fetch(string $url): string {
        $c = $this->cfg();
        $url = (string)preg_replace('~^https?://[^/]+~', $c['inside'], $url);
        return (string)$this->http->newClient()->get($url, ['timeout' => 90, 'nextcloud' => ['allow_local_address' => true]])->getBody();
    }

    // ---- what we remember about each file ----

    /** @return array{data:array,claimed:int}|null */
    private function row(string $jobId, string $slot): ?array {
        $q = $this->db->getQueryBuilder();
        $q->select('data_json', 'claimed')->from('strata_word')
            ->where($q->expr()->eq('job_id', $q->createNamedParameter($jobId)))
            ->andWhere($q->expr()->eq('slot_id', $q->createNamedParameter($slot)));
        $r = $q->executeQuery();
        $x = $r->fetch();
        $r->closeCursor();
        return $x && (string)$x['data_json'] !== '' ? ['data' => json_decode((string)$x['data_json'], true) ?: [], 'claimed' => (int)$x['claimed']] : null;
    }

    private function save(string $jobId, string $slot, array $data): void {
        $q = $this->db->getQueryBuilder();
        $q->update('strata_word')
            ->set('data_json', $q->createNamedParameter(json_encode($data, JSON_INVALID_UTF8_SUBSTITUTE)))
            ->set('updated_at', $q->createNamedParameter(time(), IQueryBuilder::PARAM_INT))
            ->where($q->expr()->eq('job_id', $q->createNamedParameter($jobId)))
            ->andWhere($q->expr()->eq('slot_id', $q->createNamedParameter($slot)));
        $q->executeStatement();
    }

    private function slotOf(string $jobId, string $key): ?string {
        $q = $this->db->getQueryBuilder();
        $q->select('slot_id', 'data_json')->from('strata_word')->where($q->expr()->eq('job_id', $q->createNamedParameter($jobId)));
        $r = $q->executeQuery();
        $out = null;
        while ($x = $r->fetch()) {
            if (isset((json_decode((string)$x['data_json'], true) ?: [])['views'][$key])) {
                $out = (string)$x['slot_id'];
            }
        }
        $r->closeCursor();
        return $out;
    }

    /** One change to a job's Word file at a time. */
    private function locked(string $jobId, callable $do): mixed {
        $k = 'strata/word/' . $jobId;
        for ($i = 0; ; $i++) {
            try {
                $this->locks->acquireLock($k, ILockingProvider::LOCK_EXCLUSIVE);
                break;
            } catch (LockedException $e) {
                if ($i > 150) {
                    throw new \RuntimeException('The Word file is busy. Try again in a moment.');
                }
                usleep(200000);
            }
        }
        try {
            return $do();
        } finally {
            $this->locks->releaseLock($k, ILockingProvider::LOCK_EXCLUSIVE);
        }
    }

    private static function f(string $slot, string $what): string {
        return substr(sha1($slot), 0, 8) . '-' . $what . '.docx';
    }

    public function state(string $jobId, string $slot): array {
        $r = $this->row($jobId, $slot);
        if (!$r) {
            return ['exists' => false];
        }
        $d = $r['data'];
        return ['exists' => true, 'wp' => $d['wp'] ?? new \stdClass(), 'log' => array_slice($d['log'] ?? [], -300), 'saved' => $d['saved'] ?? 0, 'spans' => $d['spans'] ?? new \stdClass(), 'started' => $d['started'] ?? 0];
    }

    /**
     * Start a job's Word file: the firm's template with the values and drafts so far.
     * @param array<string,string> $parts XML parts the browser changed
     * @param array<string,array{0:int,1:int}> $ranges
     */
    public function start(string $jobId, string $slot, array $parts, array $ranges, array $wp, array $spans): array {
        $tpl = $this->jobs->jobTemplateSource($jobId, $slot);
        if ($tpl === null) {
            throw new \InvalidArgumentException('This template has no Word file yet. An admin can add it under Templates.');
        }
        return $this->locked($jobId, function () use ($jobId, $slot, $parts, $ranges, $wp, $spans, $tpl) {
            if ($this->row($jobId, $slot)) {
                return $this->state($jobId, $slot);
            }
            $d = Docx::load($tpl);
            $marks = Engine::marks($d, $ranges);
            foreach ($parts as $name => $xml) {
                if (is_string($xml) && isset($d->raw[$name]) && preg_match('~^(word/(document|header\d*|footer\d*)\.xml|customXml/item\d+\.xml|docProps/(app|core)\.xml)$~', (string)$name)) {
                    $d->put($name, $xml);
                    $d->xml($name);
                }
            }
            $d->ensurePids();
            $this->storage->putWord($jobId, self::f($slot, 'master'), $d->bytes());
            $data = ['marks' => $marks, 'wp' => $wp, 'spans' => $spans, 'views' => [], 'log' => [], 'saved' => time(), 'started' => time(), 'tpl' => sha1($tpl)];
            $ver = $this->jobs->templateVersion($jobId, $slot);
            $q = $this->db->getQueryBuilder();
            $q->delete('strata_word')->where($q->expr()->eq('job_id', $q->createNamedParameter($jobId)))
                ->andWhere($q->expr()->eq('slot_id', $q->createNamedParameter($slot)))->executeStatement();
            $q = $this->db->getQueryBuilder();
            $q->insert('strata_word')->values([
                'job_id' => $q->createNamedParameter($jobId),
                'slot_id' => $q->createNamedParameter($slot),
                'tpl_ver' => $q->createNamedParameter($ver),
                'data_json' => $q->createNamedParameter(json_encode($data)),
                'updated_at' => $q->createNamedParameter(time(), IQueryBuilder::PARAM_INT),
            ])->executeStatement();
            return $this->state($jobId, $slot);
        });
    }

    /** Throw the Word file away; the next open starts again from the template. The old file is kept beside it. */
    public function reset(string $jobId, string $slot): void {
        $this->locked($jobId, function () use ($jobId, $slot) {
            $r = $this->row($jobId, $slot);
            $old = $this->storage->getWord($jobId, self::f($slot, 'master'));
            if ($old !== null) {
                $this->storage->putWord($jobId, self::f($slot, 'previous'), $old);
            }
            foreach (array_keys($r['data']['views'] ?? []) as $k) {
                $this->storage->deleteWord($jobId, self::f($slot, 'view-' . $k));
                $this->storage->deleteWord($jobId, self::f($slot, 'base-' . $k));
            }
            // the row stays, emptied: it holds the template version this job started with
            $q = $this->db->getQueryBuilder();
            $q->update('strata_word')->set('data_json', $q->createNamedParameter(''))->set('claimed', $q->createNamedParameter(0, IQueryBuilder::PARAM_INT))
                ->where($q->expr()->eq('job_id', $q->createNamedParameter($jobId)))
                ->andWhere($q->expr()->eq('slot_id', $q->createNamedParameter($slot)))->executeStatement();
        });
    }

    /** @return array<string,string> the template's placeholders with today's values */
    private function tokens(string $jobId, string $slot, array $values): array {
        $o = [];
        foreach ($this->jobs->jobTemplate($jobId, $slot)['processed']['wordmap']['spanning'] ?? [] as $s) {
            if (isset($s['tok'], $s['key'], $values[$s['key']]) && preg_match('/^X\w+X$/', (string)$s['tok']) && trim($values[$s['key']]) !== '') {
                $o[(string)$s['tok']] = trim($values[$s['key']]);
            }
        }
        return $o;
    }

    /**
     * Bring the parts Strata looks after up to date in the Word file: values on the cover, headers and footers, and the
     * report's pictures with their crop and marks.
     */
    private function bringUp(array $job, array &$d, string $master, array $values, array $skip, array $now = [], array $groups = []): string {
        $jobId = $job['id'];
        $slot = $job['slot_id'];
        $m = Docx::load($master);
        $log = [];
        $spans = array_filter($d['spans'] ?? [], 'is_array');
        if ($values) {
            $tokens = $this->tokens($jobId, $slot, $values);
            Engine::heal($m, Docx::load((string)$this->jobs->jobTemplateSource($jobId, $slot)), $tokens, $log);
            Engine::settle($m, $spans, $values, $skip, $log);
            Engine::truth($m, Docx::load((string)$this->jobs->jobTemplateSource($jobId, $slot)), $tokens, [], $skip, $log);
        }
        Engine::unmark($m, $now + $spans);
        Engine::longFields($m);
        $tpl = Docx::load((string)$this->jobs->jobTemplateSource($jobId, $slot));
        if ($groups) {
            Engine::lists($m, $groups['points'] ?? []);
            Engine::bullets($m, $groups['bullets'] ?? []);
            Engine::photoRows($m, $groups['photos'] ?? []);
            if (is_array($groups['pics'] ?? null)) {
                $d['pics'] = Engine::textPics($m, $tpl, array_filter($groups['pics'], 'is_array'), $d['pics'] ?? []);
            }
        }
        if (trim($values['rev'] ?? '') !== '') {
            Engine::revision($m, trim($values['rev']));
        }
        Engine::figureNumbers($m);
        $opts = $job['state']['opt'] ?? $job['fill']['opt'] ?? [];
        Engine::specks($m, $tpl, $now + $spans, is_array($opts) ? array_filter($opts, 'is_string') : [], array_map('strval', $groups['marked'] ?? []), array_map('strval', $groups['picked'] ?? []));
        $page = (string)($this->jobs->jobTemplate($jobId, $slot)['processed']['page'] ?? '');
        preg_match_all('/<figure[^>]*data-fig="([^"]+)"[^>]*data-wp="(\d+)"/', $page, $mm, PREG_SET_ORDER);
        $place = [];
        foreach ($mm as [, $id, $wp]) {
            $place[$id] = $d['wp'][$wp] ?? null;
        }
        // photographs and drawings put in by hand: kept under the paragraph's place in the template, or its own id
        $own = is_array($job['state']['fig'] ?? null) ? $job['state']['fig'] : [];
        foreach (array_keys($own + ($d['figs'] ?? [])) as $id) {
            $id = (string)$id;
            $place[$id] ??= preg_match('/^w(\d+)$/', $id, $x) ? ($d['wp'][$x[1]] ?? null) : (preg_match('/^[0-9A-F]{8}$/', $id) ? $id : null);
        }
        foreach ($place as $id => $pid) {
            $id = (string)$id;
            $spec = $job['fill']['fig'][$id] ?? null;
            $st = is_array($own[$id] ?? null) ? $own[$id] : [];
            if (!empty($st['img'])) {
                // the light copy is enough for the editor; the finished report gets the good one (see crisp)
                $spec = ['img' => is_string($st['lo'] ?? null) && $st['lo'] !== '' ? $st['lo'] : $st['img']];
            }
            if ($pid && empty($spec['img']) && isset($d['figs'][$id])) {
                // taken away again: the template's own placeholder comes back
                if (Engine::noFigure($m, $tpl, (string)$pid)) {
                    unset($d['figs'][$id]);
                    $log[] = ['PICTURE', 'Picture taken out in Strata', ''];
                }
            }
            if (!$pid || empty($spec['img']) || !is_string($spec['img'])) {
                continue;
            }
            Engine::noToken($m, (string)$pid);
            // the pictures themselves never change under one name: no need to read them all each time
            $quick = str_starts_with($spec['img'], 'data:') ? '' : sha1($spec['img'] . json_encode([$st, $spec]));
            if ($quick !== '' && ($d['figq'][$id] ?? '') === $quick . ($d['figs'][$id] ?? '-') && Engine::hasPicture($m, (string)$pid)) {
                continue;
            }
            $img = $this->image($jobId, $spec['img']);
            if (!$img) {
                continue;
            }
            $crop = $st['crop'] ?? $spec['crop'] ?? [0, 0, 1, 1];
            $crop = count($crop) === 4 && $crop[2] - $crop[0] > 0.01 && $crop[3] - $crop[1] > 0.01 ? array_map('floatval', array_values($crop)) : [0, 0, 1, 1];
            $labels = array_values(array_filter($st['labels'] ?? $spec['labels'] ?? [], 'is_array'));
            // marks are measured on the good copy
            [$iw, $ih] = !empty($st['img']) && (int)($st['w'] ?? 0) > 0 && (int)($st['h'] ?? 0) > 0 ? [(int)$st['w'], (int)$st['h']] : [$img[2], $img[3]];
            $sig = sha1($img[0] . json_encode([$crop, $labels]));
            if (($d['figs'][$id] ?? '') === $sig && Engine::hasPicture($m, (string)$pid)) {
                $d['figq'][$id] = $quick . $sig;
                continue;
            }
            if (Engine::figure($m, $tpl, (string)$pid, $img[0], $img[1], $iw, $ih, $crop, $labels, $log, !empty($st['draw']))) {
                $d['figs'][$id] = $sig;
                $d['figq'][$id] = $quick . $sig;
            }
        }
        Engine::samples($m, $tpl);
        if (!$m->changed()) {
            return $master;
        }
        $m->sweep();
        $new = $m->bytes();
        $this->storage->putWord($jobId, self::f($slot, 'previous'), $master);
        $this->storage->putWord($jobId, self::f($slot, 'master'), $new);
        $d['spans'] = $spans;
        foreach ($log as $l) {
            $d['log'][] = [$l[0], mb_substr($l[1], 0, 400), mb_substr($l[2], 0, 400), time()];
        }
        return $new;
    }

    /** @return array{0:string,1:string,2:int,3:int}|null bytes, type, width, height */
    private function image(string $jobId, string $url): ?array {
        if (preg_match('~^data:image/[a-z0-9.+-]+;base64,(.*)$~is', $url, $x)) {
            $b = base64_decode($x[1], true);
        } elseif (preg_match('~/sources/([^/?#]+)~', $url, $x)) {
            $b = $this->storage->getJobSource($jobId, rawurldecode($x[1]));
        } else {
            $b = null;
        }
        $i = $b ? @getimagesizefromstring($b) : false;
        if (!$i) {
            return null;
        }
        $ext = [IMAGETYPE_JPEG => 'jpg', IMAGETYPE_PNG => 'png'][$i[2]] ?? '';
        $turn = 0;
        if ($ext === 'jpg' && function_exists('exif_read_data')) {
            $s = fopen('php://memory', 'r+');
            fwrite($s, $b);
            rewind($s);
            $turn = [3 => 180, 6 => -90, 8 => 90][(int)((@exif_read_data($s) ?: [])['Orientation'] ?? 0)] ?? 0;
            fclose($s);
        }
        if (($ext === '' || $turn) && $i[0] * $i[1] < 40000000 && ($im = @imagecreatefromstring($b))) {
            // Word shows neither WebP nor a photo's "turn me" note
            $im = $turn ? imagerotate($im, $turn, 0) : $im;
            ob_start();
            $ext === 'jpg' ? imagejpeg($im, null, 92) : imagepng($im, null, 6);
            $ext = $ext ?: 'png';
            return [(string)ob_get_clean(), $ext, imagesx($im), imagesy($im)];
        }
        return $ext === '' ? null : [$b, $ext, $i[0], $i[1]];
    }

    private function live(string $key): bool {
        try {
            $r = $this->command(['c' => 'info', 'key' => $key]);
            return ($r['error'] ?? 1) === 0 && !empty($r['users']);
        } catch (\Throwable $e) {
            return false;
        }
    }

    /** Ask the editor to hand over anything typed so far, and wait until it is in the Word file. */
    public function settle(string $jobId, string $slot, string $using = ''): bool {
        $d = $this->row($jobId, $slot)['data'] ?? [];
        $key = $d['key'] ?? null;
        if ($using !== '' && !isset($d['views'][$using])) {
            return false;
        }
        // the window says which copy it works in: that one has to answer, also when a newer one was made and never used
        $ok = $using === '' || $this->settleCopy($jobId, $slot, $using, true);
        if ($key && $key !== $using) {
            $ok = $this->settleCopy($jobId, $slot, $key, false) && $ok;
            if ($using !== '' && !$this->live($key) && $this->live($using)) {
                $this->locked($jobId, function () use ($jobId, $slot, $key, $using) {
                    $d = $this->row($jobId, $slot)['data'];
                    if (($d['key'] ?? '') === $key && isset($d['views'][$using])) {
                        $d['key'] = $using;
                        $this->save($jobId, $slot, $d);
                    }
                });
            }
        }
        return $ok;
    }

    /** @param bool $open a window has it open, so the editor has to know it */
    private function settleCopy(string $jobId, string $slot, string $key, bool $open): bool {
        // an earlier save may still be on its way, so ask until the editor says there is nothing left to save
        for ($round = 0; $round < 3; $round++) {
            $before = $this->row($jobId, $slot)['data']['views'][$key]['n'] ?? 0;
            $res = $this->command(['c' => 'forcesave', 'key' => $key]);
            if (($res['error'] ?? 1) !== 0) {
                return ($res['error'] ?? 1) === 4 || (!$open && ($res['error'] ?? 1) === 1);
            }
            for ($i = 0; ($this->row($jobId, $slot)['data']['views'][$key]['n'] ?? 0) <= $before; $i++) {
                if ($i > ($round ? 12 : 100)) {
                    // one save has arrived; a second request that brings nothing means it held everything
                    return $round > 0;
                }
                usleep(200000);
            }
        }
        return true;
    }

    /**
     * Open the editor. Joins the copy others have open, or makes a fresh one.
     * @param array $spans where the coloured values sit
     * @param string[] $off sections left out
     */
    public function open(array $job, array $spans, array $values, array $groups, array $off, bool $fresh, string $uid, string $name, string $title, string $using = ''): array {
        $jobId = $job['id'];
        $slot = $job['slot_id'];
        $r = $this->row($jobId, $slot);
        if (!$r) {
            throw new \InvalidArgumentException('Start the Word file first.');
        }
        $key = $r['data']['key'] ?? null;
        $joined = false;
        if ($key && !$fresh && $this->live($key)) {
            $joined = true;
        } else {
            if ($key) {
                $this->settle($jobId, $slot, $using);
                if (!$fresh) {
                    $this->handedOver($jobId, $slot, $key);
                }
            }
            $key = $this->locked($jobId, function () use ($job, $jobId, $slot, $spans, $values, $groups, $off, $using) {
                $d = $this->row($jobId, $slot)['data'];
                $master = $this->storage->getWord($jobId, self::f($slot, 'master'));
                if ($master === null) {
                    throw new \RuntimeException('The Word file is missing from storage.');
                }
                $master = $this->bringUp($job, $d, $master, $values, $spans, $spans, $groups);
                $all = array_filter($d['spans'] ?? [], 'is_array');
                foreach ($spans as $pid => $list) {
                    $all[$pid] = $list;
                }
                $view = Engine::view($master, $d['marks'] + ['@' => $groups['parts'] ?? []], $all, $off, fn (string $b, float $t) => $this->logo($b, $t), (string)($groups['today'][0] ?? ''));
                $key = substr(preg_replace('/[^A-Za-z0-9]/', '', $jobId) . bin2hex(random_bytes(6)), -40);
                $this->storage->putWord($jobId, self::f($slot, 'view-' . $key), $view);
                // a report full of photographs is large: earlier copies go after an hour, except the last three
                $times = array_column(array_map(static fn ($v) => ['t' => (int)($v['t'] ?? 0)], $d['views']), 't');
                rsort($times);
                $old = min(time() - self::KEEP_VIEWS_LONG, $times[2] ?? 0);
                foreach ($d['views'] as $k => $v) {
                    if ((string)$k !== $using && (($v['t'] ?? 0) < time() - self::KEEP_VIEWS || ($v['t'] ?? 0) < $old)) {
                        $this->storage->deleteWord($jobId, self::f($slot, 'view-' . $k));
                        $this->storage->deleteWord($jobId, self::f($slot, 'base-' . $k));
                        unset($d['views'][$k]);
                    }
                }
                $d['views'][$key] = ['t' => time(), 'n' => 0, 'off' => array_values($off), 'parts' => $groups['parts'] ?? []];
                $d['key'] = $key;
                $this->save($jobId, $slot, $d);
                return $key;
            });
        }
        $cfg = [
            'type' => 'desktop',
            'documentType' => 'word',
            'width' => '100%',
            'height' => '100%',
            'document' => [
                'fileType' => 'docx',
                'key' => $key,
                'title' => $title . '.docx',
                'url' => $this->link('viewFile', $jobId, $key),
                'permissions' => ['edit' => true, 'download' => false, 'print' => true, 'comment' => false, 'review' => false, 'chat' => false, 'protect' => false, 'fillForms' => true],
            ],
            'editorConfig' => [
                'mode' => 'edit',
                'lang' => 'en',
                'region' => 'en-AU',
                'callbackUrl' => $this->link('callback', $jobId, $key),
                'user' => ['id' => 'nc_' . $uid, 'name' => $name],
                'coEditing' => ['mode' => 'fast', 'change' => false],
                'plugins' => ['autostart' => ['asc.{5A7A1A9E-57A7-4A11-9E57-5712A7A00001}'], 'pluginsData' => [$this->cfg()['url'] . '/' . self::LINK_VERSION . '/sdkjs-plugins/strata/config.json']],
                'customization' => [
                    'autosave' => true, 'forcesave' => true, 'compactHeader' => true, 'toolbarNoTabs' => false, 'compactToolbar' => false,
                    'comments' => false, 'help' => false, 'feedback' => false, 'macros' => false, 'hideRightMenu' => true, 'hideRulers' => false,
                    'unit' => 'cm', 'zoom' => 100, 'about' => false, 'uiTheme' => 'theme-light', 'goback' => false,
                    'features' => ['spellcheck' => ['mode' => true]],
                ],
            ],
        ];
        $cfg['token'] = $this->sign($cfg);
        return ['config' => $cfg, 'api' => $this->cfg()['url'] . '/web-apps/apps/api/documents/api.js', 'joined' => $joined, 'key' => $key, 'off' => $this->row($jobId, $slot)['data']['views'][$key]['off'] ?? []];
    }

    private function logo(string $png, float $thresh): ?string {
        $n = 'logo-' . sha1($png . $thresh);
        $have = $this->storage->getWord('_shared', $n);
        if ($have === null) {
            $have = Engine::biLevel($png, $thresh);
            if ($have !== null) {
                $this->storage->putWord('_shared', $n, $have);
            }
        }
        return $have;
    }

    public function viewFile(string $jobId, string $key): ?string {
        if (preg_match('/^check[0-9a-f]{16}$/', $key)) {
            return $this->storage->getWord($jobId, $key);
        }
        $slot = $this->slotOf($jobId, $key);
        return $slot === null ? null : $this->storage->getWord($jobId, self::f($slot, 'view-' . $key));
    }

    /** Sections taken out while the editor is open: their absence from the editor's copy is not a deletion. */
    public function gone(string $jobId, string $slot, string $key, array $ids): void {
        $this->locked($jobId, function () use ($jobId, $slot, $key, $ids) {
            $d = $this->row($jobId, $slot)['data'] ?? null;
            if ($d && isset($d['views'][$key])) {
                $d['views'][$key]['off'] = array_values(array_unique([...$d['views'][$key]['off'], ...array_map('strval', $ids)]));
                $this->save($jobId, $slot, $d);
            }
        });
    }

    /** Only one open window passes on each AI update, so it never lands twice. */
    public function claim(string $jobId, string $slot, int $version): bool {
        $q = $this->db->getQueryBuilder();
        $q->update('strata_word')->set('claimed', $q->createNamedParameter($version, IQueryBuilder::PARAM_INT))
            ->where($q->expr()->eq('job_id', $q->createNamedParameter($jobId)))
            ->andWhere($q->expr()->eq('slot_id', $q->createNamedParameter($slot)))
            ->andWhere($q->expr()->lt('claimed', $q->createNamedParameter($version, IQueryBuilder::PARAM_INT)));
        return $q->executeStatement() > 0;
    }

    // ---- the editor reports back ----

    public function callback(string $jobId, string $key, array $body, string $header): bool {
        $jwt = preg_replace('/^Bearer\s+/i', '', $header) ?: (string)($body['token'] ?? '');
        $p = $this->verify($jwt);
        if ($p === null) {
            return false;
        }
        $p = is_array($p['payload'] ?? null) ? $p['payload'] : $p;
        if (($p['key'] ?? '') !== $key) {
            return false;
        }
        $status = (int)($p['status'] ?? 0);
        $url = (string)($p['url'] ?? '');
        if (in_array($status, [2, 3, 6, 7], true) && $url !== '') {
            $this->take($jobId, $key, $this->fetch($url));
        } elseif ($status === 4) {
            $this->bump($jobId, $key);
        }
        if (in_array($status, [1, 2, 3, 4], true)) {
            $this->mark($jobId, $key, $status === 1);
        }
        return true;
    }

    /** Is this copy open somewhere, or has the editor handed over the last of it? */
    private function mark(string $jobId, string $key, bool $open): void {
        $slot = $this->slotOf($jobId, $key);
        if ($slot !== null) {
            $this->locked($jobId, function () use ($jobId, $slot, $key, $open) {
                $d = $this->row($jobId, $slot)['data'];
                if (isset($d['views'][$key]) && ($d['views'][$key]['open'] ?? null) !== $open) {
                    $d['views'][$key]['open'] = $open;
                    $this->save($jobId, $slot, $d);
                }
            });
        }
    }

    /** A window that was closed a moment ago is still handing over its last words: wait for them, not for long. */
    private function handedOver(string $jobId, string $slot, string $key): void {
        for ($i = 0; $i < 90 && !empty($this->row($jobId, $slot)['data']['views'][$key]['open']); $i++) {
            usleep(200000);
        }
    }

    private function bump(string $jobId, string $key): void {
        $slot = $this->slotOf($jobId, $key);
        if ($slot !== null) {
            $this->locked($jobId, function () use ($jobId, $slot, $key) {
                $d = $this->row($jobId, $slot)['data'];
                $d['views'][$key]['n'] = ($d['views'][$key]['n'] ?? 0) + 1;
                $this->save($jobId, $slot, $d);
            });
        }
    }

    private function take(string $jobId, string $key, string $edited): void {
        $slot = $this->slotOf($jobId, $key);
        if ($slot === null) {
            throw new \RuntimeException('Unknown Word session');
        }
        $this->locked($jobId, function () use ($jobId, $slot, $key, $edited) {
            $d = $this->row($jobId, $slot)['data'];
            $base = $this->storage->getWord($jobId, self::f($slot, 'base-' . $key)) ?? $this->base($jobId, $slot, $key);
            $master = (string)$this->storage->getWord($jobId, self::f($slot, 'master'));
            $goneIds = [];
            $mdoc = Docx::load($master);
            $marks = $d['marks'] + ['@' => $d['views'][$key]['parts'] ?? []];
            foreach (Engine::sections($mdoc, $marks) as $id => $els) {
                if (in_array((string)$id, $d['views'][$key]['off'], true)) {
                    foreach ($els as $e) {
                        foreach ($e->localName === 'p' ? [$e] : Docx::all($e, 'p') as $x) {
                            $goneIds[] = Docx::pid($x);
                        }
                    }
                }
            }
            try {
                $r = Engine::patch($master, $base, $edited, $goneIds, Engine::front($mdoc, $marks), ($d['key'] ?? $key) === $key);
            } catch (\Throwable $e) {
                // never lose typing: keep the editor's copy so it can be recovered
                $this->storage->putWord($jobId, self::f($slot, 'unsaved-' . $key), $edited);
                $this->log->error('Strata: Word save failed for ' . $jobId, ['exception' => $e]);
                throw $e;
            }
            if ($r['log'] || $r['touched']) {
                $this->storage->putWord($jobId, self::f($slot, 'previous'), $master);
                $this->storage->putWord($jobId, self::f($slot, 'master'), $r['bytes']);
            }
            // the next save from this window is compared with this one
            $this->storage->putWord($jobId, self::f($slot, 'base-' . $key), $r['edit']);
            // + and not array_merge: an id made only of digits must keep its name
            $d['spans'] = $r['spans'] + ($d['spans'] ?? []);
            foreach ($r['log'] as $l) {
                $d['log'][] = [$l[0], mb_substr($l[1], 0, 400), mb_substr($l[2], 0, 400), time()];
            }
            $d['log'] = array_slice($d['log'] ?? [], -600);
            $d['saved'] = time();
            $d['views'][$key]['n'] = ($d['views'][$key]['n'] ?? 0) + 1;
            $d['views'][$key]['t'] = time();
            $this->save($jobId, $slot, $d);
        });
    }

    /** The view as the editor itself writes it when nothing was typed. */
    private function base(string $jobId, string $slot, string $key): string {
        $r = $this->post('/converter', ['async' => false, 'filetype' => 'docx', 'outputtype' => 'docx', 'key' => 'b' . $key, 'url' => $this->link('viewFile', $jobId, $key)]);
        if (empty($r['fileUrl'])) {
            throw new \RuntimeException('The editor could not prepare the comparison copy (error ' . ($r['error'] ?? '?') . ').');
        }
        return $this->fetch((string)$r['fileUrl']);
    }

    // ---- the finished file ----

    /** The report that goes out has each picture in good quality: only the part that shows, at 300 dots per inch. */
    private function crisp(array $job, array $data, Docx $d): void {
        $own = is_array($job['state']['fig'] ?? null) ? $job['state']['fig'] : [];
        $slot = $job['slot_id'];
        $page = (string)($this->jobs->jobTemplate($job['id'], $slot)['processed']['page'] ?? '');
        preg_match_all('/<figure[^>]*data-fig="([^"]+)"[^>]*data-wp="(\d+)"/', $page, $mm, PREG_SET_ORDER);
        $place = array_column($mm, 2, 1);
        foreach (array_keys($own + ($job['fill']['fig'] ?? [])) as $id) {
            $id = (string)$id;
            $url = $own[$id]['img'] ?? $job['fill']['fig'][$id]['img'] ?? null;
            $pid = preg_match('/^w(\d+)$/', $id, $x) ? ($data['wp'][$x[1]] ?? null) : (preg_match('/^[0-9A-F]{8}$/', $id) ? $id : ($data['wp'][$place[$id] ?? -1] ?? null));
            if (!$pid || !is_string($url) || !isset($data['figs'][$id])) {
                continue;
            }
            $src = null;
            Engine::crisp($d, (string)$pid, function () use (&$src, $job, $url) {
                return $src ??= $this->image($job['id'], $url);
            });
        }
    }

    /** @param string[] $off sections to take out for good in this copy */
    public function finished(array $job, array $off, array $values = [], array $groups = [], array $pages = [], array $lines = []): string {
        [$jobId, $slot] = [$job['id'], $job['slot_id']];
        return $this->locked($jobId, function () use ($job, $jobId, $slot, $off, $values, $groups, $pages, $lines) {
            $r = $this->row($jobId, $slot);
            $master = $r ? $this->storage->getWord($jobId, self::f($slot, 'master')) : null;
            if ($master === null) {
                throw new \InvalidArgumentException('This job has no Word file yet.');
            }
            $new = $this->bringUp($job, $r['data'], $master, $values, array_flip(array_map('strval', $r['data']['wp'] ?? [])), [], $groups);
            if ($pages || $groups) {
                // what the page knew about lines and page numbers, for a review without an open window
                $r['data']['last'] = ['groups' => array_diff_key($groups, ['force' => 1]), 'pages' => $pages];
            }
            if ($new !== $master || $pages || $groups) {
                $this->save($jobId, $slot, $r['data']);
            }
            $d = Docx::load($new);
            $tpl = Docx::load((string)$this->jobs->jobTemplateSource($jobId, $slot));
            // lines with a linked detail are put right here, and need no second try
            if ($lines) {
                $log = [];
                if (Engine::truth($d, $tpl, $this->tokens($jobId, $slot, $values), array_filter($lines, 'is_string'), array_flip(array_map('strval', $r['data']['wp'] ?? [])), $log)) {
                    $this->log->info('Strata: lines of ' . $jobId . ' took the words of the page at download');
                }
            }
            if ($lines && empty($groups['force'])) {
                // the last check before a report leaves: every line says what it says on the screen
                $plain = static fn (string $t): string => (string)preg_replace('/[^\p{L}\p{N}]+/u', '', $t);
                foreach (Docx::all($d->body(), 'p') as $p) {
                    $want = $lines[Docx::pid($p)] ?? null;
                    if (is_string($want) && Docx::all($p, 'instrText') === [] && Docx::all($p, 'fldSimple') === [] && $plain(Para::text($p)) !== $plain($want)) {
                        $this->log->warning('Strata: a line of ' . $jobId . ' was not in step at download');
                        throw new \RuntimeException('The Word file is not in step with the page yet. Try again in a few seconds.');
                    }
                }
            }
            $this->crisp($job, $r['data'], $d);
            Engine::samples($d, $tpl, true);
            Engine::leaveOut($d, $r['data']['marks'] + ['@' => $groups['parts'] ?? []], $off);
            Engine::revisionRows($d, is_array($groups['issues'] ?? null) ? $groups['issues'] : []);
            Engine::roomForIssues($d, $tpl, count(is_array($groups['issues'] ?? null) ? $groups['issues'] : []));
            $nums = array_filter($pages, 'is_int');
            // in the editor the sentence below a table with two issues still has a page of its own; in this file it has not
            if ($nums && min($nums) === 5 && count(is_array($groups['issues'] ?? null) ? $groups['issues'] : []) === 2) {
                $nums = array_map(static fn ($n) => $n - 1, $nums);
            }
            Engine::contents($d, $nums);
            Engine::figureNumbers($d);
            $opts = $job['state']['opt'] ?? $job['fill']['opt'] ?? [];
            Engine::specks($d, $tpl, array_filter($r['data']['spans'] ?? [], 'is_array'), is_array($opts) ? array_filter($opts, 'is_string') : [], array_map('strval', $groups['marked'] ?? []), array_map('strval', $groups['picked'] ?? []), true);
            Engine::dates($d, (string)($groups['today'][0] ?? ''));
            Engine::breaks($d);
            $d->sweep();
            return $d->bytes();
        });
    }

    // ---- the last look at the finished report ----

    /**
     * The finished report, read line by line, with what can be found without judgement.
     * @param array|null $given what an open window sends along; without one the last download's is used
     * @return array{text:string,facts:array,checks:array,notes:string[],bytes:string}
     */
    public function review(array $job, array $off, array $values = [], ?array $groups = null, ?array $pages = null, array $lines = []): array {
        $r = $this->row($job['id'], $job['slot_id']);
        if (!$r) {
            throw new \InvalidArgumentException('This job has no Word file yet. Open it once in Strata.');
        }
        $f = [];
        foreach ($job['fill']['f'] ?? [] as $k => $v) {
            if (is_array($v) && is_scalar($v['v'] ?? null)) {
                $f[(string)$k] = (string)$v['v'];
            }
        }
        $last = $r['data']['last'] ?? [];
        $groups ??= ['today' => [date('Y-m-d')]] + (is_array($last['groups'] ?? null) ? $last['groups'] : []);
        $bytes = $this->finished($job, $off, $values ?: array_filter($f, static fn ($v) => trim($v) !== '' && !preg_match('/^X\w+X$/', $v)), $groups, $pages ?? $last['pages'] ?? [], $lines);
        $d = Docx::load($bytes);
        $lines = Review::lines($d);
        $firm = $this->jobs->jobTemplate($job['id'], $job['slot_id'])['firm'] ?? [];
        $checks = Review::check($d, $lines, ['address' => (string)$job['address'], 'no' => (string)($f['project_no'] ?? ''), 'prefix' => is_array($firm) ? (string)($firm['prefix'] ?? '') : '', 'f' => $f, 'today' => date('d/m/Y', strtotime((string)($groups['today'][0] ?? 'now')) ?: time())]);
        $notes = [];
        if ((int)($job['state']['ai'] ?? 0) > $r['claimed']) {
            $notes[] = 'Changes sent to this job are not in the Word file yet: they go in when somebody opens the job in Strata. This is the report without them.';
        }
        return ['text' => Review::text($lines), 'facts' => Review::facts($lines), 'checks' => $checks, 'notes' => $notes, 'bytes' => $bytes];
    }

    /**
     * Pages of the finished report as one picture, eight at most, drawn by the editor. Word itself can break a line elsewhere.
     * @return array{jpg:string,from:int,to:int,all:int,ends:array<int,int>} ends: how far down each page is filled, in per cent
     */
    public function sheet(string $jobId, string $bytes, int $from, int $to): array {
        $zip = $this->drawn($jobId, $bytes);
        $z = new \ZipArchive();
        if ($z->open($zip) !== true) {
            throw new \RuntimeException('The pages could not be drawn.');
        }
        $names = [];
        for ($i = 0; $i < $z->numFiles; $i++) {
            $n = (string)$z->getNameIndex($i);
            if (preg_match('/(\d+)\.(png|jpe?g)$/i', $n, $m)) {
                $names[(int)$m[1]] = $n;
            }
        }
        ksort($names);
        $names = array_values($names);
        $all = count($names);
        if ($all < 1) {
            $z->close();
            throw new \RuntimeException('The pages could not be drawn.');
        }
        $from = max(1, min($from, $all));
        $to = min($all, $from + 7, max($from, $to));
        $n = $to - $from + 1;
        [$cols, $w] = $n === 1 ? [1, 1000] : ($n === 2 ? [2, 900] : [min(4, $n), 470]);
        $h = (int)round($w * 1.4142);
        $out = imagecreatetruecolor($cols * ($w + 10) + 10, (int)ceil($n / $cols) * ($h + 32) + 10);
        imagefill($out, 0, 0, imagecolorallocate($out, 120, 124, 128));
        $white = imagecolorallocate($out, 255, 255, 255);
        $ends = [];
        for ($i = 0; $i < $n; $i++) {
            $im = @imagecreatefromstring((string)$z->getFromName($names[$from - 1 + $i]));
            if (!$im) {
                continue;
            }
            $x = 10 + ($i % $cols) * ($w + 10);
            $y = 26 + intdiv($i, $cols) * ($h + 32);
            imagefilledrectangle($out, $x, $y, $x + $w - 1, $y + $h - 1, $white);
            imagecopyresampled($out, $im, $x, $y, 0, 0, $w, $h, imagesx($im), imagesy($im));
            imagestring($out, 5, $x, $y - 18, 'Page ' . ($from + $i) . ' of ' . $all, $white);
            $ends[$from + $i] = self::filled($im);
            imagedestroy($im);
        }
        $z->close();
        ob_start();
        imagejpeg($out, null, 74);
        imagedestroy($out);
        return ['jpg' => (string)ob_get_clean(), 'from' => $from, 'to' => $to, 'all' => $all, 'ends' => $ends];
    }

    /** How far down the text of a page reaches, between header and footer. */
    private static function filled(\GdImage $im): int {
        $s = imagecreatetruecolor(60, 85);
        imagefill($s, 0, 0, imagecolorallocate($s, 255, 255, 255));
        imagecopyresampled($s, $im, 0, 0, 0, 0, 60, 85, imagesx($im), imagesy($im));
        $end = 0;
        for ($y = 12; $y < 77; $y++) {
            for ($x = 4; $x < 56; $x++) {
                $c = imagecolorat($s, $x, $y);
                if ((($c >> 16) & 255) + (($c >> 8) & 255) + ($c & 255) < 690) {
                    $end = $y;
                    break;
                }
            }
        }
        imagedestroy($s);
        return $end ? (int)round(($end - 11) / 65 * 100) : 0;
    }

    /** The pages as pictures in a zip, kept for an hour next to the server's other passing files. */
    private function drawn(string $jobId, string $bytes): string {
        $dir = sys_get_temp_dir() . '/strata-pages';
        @mkdir($dir, 0700);
        foreach (glob($dir . '/*.zip') ?: [] as $x) {
            if (filemtime($x) < time() - 3600) {
                @unlink($x);
            }
        }
        // the file holds the time it was made: what counts is what stands in it
        $body = Docx::load($bytes)->raw['word/document.xml'] ?? $bytes;
        $file = $dir . '/' . sha1($jobId . $body) . '.zip';
        if (is_file($file) && filesize($file) > 100) {
            return $file;
        }
        if ($this->editorUrl() === '') {
            throw new \RuntimeException('Pages can only be shown when Word View is set up.');
        }
        $key = 'check' . bin2hex(random_bytes(8));
        $this->storage->putWord($jobId, $key, Engine::toDraw($bytes, fn (string $b, float $t) => $this->logo($b, $t)));
        try {
            $body = ['async' => false, 'filetype' => 'docx', 'outputtype' => 'png', 'key' => $key, 'title' => 'report.docx', 'url' => $this->link('viewFile', $jobId, $key), 'thumbnail' => ['first' => false, 'aspect' => 1, 'width' => 1000, 'height' => 1414]];
            for ($i = 0; $i < 40; $i++) {
                $a = $this->post('/ConvertService.ashx', $body);
                if (isset($a['error']) || !empty($a['endConvert'])) {
                    break;
                }
                usleep(1500000);
            }
            if (empty($a['endConvert']) || empty($a['fileUrl'])) {
                throw new \RuntimeException('The pages could not be drawn' . (isset($a['error']) ? ' (' . $a['error'] . ')' : '') . '. Look at the report in Word instead.');
            }
            file_put_contents($file, $this->fetch((string)$a['fileUrl']), LOCK_EX);
        } finally {
            $this->storage->deleteWord($jobId, $key);
        }
        return $file;
    }
}
