<?php
declare(strict_types=1);

namespace OCA\Strata\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

class Version090000Date20261221000000 extends SimpleMigrationStep {
    public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
        /** @var ISchemaWrapper $schema */
        $schema = $schemaClosure();

        if (!$schema->hasTable('strata_templates')) {
            $t = $schema->createTable('strata_templates');
            $t->addColumn('slot_id', Types::STRING, ['notnull' => true, 'length' => 128]);
            $t->addColumn('label', Types::STRING, ['notnull' => true, 'length' => 255]);
            $t->addColumn('firm_json', Types::TEXT, ['notnull' => false]);
            $t->addColumn('processed_json', Types::TEXT, ['notnull' => true, 'length' => 16777215]);
            $t->addColumn('source_filename', Types::STRING, ['notnull' => false, 'length' => 255]);
            $t->addColumn('synced_date', Types::STRING, ['notnull' => false, 'length' => 32]);
            $t->addColumn('updated_at', Types::BIGINT, ['notnull' => true, 'default' => 0]);
            $t->setPrimaryKey(['slot_id']);
        }

        if (!$schema->hasTable('strata_jobs')) {
            $t = $schema->createTable('strata_jobs');
            $t->addColumn('id', Types::STRING, ['notnull' => true, 'length' => 64]);
            $t->addColumn('address', Types::STRING, ['notnull' => true, 'length' => 512, 'default' => '']);
            $t->addColumn('slot_id', Types::STRING, ['notnull' => true, 'length' => 128, 'default' => 'engineering-report']);
            $t->addColumn('fill_json', Types::TEXT, ['notnull' => false, 'length' => 16777215]);
            $t->addColumn('state_json', Types::TEXT, ['notnull' => false, 'length' => 16777215]);
            $t->addColumn('blocks_json', Types::TEXT, ['notnull' => false, 'length' => 16777215]);
            $t->addColumn('version', Types::INTEGER, ['notnull' => true, 'default' => 1]);
            $t->addColumn('created_by', Types::STRING, ['notnull' => true, 'length' => 128, 'default' => '']);
            $t->addColumn('created_at', Types::BIGINT, ['notnull' => true, 'default' => 0]);
            $t->addColumn('updated_by', Types::STRING, ['notnull' => true, 'length' => 128, 'default' => '']);
            $t->addColumn('updated_at', Types::BIGINT, ['notnull' => true, 'default' => 0]);
            $t->setPrimaryKey(['id']);
            $t->addIndex(['updated_at'], 'strata_jobs_upd_idx');
        }

        if (!$schema->hasTable('strata_docs')) {
            $t = $schema->createTable('strata_docs');
            $t->addColumn('id', Types::STRING, ['notnull' => true, 'length' => 64]);
            $t->addColumn('job_id', Types::STRING, ['notnull' => true, 'length' => 64]);
            $t->addColumn('filename', Types::STRING, ['notnull' => true, 'length' => 255]);
            $t->addColumn('kind', Types::STRING, ['notnull' => true, 'length' => 64, 'default' => 'other']);
            $t->addColumn('mime', Types::STRING, ['notnull' => true, 'length' => 128, 'default' => 'application/octet-stream']);
            $t->addColumn('size_bytes', Types::BIGINT, ['notnull' => true, 'default' => 0]);
            $t->addColumn('storage_name', Types::STRING, ['notnull' => true, 'length' => 255]);
            $t->addColumn('uploaded_by', Types::STRING, ['notnull' => true, 'length' => 128, 'default' => '']);
            $t->addColumn('uploaded_at', Types::BIGINT, ['notnull' => true, 'default' => 0]);
            $t->setPrimaryKey(['id']);
            $t->addIndex(['job_id'], 'strata_docs_job_idx');
        }

        if (!$schema->hasTable('strata_tokens')) {
            $t = $schema->createTable('strata_tokens');
            $t->addColumn('id', Types::STRING, ['notnull' => true, 'length' => 64]);
            $t->addColumn('user_id', Types::STRING, ['notnull' => true, 'length' => 128]);
            $t->addColumn('label', Types::STRING, ['notnull' => true, 'length' => 255]);
            $t->addColumn('token_hash', Types::STRING, ['notnull' => true, 'length' => 64]);
            $t->addColumn('created_at', Types::BIGINT, ['notnull' => true, 'default' => 0]);
            $t->addColumn('last_used_at', Types::BIGINT, ['notnull' => false]);
            $t->setPrimaryKey(['id']);
            $t->addUniqueIndex(['token_hash'], 'strata_tok_hash_uidx');
            $t->addIndex(['user_id'], 'strata_tok_user_idx');
        }

        return $schema;
    }
}
