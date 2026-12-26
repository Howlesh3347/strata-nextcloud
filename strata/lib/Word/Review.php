<?php
declare(strict_types=1);

namespace OCA\Strata\Word;

/**
 * Reads the finished report the way a reviewer gets it, line by line with its numbers, and finds what can be found without an
 * opinion: leftovers, missing pictures, references that lead nowhere, dates that cannot be, slips in the layout. What needs
 * judgement (does the conclusion follow, does a photograph show what it says) is left to the Analysis Module and the engineer.
 */
class Review {
    private const NOTE = '/\[(?!sic\])(?:(?:INSERT|NOTE|SELECT|PASTE|CONFIRM|ADDED|STANDARD SLOT|ANSWER)\b[^\]]*|[A-Z][A-Z0-9 ,.\'’\-\/&?:]{9,})\]/u';
    private const STREET = 'Street|St|Road|Rd|Avenue|Ave|Drive|Dr|Court|Ct|Crescent|Cres|Place|Pl|Lane|Ln|Parade|Pde|Terrace|Tce|Way|Close|Cl|Boulevard|Bvd|Highway|Hwy|Circuit|Cct|Esplanade|Grove|Gr';

    /** @return list<array{n:string,k:string,t:string,p:\DOMElement}> number, kind, words, the paragraph */
    public static function lines(Docx $d): array {
        [$names] = $d->styles();
        $sty = [];
        foreach (Docx::kids($d->xml('word/styles.xml')?->documentElement, 'style') as $s) {
            $np = Docx::kid(Docx::kid($s, 'pPr'), 'numPr');
            $sty[Docx::val($s, 'styleId')] = [Docx::val(Docx::kid($np, 'numId')), Docx::val(Docx::kid($np, 'ilvl')) ?: '0', Docx::val(Docx::kid($s, 'basedOn')), $np !== null];
        }
        $abs = $num = [];
        $nx = $d->xml('word/numbering.xml')?->documentElement;
        foreach (Docx::kids($nx, 'abstractNum') as $a) {
            foreach (Docx::kids($a, 'lvl') as $l) {
                $abs[Docx::val($a, 'abstractNumId')][Docx::val($l, 'ilvl')] = [Docx::val(Docx::kid($l, 'numFmt')), Docx::val(Docx::kid($l, 'lvlText'))];
            }
        }
        foreach (Docx::kids($nx, 'num') as $n) {
            $num[Docx::val($n, 'numId')] = $abs[Docx::val(Docx::kid($n, 'abstractNumId'))] ?? [];
        }
        $out = [];
        $sec = $pt = $sub = $let = 0;
        $front = true;
        $listWas = '';
        $rows = [];
        foreach (Docx::all($d->body(), 'p') as $p) {
            if (Docx::up($p, 'Fallback', Docx::MC) || Docx::up($p, 'txbxContent')) {
                continue;
            }
            $pp = Docx::kid($p, 'pPr');
            $id = Docx::val(Docx::kid($pp, 'pStyle'));
            $name = $names[$id] ?? '';
            $t = trim((string)preg_replace('/\s+/u', ' ', self::words($p)));
            if (preg_match('/^toc/', $name)) {
                if ($t !== '' && $name !== 'toc heading') {
                    $out[] = ['n' => '', 'k' => 'toc', 't' => $t, 'p' => $p];
                }
                continue;
            }
            $h1 = $name === 'heading 1';
            $front = $front && !$h1;
            if ($h1) {
                if ($t !== '') {
                    $sec++;
                    $pt = $sub = $let = 0;
                    $out[] = ['n' => $sec . '.', 'k' => 'h1', 't' => $t, 'p' => $p];
                }
                continue;
            }
            if (preg_match('/^APPENDIX\s*[A-Z]\b/', $t)) {
                $front = false;
                $out[] = ['n' => '', 'k' => 'app', 't' => (string)preg_replace('/^(APPENDIX\s*[A-Z])\s*/', '$1 ', $t), 'p' => $p];
                continue;
            }
            $cell = Docx::up($p, 'tc');
            if ($cell && !$front) {
                if (preg_match('/^Photograph\s*\d+\s*:/', $t)) {
                    $out[] = ['n' => '', 'k' => 'photo', 't' => $t, 'p' => $p];
                } elseif ($t !== '') {
                    $tr = Docx::up($p, 'tr');
                    $key = spl_object_id($tr);
                    if (isset($rows[$key])) {
                        $out[$rows[$key][0]]['t'] .= ($rows[$key][1]->isSameNode($cell) ? ' ' : ' | ') . $t;
                        $rows[$key][1] = $cell;
                    } else {
                        $rows[$key] = [count($out), $cell, $tr];
                        $out[] = ['n' => '', 'k' => 'row', 't' => $t, 'p' => $p];
                    }
                }
                continue;
            }
            $np = Docx::kid($pp, 'numPr');
            $nid = Docx::val(Docx::kid($np, 'numId'));
            $lvl = Docx::val(Docx::kid($np, 'ilvl')) ?: '0';
            for ($s = $id, $i = 0; $nid === '' && $s !== '' && isset($sty[$s]) && $i < 9; $i++, $s = $sty[$s][2]) {
                if ($sty[$s][3]) {
                    $nid = $sty[$s][0];
                    $lvl = Docx::kid($np, 'ilvl') ? $lvl : $sty[$s][1];
                }
            }
            [$fmt, $tx] = $nid !== '' && $nid !== '0' ? ($num[$nid][$lvl] ?? ['', '']) : ['', ''];
            $k = $front ? 'cover' : (str_starts_with($name, 'heading') ? 'h3' : ($name === 'caption' || preg_match('/^Figure\s+\d+\s*:/', $t) ? 'cap' : 'u'));
            $n = '';
            if ($k === 'u' && $tx !== '') {
                if ($fmt === 'bullet') {
                    [$n, $k] = ['•', 'b'];
                } elseif ($fmt === 'lowerLetter') {
                    $let = $listWas === 'a' ? $let + 1 : 1;
                    [$n, $k] = [chr(96 + min(26, $let)) . ')', 'a'];
                } elseif (str_contains($tx, '%1.%2')) {
                    $pt++;
                    $sub = 0;
                    [$n, $k] = [$sec . '.' . $pt . '.', 'n'];
                } else {
                    $sub++;
                    [$n, $k] = ['(' . $sub . ')', 'n2'];
                }
            }
            $listWas = $k;
            if ($t === '' && !in_array($k, ['n', 'n2', 'a', 'b'], true)) {
                if (Docx::all($p, 'blip', Docx::A) && !$front) {
                    $out[] = ['n' => '', 'k' => 'pic', 't' => '', 'p' => $p];
                }
                continue;
            }
            $out[] = ['n' => $n, 'k' => $k, 't' => $t, 'p' => $p];
        }
        return $out;
    }

