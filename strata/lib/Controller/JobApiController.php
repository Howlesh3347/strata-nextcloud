<?php
declare(strict_types=1);

namespace OCA\Strata\Controller;

use OCA\Strata\AppInfo\Application;
use OCA\Strata\Service\AccessService;
use OCA\Strata\Service\JobService;
use OCA\Strata\Service\StorageService;
use OCA\Strata\Service\TokenService;
use OCA\Strata\Service\Together;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\Attribute\PublicPage;
use OCP\AppFramework\Http\DataDownloadResponse;
use OCP\AppFramework\Http\JSONResponse;
use OCP\AppFramework\Http\Response;
use OCP\IConfig;
use OCP\IRequest;
use OCP\IURLGenerator;
use OCP\IUserSession;

class JobApiController extends Controller {
    private IUserSession $userSession;
    private AccessService $access;
    private TokenService $tokens;
    private JobService $jobs;
    private StorageService $storage;
    private IURLGenerator $urlGen;
    private IConfig $config;

    public function __construct(
        IRequest $request,
        IUserSession $userSession,
        AccessService $access,
        TokenService $tokens,
        JobService $jobs,
        StorageService $storage,
        IURLGenerator $urlGen,
        IConfig $config,
        private Together $together,
    ) {
        parent::__construct(Application::APP_ID, $request);
        $this->userSession = $userSession;
        $this->access = $access;
        $this->tokens = $tokens;
        $this->jobs = $jobs;
        $this->storage = $storage;
        $this->urlGen = $urlGen;
        $this->config = $config;
    }

    /**
     * Resolve caller from either Bearer token (AI client) or Nextcloud browser session (with CSRF check on writes).
     */
    private function auth(bool $requireSessionOnly = false): ?array {
        $authHeader = (string)$this->request->getHeader('Authorization');
        if (!$requireSessionOnly && preg_match('/^Bearer\s+(.+)$/i', $authHeader, $m)) {
            $uid = $this->tokens->verifyBearer($m[1]);
            if ($uid === null || !$this->access->canAccess($uid)) {
                return null;
            }
            return ['uid' => $uid, 'via' => 'token', 'is_admin' => false];
        }

        $user = $this->userSession->getUser();
        if ($user === null) {
            return null;
        }
        $uid = $user->getUID();
        if (!$this->access->canAccess($uid)) {
            return null;
        }
        $method = strtoupper($this->request->getMethod());
        if (in_array($method, ['POST', 'PUT', 'PATCH', 'DELETE'], true) && !$this->request->passesCSRFCheck()) {
            return null;
        }
        return ['uid' => $uid, 'via' => 'session', 'is_admin' => $this->access->isAdmin($uid)];
    }

    private function unauthorized(): JSONResponse {
        // the page has to tell "signed out" and "the page was open for too long" from "not allowed": in the first two nothing is lost
        $why = Http::STATUS_FORBIDDEN;
        if ((string)$this->request->getHeader('Authorization') === '') {
            $user = $this->userSession->getUser();
            // (not 401: Nextcloud's own pages answer that by loading the page again, with the words still on it)
            $why = $user === null || ($this->access->canAccess($user->getUID()) && !$this->request->passesCSRFCheck()) ? Http::STATUS_PRECONDITION_FAILED : $why;
        }
        return new JSONResponse(['error' => 'Unauthorized or access denied'], $why);
    }

    private function jsonBody(): array {
        $raw = file_get_contents('php://input');
        if ($raw === false || trim($raw) === '') {
            return [];
        }
        $decoded = json_decode($raw, true);
        return is_array($decoded) ? $decoded : [];
    }

    #[PublicPage]
    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function listJobs(): JSONResponse {
        $ctx = $this->auth();
        if ($ctx === null) return $this->unauthorized();
        $open = $this->together->open($ctx['uid']);
        if ($this->request->getParam('only') === 'open') {
            return new JSONResponse(['open' => (object)$open]);
        }
        return new JSONResponse(['jobs' => $this->jobs->listJobs(), 'open' => (object)$open]);
    }

