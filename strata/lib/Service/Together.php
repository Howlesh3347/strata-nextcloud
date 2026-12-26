<?php
declare(strict_types=1);

namespace OCA\Strata\Service;

use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;

/** Several windows in one job: who is there, which one looks after the Word file, and putting two versions together. */
class Together {
    /** Seconds without a sign of life until a window counts as gone. */
    private const GONE = 14;
    /** Seconds the window that has the Word file may take to hand it over. */
    private const HAND = 12;
    /** One person at a time: seconds without a sign of life until the job is free. A tab in the background reports once a minute. */
    private const AWAY = 75;
    /** 'front' of a window that waits outside until the job is free. */
    private const OUTSIDE = 3;

    public function __construct(private IDBConnection $db, private AccessService $access) {
    }

    /** Without the notes a window keeps for itself (what stood in the report last, where it was found): they are not a change by a person. */
    private static function bare(mixed $x): mixed {
        if (!is_array($x)) {
            return $x;
        }
        if (!array_is_list($x)) {
            foreach (['was', 'in', 'ref', 'say', 'ok', 'use', 'same'] as $k) {
                unset($x[$k]);
            }
        }
        return array_map(self::bare(...), $x);
    }

    /**
     * What all three have to say about one setting. Lists of names: what each side added or took out counts. Maps: entry by entry.
     * Otherwise the side that changed it, and what the server has when both did.
     */
    public static function merge(mixed $was, mixed $mine, mixed $now): mixed {
        if ($mine === $was || $mine === $now) {
            return $now;
        }
        if ($now === $was || $now === null) {
            return $mine;
        }
        if (!is_array($mine) || !is_array($now)) {
            return $now;
        }
        $was = is_array($was) ? $was : [];
        $names = static fn (array $a): bool => array_is_list($a) && !array_filter($a, 'is_array');
        if ($names($was) && $names($mine) && $names($now)) {
            $out = array_values(array_filter($now, static fn ($x) => in_array($x, $mine, true) || !in_array($x, $was, true)));
            foreach ($mine as $x) {
                if (!in_array($x, $was, true) && !in_array($x, $out, true)) {
                    $out[] = $x;
                }
            }
            return $out;
        }
        $id = static fn ($x) => is_array($x) ? ($x['id'] ?? $x['i'] ?? null) : null;
        $things = static fn (array $a): bool => array_is_list($a) && !array_filter($a, static fn ($x) => $id($x) === null);
        if ($things($was) && $things($mine) && $things($now)) {
            $by = static fn (array $a) => array_combine(array_map(static fn ($x) => (string)$id($x), $a), $a);
            [$w, $m, $n] = [$was ? $by($was) : [], $mine ? $by($mine) : [], $now ? $by($now) : []];
            // the order of the side that changed it
            $order = array_values(array_intersect(array_keys($n), array_keys($w))) === array_values(array_intersect(array_keys($w), array_keys($n))) ? $m : $n;
            $other = $order === $m ? $n : $m;
            $out = [];
            $put = static function (string $k) use (&$out, $w, $m, $n): void {
                if (isset($m[$k], $n[$k])) {
                    $out[$k] = self::merge($w[$k] ?? null, $m[$k], $n[$k]);
                } elseif (!isset($w[$k]) || self::bare($m[$k] ?? $n[$k]) != self::bare($w[$k])) {
                    $out[$k] = $m[$k] ?? $n[$k];
                }
            };
            foreach (array_keys($order) as $k) {
                $put((string)$k);
            }
            foreach (array_keys($other) as $k) {
                if (!isset($out[$k]) && !isset($order[$k])) {
                    $put((string)$k);
                }
            }
            return array_values($out);
        }
        if (($mine && array_is_list($mine)) || ($now && array_is_list($now))) {
            return $now;
        }
        $out = [];
        foreach (array_keys($now + $mine) as $k) {
            $has = [array_key_exists($k, $was), array_key_exists($k, $mine), array_key_exists($k, $now)];
            if ($has[1] && $has[2]) {
                $out[$k] = self::merge($was[$k] ?? null, $mine[$k], $now[$k]);
            } elseif ($has[1] && (!$has[0] || $mine[$k] !== $was[$k])) {
                $out[$k] = $mine[$k];
            } elseif ($has[2] && (!$has[0] || $now[$k] !== $was[$k])) {
                $out[$k] = $now[$k];
            }
        }
        return $out;
    }