    private static function words(\DOMElement $p): string {
        $o = '';
        foreach (Docx::all($p, 'r') as $r) {
            if (Docx::up($r, 'txbxContent') || Docx::up($r, 'Fallback', Docx::MC)) {
                continue;
            }
            foreach (Docx::kids($r) as $x) {
                $o .= $x->localName === 't' ? $x->textContent : (in_array($x->localName, ['br', 'tab'], true) ? ' ' : '');
            }
        }
        return $o;
    }

    /** The report as plain text, each line with the number it has in Word. */
    public static function text(array $lines): string {
        $o = [];
        foreach ($lines as $l) {
            $o[] = match ($l['k']) {
                'h1', 'app' => "\n## " . trim($l['n'] . ' ' . $l['t']),
                'h3' => "\n### " . $l['t'],
                'toc' => 'Contents: ' . $l['t'],
                'cover' => 'Front: ' . $l['t'],
                'row' => '| ' . $l['t'] . ' |',
                'pic' => '[picture]',
                default => trim($l['n'] . ' ' . ($l['t'] !== '' ? $l['t'] : '[EMPTY]')),
            };
        }
        return trim(implode("\n", $o));
    }

    /**
     * @param array{address?:string,no?:string,prefix?:string,f?:array<string,string>,today?:string} $c what the job says
     * @return list<array{level:string,where:string,what:string}> level 'fix' for what is wrong, 'look' for what may be meant
     */
    public static function check(Docx $d, array $lines, array $c): array {
        $o = [];
        $say = static function (string $lv, string $w, string $t) use (&$o): void {
            $o[] = ['level' => $lv, 'where' => $w, 'what' => $t];
        };
        // where a line is, in words
        $in = 'Front pages';
        $at = [];
        foreach ($lines as $i => $l) {
            if ($l['k'] === 'h1' || $l['k'] === 'app') {
                $in = trim($l['n'] . ' ' . mb_convert_case($l['t'], MB_CASE_TITLE));
            }
            $at[$i] = match (true) {
                $l['k'] === 'n' => $l['n'] . ' ',
                $l['k'] === 'photo' => (string)preg_replace('/:.*$/', '', $l['t']),
                $l['k'] === 'toc' => 'Contents',
                default => $in,
            };
            $at[$i] = trim($at[$i], ' .');
        }
        $cut = static fn (string $t, int $n = 90): string => mb_strlen($t) > $n ? rtrim(mb_substr($t, 0, $n)) . '…' : $t;
        $list = static function (array $l): string {
            $l = array_values(array_unique($l));
            return implode(', ', array_slice($l, 0, 12)) . (count($l) > 12 ? ' and ' . (count($l) - 12) . ' more' : '');
        };

        // ---- left over from the template or from drafting ----
        $hold = [];
        foreach ($lines as $i => $l) {
            $t = $l['t'];
            if ($l['k'] !== 'toc' && preg_match('/\bX[A-Z][A-Za-z]{3,}X\b|X\[[^\]]*\]X?|\bx{4,}\b|\bXX+\b|\bChoose (?:one|an item)\b|\{\{|\}\}/i', $t, $m) && !preg_match('/^x{2,3}$/', $m[0])) {
                $hold[] = [$at[$i], 'Placeholder left: “' . $m[0] . '” in “' . $cut($t) . '”'];
            }
            if (preg_match(self::NOTE, $t, $m)) {
                $say('fix', $at[$i], 'A note to yourselves is still in the report: ' . $cut($m[0], 120));
            } elseif (preg_match('/\b(QUESTION|SUGGESTED):/', $t, $m)) {
                $say('fix', $at[$i], 'Drafting words are still in the report: “' . $cut($t) . '”');
            }
            if ($t === 'OR') {
                $say('fix', $at[$i], 'Two alternatives stand side by side with “OR” between them. Keep one.');
            }
            if ($t === '' && in_array($l['k'], ['n', 'n2', 'a', 'b'], true)) {
                $say('fix', $at[$i], 'An empty point: a number or bullet with nothing behind it.');
            }
        }
        foreach (count($hold) > 12 ? [] : $hold as [$w, $t]) {
            $say('fix', $w, $t);
        }
        if (count($hold) > 12) {
            $say('fix', $list(array_column($hold, 0)), count($hold) . ' lines still have the template’s placeholders. The report is not filled in yet.');
        }
        // the cover is artwork: its words stand in boxes of their own
        $box = [];
        foreach (Docx::all($d->body(), 'p') as $p) {
            if (Docx::up($p, 'txbxContent') && !Docx::up($p, 'Fallback', Docx::MC) && !Docx::all($p, 'txbxContent') && preg_match('/\\bX[A-Z][A-Za-z]{3,}X\\b|\\bChoose (?:one|an item)\\b/i', Para::text($p), $m)) {
                $box[$m[0]] = true;
            }
        }
        foreach (array_keys($box) as $x) {
            $say('fix', 'Cover', 'Placeholder left on the cover: “' . $x . '”');
        }
        $red = $yel = [];
        foreach ($lines as $i => $l) {
            foreach (Docx::all($l['p'], 'r') as $r) {
                $x = trim(implode('', array_map(static fn ($n) => $n->textContent, Docx::kids($r, 't'))));
                if ($x === '' || Docx::up($r, 'txbxContent')) {
                    continue;
                }
                $rp = Docx::kid($r, 'rPr');
                if (strtoupper(Docx::val(Docx::kid($rp, 'color'))) === 'FF0000') {
                    $red[] = $at[$i];
                }
                if (Docx::kid($rp, 'highlight') && Docx::val(Docx::kid($rp, 'highlight')) !== 'none') {
                    $yel[] = $at[$i] . ' (“' . $cut($x, 30) . '”)';
                }
            }
        }
        if ($red) {
            $say('fix', $list($red), 'Red text, which usually marks something still to be checked.');
        }
        if ($yel) {
            $say('look', '', 'Yellow highlighting is left at ' . $list($yel) . '.');
        }

        // ---- pictures and what refers to them ----
        $figs = $phs = [];
        foreach ($lines as $l) {
            if ($l['k'] === 'cap' && preg_match('/^Figure\s+(\d+)/', $l['t'], $m)) {
                $figs[] = (int)$m[1];
            }
            if ($l['k'] === 'photo' && preg_match('/^Photograph\s*(\d+)\s*:\s*(.*)$/u', $l['t'], $m)) {
                $phs[(int)$m[1]] = [$m[2], $l['p']];
            }
        }
        if ($figs && $figs !== range(1, count($figs))) {
            $say('fix', 'Figures', 'The figure numbers run ' . implode(', ', $figs) . '.');
        }
        $used = [];
        $isObs = false;
        foreach ($lines as $i => $l) {
            if ($l['k'] === 'h1') {
                $isObs = (bool)preg_match('/investigation|observation|inspection/i', $l['t']) && !preg_match('/background/i', $l['t']);
            }
            if (!in_array($l['k'], ['n', 'n2', 'a', 'b', 'u'], true)) {
                continue;
            }
            // “Figure 7.2.3” and figures of a standard are somebody else's
            if (preg_match_all('/\bFigures?\s+(\d+)(?!\.?\d)(?!\s*(?:of|from|in)\s+(?:AS|NCC|the\s+(?:NCC|Standard|BCA)))/u', $l['t'], $m)) {
                foreach ($m[1] as $x) {
                    if (!in_array((int)$x, $figs, true)) {
                        $say('fix', $at[$i], 'Refers to Figure ' . $x . ', which is not in the report.');
                    }
                }
            }
            // photographs named elsewhere: "photograph [77]", "photographs 30 to 41"
            if (!$isObs && $phs && preg_match_all('/\bphotographs?\s*\[?((?:\d+\s*(?:,|-|–|&|and|to)?\s*)+)/iu', $l['t'], $m)) {
                $far = [];
                foreach ($m[1] as $x) {
                    preg_match_all('/\d+/', $x, $r);
                    $far = array_merge($far, array_filter(array_map('intval', $r[0]), static fn ($n) => $n > 0 && $n < 1000 && !isset($phs[$n])));
                }
                if ($far) {
                    $say('fix', $at[$i], 'Refers to photograph ' . $list(array_unique($far)) . ', which is not in Appendix A.');
                }
            }
            if ($isObs && preg_match('/\[([\d\s,\-–&and]+)\]\.?$/u', $l['t'], $m) && !preg_match('/^\[1\], \[2\]/', $l['t'])) {
                foreach (preg_split('/[,&]|and/', $m[1]) as $x) {
                    if (preg_match('/(\d+)\s*[-–]\s*(\d+)/u', $x, $r) && $r[2] >= $r[1] && $r[2] - $r[1] < 200) {
                        array_push($used, ...range((int)$r[1], (int)$r[2]));
                    } elseif (preg_match('/\d+/', $x, $r)) {
                        $used[] = (int)$r[0];
                    }
                }
            }
        }
        if ($phs && $used) {
            $no = array_diff(array_unique($used), array_keys($phs));
            $free = array_diff(array_keys($phs), $used);
            if ($no) {
                $say('fix', 'Observations', 'Refer to photographs that are not in Appendix A: ' . $list($no) . '.');
            }
            if ($free) {
                $say('look', 'Appendix A', 'No observation refers to photograph ' . $list($free) . '.');
            }
        }
        $bytes = static function (\DOMElement $b) use ($d): string {
            $n = $d->target('word/document.xml', $b->getAttributeNS(Docx::R, 'embed'));
            return $n === null || !isset($d->raw[$n]) ? '' : sha1($d->raw[$n]);
        };
        $grey = sha1((string)@file_get_contents(__DIR__ . '/../../img/no-photo.jpg'));
        $same = $none = $brk = [];
        foreach ($phs as $n => [$cap, $p]) {
            $tr = Docx::up($p, 'tr');
            for ($up = $tr?->previousSibling; $up && !Docx::is($up, 'tr'); $up = $up->previousSibling);
            $b = $up instanceof \DOMElement ? Docx::all($up, 'blip', Docx::A)[0] ?? null : null;
            $x = $b ? $bytes($b) : '';
            if ($x === '' || $x === $grey) {
                $none[] = $n;
            } else {
                $same[$x][] = $n;
            }
            foreach ($up instanceof \DOMElement && count($brk) + 1 < count($phs) ? Docx::all($up, 'pageBreakBefore') : [] as $q) {
                if ($n > 1 && !in_array(Docx::val($q), ['0', 'false'], true)) {
                    $brk[] = $n;
                }
            }
        }
        if ($none) {
            $say('fix', 'Appendix A', (count($none) > 1 ? 'Photographs ' : 'Photograph ') . $list($none) . (count($none) > 1 ? ' have' : ' has') . ' no picture.');
        }
        if ($twice = array_filter($same, static fn ($l) => count($l) > 1)) {
            $say('look', 'Appendix A', 'The same picture stands more than once: photographs ' . implode('; ', array_map(static fn ($l) => implode(' and ', $l), $twice)) . '.');
        }
        if ($brk) {
            $say('fix', 'Appendix A', 'Photographs start a new page each, so there is only one on a page.');
        }

        // ---- sections, appendices, contents ----
        $apps = [];
        $heads = array_values(array_filter($lines, static fn ($l) => in_array($l['k'], ['h1', 'app'], true)));
        foreach ($heads as $h) {
            if ($h['k'] === 'app' && preg_match('/^APPENDIX\s*([A-Z])/', $h['t'], $m)) {
                $apps[] = $m[1];
            }
        }
        if ($apps && $apps !== array_slice(range('A', 'Z'), 0, count($apps))) {
            $say('fix', 'Appendices', 'The appendices are lettered ' . implode(', ', $apps) . '.');
        }
        $quote = false;
        foreach ($lines as $i => $l) {
            $next = $lines[$i + 1]['k'] ?? '';
            if ($l['k'] === 'h1' && in_array($next, ['h1', 'app', ''], true)) {
                $say('fix', $at[$i], 'A section with no text.');
            } elseif ($l['k'] === 'h3' && in_array($next, ['h1', 'h3', 'app', ''], true)) {
                $say('fix', $at[$i], 'The heading “' . $cut($l['t'], 60) . '” has nothing under it.');
            } elseif ($l['k'] === 'app' && in_array($next, ['app', 'h1', ''], true)) {
                $say('fix', $at[$i], 'There is only the title: no drawing, photograph or text.');
            }
            if (in_array($l['k'], ['n', 'n2', 'a', 'b', 'u'], true) && preg_match_all('/\bAppendix\s+([A-Z])\b(?!\s*(?:of|to|in)\s+(?:AS|the\s+(?:NCC|Standard)))/u', $l['t'], $m)) {
                foreach (array_diff($m[1], $apps) as $x) {
                    $say('look', $at[$i], 'Refers to Appendix ' . $x . ', which this report does not have.');
                }
            }
        }
        $toc = [];
        foreach ($lines as $l) {
            if ($l['k'] === 'toc' && preg_match('/^(?:\d+\.\s*)?(.*?)\s*(\d+)$/u', $l['t'], $m)) {
                $toc[] = [trim($m[1]), (int)$m[2]];
            }
        }
        $flat = static fn (string $x): string => preg_replace('/[^a-z0-9]/', '', strtolower($x));
        if ($toc && array_map(static fn ($x) => $flat($x[0]), $toc) !== array_map(static fn ($h) => $flat($h['t']), $heads)) {
            $say('fix', 'Contents', 'The contents list and the headings are not the same: ' . $list(array_column($toc, 0)) . '. In Word: right-click the list, Update Field.');
        }
        for ($i = 1; $i < count($toc); $i++) {
            if ($toc[$i][1] < $toc[$i - 1][1]) {
                $say('fix', 'Contents', 'The page numbers in the contents list go backwards at “' . $toc[$i][0] . '”.');
                break;
            }
        }

        // ---- wording that stands out ----
        $seen = $dot = [];
        foreach ($lines as $i => $l) {
            if (!in_array($l['k'], ['n', 'n2', 'a', 'b', 'u'], true)) {
                continue;
            }
            if (preg_match('/\b(?!(?:that|had|is|do|very)\b)([a-z]{2,})\s+\1\b/iu', $l['t'], $m)) {
                $say('fix', $at[$i], 'A word twice: “' . $m[0] . '”.');
            }
            $k = $flat($l['t']);
            if (strlen($k) > 45 && isset($seen[$k])) {
                $say('look', $at[$i], 'The same sentence also stands at ' . $seen[$k] . ': “' . $cut($l['t'], 70) . '”');
            }
            $seen[$k] ??= $at[$i];
            $open = $quote;
            $quote = $quote ? !preg_match('/[”"]/u', $l['t']) : substr_count($l['t'], '“') > substr_count($l['t'], '”');
            if ($l['k'] === 'n' && !$open && !$quote && mb_strlen($l['t']) > 40 && !preg_match('/[.:;,?!”"’)\]]$/u', $l['t'])) {
                $dot[] = $at[$i];
            }
        }
        if ($dot) {
            $say('look', $list($dot), 'No full stop at the end.');
        }

        // ---- facts that cannot both be true ----
        $f = $c['f'] ?? [];
        $day = static function (?string $v): ?int {
            $v = trim((string)$v);
            $x = preg_match('~^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$~', $v, $m) ? mktime(12, 0, 0, (int)$m[2], (int)$m[1], (int)$m[3]) : ($v !== '' && preg_match('/\d{4}/', $v) ? strtotime($v . ' 12:00') : false);
            return $x === false ? null : $x;
        };
        $months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
        foreach ($f as $k => $v) {
            if (is_string($v) && preg_match('~^\s*(\d{1,2})[/.](\d{1,2})[/.](\d{4})\s*$~', $v, $m) && !checkdate((int)$m[2], (int)$m[1], (int)$m[3])) {
                $say('fix', $k === 'insp_date' || $k === 'dol' ? 'Introduction' : 'Dates', 'There is no such day: ' . trim($v) . '.');
            } elseif (is_string($v) && preg_match('~^\s*(\d{1,2})\s+([A-Z][a-z]+)\s+(\d{4})\s*$~', $v, $m) && ($mo = array_search($m[2], $months, true)) !== false && !checkdate($mo + 1, (int)$m[1], (int)$m[3])) {
                $say('fix', $k === 'insp_date' || $k === 'dol' ? 'Introduction' : 'Dates', 'There is no such day: ' . trim($v) . '.');
            }
        }
        [$insp, $loss, $now] = [$day($f['insp_date'] ?? ''), $day($f['dol'] ?? ''), $day($c['today'] ?? '')];
        if ($insp && $now && $insp > $now) {
            $say('fix', 'Introduction', 'The inspection date (' . $f['insp_date'] . ') is after the date of the report.');
        }
        if ($insp && $loss && $loss > $insp) {
            $say('fix', 'Introduction', 'The date of loss (' . $f['dol'] . ') is after the inspection (' . $f['insp_date'] . ').');
        }
        [$age, $built, $own] = [(int)($f['age'] ?? 0), (int)($f['built_year'] ?? 0), (int)($f['owned_years'] ?? 0)];
        $year = (int)date('Y', $now ?? time());
        if ($age && $built > 1800 && abs($year - $built - $age) > 1) {
            $say('fix', 'Background', "The property is given as $age years old and built in $built. That does not fit with $year.");
        }
        if ($age && $own > $age) {
            $say('look', 'Background', "Owned for $own years, but the property is given as $age years old.");
        }
        $mine = strtolower((string)($c['address'] ?? ''));
        $no = (string)($c['no'] ?? '');
        $pre = (string)($c['prefix'] ?? '');
        $others = [];
        foreach ($lines as $i => $l) {
            if ($pre !== '' && $no !== '' && preg_match_all('/\b' . preg_quote($pre, '/') . '(\d{5,7})\b/', $l['t'], $m)) {
                foreach (array_diff($m[1], [$no]) as $x) {
                    $others[$pre . $x][] = $at[$i];
                }
            }
            if ($mine !== '' && !in_array($l['k'], ['toc', 'row'], true) && preg_match_all('/\b\d+[A-Za-z]?(?:\/\d+)?\s+((?:[A-Z][a-z’\']+\s){1,3})(?:' . self::STREET . ')\b/u', $l['t'], $m)) {
                foreach ($m[1] as $j => $x) {
                    if (!str_contains($mine, strtolower(trim($x)))) {
                        $others[trim($m[0][$j])][] = $at[$i];
                    }
                }
            }
        }
        foreach ($others as $x => $w) {
            $say('look', $list($w), '“' . $x . '” is not this job. Is it meant?');
        }
        usort($o, static fn ($a, $b) => ($a['level'] === 'fix' ? 0 : 1) <=> ($b['level'] === 'fix' ? 0 : 1));
        // where to go when the engineer clicks on it
        foreach ($o as $n => $x) {
            $best = null;
            foreach ($lines as $i => $l) {
                if ($at[$i] !== $x['where'] || $l['k'] === 'toc') {
                    continue;
                }
                $head = mb_substr($l['t'], 0, 40);
                $hit = $head !== '' && str_contains($x['what'], $head);
                if ($best === null || $hit) {
                    $best = $l['p'];
                }
                if ($hit) {
                    break;
                }
            }
            // several places in one finding: the first of them
            foreach ($best ? [] : $lines as $i => $l) {
                if ($l['k'] !== 'toc' && $at[$i] !== '' && $at[$i] !== 'Front pages' && preg_match('/(?:^|[\s,])' . preg_quote($at[$i], '/') . '(?=$|[\s,])/u', $x['where'] !== '' ? $x['where'] : $x['what'])) {
                    $best = $l['p'];
                    break;
                }
            }
            if ($best) {
                $o[$n]['pid'] = Docx::pid($best);
            }
        }
        return array_slice($o, 0, 60);
    }

    /** What is in the report, in numbers. */
    public static function facts(array $lines): array {
        $n = static fn (string ...$k): int => count(array_filter($lines, static fn ($l) => in_array($l['k'], $k, true)));
        return ['sections' => array_values(array_map(static fn ($l) => trim($l['n'] . ' ' . $l['t']), array_filter($lines, static fn ($l) => in_array($l['k'], ['h1', 'app'], true)))), 'figures' => $n('cap'), 'photographs' => $n('photo'), 'points' => $n('n', 'n2', 'a', 'b')];
    }
}
