<?php
declare(strict_types=1);

namespace OCA\DeckFolders\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

class Version010000Date20261223000000 extends SimpleMigrationStep {
	public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
		/** @var ISchemaWrapper $schema */
		$schema = $schemaClosure();
		if (!$schema->hasTable('deckfolders_boards')) {
			$t = $schema->createTable('deckfolders_boards');
			$t->addColumn('board_id', Types::BIGINT, ['notnull' => true]);
			$t->addColumn('root_id', Types::BIGINT, ['notnull' => true]);   // folder the user picked
			$t->addColumn('folder_id', Types::BIGINT, ['notnull' => false]); // <picked>/<board name>
			$t->addColumn('user_id', Types::STRING, ['notnull' => true, 'length' => 64]); // who connected it
			$t->setPrimaryKey(['board_id']);
		}
		if (!$schema->hasTable('deckfolders_cards')) {
			$t = $schema->createTable('deckfolders_cards');
			$t->addColumn('card_id', Types::BIGINT, ['notnull' => true]);
			$t->addColumn('board_id', Types::BIGINT, ['notnull' => true]);
			$t->addColumn('folder_id', Types::BIGINT, ['notnull' => true]);
			$t->setPrimaryKey(['card_id']);
			$t->addIndex(['folder_id'], 'deckfolders_folder_idx');
		}
		return $schema;
	}
}
