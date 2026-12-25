<?php
declare(strict_types=1);

namespace OCA\DeckFolders\Service;

use OCA\Deck\Db\Board;
use OCA\Deck\Db\BoardMapper;
use OCA\Deck\Db\Card;
use OCA\Deck\Db\CardMapper;
use OCA\Deck\Db\StackMapper;
use OCA\Deck\Service\PermissionService;
use OCP\AppFramework\Db\DoesNotExistException;
use OCP\Constants;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\Files\Node;
use OCP\Files\NotFoundException;
use OCP\IConfig;
use OCP\IUserSession;
use OCP\Lock\ILockingProvider;
use OCP\Lock\LockedException;
use OCP\Server;
use OCP\Share\IManager;
use OCP\Share\IShare;
use Psr\Log\LoggerInterface;

/**
 * Keeps <picked folder>/<board>/<card>/ in step with Deck. Safe to run any number of times.
 * Nothing here ever deletes a file: folders of deleted cards and removed attachments are moved aside.
 */
class Sync {
	public const DESCRIPTION = 'Card description.md';
	public const DELETED = '_Deleted cards';
	public const REMOVED = '_Removed from card';
	public const INCOMING = '.deck-uploads';

	/** Set while this class changes files or shares itself, so its own events are ignored. */
	private bool $busy = false;
	/** @var array<string, true> */
	private array $mine = [];

	public function __construct(
		private Store $store,
		private IRootFolder $rootFolder,
		private IManager $shares,
		private IUserSession $session,
		private IConfig $config,
		private ILockingProvider $locks,
		private LoggerInterface $logger,
	) {
	}

	public function busy(): bool {
		return $this->busy;
	}

	// ---- boards ---------------------------------------------------------

	public function connect(int $boardId, int $rootId, string $uid): array {
		$root = $this->nodeFor($uid, $rootId);
		if (!$root instanceof Folder || !$root->isCreatable()) {
			throw new \InvalidArgumentException('You can not add files to that folder.');
		}
		$old = $this->store->board($boardId);
		$folderId = null;
		if ($old !== null && $old['folder_id'] !== null && $old['root_id'] !== $rootId) {
			$folder = $this->nodeFor($old['user_id'], $old['folder_id']);
			if ($folder instanceof Folder) {
				if ($folder->getId() === $rootId || str_starts_with($root->getPath() . '/', $folder->getPath() . '/')) {
					throw new \InvalidArgumentException('Pick a folder outside this board\'s own folder.');
				}
				$this->quietly(fn () => $folder->move($root->getPath() . '/' . $root->getNonExistingName($folder->getName())));
				$folderId = $folder->getId();
			}
		} elseif ($old !== null) {
			$folderId = $old['folder_id'];
		}
		$this->store->saveBoard($boardId, $rootId, $folderId, $uid);
		return $this->syncBoard($boardId);
	}

	/** @return array{cards:int,errors:int} */
	public function syncBoard(int $boardId): array {
		$cards = $errors = 0;
		$board = $this->findBoard($boardId);
		if ($board === null || $this->inTurn('board-' . $boardId, fn () => $this->quietly(fn () => $this->boardFolder($board))) === null) {
			return ['cards' => 0, 'errors' => 1];
		}
		foreach ($this->store->cardIdsOnBoard($boardId) as $cardId) {
			$this->syncCardId($cardId) ? $cards++ : $errors++;
		}
		return ['cards' => $cards, 'errors' => $errors];
	}

	private function findBoard(int $boardId): ?Board {
		try {
			$board = Server::get(BoardMapper::class)->find($boardId, false, false, true);
			return $board->getDeletedAt() > 0 ? null : $board;
		} catch (\Throwable $e) {
			return null;
		}
	}

	private function boardFolder(Board $board): ?Folder {
		$link = $this->store->board($board->getId());
		if ($link === null) {
			return null;
		}
		$root = $this->nodeFor($link['user_id'], $link['root_id']);
		if (!$root instanceof Folder) {
			return null;
		}
		$folder = $link['folder_id'] !== null ? $this->nodeFor($link['user_id'], $link['folder_id']) : null;
		if (!$folder instanceof Folder) {
			$folder = $this->makeFolder($root, $this->clean($board->getTitle(), 'Board ' . $board->getId()));
			$this->store->saveBoard($board->getId(), $link['root_id'], $folder->getId(), $link['user_id']);
			return $folder;
		}
		return $this->rename($folder, $this->clean($board->getTitle(), 'Board ' . $board->getId()));
	}

	// ---- cards ----------------------------------------------------------

