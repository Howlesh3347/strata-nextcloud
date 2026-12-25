<?php
declare(strict_types=1);

namespace OCA\Strata\Controller;

use OCA\Strata\AppInfo\Application;
use OCA\Strata\Service\AccessService;
use OCA\Strata\Service\DeckService;
use OCA\Strata\Service\JobService;
use OCA\Strata\Service\WordService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\Attribute\PublicPage;
use OCP\AppFramework\Http\DataDownloadResponse;
use OCP\AppFramework\Http\JSONResponse;
use OCP\AppFramework\Http\Response;
use OCP\IRequest;
use OCP\IUserSession;

/** The Word editor inside a job. The first two routes are for the editor server itself and carry their own signed pass. */
class WordController extends Controller {
    private const TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

    public function __construct(
        IRequest $request,
        private IUserSession $session,
        private AccessService $access,
        private JobService $jobs,
        private WordService $word,
        private DeckService $deck,
    ) {
        parent::__construct(Application::APP_ID, $request);
    }

    #[PublicPage]
    #[NoCSRFRequired]
    public function viewFile(string $jobId, string $key, string $t = ''): Response {
        $b = $this->word->passOk($jobId, $key, $t) ? $this->word->viewFile($jobId, $key) : null;
        return $b === null ? new JSONResponse(['error' => 'Not found'], Http::STATUS_NOT_FOUND) : new DataDownloadResponse($b, 'view.docx', self::TYPE);
    }

    #[PublicPage]
    #[NoCSRFRequired]
    public function callback(string $jobId, string $key, string $t = ''): JSONResponse {
        if (!$this->word->passOk($jobId, $key, $t)) {
            return new JSONResponse(['error' => 1], Http::STATUS_FORBIDDEN);
        }
        $body = json_decode((string)file_get_contents('php://input'), true);
        try {
            $ok = $this->word->callback($jobId, $key, is_array($body) ? $body : [], (string)($this->request->getHeader('AuthorizationJwt') ?: $this->request->getHeader('Authorization')));
        } catch (\Throwable $e) {
            return new JSONResponse(['error' => 1, 'message' => 'Not saved']);
        }
        return new JSONResponse(['error' => $ok ? 0 : 1], $ok ? Http::STATUS_OK : Http::STATUS_FORBIDDEN);
    }

    /** @param callable(array,string):Response|array $do */
    private function run(string $jobId, callable $do): Response {
        $u = $this->session->getUser();
        if ($u === null || !$this->access->canAccess($u->getUID())) {
            return new JSONResponse(['error' => 'Not allowed'], Http::STATUS_FORBIDDEN);
        }
        $job = $this->jobs->getJob($jobId);
        if (!$job) {
            return new JSONResponse(['error' => 'Job not found'], Http::STATUS_NOT_FOUND);
        }
        try {
            $r = $do($job, $u->getUID());
            return $r instanceof Response ? $r : new JSONResponse($r);
        } catch (\InvalidArgumentException $e) {
            return new JSONResponse(['error' => $e->getMessage()], Http::STATUS_BAD_REQUEST);
        } catch (\RuntimeException $e) {
            return new JSONResponse(['error' => $e->getMessage()], Http::STATUS_INTERNAL_SERVER_ERROR);
        }
    }

    #[NoAdminRequired]
    public function state(string $jobId): Response {
        return $this->run($jobId, fn ($j) => $this->word->state($jobId, $j['slot_id']));
    }

    #[NoAdminRequired]
    public function start(string $jobId): Response {
        return $this->run($jobId, function ($j) use ($jobId) {
            $f = $this->request->getUploadedFile('data');
            $raw = is_array($f) && ($f['error'] ?? 1) === 0 ? (string)file_get_contents($f['tmp_name']) : '';
            if (str_starts_with($raw, "\x1f\x8b")) {
                $raw = (string)gzdecode($raw, 60000000);
            }
            $d = json_decode($raw, true);
            if (!is_array($d) || empty($d['parts']['word/document.xml'])) {
                throw new \InvalidArgumentException('The Word file could not be prepared in this browser.');
            }
            return $this->word->start($jobId, $j['slot_id'], $d['parts'], $d['ranges'] ?? [], $d['wp'] ?? [], $d['spans'] ?? []);
        });
    }

    #[NoAdminRequired]
    public function open(string $jobId, array $spans = [], array $values = [], array $groups = [], array $off = [], bool $fresh = false, string $using = ''): Response {
        return $this->run($jobId, fn ($j, $uid) => $this->word->open($j, $spans, array_filter($values, 'is_string'), array_filter($groups, 'is_array'), array_map('strval', $off), $fresh, $uid, $this->access->displayName($uid), $this->title($j), $using));
    }

