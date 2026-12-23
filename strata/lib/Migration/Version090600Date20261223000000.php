<?php
declare(strict_types=1);

namespace OCA\Strata\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/** A job can belong to a Deck card. */
class Version090600Date20261223000000 extends SimpleMigrationStep {
    public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
        /** @var ISchemaWrapper $schema */
        $schema = $schemaClosure();
        $t = $schema->getTable('strata_jobs');
        if (!$t->hasColumn('card_id')) {
            $t->addColumn('card_id', Types::BIGINT, ['notnull' => false]);
            $t->addIndex(['card_id'], 'strata_jobs_card_idx');
        }
        return $schema;
    }
}