	public function syncCardId(int $cardId): bool {
		try {
			return $this->syncCard(Server::get(CardMapper::class)->find($cardId, false));
		} catch (DoesNotExistException $e) {
			return false;
		}
	}

	public function syncCard(Card $card): bool {
		try {
			$boardId = Server::get(StackMapper::class)->findBoardId((int)$card->getStackId());
			$board = $boardId ? $this->findBoard((int)$boardId) : null;
			if ($board === null) {
				return false;
			}
			$this->useDefault($board);
			$link = $this->store->board($board->getId());
			if ($link === null) {
				return false;
			}
			return $this->inTurn('board-' . $board->getId(), fn () => $this->quietly(function () use ($board, $card, $link) {
				$boardFolder = $this->boardFolder($board);
				if ($boardFolder === null) {
					return false;
				}
				$name = $this->clean((string)$card->getTitle(), 'Card ' . $card->getId());
				$known = $this->store->card($card->getId());
				$folder = $known !== null ? $this->nodeFor($link['user_id'], $known['folder_id']) : null;
				$deleted = (int)$card->getDeletedAt() > 0;
				if (!$folder instanceof Folder) {
					if ($deleted) {
						return true;
					}
					$folder = $this->makeFolder($boardFolder, $name);
				}
				$parent = $deleted ? $this->sub($boardFolder, self::DELETED) : $boardFolder;
				if ($folder->getParent()->getId() !== $parent->getId()) {
					$folder = $folder->move($parent->getPath() . '/' . $parent->getNonExistingName($folder->getName()));
				}
				$folder = $this->rename($folder, $name);
				$this->store->saveCard($card->getId(), $board->getId(), $folder->getId());
				if ($deleted) {
					return true;
				}
				$this->writeDescription($folder, (string)$card->getDescription());
				return $this->syncAttachments($card->getId(), $folder, $link['user_id']);
			}));
		} catch (\Throwable $e) {
			$this->logger->error('Deck Folders could not sync card ' . $card->getId() . ': ' . $e->getMessage(), ['app' => 'deckfolders', 'exception' => $e]);
			return false;
		}
	}

	private function writeDescription(Folder $folder, string $text): void {
		if ($folder->nodeExists(self::DESCRIPTION)) {
			$file = $folder->get(self::DESCRIPTION);
			if ($file instanceof File && $file->getContent() !== $text) {
				$file->putContent($text);
			}
		} elseif (trim($text) !== '') {
			$folder->newFile(self::DESCRIPTION, $text);
		}
	}

	/** Attachments go into the folder; loose files in the folder become attachments. */
	private function syncAttachments(int $cardId, Folder $folder, string $owner): bool {
		$have = [];
		$ok = true;
		foreach ($this->attachments($cardId) as [$share, $node]) {
			try {
				$have[$this->bringIn($cardId, $folder, $share, $node, $owner)] = true;
			} catch (\Throwable $e) {
				$ok = $this->couldNot('file an attachment', $cardId, $e);
			}
		}
		foreach ($folder->getDirectoryListing() as $node) {
			if ($node instanceof File && !isset($have[$node->getId()]) && $this->isCardFile($node->getName())) {
				try {
					$this->attach($cardId, $node, null, $owner);
				} catch (\Throwable $e) {
					$ok = $this->couldNot('attach a file', $cardId, $e);
				}
			}
		}
		return $ok;
	}

	private function bringIn(int $cardId, Folder $folder, IShare $share, Node $node, string $owner): int {
		if ($node->getParentId() === $folder->getId()) {
			return $node->getId();
		}
		$target = $folder->getPath() . '/' . $folder->getNonExistingName($node->getName());
		if ($this->isDeckUpload($node, $share)) {
			return $node->move($target)->getId();
		}
		// "Share from Files": the original stays where it is, the card gets its own copy.
		$copy = $node->copy($target);
		$this->attach($cardId, $copy, $share->getSharedBy(), $owner);
		$this->shares->deleteShare($share);
		return $copy->getId();
	}

	private function couldNot(string $what, int $cardId, \Throwable $e): bool {
		$this->logger->error("Deck Folders could not $what on card $cardId: " . $e->getMessage(), ['app' => 'deckfolders', 'exception' => $e]);
		return false;
	}

	/** Two people (or two uploads) at once take turns instead of tripping over each other. */
	private function inTurn(string $what, callable $do) {
		$key = 'deckfolders/' . $what;
		if (isset($this->mine[$key])) {
			return $do();
		}
		for ($i = 0; ; $i++) {
			try {
				$this->locks->acquireLock($key, ILockingProvider::LOCK_EXCLUSIVE);
				break;
			} catch (LockedException $e) {
				if ($i >= 150) {
					throw $e;
				}
				usleep(100000);
			}
		}
		$this->mine[$key] = true;
		try {
			return $do();
		} finally {
			unset($this->mine[$key]);
			$this->locks->releaseLock($key, ILockingProvider::LOCK_EXCLUSIVE);
		}
	}

