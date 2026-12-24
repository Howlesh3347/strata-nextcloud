<?php
declare(strict_types=1);

namespace OCA\Strata\Service;

/**
 * Looks over what the Analysis Module sends before it goes into a job: puts loose shapes right, leaves out what the page has
 * no place for, and says so, so that nothing disappears without a word.
 */
class PatchGuard {
    private const TOP = ['f', 'blocks', 'src', 'fig', 'opt', 'off', 'open', 'offWhy', 'job', 'tag', 't', 'docs', 'slot', 'hub', 'version', 'check'];

    /**
     * @param string[] $blocks places the template has for drafted text  @param string[] $parts sections and parts of the template
     * @return array{0:array,1:string[]} the patch, and notes about what was changed or left out
     */
    public static function check(array $p, array $blocks, array $parts): array {
        $say = [];
        if (isset($p['firm'])) {
            unset($p['firm']);
            $say[] = 'firm: left out. Firm and engineer details come from the template.';
        }
        foreach (array_keys($p) as $k) {
            if (!in_array((string)$k, self::TOP, true)) {
                unset($p[$k]);
                $say[] = $k . ': not a part of a patch, left out.';
            }
        }
        foreach (['f', 'blocks', 'src', 'fig', 'opt', 'offWhy', 'job'] as $k) {
            if (isset($p[$k]) && !is_array($p[$k])) {
                unset($p[$k]);
                $say[] = $k . ': has to be an object, left out.';
            }
        }
        if (isset($p['check'])) {
            // findings of the final review: plain words only
            $c = is_array($p['check']) ? $p['check'] : [];
            $txt = static fn ($v, int $n): string => is_scalar($v) ? mb_substr(trim(strip_tags((string)$v)), 0, $n) : '';
            $items = [];
            foreach (is_array($c['items'] ?? null) ? array_slice($c['items'], 0, 40) : [] as $x) {
                if (is_array($x) && $txt($x['what'] ?? '', 600) !== '') {
                    $items[] = ['level' => ($x['level'] ?? '') === 'look' ? 'look' : 'fix', 'where' => $txt($x['where'] ?? '', 80), 'what' => $txt($x['what'], 600), 'fix' => $txt($x['fix'] ?? '', 600)];
                }
            }
            $p['check'] = ['verdict' => $txt($c['verdict'] ?? '', 200), 'items' => $items];
            if (is_array($c['items'] ?? null) && count($items) < count($c['items'])) {
                $say[] = 'check: findings without "what", or more than 40, were left out.';
            }
        }
        foreach ($p['f'] ?? [] as $k => $v) {
            if (str_starts_with((string)$k, '@')) {
                unset($p['f'][$k]);
                $say[] = "f.$k: firm and engineer details come from the template, left out.";
                continue;
            }
            if (is_scalar($v)) {
                $p['f'][$k] = $v = ['v' => (string)$v, 'c' => 'o'];
                $say[] = "f.$k: had no certainty colour, marked \"o\" (check).";
            }
            if (!is_array($v) || !array_key_exists('v', $v) || is_array($v['v'])) {
                unset($p['f'][$k]);
                $say[] = "f.$k: needs {\"v\": text, \"c\": \"g|o|r\"}, left out.";
                continue;
            }
            $p['f'][$k]['v'] = $v['v'] === null ? '' : (string)$v['v'];
            if (!in_array($v['c'] ?? null, ['g', 'o', 'r'], true)) {
                $p['f'][$k]['c'] = 'o';
                $say[] = "f.$k: certainty colour has to be g, o or r, set to \"o\" (check).";
            }
        }
        foreach ($p['blocks'] ?? [] as $k => $html) {
            $key = in_array(strtolower(trim((string)$k)), ['concl', 'conclusions'], true) ? 'c-main' : (string)$k;
            if (!is_string($html)) {
                unset($p['blocks'][$k]);
                $say[] = "blocks.$k: has to be HTML text, left out.";
            } elseif ($key === 'cover') {
                unset($p['blocks'][$k]);
                $say[] = 'blocks.cover: the cover is filled from the values (f), left out.';
            } elseif ($blocks && !in_array($key, $blocks, true) && $key !== 'disc_step1') {
                unset($p['blocks'][$k]);
                $say[] = "blocks.$k: this template has no such section, left out. It has: " . implode(', ', $blocks) . ', disc_step1.';
            }
        }
        foreach ($p['fig'] ?? [] as $k => $v) {
            if (!is_array($v)) {
                unset($p['fig'][$k]);
                $say[] = "fig.$k: has to be an object, left out.";
                continue;
            }
            if (array_key_exists('crop', $v)) {
                $c = is_array($v['crop']) ? array_values($v['crop']) : [];
                $ok = count($c) === 4 && count(array_filter($c, 'is_numeric')) === 4 && $c[0] >= 0 && $c[1] >= 0 && $c[2] <= 1 && $c[3] <= 1 && $c[2] - $c[0] > 0.01 && $c[3] - $c[1] > 0.01;
                if (!$ok) {
                    unset($p['fig'][$k]['crop']);
                    $say[] = "fig.$k.crop: needs [left, top, right, bottom], each from 0 to 1, left out.";
                }
            }
            if (isset($v['labels']) && !is_array($v['labels'])) {
                unset($p['fig'][$k]['labels']);
                $say[] = "fig.$k.labels: has to be a list, left out.";
            }
        }
        foreach (['off', 'open'] as $k) {
            if (!isset($p[$k])) {
                continue;
            }
            $list = array_values(array_filter(is_array($p[$k]) ? $p[$k] : [$p[$k]], 'is_string'));
            $p[$k] = $parts ? array_values(array_intersect($list, $parts)) : $list;
            foreach (array_diff($list, $p[$k]) as $x) {
                $say[] = "$k: this template has no part \"$x\", left out.";
            }
        }
        return [$p, $say];
    }

