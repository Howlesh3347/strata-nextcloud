<?php
declare(strict_types=1);

namespace OCA\Strata\Controller;

use OCA\Strata\AppInfo\Application;
use OCA\Strata\Service\AccessService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\ContentSecurityPolicy;
use OCP\AppFramework\Http\TemplateResponse;
use OCP\IRequest;
use OCP\IUserSession;
use OCP\Util;

class PageController extends Controller {
    private IUserSession $userSession;
    private AccessService $access;

    public function __construct(IRequest $request, IUserSession $userSession, AccessService $access) {
        parent::__construct(Application::APP_ID, $request);
        $this->userSession = $userSession;
        $this->access = $access;
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function job(string $jobId): TemplateResponse {
        return $this->index($jobId);
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function index(?string $jobId = null): TemplateResponse {
        $user = $this->userSession->getUser();
        $uid = $user ? $user->getUID() : '';
        if ($uid === '' || !$this->access->canAccess($uid)) {
            $resp = new TemplateResponse(Application::APP_ID, 'denied', [], 'user');
            $resp->setStatus(Http::STATUS_FORBIDDEN);
            return $resp;
        }

        $standalone = $this->request->getParam('standalone') === '1';
        Util::addStyle(Application::APP_ID, 'strata-app');
        Util::addScript(Application::APP_ID, 'strata-sync');
        Util::addScript(Application::APP_ID, 'strata-word');
        $word = \OCP\Server::get(\OCA\Strata\Service\WordService::class)->editorUrl();
        if ($word !== '') {
            Util::addScript(Application::APP_ID, 'strata-wordview');
        }
        Util::addScript(Application::APP_ID, 'strata-extract');
        Util::addScript(Application::APP_ID, 'strata-obs');
        Util::addScript(Application::APP_ID, 'strata-photos');
        Util::addScript(Application::APP_ID, 'strata-status');
        Util::addScript(Application::APP_ID, 'strata-app');

        $resp = new TemplateResponse(
            Application::APP_ID,
            'index',
            [
                'uid' => $uid,
                'displayName' => $this->access->displayName($uid),
                'isAdmin' => $this->access->isAdmin($uid),
                'initialJobId' => $jobId ?? '',
                'standalone' => $standalone,
                'appVersion' => '9.17.0',
                'word' => $word !== '',
                'wordUrl' => $word,
                'initialCardId' => (string)(int)$this->request->getParam('card', '0'),
                'deck' => \OCP\Server::get(\OCA\Strata\Service\DeckService::class)->available(),
            ],
            'user'
        );

        $csp = new ContentSecurityPolicy();
        $csp->addAllowedImageDomain('data:');
        $csp->addAllowedImageDomain('blob:');
        $csp->addAllowedConnectDomain("'self'");
        $csp->addAllowedConnectDomain('blob:');
        $csp->allowInlineStyle(true);
        $csp->addAllowedWorkerSrcDomain("'self'"); // the PDF reader works beside the page
        if ($word !== '') {
            $host = (string)preg_replace('~^(https?://[^/]+).*$~', '$1', $word);
            $csp->addAllowedScriptDomain($host);
            $csp->addAllowedFrameDomain($host);
        }
        $resp->setContentSecurityPolicy($csp);

        return $resp;
    }
}
