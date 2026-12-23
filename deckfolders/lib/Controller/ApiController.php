<?php
declare(strict_types=1);

namespace OCA\DeckFolders\Controller;

use OCA\Deck\Db\Acl;
use OCA\Deck\Db\BoardMapper;
use OCA\Deck\Db\CardMapper;
use OCA\Deck\NoPermissionException;
use OCA\Deck\Service\PermissionService;
use OCA\DeckFolders\Service\Store;
use OCA\DeckFolders\Service\Sync;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\JSONResponse;
use OCP\AppFramework\Http\Response;
use OCP\AppFramework\Http\ZipResponse;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\IGroupManager;
use OCP\IRequest;
use OCP\Server;

class ApiController extends Controller {
	public function __construct(
		string $appName,
		IRequest $request,
		private Sync $sync,
		private Store $store,
		private IRootFolder $rootFolder,
		private IGroupManager $groups,
		private ?string $userId,
	) {
		parent::__construct($appName, $request);
	}

	private function guard(callable $do): Response {
		try {
			return $do();
		} catch (NoPermissionException $e) {
			return new JSONResponse(['message' => 'You do not have access to do that.'], Http::STATUS_FORBIDDEN);
		} catch (\InvalidArgumentException $e) {
			return new JSONResponse(['message' => $e->getMessage()], Http::STATUS_BAD_REQUEST);
		}
	}

	private function allow(string $mapper, int $id, int $permission): void {
		Server::get(PermissionService::class)->checkPermission(Server::get($mapper), $id, $permission, $this->userId);
	}

	private function pathFor(?int $id): ?string {
		$home = $this->rootFolder->getUserFolder($this->userId);
		$node = $id !== null ? $home->getFirstNodeById($id) : null;
		return $node !== null ? $home->getRelativePath($node->getPath()) : null;
	}

	private function describe(int $boardId): array {
		$link = $this->store->board($boardId);
		$can = Server::get(PermissionService::class)->getPermissions($boardId, $this->userId);
		return [
			'connected' => $link !== null,
			'root' => $link !== null ? $this->pathFor($link['root_id']) : null,
			'folder' => $link !== null ? $this->pathFor($link['folder_id']) : null,
			'folder_id' => $link['folder_id'] ?? null,
			'can_change' => (bool)($can[Acl::PERMISSION_MANAGE] ?? false),
			'is_admin' => $this->groups->isAdmin($this->userId),
			'is_default' => $link !== null && $this->sync->defaultRoot() === $link['root_id'],
		];
	}

	#[NoAdminRequired]
	public function board(int $boardId): Response {
		return $this->guard(function () use ($boardId) {
			$this->allow(BoardMapper::class, $boardId, Acl::PERMISSION_READ);
			return new JSONResponse($this->describe($boardId));
		});
	}

	#[NoAdminRequired]
	public function connect(int $boardId, string $path = '', ?bool $forNewBoards = null): Response {
		return $this->guard(function () use ($boardId, $path, $forNewBoards) {
			$this->allow(BoardMapper::class, $boardId, Acl::PERMISSION_MANAGE);
			$home = $this->rootFolder->getUserFolder($this->userId);
			$result = null;
			if ($path !== '') {
				if (trim($path, '/') === '') {
					throw new \InvalidArgumentException('Pick a folder, not the top level of Files.');
				}
				if (!$home->nodeExists($path) || !($folder = $home->get($path)) instanceof Folder) {
					throw new \InvalidArgumentException('That folder was not found.');
				}
				$result = $this->sync->connect($boardId, $folder->getId(), $this->userId);
			}
			$link = $this->store->board($boardId);
			if ($link !== null && $forNewBoards !== null && $this->groups->isAdmin($this->userId)) {
				$this->sync->setDefault($forNewBoards ? $link['root_id'] : null, $this->userId);
			}
			return new JSONResponse($this->describe($boardId) + ['result' => $result]);
		});
	}

	/** Stops syncing. Every folder and file stays where it is. */
	#[NoAdminRequired]
	public function disconnect(int $boardId): Response {
		return $this->guard(function () use ($boardId) {
			$this->allow(BoardMapper::class, $boardId, Acl::PERMISSION_MANAGE);
			$this->store->forgetBoard($boardId);
			return new JSONResponse($this->describe($boardId));
		});
	}

	#[NoAdminRequired]
	public function card(int $cardId): Response {
		return $this->guard(function () use ($cardId) {
			$this->allow(CardMapper::class, $cardId, Acl::PERMISSION_READ);
			$link = $this->store->card($cardId);
			return new JSONResponse(['folder_id' => $link['folder_id'] ?? null, 'folder' => $this->pathFor($link['folder_id'] ?? null), 'attachments' => count($this->sync->attachments($cardId))]);
		});
	}

	#[NoAdminRequired]
	#[NoCSRFRequired]
	public function zip(int $cardId): Response {
		return $this->guard(function () use ($cardId) {
			$this->allow(CardMapper::class, $cardId, Acl::PERMISSION_READ);
			$title = Server::get(CardMapper::class)->find($cardId, false)->getTitle();
			$zip = new ZipResponse($this->request, $this->sync->clean($title, 'Card ' . $cardId));
			$used = [];
			foreach ($this->sync->attachments($cardId) as [, $node]) {
				if (!$node instanceof File) {
					continue;
				}
				$name = $node->getName();
				for ($i = 2; isset($used[mb_strtolower($name)]); $i++) {
					$p = pathinfo($node->getName());
					$name = $p['filename'] . " ($i)" . (isset($p['extension']) ? '.' . $p['extension'] : '');
				}
				$used[mb_strtolower($name)] = true;
				$stream = $node->fopen('r');
				if ($stream !== false) {
					$zip->addResource($stream, $name, $node->getSize(), $node->getMTime());
				}
			}
			if ($used === []) {
				return new JSONResponse(['message' => 'This card has no attachments.'], Http::STATUS_NOT_FOUND);
			}
			return $zip;
		});
	}
}