    #[NoAdminRequired]
    public function save(string $jobId, string $using = ''): Response {
        return $this->run($jobId, function ($j) use ($jobId, $using) {
            $ok = $this->word->settle($jobId, $j['slot_id'], $using);
            return ['ok' => $ok] + $this->word->state($jobId, $j['slot_id']);
        });
    }

    #[NoAdminRequired]
    public function gone(string $jobId, string $key, array $ids = []): Response {
        return $this->run($jobId, function ($j) use ($jobId, $key, $ids) {
            $this->word->gone($jobId, $j['slot_id'], $key, $ids);
            return ['ok' => true];
        });
    }

    #[NoAdminRequired]
    public function claim(string $jobId, int $version = 0): Response {
        return $this->run($jobId, fn ($j) => ['ok' => $this->word->claim($jobId, $j['slot_id'], $version)]);
    }

    #[NoAdminRequired]
    public function reset(string $jobId): Response {
        return $this->run($jobId, function ($j) use ($jobId) {
            $this->word->reset($jobId, $j['slot_id']);
            return ['ok' => true];
        });
    }

    private function title(array $job): string {
        $no = trim((string)($job['fill']['f']['project_no']['v'] ?? ''));
        $prefix = trim((string)($this->jobs->getTemplate($job['slot_id'])['firm']['prefix'] ?? ''));
        $bits = array_filter([$no !== '' && $no !== 'XInsertPRJX' ? $prefix . $no : '', trim($job['address']) ?: $job['id'], 'Engineering Report']);
        $bits[array_key_last($bits)] = $this->jobs->getTemplate($job['slot_id'])['label'] ?? 'Report';
        return trim((string)preg_replace('~[\\\\/:*?"<>|\x00-\x1f]+~', ' ', implode(' - ', $bits)));
    }

    /** Sections to leave out of the finished file: those switched off, except where "Delete in Word" was unticked. */
    public static function out(array $job): array {
        $s = $job['state'] ?? [];
        return array_values(array_diff(array_map('strval', $s['off'] ?? []), array_map('strval', $s['keep'] ?? [])));
    }

    #[NoAdminRequired]
    public function finished(string $jobId, array $values = [], array $groups = [], array $pages = [], string $using = '', array $lines = []): Response {
        return $this->run($jobId, function ($j) use ($jobId, $values, $groups, $pages, $using, $lines) {
            if (!$this->word->settle($jobId, $j['slot_id'], $using)) {
                throw new \RuntimeException('The editor has not finished saving. Try again in a few seconds.');
            }
            return new DataDownloadResponse($this->word->finished($j, self::out($j), array_filter($values, 'is_string'), array_filter($groups, 'is_array'), $pages, $lines), $this->title($j) . '.docx', self::TYPE);
        });
    }

    /** The last look: the finished report checked for what stands out, without an opinion. */
    #[NoAdminRequired]
    public function review(string $jobId, array $values = [], array $groups = [], array $pages = [], string $using = '', array $lines = []): Response {
        return $this->run($jobId, function ($j) use ($jobId, $values, $groups, $pages, $using, $lines) {
            if (!$this->word->settle($jobId, $j['slot_id'], $using)) {
                throw new \RuntimeException('The editor has not finished saving. Try again in a few seconds.');
            }
            $r = $this->word->review($j, self::out($j), array_filter($values, 'is_string'), array_filter($groups, 'is_array'), $pages, $lines);
            return ['facts' => $r['facts'], 'checks' => $r['checks'], 'notes' => $r['notes']];
        });
    }

    #[NoAdminRequired]
    public function toCard(string $jobId, array $values = [], array $groups = [], array $pages = [], string $using = '', array $lines = []): Response {
        return $this->run($jobId, function ($j) use ($jobId, $values, $groups, $pages, $using, $lines) {
            if (empty($j['card_id'])) {
                throw new \InvalidArgumentException('This job is not linked to a Deck card.');
            }
            if (!$this->word->settle($jobId, $j['slot_id'], $using)) {
                throw new \RuntimeException('The editor has not finished saving. Try again in a few seconds.');
            }
            $f = $this->deck->add((int)$j['card_id'], $this->title($j) . '.docx', $this->word->finished($j, self::out($j), array_filter($values, 'is_string'), array_filter($groups, 'is_array'), $pages, $lines));
            if (!$f) {
                throw new \InvalidArgumentException('This board has no folder yet. Pick one with the folder icon on the board.');
            }
            return ['ok' => true, 'name' => $f['filename'], 'loose' => !empty($f['loose'])];
        });
    }

    public function getSettings(): JSONResponse {
        return new JSONResponse($this->word->settings() + ['check' => $this->word->editorUrl() !== '' ? $this->word->check() : '']);
    }

    public function saveSettings(): JSONResponse {
        try {
            $this->word->saveSettings($this->request->getParams());
        } catch (\InvalidArgumentException $e) {
            return new JSONResponse(['error' => $e->getMessage()], Http::STATUS_BAD_REQUEST);
        }
        return $this->getSettings();
    }
}
