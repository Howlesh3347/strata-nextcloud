<?php
declare(strict_types=1);

namespace OCA\Strata\Service;

use OCP\App\IAppManager;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\IDBConnection;
use OCP\Server;

/**
 * The link between Strata jobs and Deck cards. A linked job reads the card's files where they
 * are, so nothing is copied and files added to the card later show up in the job.
 * Needs the Deck and Deck Folders apps; without them Strata simply works as before.
 */
class DeckService {
    public function __construct(private IDBConnection $db, private IAppManager $apps) {
    }

    public function available(): bool {
        return $this->apps->isEnabledForAnyone('deck') && $this->apps->isEnabledForAnyone('deckfolders');
    }

    private function sync(): \OCA\DeckFolders\Service\Sync {
        return Server::get(\OCA\DeckFolders\Service\Sync::class);
    }

    private function canRead(int $boardId, string $uid): bool {
        $p = Server::get(\OCA\Deck\Service\PermissionService::class)->getPermissions($boardId, $uid);
        return (bool)($p[\OCA\Deck\Db\Acl::PERMISSION_READ] ?? false);
    }

    /** Boards this person can open, most recently used first. */
    public function boards(string $uid): array {
        $out = [];
        $rows = $this->db->executeQuery('SELECT `id`, `title`, `color` FROM `*PREFIX*deck_boards` WHERE `deleted_at` = 0 AND `archived` = ? ORDER BY `last_modified` DESC, `id` DESC', [false], [\OCP\DB\QueryBuilder\IQueryBuilder::PARAM_BOOL])->fetchAll();
        foreach ($rows as $r) {
            if ($this->canRead((int)$r['id'], $uid)) {
                $out[] = ['id' => (int)$r['id'], 'title' => (string)$r['title'], 'color' => (string)$r['color']];
            }
        }
        return $out;
    }

    /** A board's lists with their cards, in Deck's own order. */
    public function lists(int $boardId, string $uid, array $prefixes): ?array {
        if (!$this->canRead($boardId, $uid)) {
            return null;
        }
        $jobs = $this->jobsByCard();
        $files = $this->fileCounts();
        $lists = [];
        foreach ($this->db->executeQuery('SELECT `id`, `title` FROM `*PREFIX*deck_stacks` WHERE `board_id` = ? AND `deleted_at` = 0 ORDER BY `order`, `id`', [$boardId])->fetchAll() as $s) {
            $lists[(int)$s['id']] = ['title' => (string)$s['title'], 'cards' => []];
        }
        $cards = $this->db->executeQuery('SELECT c.`id`, c.`title`, c.`stack_id`, c.`archived` FROM `*PREFIX*deck_cards` c INNER JOIN `*PREFIX*deck_stacks` s ON s.`id` = c.`stack_id` WHERE s.`board_id` = ? AND c.`deleted_at` = 0 ORDER BY c.`order`, c.`id`', [$boardId])->fetchAll();
        foreach ($cards as $c) {
            $id = (int)$c['id'];
            if (isset($lists[(int)$c['stack_id']]) && !$c['archived']) {
                $lists[(int)$c['stack_id']]['cards'][] = ['id' => $id, 'title' => (string)$c['title'], 'files' => $files[$id] ?? 0, 'job_id' => $jobs[$id] ?? null] + self::parseTitle((string)$c['title'], $prefixes);
            }
        }
        return array_values($lists);
    }

    /** One card, with the details a new job starts from. */
    public function card(int $cardId, string $uid, array $prefixes): ?array {
        $c = $this->db->executeQuery('SELECT c.`id`, c.`title`, c.`description`, s.`board_id`, b.`title` AS `board` FROM `*PREFIX*deck_cards` c INNER JOIN `*PREFIX*deck_stacks` s ON s.`id` = c.`stack_id` INNER JOIN `*PREFIX*deck_boards` b ON b.`id` = s.`board_id` WHERE c.`id` = ? AND c.`deleted_at` = 0', [$cardId])->fetch();
        if (!$c || !$this->canRead((int)$c['board_id'], $uid)) {
            return null;
        }
        return ['id' => (int)$c['id'], 'title' => (string)$c['title'], 'board_id' => (int)$c['board_id'], 'board' => (string)$c['board'],
            'job_id' => $this->jobsByCard()[$cardId] ?? null,
            'files' => array_map(static fn (array $f) => ['name' => $f['filename'], 'size' => $f['size_bytes']], $this->files($cardId))] + self::parseTitle((string)$c['title'], $prefixes);
    }