    #[PublicPage]
    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function createJob(): JSONResponse {
        $ctx = $this->auth();
        if ($ctx === null) return $this->unauthorized();
        $b = $this->jsonBody();
        $slotId = (string)($b['slot_id'] ?? '');
        $prefsRaw = $this->config->getUserValue($ctx['uid'], Application::APP_ID, 'start_off_prefs', '{}');
        $prefs = json_decode($prefsRaw, true);
        $initialOff = (is_array($prefs) && $slotId !== '' && isset($prefs[$slotId]) && is_array($prefs[$slotId])) ? $prefs[$slotId] : null;
        $job = $this->jobs->createJob(
            $ctx['uid'],
            (string)($b['address'] ?? ''),
            $slotId,
            $initialOff
        );
        return new JSONResponse($job, Http::STATUS_CREATED);
    }

    #[PublicPage]
    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function getJob(string $jobId): JSONResponse {
        if ($this->auth() === null) return $this->unauthorized();
        $job = $this->jobs->getJob($jobId);
        if (!$job) {
            return new JSONResponse(['error' => 'Job not found'], Http::STATUS_NOT_FOUND);
        }
        return new JSONResponse($job);
    }

    #[PublicPage]
    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function patchJob(string $jobId): JSONResponse {
        $ctx = $this->auth();
        if ($ctx === null) return $this->unauthorized();
        $b = $this->jsonBody();
        try {
            $updated = $this->jobs->patchJob($jobId, $b, $ctx['uid']);
        } catch (\RuntimeException $e) {
            return new JSONResponse(['error' => $e->getMessage()], Http::STATUS_CONFLICT);
        }
        if (!$updated) {
            return new JSONResponse(['error' => 'Job not found'], Http::STATUS_NOT_FOUND);
        }
        return new JSONResponse($updated + ($this->jobs->notes ? ['notes' => $this->jobs->notes] : []));
    }

    #[PublicPage]
    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function deleteJob(string $jobId): JSONResponse {
        if ($this->auth() === null) return $this->unauthorized();
        $ok = $this->jobs->deleteJob($jobId);
        return new JSONResponse(['deleted' => $ok]);
    }

    #[PublicPage]
    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function getVersion(string $jobId): JSONResponse {
        if ($this->auth() === null) return $this->unauthorized();
        $ctx = $this->auth();
        $v = $this->jobs->getVersion($jobId);
        if (!$v) {
            return new JSONResponse(['error' => 'Job not found'], Http::STATUS_NOT_FOUND);
        }
        $q = fn (string $n): string => (string)$this->request->getParam($n, '');
        if ($q('win') !== '') {
            $v += $this->together->seen($jobId, $ctx['uid'], mb_substr($q('win'), 0, 40), $q('at'), min(2, (int)$q('front')), $q('do'));
        }
        if ($q('docs') === '1') {
            $v['docs'] = sha1((string)json_encode(array_map(static fn ($d) => [$d['id'], $d['filename'], $d['size_bytes']], $this->jobs->listDocs($jobId))));
        }
        return new JSONResponse($v);
    }

    #[PublicPage]
    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function uploadDoc(string $jobId): JSONResponse {
        $ctx = $this->auth();
        if ($ctx === null) return $this->unauthorized();
        if (!$this->jobs->getVersion($jobId)) {
            return new JSONResponse(['error' => 'Job not found'], Http::STATUS_NOT_FOUND);
        }
        $file = $this->request->getUploadedFile('file');
        if (!is_array($file) || empty($file['tmp_name']) || !is_uploaded_file($file['tmp_name'])) {
            return new JSONResponse(['error' => 'No file uploaded'], Http::STATUS_BAD_REQUEST);
        }
        $bytes = file_get_contents($file['tmp_name']);
        if ($bytes === false) {
            return new JSONResponse(['error' => 'Could not read uploaded file'], Http::STATUS_BAD_REQUEST);
        }
        $kind = $this->request->getParam('kind');
        $doc = $this->jobs->addDoc(
            $jobId,
            $ctx['uid'],
            (string)($file['name'] ?? 'upload.bin'),
            (string)($file['type'] ?? 'application/octet-stream'),
            $bytes,
            is_string($kind) ? $kind : null
        );
        return new JSONResponse($doc, Http::STATUS_CREATED);
    }