	/** @return list<array{IShare, Node}> */
	public function attachments(int $cardId): array {
		$out = [];
		// Not Deck's own list: that one only works for a signed-in user, not for background jobs or AI access.
		$provider = Server::get(\OCA\Deck\Sharing\DeckShareProvider::class);
		foreach ($this->store->shareIds($cardId) as $id) {
			try {
				$share = $provider->getShareById((string)$id);
				$out[] = [$share, $share->getNode()];
			} catch (NotFoundException|\OCP\Share\Exceptions\ShareNotFound $e) {
			}
		}
		return $out;
	}

	private function isDeckUpload(Node $node, IShare $share): bool {
		$parent = $node->getParent();
		if ($parent->getName() === self::INCOMING) {
			return true;
		}
		$uid = $share->getSharedBy();
		$deck = trim($this->config->getUserValue($uid, 'deck', 'attachment_folder', '/Deck'), '/');
		return in_array($parent->getPath(), ["/$uid/files/$deck", "/$uid/files/Deck"], true);
	}

	private function attach(int $cardId, Node $node, ?string $uid, string $owner): void {
		$uid ??= $this->session->getUser()?->getUID() ?? $owner;
		$deck = Server::get(PermissionService::class);
		$before = $this->session->getUser()?->getUID();
		try {
			$deck->setUserId($owner);
			$try = array_unique([$uid, $owner]);
			foreach ($try as $i => $by) {
				try {
					$mine = $this->nodeFor($by, $node->getId());
					if ($mine === null) {
						continue;
					}
					$share = $this->shares->newShare();
					$share->setNode($mine)->setShareType(IShare::TYPE_DECK)->setSharedWith((string)$cardId)
						->setPermissions(Constants::PERMISSION_READ)->setSharedBy($by);
					$this->shares->createShare($share);
					return;
				} catch (\Throwable $e) {
					if ($i === array_key_last($try)) {
						throw $e;
					}
				}
			}
		} finally {
			$deck->setUserId($before ?? '');
		}
	}

	// ---- events ---------------------------------------------------------

	/** A file appeared in, or moved into, a card's folder. */
	public function fileArrived(Node $node): void {
		if ($this->busy || !$node instanceof File || !$this->isCardFile($node->getName())) {
			return;
		}
		$card = $this->store->cardByFolder($node->getParentId());
		if ($card !== null) {
			$this->syncCardId($card['card_id']);
		}
	}

	/** Somebody moved a file out of a card's folder: it is not on that card any more, and must not be copied back into it. */
	public function fileLeft(Node $node): void {
		if ($this->busy || !$node instanceof File) {
			return;
		}
		foreach ($this->store->sharesOf($node->getId()) as [$shareId, $cardId]) {
			$card = $this->store->card($cardId);
			if ($card === null || $node->getParentId() === $card['folder_id']) {
				continue;
			}
			$share = Server::get(\OCA\Deck\Sharing\DeckShareProvider::class)->getShareById((string)$shareId);
			$this->quietly(fn () => $this->shares->deleteShare($share));
		}
	}

	/** An attachment was taken off a card in Deck: keep the file, but out of the card's own folder. */
	public function attachmentRemoved(IShare $share): void {
		if ($this->busy) {
			return;
		}
		$card = $this->store->card((int)$share->getSharedWith());
		$board = $card !== null ? $this->store->board($card['board_id']) : null;
		if ($board === null) {
			return;
		}
		try {
			$node = $this->nodeFor($board['user_id'], (int)$share->getNodeId());
			if ($node instanceof File && $node->getParentId() === $card['folder_id']) {
				$this->quietly(function () use ($node) {
					$to = $this->sub($node->getParent(), self::REMOVED);
					$node->move($to->getPath() . '/' . $to->getNonExistingName($node->getName()));
				});
			}
		} catch (\Throwable $e) {
			$this->logger->error('Deck Folders could not set aside a removed attachment: ' . $e->getMessage(), ['app' => 'deckfolders', 'exception' => $e]);
		}
	}

