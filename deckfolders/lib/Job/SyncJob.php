<?php
declare(strict_types=1);

namespace OCA\DeckFolders\Job;

use OCA\DeckFolders\Service\Sync;
use OCP\App\IAppManager;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\BackgroundJob\TimedJob;

/** Safety net: catches anything Deck changed without announcing it. */
class SyncJob extends TimedJob {
	public function __construct(ITimeFactory $time, private Sync $sync, private IAppManager $apps) {
		parent::__construct($time);
		$this->setInterval(600);
		$this->setAllowParallelRuns(false);
	}

	protected function run($argument): void {
		if ($this->apps->isEnabledForAnyone('deck')) {
			$this->sync->syncAll();
		}
	}
}