    #[PublicPage]
    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function downloadDoc(string $jobId, string $docId): Response {
        if ($this->auth() === null) return $this->unauthorized();
        $doc = $this->jobs->getDocWithBytes($jobId, $docId);
        if (!$doc) {
            return new JSONResponse(['error' => 'Document not found'], Http::STATUS_NOT_FOUND);
        }
        $resp = new DataDownloadResponse($doc['bytes'], $doc['filename'], $doc['mime']);
        if ($this->request->getParam('inline') === '1') {
            $safe = str_replace(['"', "\r", "\n"], '', $doc['filename']);
            $resp->addHeader('Content-Disposition', 'inline; filename="' . $safe . '"');
        }
        return $resp;
    }

    #[PublicPage]
    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function deleteDoc(string $jobId, string $docId): JSONResponse {
        if ($this->auth() === null) return $this->unauthorized();
        $ok = $this->jobs->deleteDoc($jobId, $docId);
        return new JSONResponse(['deleted' => $ok]);
    }

    #[PublicPage]
    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function purgeJobDocs(string $jobId): JSONResponse {
        if ($this->auth() === null) return $this->unauthorized();
        $b = $this->jsonBody();
        $ids = isset($b['doc_ids']) && is_array($b['doc_ids']) ? $b['doc_ids'] : null;
        return new JSONResponse($this->jobs->purgeJobDocs($jobId, $ids));
    }

    #[PublicPage]
    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function uploadSource(string $jobId): JSONResponse {
        if ($this->auth() === null) return $this->unauthorized();
        if (!$this->jobs->getVersion($jobId)) {
            return new JSONResponse(['error' => 'Job not found'], Http::STATUS_NOT_FOUND);
        }
        $file = $this->request->getUploadedFile('file');
        if (!is_array($file) || empty($file['tmp_name']) || !is_uploaded_file($file['tmp_name'])) {
            return new JSONResponse(['error' => 'No image uploaded'], Http::STATUS_BAD_REQUEST);
        }
        $bytes = file_get_contents($file['tmp_name']);
        if ($bytes === false) {
            return new JSONResponse(['error' => 'Could not read image'], Http::STATUS_BAD_REQUEST);
        }
        $safe = $this->storage->putJobSource($jobId, (string)($file['name'] ?? 'source.jpg'), $bytes);
        $url = $this->urlGen->linkToRoute('strata.job_api.getSource', ['jobId' => $jobId, 'name' => $safe]);
        return new JSONResponse(['name' => $safe, 'url' => $url], Http::STATUS_CREATED);
    }

    #[PublicPage]
    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function getSource(string $jobId, string $name): Response {
        if ($this->auth() === null) return $this->unauthorized();
        $bytes = $this->storage->getJobSource($jobId, $name);
        if ($bytes === null) {
            return new JSONResponse(['error' => 'Source image not found'], Http::STATUS_NOT_FOUND);
        }
        $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
        $mime = match ($ext) {
            'png' => 'image/png',
            'webp' => 'image/webp',
            'gif' => 'image/gif',
            default => 'image/jpeg',
        };
        return new DataDownloadResponse($bytes, $name, $mime);
    }

    #[PublicPage]
    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function listTemplates(): JSONResponse {
        if ($this->auth() === null) return $this->unauthorized();
        $include = $this->request->getParam('full') === '1';
        return new JSONResponse(['templates' => $this->jobs->listTemplates($include)]);
    }