    /** Anything that could run, load or cover the page is taken out of the text. The rest is left exactly as it came. */
    public static function clean(string $html): string {
        if (!preg_match('~<\s*/?\s*(script|style|iframe|frame|object|embed|link|meta|base|form|input|textarea|select|svg|math|template|img|video|audio|source|picture)\b|[\s"\'/]on[a-z]+\s*=|(javascript|vbscript)\s*:|position\s*:|url\s*\(~i', $html)) {
            return $html;
        }
        $d = new \DOMDocument();
        $was = libxml_use_internal_errors(true);
        $d->loadHTML('<?xml encoding="utf-8"?><div id="strata-clean">' . $html . '</div>', LIBXML_NONET);
        libxml_clear_errors();
        libxml_use_internal_errors($was);
        $root = $d->getElementById('strata-clean');
        if (!$root) {
            return htmlspecialchars(strip_tags($html), ENT_QUOTES);
        }
        $x = new \DOMXPath($d);
        foreach (iterator_to_array($x->query('.//*', $root)) as $e) {
            if (!$e->parentNode) {
                continue;
            }
            if (in_array(strtolower($e->nodeName), ['script', 'style', 'iframe', 'frame', 'object', 'embed', 'link', 'meta', 'base', 'form', 'input', 'textarea', 'select', 'svg', 'math', 'template', 'img', 'video', 'audio', 'source', 'picture'], true)) {
                $e->parentNode->removeChild($e);
                continue;
            }
            foreach (iterator_to_array($e->attributes) as $a) {
                $n = strtolower($a->nodeName);
                $v = (string)$a->nodeValue;
                // a photograph's own frame keeps its picture: that one is put there by the page and points into this job
                $own = $n === 'style' && preg_match('~(^|\s)wimg(\s|$)~', $e->getAttribute('class')) && preg_match('~^[^()]*(url\("?(/[^"()]*)?/apps/strata/api/v1/jobs/[^"()]+/sources/[^"()]+"?\))?[^()]*$~', $v);
                if (str_starts_with($n, 'on') || (in_array($n, ['href', 'src', 'action', 'formaction', 'xlink:href', 'srcdoc'], true)) || preg_match('~(javascript|vbscript)\s*:~i', $v) || ($n === 'style' && !$own && preg_match('~position\s*:|url\s*\(|expression~i', $v))) {
                    $e->removeAttribute($a->nodeName);
                }
            }
        }
        $o = '';
        foreach ($root->childNodes as $c) {
            $o .= $d->saveHTML($c);
        }
        return $o;
    }
}
