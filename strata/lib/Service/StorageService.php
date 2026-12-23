<?php
declare(strict_types=1);

namespace OCA\Strata\Service;

use OCP\Files\IAppData;
use OCP\Files\NotFoundException;
use OCP\Files\SimpleFS\ISimpleFile;
use OCP\Files\SimpleFS\ISimpleFolder;

class StorageService {
    private IAppData $appData;

    public function __construct(IAppData $appData) {
        $this->appData = $appData;
    }

    public function sanitizeName(string $name): string {
        $base = basename(str_replace('\\', '/', $name));
        $clean = preg_replace('/[^A-Za-z0-9._ -]+/', '_', $base) ?? 'file';
        $clean = trim($clean, ". \t\n\r\0\x0B");
        return $clean !== '' ? $clean : 'file';
    }

    private function ensureFolder(string $name): ISimpleFolder {
        try {
            return $this->appData->getFolder($name);
        } catch (NotFoundException $e) {
            return $this->appData->newFolder($name);
        }
    }

    private function ensureSubFolder(ISimpleFolder $parent, string $name): ISimpleFolder {
        try {
            return $parent->getFolder($name);
        } catch (NotFoundException $e) {
            return $parent->newFolder($name);
        }
    }

    public function putTemplateSource(string $slotId, string $bytes): void {
        $folder = $this->ensureFolder('templates');
        $fname = $this->sanitizeName($slotId) . '.docx';
        $this->writeBytes($folder, $fname, $bytes);
    }

    public function getTemplateSource(string $slotId): ?string {
        try {
            $folder = $this->appData->getFolder('templates');
            return $folder->getFile($this->sanitizeName($slotId) . '.docx')->getContent();
        } catch (NotFoundException $e) {
            return null;
        }
    }

    /** An earlier version of a template, kept for the jobs that started with it. $ext: docx or json */
    public function putTemplateVersion(string $ver, string $ext, string $bytes): void {
        $this->writeBytes($this->ensureFolder('template-versions'), $this->sanitizeName($ver) . '.' . $ext, $bytes);
    }

    public function getTemplateVersion(string $ver, string $ext): ?string {
        try {
            return $this->appData->getFolder('template-versions')->getFile($this->sanitizeName($ver) . '.' . $ext)->getContent();
        } catch (NotFoundException $e) {
            return null;
        }
    }

    public function deleteTemplateSource(string $slotId): void {
        try {
            $folder = $this->appData->getFolder('templates');
            $folder->getFile($this->sanitizeName($slotId) . '.docx')->delete();
        } catch (NotFoundException $e) {
        }
    }

    public function putJobDoc(string $jobId, string $storageName, string $bytes): void {
        $jobs = $this->ensureFolder('jobs');
        $jf = $this->ensureSubFolder($jobs, $this->sanitizeName($jobId));
        $df = $this->ensureSubFolder($jf, 'docs');
        $this->writeBytes($df, $this->sanitizeName($storageName), $bytes);
    }

    public function getJobDoc(string $jobId, string $storageName): ?string {
        try {
            $df = $this->appData->getFolder('jobs')
                ->getFolder($this->sanitizeName($jobId))
                ->getFolder('docs');
            return $df->getFile($this->sanitizeName($storageName))->getContent();
        } catch (NotFoundException $e) {
            return null;
        }
    }

    public function deleteJobDoc(string $jobId, string $storageName): void {
        try {
            $df = $this->appData->getFolder('jobs')
                ->getFolder($this->sanitizeName($jobId))
                ->getFolder('docs');
            $df->getFile($this->sanitizeName($storageName))->delete();
        } catch (NotFoundException $e) {
        }
    }

    public function putJobSource(string $jobId, string $name, string $bytes): string {
        $jobs = $this->ensureFolder('jobs');
        $jf = $this->ensureSubFolder($jobs, $this->sanitizeName($jobId));
        $sf = $this->ensureSubFolder($jf, 'sources');
        $safe = $this->sanitizeName($name);
        $this->writeBytes($sf, $safe, $bytes);
        return $safe;
    }

    public function getJobSource(string $jobId, string $name): ?string {
        try {
            $sf = $this->appData->getFolder('jobs')
                ->getFolder($this->sanitizeName($jobId))
                ->getFolder('sources');
            return $sf->getFile($this->sanitizeName($name))->getContent();
        } catch (NotFoundException $e) {
            return null;
        }
    }

    // ---- the report's Word file and the editor's copies of it ----

