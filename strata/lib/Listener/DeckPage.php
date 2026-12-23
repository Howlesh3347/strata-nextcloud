<?php
declare(strict_types=1);

namespace OCA\Strata\Listener;

use OCA\Strata\AppInfo\Application;
use OCA\Strata\Service\AccessService;
use OCA\Strata\Service\DeckService;
use OCP\AppFramework\Http\Events\BeforeTemplateRenderedEvent;
use OCP\EventDispatcher\Event;
use OCP\EventDispatcher\IEventListener;
use OCP\IUserSession;
use OCP\Util;

/** @template-implements IEventListener<BeforeTemplateRenderedEvent> Adds "Open in Strata" to Deck's card menu. */
class DeckPage implements IEventListener {
    public function __construct(private IUserSession $session, private AccessService $access, private DeckService $deck) {
    }

    public function handle(Event $event): void {
        if (!$event instanceof BeforeTemplateRenderedEvent || $event->getResponse()->getApp() !== 'deck') {
            return;
        }
        $user = $this->session->getUser();
        if ($user !== null && $this->deck->available() && $this->access->canAccess($user->getUID())) {
            Util::addScript(Application::APP_ID, 'strata-deck');
        }
    }
}
