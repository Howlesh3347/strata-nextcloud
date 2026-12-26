<?php
declare(strict_types=1);

namespace OCA\Strata\Controller;

use OCA\Strata\AppInfo\Application;
use OCA\Strata\Service\AccessService;
use OCA\Strata\Service\JobService;
use OCA\Strata\Service\StorageService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\DataDownloadResponse;
use OCP\AppFramework\Http\JSONResponse;
use OCP\AppFramework\Http\Response;
use OCP\IRequest;
use OCP\IUserSession;

/**
 * Strictly Nextcloud Admin + browser session only (no Bearer token access).
 */
class AdminApiController extends Controller {
    private IUserSession $userSession;
    private AccessService $access;
    private JobService $jobs;
    private StorageService $storage;

    public function __construct(
        IRequest $request,
        IUserSession $userSession,
        AccessService $access,
        JobService $jobs,
        StorageService $storage
    ) {
        parent::__construct(Application::APP_ID, $request);
        $this->userSession = $userSession;
        $this->access = $access;
        $this->jobs = $jobs;
        $this->storage = $storage;
    }

    private function isAdminSession(): bool {
        $user = $this->userSession->getUser();
        return $user !== null && $this->access->isAdmin($user->getUID());
    }

    private function denied(): JSONResponse {
        return new JSONResponse(['error' => 'Admin access required'], Http::STATUS_FORBIDDEN);
    }

    private function jsonBody(): array {
        $raw = file_get_contents('php://input');
        if ($raw === false || trim($raw) === '') {
            return [];
        }
        $decoded = json_decode($raw, true);
        return is_array($decoded) ? $decoded : [];
    }

    public function upsertProcessedTemplate(): JSONResponse {
        if (!$this->isAdminSession()) return $this->denied();
        try {
            $file = $this->request->getUploadedFile('file');
            if (is_array($file) && !empty($file['tmp_name']) && is_uploaded_file($file['tmp_name'])) {
                $raw = file_get_contents($file['tmp_name']);
                $tpl = json_decode($raw ?: '', true);
            } else {
                $tpl = $this->jsonBody();
            }
            if (!is_array($tpl)) {
                return new JSONResponse(['error' => 'Invalid JSON payload'], Http::STATUS_BAD_REQUEST);
            }
            $saved = $this->jobs->upsertProcessedTemplate($tpl);
            return new JSONResponse($saved);
        } catch (\InvalidArgumentException $e) {
            return new JSONResponse(['error' => $e->getMessage()], Http::STATUS_BAD_REQUEST);
        }
    }

    public function deleteTemplate(string $slotId): JSONResponse {
        if (!$this->isAdminSession()) return $this->denied();
        $this->jobs->deleteTemplate($slotId);
        return new JSONResponse(['deleted' => true]);
    }

    public function uploadSourceTemplate(string $slotId): JSONResponse {
        if (!$this->isAdminSession()) return $this->denied();
        $file = $this->request->getUploadedFile('file');
        if (!is_array($file) || empty($file['tmp_name']) || !is_uploaded_file($file['tmp_name'])) {
            return new JSONResponse(['error' => 'No .docx file uploaded'], Http::STATUS_BAD_REQUEST);
        }
        $bytes = file_get_contents($file['tmp_name']);
        if ($bytes === false) {
            return new JSONResponse(['error' => 'Could not read file'], Http::STATUS_BAD_REQUEST);
        }
        try {
            $saved = $this->jobs->setTemplateSource($slotId, (string)($file['name'] ?? ($slotId . '.docx')), $bytes);
            return new JSONResponse($saved);
        } catch (\InvalidArgumentException $e) {
            return new JSONResponse(['error' => $e->getMessage()], Http::STATUS_BAD_REQUEST);
        }
    }

    public function deleteSourceTemplate(string $slotId): JSONResponse {
        if (!$this->isAdminSession()) return $this->denied();
        $this->jobs->deleteTemplateSource($slotId);
        return new JSONResponse(['deleted' => true]);
    }