    public function putWord(string $jobId, string $name, string $bytes): void {
        $jf = $this->ensureSubFolder($this->ensureFolder('jobs'), $this->sanitizeName($jobId));
        $this->writeBytes($this->ensureSubFolder($jf, 'word'), $this->sanitizeName($name), $bytes);
    }

    public function getWord(string $jobId, string $name): ?string {
        try {
            return $this->appData->getFolder('jobs')->getFolder($this->sanitizeName($jobId))->getFolder('word')
                ->getFile($this->sanitizeName($name))->getContent();
        } catch (NotFoundException $e) {
            return null;
        }
    }

    public function deleteWord(string $jobId, string $name): void {
        try {
            $this->appData->getFolder('jobs')->getFolder($this->sanitizeName($jobId))->getFolder('word')
                ->getFile($this->sanitizeName($name))->delete();
        } catch (NotFoundException $e) {
        }
    }

    public function deleteJobFolder(string $jobId): void {
        try {
            $this->appData->getFolder('jobs')->getFolder($this->sanitizeName($jobId))->delete();
        } catch (NotFoundException $e) {
        }
    }

    public function listDownloads(): array {
        $out = [];
        try {
            $folder = $this->appData->getFolder('downloads');
            foreach ($folder->getDirectoryListing() as $node) {
                if ($node instanceof ISimpleFile) {
                    $name = $node->getName();
                    $out[] = [
                        'name' => $name,
                        'version' => $this->detectDownloadVersion($node),
                        'size' => $node->getSize(),
                        'mtime' => $node->getMTime(),
                    ];
                }
            }
        } catch (NotFoundException $e) {
        }
        usort($out, static fn ($a, $b) => strcmp($a['name'], $b['name']));
        return $out;
    }

    private function detectDownloadVersion(ISimpleFile $file): string {
        $name = $file->getName();
        if (preg_match('/\bv(\d+\.\d+(?:\.\d+)?)\b/i', $name, $m)) {
            return 'v' . $m[1];
        }
        $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
        try {
            if ($ext === 'zip' && class_exists(\ZipArchive::class) && $file->getSize() < 25 * 1024 * 1024) {
                $tmp = tempnam(sys_get_temp_dir(), 'stver_');
                if ($tmp !== false) {
                    file_put_contents($tmp, $file->getContent());
                    $zip = new \ZipArchive();
                    if ($zip->open($tmp) === true) {
                        foreach (['forensic-report/VERSION', 'VERSION'] as $entry) {
                            $txt = $zip->getFromName($entry);
                            if (is_string($txt) && preg_match('/^\s*v?(\d+\.\d+(?:\.\d+)?)\s*$/', trim($txt), $m)) {
                                $zip->close();
                                @unlink($tmp);
                                return 'v' . $m[1];
                            }
                        }
                        foreach (['forensic-report/SKILL.md', 'SKILL.md'] as $entry) {
                            $txt = $zip->getFromName($entry);
                            if (is_string($txt) && preg_match('/forensic-report\s+v(\d+\.\d+(?:\.\d+)?)/i', $txt, $m)) {
                                $zip->close();
                                @unlink($tmp);
                                return 'v' . $m[1];
                            }
                        }
                        $zip->close();
                    }
                    @unlink($tmp);
                }
            } elseif ($ext === 'html') {
                $html = $file->getContent();
                if (preg_match('/forensic-report\s+v(\d+\.\d+(?:\.\d+)?)/i', $html, $m)) {
                    return 'v' . $m[1];
                }
                if (preg_match('/\bStrata\s+v(\d+\.\d+(?:\.\d+)?)/i', substr($html, 0, 120000), $m)) {
                    return 'v' . $m[1];
                }
            }
        } catch (\Throwable $e) {
        }
        return '—';
    }

    public function putDownload(string $name, string $bytes): string {
        $folder = $this->ensureFolder('downloads');
        $safe = $this->sanitizeName($name);
        $this->writeBytes($folder, $safe, $bytes);
        return $safe;
    }

    public function getDownload(string $name): ?string {
        try {
            return $this->appData->getFolder('downloads')->getFile($this->sanitizeName($name))->getContent();
        } catch (NotFoundException $e) {
            return null;
        }
    }

    public function deleteDownload(string $name): void {
        try {
            $this->appData->getFolder('downloads')->getFile($this->sanitizeName($name))->delete();
        } catch (NotFoundException $e) {
        }
    }

    private function writeBytes(ISimpleFolder $folder, string $name, string $bytes): void {
        try {
            $file = $folder->getFile($name);
            $file->putContent($bytes);
        } catch (NotFoundException $e) {
            $folder->newFile($name, $bytes);
        }
    }
}