	/**
	 * Deck saves uploads in the uploader's own space first. Point it at a place inside the
	 * board's folder instead, so people with no personal storage can attach files too.
	 */
	public function prepareUploads(string $uid): void {
		try {
			$home = $this->rootFolder->getUserFolder($uid);
			$current = $this->config->getUserValue($uid, 'deck', 'attachment_folder', '/Deck');
			if (basename($current) === self::INCOMING && $home->nodeExists($current) && $home->get($current)->isCreatable()) {
				return;
			}
			foreach (array_reverse($this->store->boards()) as $link) {
				$root = $home->getFirstNodeById($link['root_id']);
				if (!$root instanceof Folder || !$root->isCreatable() || $root->isShared()) {
					continue;
				}
				$folder = $this->quietly(fn () => $this->sub($root, self::INCOMING));
				$this->config->setUserValue($uid, 'deck', 'attachment_folder', $home->getRelativePath($folder->getPath()));
				return;
			}
		} catch (\Throwable $e) {
			$this->logger->warning('Deck Folders could not prepare uploads: ' . $e->getMessage(), ['app' => 'deckfolders', 'exception' => $e]);
		}
	}

	// ---- default folder for new boards ------------------------------------

	private function useDefault(Board $board): void {
		if ($this->store->board($board->getId()) !== null) {
			return;
		}
		$default = json_decode($this->config->getAppValue('deckfolders', 'default', ''), true);
		if (!is_array($default) || $board->getId() <= (int)$default['after_board']) {
			return;
		}
		$this->store->saveBoard($board->getId(), (int)$default['root_id'], null, (string)$default['user_id']);
	}

	public function setDefault(?int $rootId, string $uid): void {
		if ($rootId === null) {
			$this->config->deleteAppValue('deckfolders', 'default');
			return;
		}
		$last = 0;
		foreach (Server::get(BoardMapper::class)->findAll() as $b) {
			$last = max($last, $b->getId());
		}
		$this->config->setAppValue('deckfolders', 'default', json_encode(['root_id' => $rootId, 'user_id' => $uid, 'after_board' => $last]));
	}

	public function defaultRoot(): ?int {
		$d = json_decode($this->config->getAppValue('deckfolders', 'default', ''), true);
		return is_array($d) ? (int)$d['root_id'] : null;
	}

	public function syncAll(): void {
		foreach (Server::get(BoardMapper::class)->findAll() as $board) {
			if ($board->getDeletedAt() === 0) {
				$this->useDefault($board);
			}
		}
		foreach ($this->store->boards() as $link) {
			$this->syncBoard($link['board_id']);
		}
	}

	// ---- helpers ----------------------------------------------------------

	public function nodeFor(string $uid, int $id): ?Node {
		return $this->rootFolder->getUserFolder($uid)->getFirstNodeById($id);
	}

	private function quietly(callable $do) {
		$was = $this->busy;
		$this->busy = true;
		try {
			return $do();
		} finally {
			$this->busy = $was;
		}
	}

	private function sub(Folder $folder, string $name): Folder {
		$node = $folder->nodeExists($name) ? $folder->get($name) : $folder->newFolder($name);
		if (!$node instanceof Folder) {
			throw new \RuntimeException("\"$name\" exists but is not a folder");
		}
		return $node;
	}

	private function makeFolder(Folder $in, string $name): Folder {
		return $in->newFolder($in->getNonExistingName($name));
	}

	private function rename(Folder $folder, string $name): Folder {
		$now = $folder->getName();
		if ($now === $name || preg_match('/^' . preg_quote($name, '/') . ' \(\d+\)$/u', $now)) {
			return $folder;
		}
		$parent = $folder->getParent();
		$target = $parent->nodeExists($name) && $parent->get($name)->getId() === $folder->getId() ? $name : $parent->getNonExistingName($name);
		return $folder->move($parent->getPath() . '/' . $target);
	}

	/** A name that works in Nextcloud, on Windows and on the encrypted Drive (which allows about 140 bytes). */
	public function clean(string $name, string $fallback): string {
		$name = preg_replace('/[\x00-\x1f\x7f]+/u', ' ', $name) ?? '';
		$name = str_replace(['/', '\\', ':', '*', '?', '"', '<', '>', '|'], '-', $name);
		$name = trim(preg_replace('/\s+/u', ' ', $name) ?? '');
		$name = rtrim(mb_strcut($name, 0, 120, 'UTF-8'), ' .');
		$name = ltrim($name, '.');
		return $name === '' || in_array($name, [self::DELETED, self::INCOMING], true) ? $fallback : $name;
	}

	private function isCardFile(string $name): bool {
		return $name !== self::DESCRIPTION && !str_starts_with($name, '.') && !str_starts_with($name, '~$')
			&& !preg_match('/\.(part|tmp|crdownload)$/i', $name);
	}
}
