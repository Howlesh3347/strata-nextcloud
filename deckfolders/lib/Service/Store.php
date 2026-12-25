<?php
declare(strict_types=1);

namespace OCA\DeckFolders\Service;

use OCP\IDBConnection;

/** Which folder belongs to which board and card. Folders are remembered by id, never by name. */
class Store {
	public function __construct(private IDBConnection $db) {
	}

	/** @return array{board_id:int,root_id:int,folder_id:?int,user_id:string}|null */
	public function board(int $boardId): ?array {
		$r = $this->db->executeQuery('SELECT * FROM `*PREFIX*deckfolders_boards` WHERE `board_id` = ?', [$boardId])->fetch();
		return $r ? $this->row($r) : null;
	}

	public function boards(): array {
		return array_map([$this, 'row'], $this->db->executeQuery('SELECT * FROM `*PREFIX*deckfolders_boards`')->fetchAll());
	}

	public function saveBoard(int $boardId, int $rootId, ?int $folderId, string $userId): void {
		$this->db->executeStatement('DELETE FROM `*PREFIX*deckfolders_boards` WHERE `board_id` = ?', [$boardId]);
		$this->db->executeStatement('INSERT INTO `*PREFIX*deckfolders_boards` (`board_id`, `root_id`, `folder_id`, `user_id`) VALUES (?, ?, ?, ?)', [$boardId, $rootId, $folderId, $userId]);
	}

	public function forgetBoard(int $boardId): void {
		$this->db->executeStatement('DELETE FROM `*PREFIX*deckfolders_boards` WHERE `board_id` = ?', [$boardId]);
		$this->db->executeStatement('DELETE FROM `*PREFIX*deckfolders_cards` WHERE `board_id` = ?', [$boardId]);
	}

	/** @return array{card_id:int,board_id:int,folder_id:int}|null */
	public function card(int $cardId): ?array {
		$r = $this->db->executeQuery('SELECT * FROM `*PREFIX*deckfolders_cards` WHERE `card_id` = ?', [$cardId])->fetch();
		return $r ? array_map('intval', $r) : null;
	}

	public function cardByFolder(int $folderId): ?array {
		$r = $this->db->executeQuery('SELECT * FROM `*PREFIX*deckfolders_cards` WHERE `folder_id` = ?', [$folderId])->fetch();
		return $r ? array_map('intval', $r) : null;
	}

	public function saveCard(int $cardId, int $boardId, int $folderId): void {
		$this->db->executeStatement('DELETE FROM `*PREFIX*deckfolders_cards` WHERE `card_id` = ?', [$cardId]);
		$this->db->executeStatement('INSERT INTO `*PREFIX*deckfolders_cards` (`card_id`, `board_id`, `folder_id`) VALUES (?, ?, ?)', [$cardId, $boardId, $folderId]);
	}

	/** Every card on a board, archived and deleted ones included. */
	public function cardIdsOnBoard(int $boardId): array {
		$sql = 'SELECT c.`id` FROM `*PREFIX*deck_cards` c INNER JOIN `*PREFIX*deck_stacks` s ON s.`id` = c.`stack_id` WHERE s.`board_id` = ? ORDER BY c.`id`';
		return array_map('intval', $this->db->executeQuery($sql, [$boardId])->fetchAll(\PDO::FETCH_COLUMN));
	}

	/** @return int[] attachments of a card */
	public function shareIds(int $cardId): array {
		$sql = 'SELECT `id` FROM `*PREFIX*share` WHERE `share_type` = 12 AND `share_with` = ? AND `parent` IS NULL ORDER BY `id`';
		return array_map('intval', $this->db->executeQuery($sql, [(string)$cardId])->fetchAll(\PDO::FETCH_COLUMN));
	}

	/** @return list<array{int, int}> the cards a file is attached to: [attachment, card] */
	public function sharesOf(int $fileId): array {
		$rows = $this->db->executeQuery('SELECT `id`, `share_with` FROM `*PREFIX*share` WHERE `share_type` = 12 AND `file_source` = ? AND `parent` IS NULL', [$fileId])->fetchAll();
		return array_map(static fn ($r) => [(int)$r['id'], (int)$r['share_with']], $rows);
	}

	private function row(array $r): array {
		return ['board_id' => (int)$r['board_id'], 'root_id' => (int)$r['root_id'], 'folder_id' => $r['folder_id'] === null ? null : (int)$r['folder_id'], 'user_id' => (string)$r['user_id']];
	}
}