    /**
     * A window reports in.
     * @param string $at the line it is working on, or ''
     * @param int $front 1: it shows the Word file itself, 2: it is making a finished file
     * @param string $do '' | 'want' the Word file, please | 'give' it is free now | 'bye' this window closes | 'none' it needs no Word file
     *                   'enter' before it opens the job | 'wait' it stands outside and asks whether the job is free
     * @return array{people:array,lead:bool,ask:bool,busy:string} and 'locked' when somebody else has the job, 'knock' when somebody waits for it
     */
    public function seen(string $jobId, string $uid, string $win, string $at, int $front, string $do): array {
        $now = time();
        $rows = $this->rows($jobId);
        foreach ($rows as $w => $r) {
            if ($r['t'] < $now - 90) {
                $this->db->executeStatement('DELETE FROM `*PREFIX*strata_seen` WHERE `job_id` = ? AND `win` = ?', [$jobId, $w]);
                unset($rows[$w]);
            }
        }
        if ($do === 'bye') {
            $this->db->executeStatement('DELETE FROM `*PREFIX*strata_seen` WHERE `job_id` = ? AND `win` = ?', [$jobId, $win]);
            return ['people' => [], 'lead' => false, 'ask' => false, 'busy' => ''];
        }
        $me = $rows[$win] ?? null;
        $outside = array_filter($rows, static fn ($r) => $r['front'] === self::OUTSIDE);
        $rows = array_diff_key($rows, $outside);
        $knock = [];
        if ($this->access->onePerson()) {
            $in = array_filter($rows, static fn ($r, $w) => $r['uid'] !== $uid && $r['t'] >= $now - self::AWAY, ARRAY_FILTER_USE_BOTH);
            $was = $rows[$win] ?? null;
            $inside = $was && $was['t'] >= $now - self::AWAY && $do !== 'enter' && $do !== 'wait';
            // both are in already (the setting was switched on, or two came at the same moment): the one with the Word file stays, then the first by name of the window
            $first = static fn (array $r, string $w): array => [$r['lead'] ?: PHP_INT_MAX, $w];
            foreach ($inside ? $in : [] as $w => $r) {
                if ($first($was, $win) < $first($r, (string)$w)) {
                    unset($in[$w]);
                }
            }
            if ($in) {
                $this->put($jobId, $win, $uid, '', $now, 0, 0, self::OUTSIDE, $me === null);
                $h = reset($in);
                return ['people' => [], 'lead' => false, 'ask' => false, 'busy' => '', 'locked' => ['name' => $this->access->displayName($h['uid'])]];
            }
            foreach ($outside as $r) {
                if ($r['uid'] !== $uid && $r['t'] >= $now - self::AWAY) {
                    $knock[$r['uid']] = $this->access->displayName($r['uid']);
                }
            }
        }
        if ($do === 'wait') {
            return ['people' => [], 'lead' => false, 'ask' => false, 'busy' => '']; // free
        }
        $want = $do === 'want' ? ($me && $me['want'] ? $me['want'] : $now) : ($do === 'give' || $do === 'none' ? 0 : ($me['want'] ?? 0));
        $lead = $do === 'give' || $do === 'none' ? 0 : ($me['lead'] ?? 0);
        $others = array_filter($rows, static fn ($r, $w) => (string)$w !== $win && $r['t'] >= $now - self::GONE, ARRAY_FILTER_USE_BOTH);
        $has = array_filter($others, static fn ($r) => $r['lead'] > 0);
        $asked = array_filter($others, static fn ($r) => $r['want'] > 0);
        $busy = '';
        $wait = false;
        foreach ($has as $w => $r) {
            // two windows took it at the same moment: the one that was a little earlier keeps it
            if ($lead && [$r['lead'], (string)$w] < [$lead, $win]) {
                $lead = 0;
            }
        }
        if (!$lead && $do !== 'give' && $do !== 'none') {
            if (!$has) {
                // free: the one who asked first gets it, otherwise whoever comes along
                $first = $asked ? min(array_column($asked, 'want')) : PHP_INT_MAX;
                if ($do === 'want' ? $want <= $first : !$asked) {
                    $lead = $now;
                }
            } elseif ($do === 'want') {
                $h = reset($has);
                if ($h['front'] === 1) {
                    $busy = $this->access->displayName($h['uid']);
                    $want = 0;
                } elseif ($h['front'] === 2) {
                    $wait = true; // it is making a finished file: one moment more
                    $want = $now;
                } elseif ($now - $want > self::HAND) {
                    $lead = $now; // it does not answer
                }
            }
        }
        if ($lead) {
            $want = 0;
        }
        $lock = $lead && !($me['lead'] ?? 0);
        if ($lock) {
            $this->db->executeStatement('UPDATE `*PREFIX*strata_seen` SET `lead` = 0 WHERE `job_id` = ? AND `win` <> ?', [$jobId, $win]);
        }
        $this->put($jobId, $win, $uid, $at, $now, $lead, $want, $front, $me === null);
        $people = [];
        foreach ($others as $w => $r) {
            $people[] = ['name' => $this->access->displayName($r['uid']), 'uid' => $r['uid'], 'at' => $r['at_line'], 'word' => $r['front'] === 1, 'win' => substr(sha1((string)$w), 0, 8)];
        }
        return ['people' => $people, 'lead' => $lead > 0, 'ask' => $lead > 0 && (bool)$asked && $front === 0, 'busy' => $busy] + ($wait ? ['wait' => true] : []) + ($knock ? ['knock' => array_values($knock)] : []);
    }

