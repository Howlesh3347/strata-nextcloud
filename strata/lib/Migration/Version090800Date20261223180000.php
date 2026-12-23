<?php
declare(strict_types=1);

namespace OCA\Strata\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/** Each job keeps the template version it started with. Empty means the template as it is now. */
class Version090800Date20261223180000 extends SimpleMigrationStep {
    public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
        /** @var ISchemaWrapper $schema */
        $schema = $schemaClosure();
        $t = $schema->getTable('strata_word');
        if (!$t->hasColumn('tpl_ver')) {
            $t->addColumn('tpl_ver', Types::STRING, ['length' => 64, 'notnull' => false, 'default' => '']);
        }
        return $schema;
    }
}
