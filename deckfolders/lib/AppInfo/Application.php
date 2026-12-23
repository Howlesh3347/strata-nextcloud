<?php
declare(strict_types=1);

namespace OCA\DeckFolders\AppInfo;

use OCA\DeckFolders\Listener\DeckPage;
use OCA\DeckFolders\Listener\Events;
use OCP\AppFramework\App;
use OCP\AppFramework\Bootstrap\IBootContext;
use OCP\AppFramework\Bootstrap\IBootstrap;
use OCP\AppFramework\Bootstrap\IRegistrationContext;
use OCP\AppFramework\Http\Events\BeforeTemplateRenderedEvent;

class Application extends App implements IBootstrap {
	public function __construct() {
		parent::__construct('deckfolders');
	}

	public function register(IRegistrationContext $context): void {
		foreach ([
			'OCA\Deck\Event\CardCreatedEvent', 'OCA\Deck\Event\CardUpdatedEvent', 'OCA\Deck\Event\CardDeletedEvent', 'OCA\Deck\Event\BoardUpdatedEvent',
			\OCP\Share\Events\ShareCreatedEvent::class, \OCP\Share\Events\ShareDeletedEvent::class,
			\OCP\Files\Events\Node\NodeCreatedEvent::class, \OCP\Files\Events\Node\NodeWrittenEvent::class,
			\OCP\Files\Events\Node\NodeRenamedEvent::class, \OCP\Files\Events\Node\NodeCopiedEvent::class,
		] as $event) {
			$context->registerEventListener($event, Events::class);
		}
		$context->registerEventListener(BeforeTemplateRenderedEvent::class, DeckPage::class);
	}

	public function boot(IBootContext $context): void {
	}
}
