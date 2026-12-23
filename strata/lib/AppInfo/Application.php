<?php
declare(strict_types=1);

namespace OCA\Strata\AppInfo;

use OCA\Strata\Service\AccessService;
use OCP\AppFramework\App;
use OCP\AppFramework\Bootstrap\IBootContext;
use OCP\AppFramework\Bootstrap\IBootstrap;
use OCP\AppFramework\Bootstrap\IRegistrationContext;
use OCP\INavigationManager;
use OCP\IURLGenerator;
use OCP\IUserSession;

class Application extends App implements IBootstrap {
    public const APP_ID = 'strata';

    public function __construct() {
        parent::__construct(self::APP_ID);
    }

    public function register(IRegistrationContext $context): void {
        $context->registerEventListener(\OCP\AppFramework\Http\Events\BeforeTemplateRenderedEvent::class, \OCA\Strata\Listener\DeckPage::class);
    }

    public function boot(IBootContext $context): void {
        $container = $context->getServerContainer();
        /** @var INavigationManager $nav */
        $nav = $container->get(INavigationManager::class);
        /** @var IURLGenerator $urlGen */
        $urlGen = $container->get(IURLGenerator::class);
        /** @var IUserSession $userSession */
        $userSession = $container->get(IUserSession::class);
        /** @var AccessService $access */
        $access = $container->get(AccessService::class);

        $user = $userSession->getUser();
        if ($user !== null && $access->canAccess($user->getUID())) {
            $nav->add(static function () use ($urlGen): array {
                return [
                    'id' => self::APP_ID,
                    'order' => 11,
                    'href' => $urlGen->linkToRoute('strata.page.index'),
                    'icon' => $urlGen->imagePath(self::APP_ID, 'strata.svg'),
                    'name' => 'Strata',
                ];
            });
        }
    }
}
