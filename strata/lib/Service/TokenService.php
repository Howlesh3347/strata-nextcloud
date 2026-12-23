<?php
declare(strict_types=1);

namespace OCA\Strata\Service;

use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;

class TokenService {
    private IDBConnection $db;

    public function __construct(IDBConnection $db) {
        $this->db = $db;
    }

    public function listForUser(string $uid): array {
        $qb = $this->db->getQueryBuilder();
        $qb->select('id', 'label', 'created_at', 'last_used_at')
            ->from('strata_tokens')
            ->where($qb->expr()->eq('user_id', $qb->createNamedParameter($uid)))
            ->orderBy('created_at', 'DESC');
        $res = $qb->executeQuery();
        $rows = $res->fetchAll();
        $res->closeCursor();
        return array_map(static fn ($r) => [
            'id' => (string)$r['id'],
            'label' => (string)$r['label'],
            'created_at' => (int)$r['created_at'],
            'last_used_at' => $r['last_used_at'] !== null ? (int)$r['last_used_at'] : null,
        ], $rows);
    }

    public function create(string $uid, string $label): array {
        $id = 'tok_' . bin2hex(random_bytes(8));
        $raw = 'st_' . bin2hex(random_bytes(24));
        $hash = hash('sha256', $raw);
        $now = time();
        $qb = $this->db->getQueryBuilder();
        $qb->insert('strata_tokens')->values([
            'id' => $qb->createNamedParameter($id),
            'user_id' => $qb->createNamedParameter($uid),
            'label' => $qb->createNamedParameter(trim($label) !== '' ? trim($label) : 'Antigravity Token'),
            'token_hash' => $qb->createNamedParameter($hash),
            'created_at' => $qb->createNamedParameter($now, IQueryBuilder::PARAM_INT),
            'last_used_at' => $qb->createNamedParameter(null, IQueryBuilder::PARAM_NULL),
        ]);
        $qb->executeStatement();
        return [
            'id' => $id,
            'label' => trim($label) !== '' ? trim($label) : 'Antigravity Token',
            'token' => $raw,
            'created_at' => $now,
        ];
    }

    public function deleteForUser(string $uid, string $tokenId): bool {
        $qb = $this->db->getQueryBuilder();
        $qb->delete('strata_tokens')
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($tokenId)))
            ->andWhere($qb->expr()->eq('user_id', $qb->createNamedParameter($uid)));
        return $qb->executeStatement() > 0;
    }

    public function verifyBearer(string $rawToken): ?string {
        $raw = trim($rawToken);
        if ($raw === '' || !str_starts_with($raw, 'st_')) {
            return null;
        }
        $hash = hash('sha256', $raw);
        $qb = $this->db->getQueryBuilder();
        $qb->select('id', 'user_id')
            ->from('strata_tokens')
            ->where($qb->expr()->eq('token_hash', $qb->createNamedParameter($hash)));
        $res = $qb->executeQuery();
        $row = $res->fetch();
        $res->closeCursor();
        if (!$row) {
            return null;
        }
        $up = $this->db->getQueryBuilder();
        $up->update('strata_tokens')
            ->set('last_used_at', $up->createNamedParameter(time(), IQueryBuilder::PARAM_INT))
            ->where($up->expr()->eq('id', $up->createNamedParameter((string)$row['id'])));
        $up->executeStatement();
        return (string)$row['user_id'];
    }
}
