<?php
declare(strict_types=1);

namespace OCA\DeckFolders\Listener;

use OCA\Deck\Event\ACardEvent;
use OCA\Deck\Event\BoardUpdatedEvent;
use OCA\DeckFolders\Service\Store;
use OCA\DeckFolders\Service\Sync;
use OCP\EventDispatcher\Event;
use OCP\EventDispatcher\IEventListener;
use OCP\Files\Events\Node\NodeCopiedEvent;
use OCP\Files\Events\Node\NodeCreatedEvent;
use OCP\Files\Events\Node\NodeRenamedEvent;
use OCP\Files\Events\Node\NodeWrittenEvent;
use OCP\Share\Events\ShareCreatedEvent;
use OCP\Share\Events\ShareDeletedEvent;
use OCP\Share\IShare;
use Psr\Log\LoggerInterface;

/** @template-implements IEventListener<Event> */
class Events implements IEventListener {
	public function __construct(private Sync $sync, private Store $store, private LoggerInterface $logger) {
	}

	public function handle(Event $event): void {
		if ($this->sync->busy()) {
			return;
		}
		try {
			if ($event instanceof ACardEvent) {
				$this->sync->syncCardId($event->getCard()->getId());
			} elseif ($event instanceof BoardUpdatedEvent) {
				if ($this->store->board($event->getBoardId()) !== null) {
					$this->sync->syncBoard($event->getBoardId());
				}
			} elseif ($event instanceof ShareCreatedEvent && $event->getShare()->getShareType() === IShare::TYPE_DECK) {
				$this->sync->syncCardId((int)$event->getShare()->getSharedWith());
			} elseif ($event instanceof ShareDeletedEvent && $event->getShare()->getShareType() === IShare::TYPE_DECK) {
				$this->sync->attachmentRemoved($event->getShare());
			} elseif ($event instanceof NodeCreatedEvent || $event instanceof NodeWrittenEvent) {
				$this->sync->fileArrived($event->getNode());
			} elseif ($event instanceof NodeRenamedEvent || $event instanceof NodeCopiedEvent) {
				if ($event instanceof NodeRenamedEvent) {
					$this->sync->fileLeft($event->getTarget());
				}
				$this->sync->fileArrived($event->getTarget());
			}
		} catch (\Throwable $e) {
			// Never let a folder problem break Deck or Files.
			$this->logger->error('Deck Folders: ' . $e->getMessage(), ['app' => 'deckfolders', 'exception' => $e]);
		}
	}
}