    public function getAccess(): JSONResponse {
        if (!$this->isAdminSession()) return $this->denied();
        return new JSONResponse([
            'config' => $this->access->getAccessConfig(),
            'directory' => $this->access->listAllUsersAndGroups(),
        ]);
    }

    public function saveAccess(): JSONResponse {
        if (!$this->isAdminSession()) return $this->denied();
        $b = $this->jsonBody();
        if (is_array($b['client_names'] ?? null)) {
            return new JSONResponse(['client_names' => $this->access->saveClientNames($b['client_names'])]);
        }
        if (isset($b['one_person'])) {
            return new JSONResponse(['one_person' => $this->access->saveOnePerson((bool)$b['one_person'])]);
        }
        $cfg = $this->access->saveAccessConfig(
            !empty($b['allow_all']),
            is_array($b['allowed_users'] ?? null) ? $b['allowed_users'] : [],
            is_array($b['allowed_groups'] ?? null) ? $b['allowed_groups'] : []
        );
        return new JSONResponse(['config' => $cfg]);
    }

    public function listStorage(): JSONResponse {
        if (!$this->isAdminSession()) return $this->denied();
        $jobs = $this->jobs->listJobs();
        $totalBytes = 0;
        $totalDocs = 0;
        foreach ($jobs as $j) {
            $totalBytes += $j['upload_bytes'];
            $totalDocs += $j['doc_count'];
        }
        return new JSONResponse([
            'total_bytes' => $totalBytes,
            'total_docs' => $totalDocs,
            'jobs' => $jobs,
        ]);
    }

    public function runGlobalPurge(): JSONResponse {
        if (!$this->isAdminSession()) return $this->denied();
        $b = $this->jsonBody();
        $jobIds = isset($b['job_ids']) && is_array($b['job_ids']) ? $b['job_ids'] : null;
        $days = isset($b['older_than_days']) && is_numeric($b['older_than_days']) ? (int)$b['older_than_days'] : null;
        return new JSONResponse($this->jobs->purgeGlobal($jobIds, $days));
    }

    public function listDownloads(): JSONResponse {
        if (!$this->isAdminSession()) return $this->denied();
        return new JSONResponse(['files' => $this->storage->listDownloads()]);
    }

    public function uploadDownload(): JSONResponse {
        if (!$this->isAdminSession()) return $this->denied();
        $file = $this->request->getUploadedFile('file');
        if (!is_array($file) || empty($file['tmp_name']) || !is_uploaded_file($file['tmp_name'])) {
            return new JSONResponse(['error' => 'No file uploaded'], Http::STATUS_BAD_REQUEST);
        }
        $bytes = file_get_contents($file['tmp_name']);
        if ($bytes === false) {
            return new JSONResponse(['error' => 'Could not read file'], Http::STATUS_BAD_REQUEST);
        }
        $name = $this->storage->putDownload((string)($file['name'] ?? 'asset.zip'), $bytes);
        return new JSONResponse(['name' => $name, 'size' => strlen($bytes)], Http::STATUS_CREATED);
    }

    #[NoCSRFRequired]
    public function getDownload(string $name): Response {
        if (!$this->isAdminSession()) return $this->denied();
        $bytes = $this->storage->getDownload($name);
        if ($bytes === null) {
            return new JSONResponse(['error' => 'File not found'], Http::STATUS_NOT_FOUND);
        }
        $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
        $mime = match ($ext) {
            'zip' => 'application/zip',
            'html' => 'text/html; charset=utf-8',
            'md' => 'text/markdown; charset=utf-8',
            'json' => 'application/json',
            default => 'application/octet-stream',
        };
        return new DataDownloadResponse($bytes, $name, $mime);
    }

    public function deleteDownload(string $name): JSONResponse {
        if (!$this->isAdminSession()) return $this->denied();
        $this->storage->deleteDownload($name);
        return new JSONResponse(['deleted' => true]);
    }
}
