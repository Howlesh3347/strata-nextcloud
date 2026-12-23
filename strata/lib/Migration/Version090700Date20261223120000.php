<?php
declare(strict_types=1);

namespace OCA\Strata\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/** Each report's own Word file, edited inside Strata. */
class Version090700Date20261223120000 extends SimpleMigrationStep {
    public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
        /** @var ISchemaWrapper $schema */
        $schema = $schemaClosure();
        if (!$schema->hasTable('strata_word')) {
            $t = $schema->createTable('strata_word');
            $t->addColumn('id', Types::BIGINT, ['autoincrement' => true, 'notnull' => true]);
            $t->addColumn('job_id', Types::STRING, ['length' => 64, 'notnull' => true]);
            $t->addColumn('slot_id', Types::STRING, ['length' => 128, 'notnull' => true]);
            $t->addColumn('data_json', Types::TEXT, ['notnull' => false]);
            $t->addColumn('claimed', Types::INTEGER, ['notnull' => true, 'default' => 0]);
            $t->addColumn('updated_at', Types::BIGINT, ['notnull' => true, 'default' => 0]);
            $t->setPrimaryKey(['id']);
            $t->addUniqueIndex(['job_id', 'slot_id'], 'strata_word_job_idx');
        }
        return $schema;
    }
}