    #[PublicPage]
    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function jobTemplate(string $jobId): Response {
        if ($this->auth() === null) return $this->unauthorized();
        $job = $this->jobs->getJob($jobId);
        $tpl = $job ? $this->jobs->jobTemplate($jobId, $job['slot_id']) : null;
        return $tpl ? new JSONResponse($tpl) : new JSONResponse(['error' => 'Template not found'], Http::STATUS_NOT_FOUND);
    }

    #[PublicPage]
    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function downloadTemplateSource(string $slotId, string $job = ''): Response {
        if ($this->auth() === null) return $this->unauthorized();
        $tpl = $job !== '' ? $this->jobs->jobTemplate($job, $slotId) : $this->jobs->getTemplate($slotId);
        $bytes = $job !== '' ? $this->jobs->jobTemplateSource($job, $slotId) : $this->storage->getTemplateSource($slotId);
        if (!$tpl || $bytes === null) {
            return new JSONResponse(['error' => 'Source Template (.docx) not found for this slot'], Http::STATUS_NOT_FOUND);
        }
        $name = $tpl['source_filename'] ?: ($slotId . '.docx');
        return new DataDownloadResponse(
            $bytes,
            $name,
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        );
    }

    // ---- Personal API tokens (session-only) ----

    #[NoAdminRequired]
    public function listTokens(): JSONResponse {
        $ctx = $this->auth(true);
        if ($ctx === null) return $this->unauthorized();
        return new JSONResponse(['tokens' => $this->tokens->listForUser($ctx['uid'])]);
    }

    #[NoAdminRequired]
    public function createToken(): JSONResponse {
        $ctx = $this->auth(true);
        if ($ctx === null) return $this->unauthorized();
        $b = $this->jsonBody();
        $tok = $this->tokens->create($ctx['uid'], (string)($b['label'] ?? 'Antigravity Token'));
        return new JSONResponse($tok, Http::STATUS_CREATED);
    }

    #[NoAdminRequired]
    public function deleteToken(string $tokenId): JSONResponse {
        $ctx = $this->auth(true);
        if ($ctx === null) return $this->unauthorized();
        return new JSONResponse(['deleted' => $this->tokens->deleteForUser($ctx['uid'], $tokenId)]);
    }

    // ---- Per-user preferences (Start collapsed in new jobs per template) ----

    #[NoAdminRequired]
    public function getPrefs(): JSONResponse {
        $ctx = $this->auth(true);
        if ($ctx === null) return $this->unauthorized();
        $raw = $this->config->getUserValue($ctx['uid'], Application::APP_ID, 'start_off_prefs', '{}');
        $map = json_decode($raw, true);
        return new JSONResponse(['start_off' => is_array($map) ? $map : new \stdClass()]);
    }

    #[NoAdminRequired]
    public function savePrefs(): JSONResponse {
        $ctx = $this->auth(true);
        if ($ctx === null) return $this->unauthorized();
        $b = $this->jsonBody();
        $slotId = trim((string)($b['slot_id'] ?? ''));
        $list = isset($b['start_off']) && is_array($b['start_off']) ? array_values(array_unique(array_map('strval', $b['start_off']))) : [];
        if ($slotId === '') {
            return new JSONResponse(['error' => 'slot_id is required'], Http::STATUS_BAD_REQUEST);
        }
        $raw = $this->config->getUserValue($ctx['uid'], Application::APP_ID, 'start_off_prefs', '{}');
        $map = json_decode($raw, true);
        if (!is_array($map)) {
            $map = [];
        }
        $map[$slotId] = $list;
        $this->config->setUserValue($ctx['uid'], Application::APP_ID, 'start_off_prefs', json_encode($map));
        return new JSONResponse(['start_off' => $map]);
    }
}
