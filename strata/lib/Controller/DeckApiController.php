<?php
declare(strict_types=1);

namespace OCA\Strata\Controller;

use OCA\Strata\AppInfo\Application;
use OCA\Strata\Service\AccessService;
use OCA\Strata\Service\DeckService;
use OCA\Strata\Service\JobService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\JSONResponse;
use OCP\IConfig;
use OCP\IRequest;

/** Starting a job from a Deck card (signed-in people only, never AI tokens). */
class DeckApiController extends Controller {
    public function __construct(
        IRequest $request,
        private AccessService $access,
        private DeckService $deck,
        private JobService $jobs,
        private IConfig $config,
        private ?string $userId,
    ) {
        parent::__construct(Application::APP_ID, $request);
    }

    private function refuse(): ?JSONResponse {
        if ($this->userId === null || !$this->access->canAccess($this->userId)) {
            return new JSONResponse(['error' => 'You do not have access to Strata.'], Http::STATUS_FORBIDDEN);
        }
        if (!$this->deck->available()) {
            return new JSONResponse(['error' => 'Deck is not set up on this server.'], Http::STATUS_NOT_FOUND);
        }
        return null;
    }

    private function prefixes(): array {
        return array_values(array_filter(array_map(static fn (array $t) => (string)($t['firm']['prefix'] ?? ''), $this->jobs->listTemplates(false))));
    }

    #[NoAdminRequired]
    public function boards(): JSONResponse {
        return $this->refuse() ?? new JSONResponse(['boards' => $this->deck->boards($this->userId)]);
    }

    #[NoAdminRequired]
    public function cards(int $boardId): JSONResponse {
        if ($r = $this->refuse()) return $r;
        $lists = $this->deck->lists($boardId, $this->userId, $this->prefixes());
        return $lists === null ? new JSONResponse(['error' => 'Board not found.'], Http::STATUS_NOT_FOUND) : new JSONResponse(['lists' => $lists]);
    }

    #[NoAdminRequired]
    public function card(int $cardId): JSONResponse {
        if ($r = $this->refuse()) return $r;
        $card = $this->deck->card($cardId, $this->userId, $this->prefixes());
        return $card === null ? new JSONResponse(['error' => 'Card not found.'], Http::STATUS_NOT_FOUND) : new JSONResponse($card);
    }

    #[NoAdminRequired]
    public function createJob(int $cardId, string $address = '', string $project_no = '', string $slot_id = ''): JSONResponse {
        if ($r = $this->refuse()) return $r;
        $card = $this->deck->card($cardId, $this->userId, $this->prefixes());
        if ($card === null) {
            return new JSONResponse(['error' => 'Card not found.'], Http::STATUS_NOT_FOUND);
        }
        if ($card['job_id'] !== null) {
            return new JSONResponse(['id' => $card['job_id'], 'existing' => true]);
        }
        $prefs = json_decode($this->config->getUserValue($this->userId, Application::APP_ID, 'start_off_prefs', '{}'), true);
        $off = is_array($prefs) && is_array($prefs[$slot_id] ?? null) ? $prefs[$slot_id] : null;
        $job = $this->jobs->createJob($this->userId, $address, $slot_id, $off, $cardId, $project_no);
        return new JSONResponse(['id' => $job['id'], 'existing' => false], Http::STATUS_CREATED);
    }
}