    /**
     * "21-12 ABC123456 - 1 Sample St Testville QLD 4000" gives job number 123456 and the address.
     * The date in front is only for the team's own sorting and is left out.
     */
    public static function parseTitle(string $title, array $prefixes): array {
        $t = trim(preg_replace('/\s+/u', ' ', $title) ?? '');
        $known = implode('|', array_map(static fn ($p) => preg_quote((string)$p, '/'), array_filter($prefixes)));
        $job = '(?:' . ($known !== '' ? '(?:(?i:' . $known . ')[-\s]?(?=\d))|' : '') . '(?=[A-Z]{2,6}\d{4,}))(\w*\d\w*)\b\s*[-–—:,]*\s*';
        // "12/5 King St" is a unit number, so a date with slashes only counts in front of a job number.
        $t = preg_replace('/^\d{1,2}(?:[-.]\d{1,2}(?:[-.]\d{2,4})?|\/\d{1,2}(?:\/\d{2,4})?(?=\s*[-–—:,]?\s+' . $job . '))\s*[-–—:,]?\s+/u', '', $t) ?? $t;
        $number = '';
        // words in front of the job number ("REATTENDANCE - ABC123456 - 1 Sample St") are for the board only
        if ($known !== '' && preg_match('/^(?:\\d{1,2}[-.\\/]\\d{1,2}(?:[-.\\/]\\d{2,4})?\\s*[-–—:,]?\\s+)?[^\\d]{2,60}?[\\s\\-–—:]+(?:\\d{1,2}[-.\\/]\\d{1,2}(?:[-.\\/]\\d{2,4})?\\s*[-–—:,]?\\s+)?(?=(?i:' . $known . ')[-\\s]?\\d{4,})/u', $t, $m)) {
            $t = substr($t, strlen($m[0]));
        }
        if (preg_match('/^' . $job . '/u', $t, $m)) {
            $number = $m[1];
            $t = substr($t, strlen($m[0]));
        } elseif ($known !== '' && preg_match('/^(?:\\d{1,2}[-.\\/]\\d{1,2}(?:[-.\\/]\\d{2,4})?\\s*[-–—:,]?\\s+)?(?i:' . $known . ')[-\\s]?(?:[xX?_#]+)(?![\\p{L}\\d])\\s*[-–—:,]*\\s*/u', $t, $m)) {
            // the number is not known yet ("ABCxxxxxx - 1 Sample St")
            $t = substr($t, strlen($m[0]));
        }
        return ['project_no' => $number, 'address' => trim($t, " -–—:,\t")];
    }

    private function jobsByCard(): array {
        $out = [];
        foreach ($this->db->executeQuery('SELECT `id`, `card_id` FROM `*PREFIX*strata_jobs` WHERE `card_id` IS NOT NULL ORDER BY `updated_at`')->fetchAll() as $r) {
            $out[(int)$r['card_id']] = (string)$r['id'];
        }
        return $out;
    }

    /** Attachments per card, straight from the share table so a long list stays quick. */
    private function fileCounts(): array {
        $out = [];
        foreach ($this->db->executeQuery('SELECT s.`share_with`, COUNT(*) AS `n` FROM `*PREFIX*share` s INNER JOIN `*PREFIX*filecache` f ON f.`fileid` = s.`file_source` WHERE s.`share_type` = 12 AND s.`parent` IS NULL AND f.`path` NOT LIKE ? GROUP BY s.`share_with`', ['%trash%'])->fetchAll() as $r) {
            $out[(int)$r['share_with']] = (int)$r['n'];
        }
        return $out;
    }

    /** @return list<array> in the same shape as Strata's own uploads */
    public function files(int $cardId): array {
        if (!$this->available()) {
            return [];
        }
        $out = [];
        foreach ($this->sync()->attachments($cardId) as [$share, $node]) {
            if ($node instanceof File) {
                $out[] = ['id' => 'card_' . $node->getId(), 'filename' => $node->getName(), 'mime' => $node->getMimeType(), 'size_bytes' => (int)$node->getSize(),
                    'uploaded_by' => (string)$share->getSharedBy(), 'uploaded_at' => $share->getShareTime()?->getTimestamp() ?? $node->getMTime(), 'from_card' => true];
            }
        }
        usort($out, static fn ($a, $b) => $b['uploaded_at'] <=> $a['uploaded_at'] ?: strnatcasecmp($a['filename'], $b['filename']));
        return $out;
    }

    /** Only files attached to this very card can be opened through the job. */
    private function find(int $cardId, string $docId): ?array {
        if ($this->available()) {
            foreach ($this->sync()->attachments($cardId) as [$share, $node]) {
                if ($node instanceof File && 'card_' . $node->getId() === $docId) {
                    return [$share, $node];
                }
            }
        }
        return null;
    }

    public function read(int $cardId, string $docId): ?array {
        $hit = $this->find($cardId, $docId);
        return $hit === null ? null : ['filename' => $hit[1]->getName(), 'mime' => $hit[1]->getMimeType(), 'bytes' => $hit[1]->getContent()];
    }

    /** Takes a file off the card. Deck Folders keeps it in "_Removed from card". */
    public function remove(int $cardId, string $docId): bool {
        $hit = $this->find($cardId, $docId);
        if ($hit === null) {
            return false;
        }
        Server::get(\OCP\Share\IManager::class)->deleteShare($hit[0]);
        return true;
    }

    public function folder(int $cardId): ?Folder {
        if (!$this->available()) {
            return null;
        }
        $store = Server::get(\OCA\DeckFolders\Service\Store::class);
        $card = $store->card($cardId);
        $board = $card !== null ? $store->board($card['board_id']) : null;
        $node = $board !== null ? $this->sync()->nodeFor($board['user_id'], $card['folder_id']) : null;
        return $node instanceof Folder ? $node : null;
    }

    /** Saves an upload in the card's folder, which attaches it to the card. Null if the board has no folder. */
    public function add(int $cardId, string $name, string $bytes): ?array {
        $folder = $this->folder($cardId);
        if ($folder === null) {
            return null;
        }
        $name = $this->sync()->clean($name, 'file');
        $file = $folder->newFile($folder->getNonExistingName($name), $bytes);
        for ($i = 0; $i < 2; $i++) {
            foreach ($this->files($cardId) as $f) {
                if ($f['id'] === 'card_' . $file->getId()) {
                    return $f;
                }
            }
            $this->sync()->syncCardId($cardId); // not on the card by itself yet: put it there now
        }
        return ['id' => 'card_' . $file->getId(), 'filename' => $file->getName(), 'loose' => true];
    }
}
