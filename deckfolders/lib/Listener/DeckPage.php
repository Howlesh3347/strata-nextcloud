<?php
declare(strict_types=1);

namespace OCA\DeckFolders\Listener;

use OCA\DeckFolders\Service\Sync;
use OCP\AppFramework\Http\Events\BeforeTemplateRenderedEvent;
use OCP\EventDispatcher\Event;
use OCP\EventDispatcher\IEventListener;
use OCP\IUserSession;
use OCP\Util;

/** @template-implements IEventListener<BeforeTemplateRenderedEvent> */
class DeckPage implements IEventListener {
	public function __construct(private Sync $sync, private IUserSession $session) {
	}

	public function handle(Event $event): void {
		if (!$event instanceof BeforeTemplateRenderedEvent || $event->getResponse()->getApp() !== 'deck' || !$event->isLoggedIn()) {
			return;
		}
		$user = $this->session->getUser();
		if ($user !== null) {
			$this->sync->prepareUploads($user->getUID());
		}
		Util::addScript('deckfolders', 'deckfolders');
		Util::addStyle('deckfolders', 'deckfolders');
	}
}