    private function put(string $jobId, string $win, string $uid, string $at, int $t, int $lead, int $want, int $front, bool $new): void {
        $vals = [$uid, mb_substr($at, 0, 60), $t, $lead, $want, $front, $jobId, $win];
        if ($this->db->executeStatement('UPDATE `*PREFIX*strata_seen` SET `uid` = ?, `at_line` = ?, `t` = ?, `lead` = ?, `want` = ?, `front` = ? WHERE `job_id` = ? AND `win` = ?', $vals) === 0 && $new) {
            try {
                $this->db->executeStatement('INSERT INTO `*PREFIX*strata_seen` (`uid`, `at_line`, `t`, `lead`, `want`, `front`, `job_id`, `win`) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', $vals);
            } catch (\Throwable $e) {
                // the same window reported in twice at once
            }
        }
    }

    /** Which jobs are open right now, and by whom (without the one who asks). @return array<string,string[]> */
    public function open(string $uid): array {
        $q = $this->db->getQueryBuilder();
        $q->selectDistinct(['job_id', 'uid'])->from('strata_seen')
            ->where($q->expr()->gte('t', $q->createNamedParameter(time() - self::AWAY, IQueryBuilder::PARAM_INT)))
            ->andWhere($q->expr()->neq('front', $q->createNamedParameter(self::OUTSIDE, IQueryBuilder::PARAM_INT)))
            ->andWhere($q->expr()->neq('uid', $q->createNamedParameter($uid)));
        $r = $q->executeQuery();
        $out = [];
        while ($x = $r->fetch()) {
            $out[(string)$x['job_id']][] = $this->access->displayName((string)$x['uid']);
        }
        $r->closeCursor();
        return $out;
    }

    public function forget(string $jobId): void {
        $this->db->executeStatement('DELETE FROM `*PREFIX*strata_seen` WHERE `job_id` = ?', [$jobId]);
    }

    private function rows(string $jobId): array {
        $q = $this->db->getQueryBuilder();
        $q->select('*')->from('strata_seen')->where($q->expr()->eq('job_id', $q->createNamedParameter($jobId)));
        $r = $q->executeQuery();
        $out = [];
        while ($x = $r->fetch()) {
            $out[(string)$x['win']] = ['uid' => (string)$x['uid'], 'at_line' => (string)$x['at_line'], 't' => (int)$x['t'], 'lead' => (int)$x['lead'], 'want' => (int)$x['want'], 'front' => (int)$x['front']];
        }
        $r->closeCursor();
        return $out;
    }
}
