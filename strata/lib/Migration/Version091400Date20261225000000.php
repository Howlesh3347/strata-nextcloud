<?php
declare(strict_types=1);

namespace OCA\Strata\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/** Who has a job open at this moment, and which window looks after its Word file. */
class Version091400Date20261225000000 extends SimpleMigrationStep {
    public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
        /** @var ISchemaWrapper $schema */
        $schema = $schemaClosure();
        if (!$schema->hasTable('strata_seen')) {
            $t = $schema->createTable('strata_seen');
            $t->addColumn('job_id', Types::STRING, ['length' => 64, 'notnull' => true]);
            $t->addColumn('win', Types::STRING, ['length' => 40, 'notnull' => true]);
            $t->addColumn('uid', Types::STRING, ['length' => 64, 'notnull' => true]);
            $t->addColumn('at_line', Types::STRING, ['length' => 80, 'notnull' => false, 'default' => '']);
            $t->addColumn('t', Types::BIGINT, ['notnull' => true, 'default' => 0]);
            $t->addColumn('lead', Types::BIGINT, ['notnull' => true, 'default' => 0]);
            $t->addColumn('want', Types::BIGINT, ['notnull' => true, 'default' => 0]);
            $t->addColumn('front', Types::SMALLINT, ['notnull' => true, 'default' => 0]);
            $t->setPrimaryKey(['job_id', 'win']);
        }
        return $schema;
    }
}
