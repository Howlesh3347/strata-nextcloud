<?php
declare(strict_types=1);

namespace OCA\Strata\Word;

/**
 * The report's real Word file ("master") is never saved by the online editor.
 * The editor works on a coloured copy ("view"). On save, the editor's copy is compared with the same copy
 * before any typing ("base"), and only the differences are written into the master.
 */
class Engine {
    public const COLOURS = ['g' => '188038', 'o' => 'C26401', 'r' => 'D93025'];
    private const BUILTIN = [
        '{6C3C8BC8-F283-45AE-878A-BAB7291924A1}' => 'docProps/core.xml',
        '{6668398D-A668-4E3E-A5EB-62B293D839F1}' => 'docProps/app.xml',
    ];

    // ---- where sections sit ----

    /** First paragraph ids inside a top-level element. @return string[] */
    private static function idsIn(\DOMElement $e): array {
        if (Docx::is($e, 'p')) {
            return [Docx::pid($e)];
        }
        return array_map([Docx::class, 'pid'], Docx::all($e, 'p'));
    }

    /**
     * Remember which paragraphs start each section, from the template's element ranges.
     * @param array<string,array{0:int,1:int}> $ranges
     */
    public static function marks(Docx $tpl, array $ranges): array {
        $els = Docx::kids($tpl->body());
        $o = [];
        foreach ($ranges as $id => [$a, $b]) {
            $ids = [];
            for ($i = $a; $i <= $b && isset($els[$i]) && count($ids) < 40; $i++) {
                array_push($ids, ...self::idsIn($els[$i]));
            }
            if ($ids) {
                $o[(string)$id] = array_slice($ids, 0, 40);
            }
        }
        return $o;
    }

    /**
     * @param array<string,string[]> $marks the template's lines of each part. '@' holds the lines each part has on the page now:
     *        after pasting over a whole part none of the template's are left
     * @return array<string,\DOMElement[]> top-level elements of each section and part, in the file as it is now
     */
    public static function sections(Docx $d, array $marks): array {
        $els = Docx::kids($d->body());
        $at = [];
        foreach ($els as $i => $e) {
            foreach (self::idsIn($e) as $p) {
                $at[$p] ??= $i;
            }
        }
        $start = [];
        $parts = array_filter((array)($marks['@'] ?? []), 'is_array');
        unset($marks['@']);
        $home = []; // the part a line stands in on the page: a line moved to another part does not tell where its old one starts
        foreach ($parts as $id => $ids) {
            foreach ($ids as $p) {
                if (is_string($p)) {
                    $home[str_starts_with((string)$id, 's-') ? 1 : 0][$p] = (string)$id;
                }
            }
        }
        foreach ($marks as $id => $ids) {
            $here = array_filter(array_map(static fn ($p) => is_string($p) ? $at[$p] ?? null : null, $parts[$id] ?? []), 'is_int');
            if ($here) {
                $start[$id] = min($here);
            }
            foreach ($ids as $p) {
                if (isset($at[$p]) && ($home[str_starts_with((string)$id, 's-') ? 1 : 0][$p] ?? (string)$id) === (string)$id) {
                    if (isset($start[$id]) && $start[$id] <= $at[$p]) {
                        break;
                    }
                    $start[$id] = $at[$p];
                    break;
                }
            }
        }
        $secs = array_filter($start, static fn ($k) => str_starts_with((string)$k, 's-'), ARRAY_FILTER_USE_KEY);
        $last = count($els);
        if ($els && $els[$last - 1]->localName === 'sectPr') {
            $last--;
        }
        $o = [];
        foreach ($start as $id => $a) {
            $end = $last;
            foreach (str_starts_with((string)$id, 's-') ? $secs : $start as $b) {
                if ($b > $a && $b < $end) {
                    $end = $b;
                }
            }
            $o[$id] = array_slice($els, $a, $end - $a);
        }
        return $o;
    }

    /** Take sections out, keeping page breaks and page set-up that the rest of the report depends on. @param string[] $off */
    public static function leaveOut(Docx $d, array $marks, array $off): void {
        if (!$off) {
            return;
        }
        $secs = self::sections($d, $marks);
        $heads = [];
        foreach ($secs as $id => $els) {
            if (str_starts_with((string)$id, 's-') && $els) {
                $heads[spl_object_id($els[0])] = true;
            }
        }
        foreach ($off as $id) {
            $els = $secs[$id] ?? [];
            if (!$els) {
                continue;
            }
            $isSec = str_starts_with($id, 's-');
            $next = end($els)->nextSibling;
            while ($next && !$next instanceof \DOMElement) {
                $next = $next->nextSibling;
            }
            $endsSec = !$isSec && $next && isset($heads[spl_object_id($next)]);
            $stay = [];
            // the contents list finds the next part by a bookmark that stands at the end of this one: it stays
            for ($k = count($els) - 1; $next && $k >= 0 && !(Docx::is($els[$k], 'tbl') || (Docx::is($els[$k], 'p') && trim(Para::text($els[$k])) !== '')); $k--) {
                $own = $els[$k]->localName === 'bookmarkStart' ? [$els[$k]] : Docx::all($els[$k], 'bookmarkStart');
                foreach ($own as $b) {
                    if (!str_starts_with(Docx::val($b, 'name'), '_Toc')) {
                        continue;
                    }
                    $next->parentNode->insertBefore($b, $next);
                    $stay[] = $b;
                    foreach (Docx::all($d->body(), 'bookmarkEnd') as $z) {
                        if (Docx::val($z, 'id') === Docx::val($b, 'id')) {
                            $next->parentNode->insertBefore($z, $next);
                            $stay[] = $z;
                        }
                    }
                }
            }
            $els = array_values(array_filter($els, static fn ($e) => !in_array($e, $stay, true)));
            // the empty lines that push the title of an appendix down its page stand behind the last page break of the part before
            $style = static fn (?\DOMNode $n): string => $n instanceof \DOMElement ? Docx::val(Docx::kid(Docx::kid($n, 'pPr'), 'pStyle')) : '';
            $gap = [];
            for ($k = count($els) - 1; $isSec && $k >= 0; $k--) {
                if (Docx::is($els[$k], 'p') && trim(Para::text($els[$k])) === '' && !Docx::all($els[$k], 'br') && !Docx::all($els[$k], 'sectPr') && !Docx::all($els[$k], 'drawing')) {
                    $gap[] = $els[$k];
                } elseif (!in_array($els[$k]->localName, ['bookmarkStart', 'bookmarkEnd'], true)) {
                    break;
                }
            }
            if ($gap && $style($next) !== '' && in_array($style($next), array_map($style, $gap), true)) {
                $els = array_values(array_filter($els, static fn ($e) => !in_array($e, $gap, true)));
                $next = end($gap);
            }
            foreach ($els as $e) {
                if (!$e->parentNode) {
                    continue;
                }
                if (Docx::is($e, 'p')) {
                    if ($endsSec && trim(Para::text($e)) === '') {
                        foreach (Docx::all($e, 'br') as $b) {
                            if (Docx::val($b, 'type') === 'page') {
                                continue 2;
                            }
                        }
                    }
                    $pp = Docx::kid($e, 'pPr');
                    if (Docx::kid($pp, 'sectPr')) {
                        foreach (Docx::kids($e) as $c) {
                            if ($c !== $pp) {
                                Docx::drop($c);
                            }
                        }
                        continue;
                    }
                }
                if (Docx::all($e, 'sectPr')) {
                    continue;
                }
                Docx::drop($e);
            }
            // the page break before the part and the one after it now stand together: one is enough
            $brk = static fn (?\DOMNode $n) => Docx::is($n, 'p') && trim(Para::text($n)) === '' && !Docx::all($n, 'drawing') && !Docx::all($n, 'sectPr') && array_filter(Docx::all($n, 'br'), static fn ($b) => Docx::val($b, 'type') === 'page');
            $at = $next && $next->parentNode ? $next->previousSibling : null;
            // bookmarks that stayed can stand between the two
            $mark = static fn (?\DOMNode $n) => $n && (!$n instanceof \DOMElement || in_array($n->localName, ['bookmarkStart', 'bookmarkEnd'], true));
            while ($mark($at)) {
                $at = $at->previousSibling;
            }
            $up = $at?->previousSibling;
            while ($mark($up)) {
                $up = $up->previousSibling;
            }
            if ($brk($at) && $brk($up)) {
                Docx::drop($at);
            }
            if (!$next || Docx::is($next, 'sectPr')) {
                self::tail($d);
            }
        }
        $d->touch('word/document.xml');
    }

    /** The last part was taken out: no empty pages at the end. */
    private static function tail(Docx $d): void {
        $els = Docx::kids($d->body());
        for ($i = count($els) - 1; $i > 0; $i--) {
            $e = $els[$i];
            if (in_array($e->localName, ['sectPr', 'bookmarkStart', 'bookmarkEnd'], true)) {
                continue;
            }
            for ($up = $i - 1; $up > 0 && in_array($els[$up]->localName, ['bookmarkStart', 'bookmarkEnd'], true); $up--);
            if (!Docx::is($e, 'p') || trim(Para::text($e)) !== '' || Docx::all($e, 'drawing') || Docx::all($e, 'pict') || Docx::all($e, 'sectPr') || !Docx::is($els[$up], 'p')) {
                return;
            }
            Docx::drop($e);
        }
    }

    /** The contents list of the finished file: parts that were taken out leave it, and the numbers close up. */
    public static function contents(Docx $d, array $pages = []): void {
        $doc = $d->xml('word/document.xml');
        $marks = [];
        foreach (Docx::all($doc, 'bookmarkStart') as $b) {
            $marks[Docx::val($b, 'name')] = $b;
        }
        $n = 0;
        foreach (Docx::all($doc, 'hyperlink') as $h) {
            $a = Docx::val($h, 'anchor');
            if (!str_starts_with($a, '_Toc') || !($p = Docx::up($h, 'p')) || !str_starts_with(strtolower(Docx::val(Docx::kid(Docx::kid($p, 'pPr'), 'pStyle'))), 'toc')) {
                continue;
            }
            $head = isset($marks[$a]) ? Docx::up($marks[$a], 'p') : null;
            // the appendices have their bookmark just before the heading
            for ($q = $head || !isset($marks[$a]) ? null : $marks[$a]->nextSibling; $q && !$head; $q = $q->nextSibling) {
                if (Docx::is($q, 'tbl')) {
                    break;
                }
                $head = Docx::is($q, 'p') && trim(Para::text($q)) !== '' ? $q : null;
            }
            if (!$head) {
                // the first line also starts the list's field and the last may end it: those stay
                Docx::drop($h);
                if (!Docx::all($p, 'fldChar')) {
                    Docx::drop($p);
                }
                continue;
            }
            $words = [];
            $num = null;
            $ref = false;
            foreach (Docx::all($h, 'r') as $r) {
                $ref = $ref || Docx::kid($r, 'fldChar');
                foreach (Docx::kids($r, 't') as $x) {
                    $ref ? $num = $x : $words[] = $x;
                }
            }
            $page = $pages[Docx::pid($head)] ?? 0;
            if ($num && $page > 0) {
                Docx::setT($num, (string)(int)$page);
            }
            $t = $words[0] ?? null;
            $title = trim((string)preg_replace('/\s+/u', ' ', Para::text($head)));
            $from = $t && preg_match('/^\d+\.$/', trim($t->textContent)) ? 1 : 0;
            foreach ($title !== '' ? array_slice($words, $from) : [] as $i => $x) {
                Docx::setT($x, $i ? '' : $title);
                Docx::drop(Docx::kid(Docx::kid($x->parentNode, 'rPr'), 'highlight'));
            }
            if ($t && preg_match('/^\d+\.$/', trim($t->textContent)) && Docx::val(Docx::kid(Docx::kid($p, 'pPr'), 'pStyle')) === 'TOC1') {
                Docx::setT($t, ++$n . '.');
            }
        }
        $d->touch('word/document.xml');
    }

    /**
     * Points under a heading are numbered (1), (2), (3) and start again under the next heading, as Simplified View shows them.
     * @param list<list<string>> $groups paragraph ids, one list per heading
     */
    public static function lists(Docx $m, array $groups): void {
        $part = 'word/document.xml';
        $at = [];
        foreach (Docx::all($m->xml($part), 'p') as $p) {
            $at[Docx::pid($p)] ??= $p;
        }
        $num = static fn (?\DOMElement $p) => Docx::kid(Docx::kid($p, 'pPr'), 'numPr');
        $id = static fn (?\DOMElement $p) => Docx::val(Docx::kid($num($p), 'numId'));
        $used = [];
        $last = null;
        foreach ($groups as $g) {
            $ps = array_values(array_filter(array_map(static fn ($i) => $at[(string)$i] ?? null, $g), static fn ($p) => $p && $num($p)));
            if (!$ps) {
                continue;
            }
            $ref = null;
            foreach ($ps as $p) {
                if (!isset($used[$id($p)])) {
                    $ref = $p;
                    break;
                }
            }
            $nid = $ref ? $id($ref) : self::restart($m, $id($last ?? $ps[0]));
            $ref ??= $last ?? $ps[0];
            if ($nid === '') {
                continue;
            }
            $used[$nid] = true;
            $lvl = Docx::val(Docx::kid($num($ref), 'ilvl')) ?: '0';
            $ind = Docx::kid(Docx::kid($ref, 'pPr'), 'ind');
            foreach ($ps as $p) {
                if ($id($p) === $nid && (Docx::val(Docx::kid($num($p), 'ilvl')) ?: '0') === $lvl) {
                    continue;
                }
                $np = $num($p);
                foreach (Docx::kids($np) as $k) {
                    Docx::drop($k);
                }
                $np->appendChild(Docx::mk($p, 'ilvl', ['val' => $lvl]));
                $np->appendChild(Docx::mk($p, 'numId', ['val' => $nid]));
                $pp = Docx::kid($p, 'pPr');
                if ($ind) {
                    self::prop($pp, $ind->cloneNode(true));
                } else {
                    Docx::drop(Docx::kid($pp, 'ind'));
                }
                $m->touch($part);
            }
            $last = $ps[0];
        }
    }

    /** A list made in the editor (dot points, letters...) that the report does not have yet. */
    private static function bringList(Docx $m, Docx $e, string $numId): string {
        static $done = null;
        $done ??= new \WeakMap();
        $done[$m] ??= [];
        if (isset($done[$m][$numId])) {
            return $done[$m][$numId];
        }
        $from = $e->xml('word/numbering.xml')?->documentElement;
        $to = $m->xml('word/numbering.xml')?->documentElement;
        $num = array_values(array_filter(Docx::kids($from, 'num'), static fn ($n) => Docx::val($n, 'numId') === $numId))[0] ?? null;
        $aid = Docx::val(Docx::kid($num, 'abstractNumId'));
        $src = array_values(array_filter(Docx::kids($from, 'abstractNum'), static fn ($n) => Docx::val($n, 'abstractNumId') === $aid))[0] ?? null;
        if (!$src || !$to) {
            return '';
        }
        $a = $to->ownerDocument->importNode($src, true);
        foreach (['nsid', 'tmpl', 'name', 'styleLink', 'numStyleLink'] as $k) {
            foreach (Docx::kids($a, $k) as $x) {
                Docx::drop($x);
            }
        }
        foreach (Docx::all($a, 'pStyle') as $x) {
            Docx::drop($x);
        }
        // the editor writes these in an order Word does not accept
        $order = array_flip(['start', 'numFmt', 'lvlRestart', 'isLgl', 'suff', 'lvlText', 'lvlPicBulletId', 'legacy', 'lvlJc', 'pPr', 'rPr']);
        foreach (Docx::kids($a, 'lvl') as $l) {
            // "not in legal style" is said by leaving it out: some programs only look whether it is there
            foreach (Docx::kids($l, 'isLgl') as $x) {
                if (in_array(Docx::val($x), ['false', '0', 'off'], true)) {
                    Docx::drop($x);
                }
            }
            $k = Docx::kids($l);
            usort($k, static fn ($x, $y) => ($order[$x->localName] ?? 99) <=> ($order[$y->localName] ?? 99));
            foreach ($k as $x) {
                $l->appendChild($x);
            }
            foreach (['pBdr', 'spacing'] as $n) {
                foreach (Docx::kids(Docx::kid($l, 'pPr'), $n) as $x) {
                    $x->attributes->length || $x->firstChild || Docx::drop($x);
                }
            }
        }
        foreach (Docx::all($a, 'rFonts') as $x) {
            foreach (iterator_to_array($x->attributes) as $at) {
                $at->value = str_replace('Selawik', 'Segoe UI', $at->value);
            }
        }
        $abs = $max = 0;
        foreach (Docx::kids($to, 'abstractNum') as $x) {
            $abs = max($abs, (int)Docx::val($x, 'abstractNumId') + 1);
        }
        $nums = Docx::kids($to, 'num');
        foreach ($nums as $x) {
            $max = max($max, (int)Docx::val($x, 'numId') + 1);
        }
        $a->setAttributeNS(Docx::W, 'w:abstractNumId', (string)$abs);
        $a->insertBefore(Docx::mk($to, 'nsid', ['val' => Docx::newPid()]), $a->firstChild);
        $to->insertBefore($a, $nums[0] ?? null);
        $n = Docx::mk($to, 'num', ['numId' => $max]);
        $n->appendChild(Docx::mk($to, 'abstractNumId', ['val' => $abs]));
        $nums ? Docx::after($n, end($nums)) : $to->appendChild($n);
        $m->touch('word/numbering.xml');
        $list = $done[$m];
        $list[$numId] = (string)$max;
        $done[$m] = $list;
        return (string)$max;
    }

    /** The paragraph style that a list in the editor's file belongs to, by its name in the report. '' when it belongs to none. */
    private static function styleOfList(Docx $m, Docx $e, string $numId): string {
        $abs = '';
        foreach (Docx::kids($e->xml('word/numbering.xml')?->documentElement, 'num') as $n) {
            if (Docx::val($n, 'numId') === $numId) {
                $abs = Docx::val(Docx::kid($n, 'abstractNumId'));
            }
        }
        $same = [$numId => true];
        foreach (Docx::kids($e->xml('word/numbering.xml')?->documentElement, 'num') as $n) {
            if ($abs !== '' && Docx::val(Docx::kid($n, 'abstractNumId')) === $abs) {
                $same[Docx::val($n, 'numId')] = true;
            }
        }
        $byName = [];
        foreach (Docx::kids($m->xml('word/styles.xml')?->documentElement, 'style') as $s) {
            $byName[strtolower(Docx::val(Docx::kid($s, 'name')))] = Docx::val($s, 'styleId');
        }
        foreach (Docx::kids($e->xml('word/styles.xml')?->documentElement, 'style') as $s) {
            $np = Docx::kid(Docx::kid($s, 'pPr'), 'numPr');
            $name = strtolower(Docx::val(Docx::kid($s, 'name')));
            if ($np && isset($same[Docx::val(Docx::kid($np, 'numId'))]) && !str_starts_with($name, 'heading') && isset($byName[$name])) {
                return $byName[$name];
            }
        }
        return '';
    }

    /** Dot points typed in Strata where the template has no pattern for them. @param string[] $ids */
    public static function bullets(Docx $m, array $ids): void {
        $ids = array_flip(array_map('strval', $ids));
        $nid = null;
        foreach ($ids ? Docx::all($m->xml('word/document.xml'), 'p') : [] as $p) {
            $pp = Docx::kid($p, 'pPr');
            if (!isset($ids[Docx::pid($p)]) || Docx::kid($pp, 'numPr')) {
                continue;
            }
            $nid ??= self::bulletList($m);
            if (!$nid) {
                return;
            }
            if (!$pp) {
                $pp = Docx::mk($p, 'pPr');
                $p->insertBefore($pp, $p->firstChild);
            }
            $np = Docx::mk($p, 'numPr');
            $np->appendChild(Docx::mk($p, 'ilvl', ['val' => 0]));
            $np->appendChild(Docx::mk($p, 'numId', ['val' => $nid]));
            self::prop($pp, $np);
            // set out the way the firm's finished reports do it: a list paragraph with a round dot
            Docx::drop(Docx::kid($pp, 'ind'));
            if (!Docx::kid($pp, 'pStyle') && isset($m->styles()[0]['ListParagraph'])) {
                self::prop($pp, Docx::mk($p, 'pStyle', ['val' => 'ListParagraph']));
            }
            $m->touch('word/document.xml');
        }
    }

    private static function bulletList(Docx $m): string {
        $root = $m->xml('word/numbering.xml')?->documentElement;
        $abs = $num = 0;
        foreach (Docx::kids($root, 'abstractNum') as $a) {
            $abs = max($abs, (int)Docx::val($a, 'abstractNumId'));
            $mine = Docx::val(Docx::kid($a, 'nsid')) === '5752A7A1';
            $have = $mine ? Docx::val($a, 'abstractNumId') : ($have ?? null);
        }
        foreach (Docx::kids($root, 'num') as $n) {
            $num = max($num, (int)Docx::val($n, 'numId'));
            if (isset($have) && Docx::val(Docx::kid($n, 'abstractNumId')) === $have) {
                return Docx::val($n, 'numId');
            }
        }
        $nums = Docx::kids($root, 'num');
        if (!$nums) {
            return '';
        }
        $a = Docx::mk($root, 'abstractNum', ['abstractNumId' => $abs + 1]);
        $a->appendChild(Docx::mk($root, 'nsid', ['val' => '5752A7A1']));
        $a->appendChild(Docx::mk($root, 'multiLevelType', ['val' => 'hybridMultilevel']));
        $l = Docx::mk($root, 'lvl', ['ilvl' => 0]);
        foreach ([['start', 1], ['numFmt', 'bullet'], ['lvlText', "\u{F0B7}"], ['lvlJc', 'left']] as [$k, $v]) {
            $l->appendChild(Docx::mk($root, $k, ['val' => $v]));
        }
        $pp = Docx::mk($root, 'pPr');
        $pp->appendChild(Docx::mk($root, 'ind', ['left' => 1571, 'hanging' => 360]));
        $l->appendChild($pp);
        $rp = Docx::mk($root, 'rPr');
        $rp->appendChild(Docx::mk($root, 'rFonts', ['ascii' => 'Symbol', 'hAnsi' => 'Symbol', 'hint' => 'default']));
        $l->appendChild($rp);
        $a->appendChild($l);
        $root->insertBefore($a, $nums[0]);
        $n = Docx::mk($root, 'num', ['numId' => $num + 1]);
        $n->appendChild(Docx::mk($root, 'abstractNumId', ['val' => $abs + 1]));
        Docx::after($n, end($nums));
        $m->touch('word/numbering.xml');
        return (string)($num + 1);
    }

    private const PPR = ['pStyle', 'keepNext', 'keepLines', 'pageBreakBefore', 'framePr', 'widowControl', 'numPr', 'suppressLineNumbers', 'pBdr', 'shd', 'tabs', 'suppressAutoHyphens', 'kinsoku', 'wordWrap', 'overflowPunct', 'topLinePunct', 'autoSpaceDE', 'autoSpaceDN', 'bidi', 'adjustRightInd', 'snapToGrid', 'spacing', 'ind', 'contextualSpacing', 'mirrorIndents', 'suppressOverlap', 'jc', 'textDirection', 'textAlignment', 'textboxTightWrap', 'outlineLvl', 'divId', 'cnfStyle', 'rPr', 'sectPr', 'pPrChange'];

    /** Put one paragraph setting in its proper place. */
    private static function prop(\DOMElement $pp, \DOMElement $e): void {
        foreach (Docx::kids($pp, $e->localName) as $x) {
            Docx::drop($x);
        }
        $k = array_search($e->localName, self::PPR, true);
        $ref = null;
        foreach (Docx::kids($pp) as $c) {
            $i = array_search($c->localName, self::PPR, true);
            if ($i !== false && $i > $k) {
                $ref = $c;
                break;
            }
        }
        $pp->insertBefore($e, $ref);
    }

    /** A new list that looks like an existing one and starts at 1. */
    private static function restart(Docx $m, string $numId): string {
        $root = $m->xml('word/numbering.xml')?->documentElement;
        $max = 0;
        $src = null;
        foreach (Docx::kids($root, 'num') as $n) {
            $max = max($max, (int)Docx::val($n, 'numId'));
            if (Docx::val($n, 'numId') === $numId) {
                $src = $n;
            }
        }
        if (!$src) {
            return '';
        }
        $new = Docx::mk($root, 'num', ['numId' => $max + 1]);
        $new->appendChild(Docx::kid($src, 'abstractNumId')->cloneNode(true));
        for ($i = 0; $i < 9; $i++) {
            $o = Docx::mk($root, 'lvlOverride', ['ilvl' => $i]);
            $o->appendChild(Docx::mk($root, 'startOverride', ['val' => 1]));
            $new->appendChild($o);
        }
        $nums = Docx::kids($root, 'num');
        Docx::after($new, end($nums));
        $m->touch('word/numbering.xml');
        return (string)($max + 1);
    }

    /**
     * The template's yellow says "decide this". It goes once the engineer has: words that were replaced, and versions that were
     * picked. It stays on words still as the template has them, on placeholders, and on values that are not sure yet.
     * @param array $spans coloured values by paragraph id  @param array<string,string> $opts versions picked
     * In the finished report ($final) it also goes from wording that is standard: only what is still open keeps it.
     * @param string[] $own paragraphs with yellow the engineer put there  @param string[] $picked1 whole paragraphs that were picked
     */
    public static function specks(Docx $m, Docx $tpl, array $spans = [], array $opts = [], array $own = [], array $picked1 = [], bool $final = false): void {
        $part = 'word/document.xml';
        $runs = static function (\DOMElement $p): array {
            $o = [];
            $on = false;
            foreach (Para::slots($p) as $i => $s) {
                $h = Docx::val(Docx::kid(Docx::kid($s['r'], 'rPr'), 'highlight')) === 'yellow';
                if ($h && $on) {
                    $o[count($o) - 1][1] .= $s['ch'];
                } elseif ($h) {
                    $o[] = [$i, $s['ch']];
                }
                $on = $h;
            }
            return $o;
        };
        $had = [];
        foreach (Docx::all($tpl->xml($part), 'p') as $p) {
            if (($r = $runs($p))) {
                $had[Docx::pid($p)] = array_column($r, 1);
            }
        }
        foreach (Docx::all($m->xml($part), 'p') as $p) {
            $was = $had[Docx::pid($p)] ?? null;
            if ($final && !in_array(Docx::pid($p), $own, true) && !$runs($p)) {
                foreach (Docx::all(Docx::kid(Docx::kid($p, 'pPr'), 'rPr'), 'highlight') as $h) {
                    Docx::drop($h);
                    $m->touch($part);
                }
            }
            // in the finished report no line the engineer added himself keeps yellow it was copied with
            if ((!$was && !$final) || in_array(Docx::pid($p), $own, true)) {
                continue;
            }
            $was ??= [];
            foreach (array_reverse($runs($p)) as [$i, $t]) {
                $open = false;
                $picked = in_array(Docx::pid($p), $picked1, true);
                foreach ($spans[Docx::pid($p)] ?? [] as $s) {
                    if ((int)$s[0] < $i + mb_strlen($t) && (int)$s[0] + mb_strlen((string)$s[1]) > $i) {
                        $open = $open || ($final ? ($s[3] ?? '') === 'r' || (($s[3] ?? '') === 'o' && !in_array($t, $was, true) && !in_array((string)$s[1], $was, true)) : in_array($s[3] ?? '', ['r', 'o'], true));
                        if (preg_match('/^st:o:([^:]+):(.*)$/', (string)$s[2], $x)) {
                            $picked = ($opts[$x[1]] ?? '') !== '' && $opts[$x[1]] === $x[2];
                            $open = $open || !$picked;
                        }
                    }
                }
                if ($open || preg_match('/X[A-Za-z0-9\[\]]+X|\bXX+\b|Choose one/i', $t) || (!$final && in_array($t, $was, true) && !$picked && preg_match('/[\p{L}\p{N}]/u', $t))) {
                    continue;
                }
                Para::format($p, $i, $i + mb_strlen($t), ['highlight' => '']);
                $m->touch($part);
            }
            if ($final && !$runs($p)) {
                foreach (Docx::all(Docx::kid(Docx::kid($p, 'pPr'), 'rPr'), 'highlight') as $h) {
                    Docx::drop($h);
                }
            }
        }
    }

    // ---- the coloured copy ----

    /**
     * @param array<string,list<array{0:int,1:string,2:string,3:string}>> $spans paragraph id => [position, text, tag, colour]
     * @param string[] $off
     */
    public static function view(string $master, array $marks, array $spans, array $off, ?callable $picture = null, string $today = ''): string {
        $d = Docx::load($master);
        // Segoe UI only exists on Windows. The editor's copy uses Selawik, the free font made to the same measurements,
        // so lines and pages break where they do in Word. The report itself keeps Segoe UI.
        foreach ($d->raw as $n => $b) {
            if (preg_match('~^word/(document|header\d*|footer\d*|styles|numbering|fontTable|theme/theme\d+)\.xml$~', $n) && (str_contains($b, '="Segoe UI') || str_contains($b, 'w:val="yellow"'))) {
                $d->put($n, self::fonts($b, false));
            }
        }
        self::leaveOut($d, $marks, $off);
        self::figureNumbers($d);
        self::dates($d, $today);
        self::easeForEditor($d, $picture);
        // in the editor the letter colour says it: green, orange or red. Yellow is left for choices still to be made
        self::unmark($d, $spans, true);
        $id = 990000000;
        foreach ($d->textParts() as $part) {
            foreach (Docx::all($d->xml($part), 'p') as $p) {
                $list = $spans[Docx::pid($p)] ?? null;
                if ($list) {
                    // from the back, so earlier positions stay true
                    usort($list, static fn ($a, $b) => $b[0] <=> $a[0]);
                    foreach ($list as $s) {
                        self::wrap($p, $s, ++$id);
                    }
                    $d->touch($part);
                }
            }
        }
        return $d->bytes();
    }

    /** The template marks what to check in yellow. Once a value is sure (green), its yellow goes. */
    public static function unmark(Docx $d, array $spans, bool $coloured = false): void {
        foreach ($d->textParts() as $part) {
            foreach (Docx::all($d->xml($part), 'p') as $p) {
                foreach ($spans[Docx::pid($p)] ?? [] as $s) {
                    if ($coloured ? ($s[3] ?? '') === '' : ($s[3] ?? '') !== 'g' || !str_starts_with((string)$s[2], 'st:f:')) {
                        continue;
                    }
                    $sl = Para::slots($p);
                    $want = Para::norm((string)$s[1]);
                    $n = mb_strlen($want);
                    $all = Para::str($sl);
                    $at = mb_substr($all, (int)$s[0], $n) === $want ? (int)$s[0] : mb_strpos($all, $want);
                    if ($n === 0 || $at === false) {
                        continue;
                    }
                    foreach (array_slice($sl, $at, $n) as $x) {
                        if (Docx::kid(Docx::kid($x['r'], 'rPr'), 'highlight')) {
                            Para::format($p, $at, $at + $n, ['highlight' => '']);
                            $d->touch($part);
                            break;
                        }
                    }
                }
            }
        }
    }

    private static function fonts(string $xml, bool $back): string {
        $a = ['="Segoe UI"', '="Segoe UI Semibold"', '="Segoe UI Light"', '="Segoe UI Semilight"'];
        $b = ['="Selawik"', '="Selawik Semibold"', '="Selawik Light"', '="Selawik Semilight"'];
        // yellow behind white text cannot be read when the editor is set to dark: its copy uses the darker yellow
        $a[] = '<w:highlight w:val="yellow"/>';
        $b[] = '<w:highlight w:val="darkYellow"/>';
        return $back ? str_replace($b, $a, $xml) : str_replace($a, $b, $xml);
    }

    private static function wrap(\DOMElement $p, array $s, int $id): void {
        [$from, $text, $tag, $col] = array_values($s) + [0, '', '', ''];
        $sl = Para::slots($p);
        $all = Para::str($sl);
        $len = mb_strlen($text);
        if ($len === 0) {
            return;
        }
        if (mb_substr($all, $from, $len) !== Para::norm($text)) {
            $best = null;
            for ($at = 0; ($at = mb_strpos($all, Para::norm($text), $at)) !== false; $at++) {
                if ($best === null || abs($at - $from) < abs($best - $from)) {
                    $best = $at;
                }
            }
            if ($best === null) {
                return;
            }
            $from = $best;
        }
        $in = array_slice($sl, $from, $len);
        if (array_filter($in, static fn ($x) => $x['s'] !== '')) {
            return;
        }
        $hex = self::COLOURS[$col] ?? null;
        $sd = $in[0]['sd'];
        $same = !array_filter($in, static fn ($x) => $x['c'] !== $in[0]['c']);
        if ($sd && $same) {
            $whole = count(array_filter($sl, static fn ($x) => $x['c'] === $in[0]['c'])) === $len;
            if ($whole) {
                // the template already has a control around exactly this value: just label it
                $pr = Docx::kid($sd, 'sdtPr');
                foreach (Docx::kids($pr, 'tag') as $x) {
                    Docx::drop($x);
                }
                $t = Docx::mk($pr, 'tag', ['val' => $tag]);
                $ref = Docx::kid($pr, 'id');
                $pr->insertBefore($t, $ref);
                $hex && Para::format($p, $from, $from + $len, ['color' => $hex]);
                return;
            }
        }
        if (!$same) {
            $hex && Para::format($p, $from, $from + $len, ['color' => $hex]);
            return;
        }
        if ($hex) {
            Para::format($p, $from, $from + $len, ['color' => $hex]);
        } else {
            Para::format($p, $from, $from + $len, []);
        }
        $sl = Para::slots($p);
        $first = $sl[$from]['r'];
        $lastRun = $sl[$from + $len - 1]['r'];
        if ($first->parentNode !== $lastRun->parentNode) {
            return;
        }
        if (Docx::is($first->parentNode, 'sdtContent') && Docx::kid(Docx::kid($first->parentNode->parentNode, 'sdtPr'), 'text')) {
            return;
        }
        $w = Docx::mk($p, 'sdt');
        $pr = Docx::mk($p, 'sdtPr');
        $pr->appendChild(Docx::mk($p, 'alias', ['val' => 'strata']));
        $pr->appendChild(Docx::mk($p, 'tag', ['val' => $tag]));
        $pr->appendChild(Docx::mk($p, 'id', ['val' => $id]));
        $c = Docx::mk($p, 'sdtContent');
        $first->parentNode->insertBefore($w, $first);
        $w->appendChild($pr);
        $w->appendChild($c);
        for ($r = $first; $r; $r = $nx) {
            $nx = $r === $lastRun ? null : $r->nextSibling;
            $c->appendChild($r);
        }
    }

    /** A copy to be drawn as pictures: what the editor draws wrongly is eased first, so that nobody takes it for a fault. */
    public static function toDraw(string $bytes, ?callable $picture): string {
        $d = Docx::load($bytes);
        self::easeForEditor($d, $picture);
        return $d->bytes();
    }

    /** Three template details online editors draw wrongly. Only the editor's copy gets these. */
    private static function easeForEditor(Docx $d, ?callable $picture): void {
        $doc = $d->xml('word/document.xml');
        foreach (Docx::all($doc, 'sdt') as $s) {
            if (!Docx::is($s->parentNode, 'tr')) {
                continue;
            }
            $tcs = Docx::kids(Docx::kid($s, 'sdtContent'), 'tc');
            $ps = count($tcs) === 1 ? Docx::kids($tcs[0], 'p') : [];
            if (count($ps) !== 1) {
                continue;
            }
            $s->parentNode->replaceChild($tcs[0], $s);
            $p = $ps[0];
            $n = Docx::mk($p, 'sdt');
            $n->appendChild(Docx::kid($s, 'sdtPr'));
            $c = Docx::mk($p, 'sdtContent');
            $n->appendChild($c);
            foreach (Docx::kids($p) as $k) {
                if ($k->localName !== 'pPr') {
                    $c->appendChild($k);
                }
            }
            $p->appendChild($n);
            $d->touch('word/document.xml');
        }
        // Word lets blanks at the end of a line hang over; this editor puts them on lines of their own, which makes the
        // header taller and moves every page
        foreach ($d->textParts() as $part) {
            if (!str_starts_with($part, 'word/header') && !str_starts_with($part, 'word/footer')) {
                continue;
            }
            foreach (Docx::all($d->xml($part), 'p') as $p) {
                $sl = Para::slots($p);
                for ($i = count($sl) - 1; $i >= 0 && $sl[$i]['ch'] === ' ' && $sl[$i]['n']->localName === 't'; $i--) {
                    $t = $sl[$i]['n'];
                    if (trim($t->textContent) === '') {
                        $t->parentNode?->removeChild($t);
                        $d->touch($part);
                        $i -= mb_strlen($t->textContent) - 1;
                    } else {
                        break;
                    }
                }
            }
        }
        // this editor leaves out "start on a new page" inside a table, and "keep with next" there gives each row its own page
        foreach (Docx::kids($d->body(), 'tbl') as $t) {
            foreach (Docx::all($t, 'p') as $i => $p) {
                $pp = Docx::kid($p, 'pPr');
                if ($i === 0 && ($b = Docx::kid($pp, 'pageBreakBefore'))) {
                    Docx::drop($b);
                    $n = Docx::mk($p, 'p');
                    $r = Docx::mk($p, 'r');
                    $r->appendChild(Docx::mk($p, 'br', ['type' => 'page']));
                    $n->appendChild($r);
                    $t->parentNode->insertBefore($n, $t);
                    Docx::setPid($n, '00F0FFFF');
                    $d->touch('word/document.xml');
                }
                $h = Docx::kid(Docx::kid(Docx::up($p, 'tr'), 'trPr'), 'trHeight');
                if (($k = Docx::kid($pp, 'keepNext')) && Docx::val($h, 'hRule') === 'exact') {
                    Docx::drop($k);
                    // lines here are a hair taller than Word's, enough to push every second photograph to the next page
                    $h->setAttributeNS(Docx::W, 'w:val', (string)((int)Docx::val($h) - 100));
                    $d->touch('word/document.xml');
                }
            }
        }
        $secs = Docx::all($doc, 'sectPr');
        $sec = end($secs);
        $width = $sec ? (int)Docx::val(Docx::kid($sec, 'pgSz'), 'w') - (int)Docx::val(Docx::kid($sec, 'pgMar'), 'left') - (int)Docx::val(Docx::kid($sec, 'pgMar'), 'right') : 9026;
        foreach ($d->textParts() as $part) {
            if ($part === 'word/document.xml') {
                continue;
            }
            foreach (Docx::all($d->xml($part), 'ptab') as $t) {
                if (Docx::val($t, 'alignment') !== 'right') {
                    continue;
                }
                $p = Docx::up($t, 'p');
                $pr = Docx::kid($p, 'pPr');
                if (!$pr) {
                    $pr = Docx::mk($p, 'pPr');
                    $p->insertBefore($pr, $p->firstChild);
                }
                foreach (Docx::kids($pr, 'tabs') as $x) {
                    Docx::drop($x);
                }
                $tabs = Docx::mk($p, 'tabs');
                $tabs->appendChild(Docx::mk($p, 'tab', ['val' => 'right', 'pos' => $width]));
                $st = Docx::kid($pr, 'pStyle');
                $pr->insertBefore($tabs, $st ? $st->nextSibling : $pr->firstChild);
                $t->parentNode->replaceChild(Docx::mk($p, 'tab'), $t);
                $d->touch($part);
            }
            foreach (Docx::all($d->xml($part), 'blip', Docx::A) as $b) {
                $bl = Docx::kid($b, 'biLevel', Docx::A);
                $name = $bl ? $d->target($part, $b->getAttributeNS(Docx::R, 'embed')) : null;
                if (!$name || !$picture) {
                    continue;
                }
                $new = $picture($d->raw[$name], (int)$bl->getAttribute('thresh') / 100000);
                if ($new === null) {
                    continue;
                }
                $d->raw[$name] = $new;
                Docx::drop($bl);
                foreach (Docx::kids(Docx::kid($b, 'extLst', Docx::A), 'ext', Docx::A) as $x) {
                    if (str_contains((string)$b->ownerDocument->saveXML($x), 'imgLayer')) {
                        Docx::drop($x);
                    }
                }
                $d->touch($part);
            }
        }
    }

    /** Black-and-white logo effect, baked into the picture. */
    public static function biLevel(string $png, float $thresh): ?string {
        if (!function_exists('imagecreatefromstring')) {
            return null;
        }
        $im = @imagecreatefromstring($png);
        if (!$im) {
            return null;
        }
        imagepalettetotruecolor($im);
        imagealphablending($im, false);
        imagesavealpha($im, true);
        $w = imagesx($im);
        $h = imagesy($im);
        if ($w * $h > 12000000) {
            return null;
        }
        $lim = $thresh * 255;
        for ($y = 0; $y < $h; $y++) {
            for ($x = 0; $x < $w; $x++) {
                $c = imagecolorat($im, $x, $y);
                $l = 0.299 * (($c >> 16) & 255) + 0.587 * (($c >> 8) & 255) + 0.114 * ($c & 255);
                imagesetpixel($im, $x, $y, ($c & 0x7F000000) | ($l >= $lim ? 0xFFFFFF : 0));
            }
        }
        ob_start();
        imagepng($im, null, 6);
        return (string)ob_get_clean();
    }

    // ---- writing changes back ----

    private static function sigPr(?\DOMElement $pp, array $styles): array {
        $o = ['style' => $styles[Docx::val(Docx::kid($pp, 'pStyle'))] ?? ''];
        $num = Docx::kid($pp, 'numPr');
        $o['num'] = $num ? Docx::val(Docx::kid($num, 'numId')) . '/' . (Docx::val(Docx::kid($num, 'ilvl')) ?: '0') : '';
        foreach (['jc', 'pageBreakBefore', 'keepNext'] as $k) {
            $e = Docx::kid($pp, $k);
            $o[$k] = $e ? (Docx::val($e) ?: '1') : '';
        }
        foreach (['ind' => ['left', 'right', 'firstLine', 'hanging'], 'spacing' => ['before', 'after', 'line', 'lineRule']] as $k => $as) {
            $e = Docx::kid($pp, $k);
            $v = $e ? implode(',', array_map(static fn ($a) => Docx::val($e, $a), $as)) : '';
            $o[$k] = trim($v, ',') === '' ? '' : $v;
        }
        return $o;
    }

    /** Pictures that belong to this paragraph itself. @return list<array{0:string,1:\DOMElement}> */
    private static function pictures(Docx $d, string $part, \DOMElement $p): array {
        $o = [];
        foreach (Docx::all($p, 'drawing') as $g) {
            if (Docx::up($g, 'p') !== $p || Docx::up($g, 'Fallback', Docx::MC)) {
                continue;
            }
            $sig = '';
            foreach ($g->getElementsByTagName('*') as $e) {
                if ($e->localName === 'blip') {
                    $t = $d->target($part, $e->getAttributeNS(Docx::R, 'embed'));
                    $sig .= 'b' . ($t ? sha1($d->raw[$t] ?? '') : '');
                } elseif ($e->localName === 'extent') {
                    $sig .= 'e' . round((int)$e->getAttribute('cx') / 12700) . 'x' . round((int)$e->getAttribute('cy') / 12700);
                } elseif ($e->localName === 'srcRect') {
                    $c = implode(',', array_map(static fn ($a) => (int)$e->getAttribute($a), ['l', 't', 'r', 'b']));
                    $sig .= $c === '0,0,0,0' ? '' : 'c' . $c;
                } elseif ($e->localName === 'posOffset') {
                    $sig .= 'p' . round((int)$e->textContent / 12700);
                }
            }
            $o[] = [$sig, $g];
        }
        return $o;
    }

    /** Copy something new from the editor's file into the master, taking its pictures along and mapping style names. */
    private static function bring(Docx $m, string $mp, Docx $e, string $ep, \DOMElement $node, array &$log): \DOMElement {
        [, $mByName] = $m->styles();
        [$eName] = $e->styles();
        foreach ([$node, ...iterator_to_array($node->getElementsByTagName('*'), false)] as $x) {
            foreach ($x->attributes ?? [] as $at) {
                if (str_starts_with($at->value, 'Selawik')) {
                    $at->value = str_replace('Selawik', 'Segoe UI', $at->value);
                } elseif ($at->value === 'darkYellow' && $x->localName === 'highlight') {
                    $at->value = 'yellow';
                }
            }
        }
        /** @var \DOMElement $n */
        $n = $m->xml($mp)->importNode($node, true);
        $list = [$n, ...iterator_to_array($n->getElementsByTagName('*'), false)];
        foreach ($list as $x) {
            if (!$x instanceof \DOMElement) {
                continue;
            }
            if ($x->namespaceURI === Docx::W && in_array($x->localName, ['pStyle', 'rStyle', 'tblStyle'], true)) {
                $kind = ['pStyle' => 'paragraph', 'rStyle' => 'character', 'tblStyle' => 'table'][$x->localName];
                $id = $mByName[$kind . ':' . ($eName[Docx::val($x)] ?? '')] ?? null;
                $id === null ? Docx::drop($x) : $x->setAttributeNS(Docx::W, 'w:val', $id);
            } elseif ($x->namespaceURI === Docx::W && $x->localName === 'numPr') {
                Docx::drop($x);
            } elseif ($x->namespaceURI === Docx::W && $x->localName === 'sdt' && Para::strata($x) !== '') {
                self::unwrap($x);
            }
            foreach (['embed', 'link', 'id'] as $a) {
                $rid = $x->getAttributeNS(Docx::R, $a);
                if ($rid === '') {
                    continue;
                }
                $rel = $e->rels($ep)[$rid] ?? null;
                $t = $e->target($ep, $rid);
                if ($rel && $rel->getAttribute('TargetMode') === 'External') {
                    $x->setAttributeNS(Docx::R, 'r:' . $a, $m->addRel($mp, $rel->getAttribute('Type'), $rel->getAttribute('Target'), true));
                } elseif ($t && preg_match('/\.(png|jpe?g|gif|bmp|webp|tiff?|emf|wmf)$/i', $t, $mm) && isset($e->raw[$t])) {
                    $x->setAttributeNS(Docx::R, 'r:' . $a, $m->addPicture($mp, $e->raw[$t], strtolower($mm[1])));
                } else {
                    $x->removeAttributeNS(Docx::R, $a);
                    $log[] = ['WARN', 'An object of a kind this editor cannot carry over was left out', ''];
                }
            }
        }
        return $n;
    }

    private static function unwrap(\DOMElement $sdt): void {
        $c = Docx::kid($sdt, 'sdtContent');
        while ($c && $c->firstChild) {
            $sdt->parentNode->insertBefore($c->firstChild, $sdt);
        }
        Docx::drop($sdt);
    }

    /** @return array<string,list<array{0:int,1:string,2:string}>> where each Strata value now sits */
    public static function readSpans(Docx $e): array {
        $o = [];
        foreach ($e->textParts() as $part) {
            foreach (Docx::all($e->xml($part), 'p') as $p) {
                if (Docx::up($p, 'Fallback', Docx::MC)) {
                    continue;
                }
                $list = [];
                $cur = null;
                foreach (Para::slots($p) as $i => $s) {
                    if ($s['s'] === '') {
                        $cur = null;
                        continue;
                    }
                    if ($cur !== null && $list[$cur][2] === $s['s']) {
                        $list[$cur][1] .= $s['ch'];
                    } else {
                        $list[] = [$i, $s['ch'], $s['s']];
                        $cur = count($list) - 1;
                    }
                }
                if ($list) {
                    $o[Docx::pid($p)] = $list;
                }
            }
        }
        return $o;
    }

    private static function inToc(\DOMElement $p, array $styles): bool {
        $st = $styles[Docx::val(Docx::kid(Docx::kid($p, 'pPr'), 'pStyle'))] ?? '';
        if (preg_match('/^(toc \d|table of figures|toc heading)/', $st)) {
            return true;
        }
        for ($s = Docx::up($p, 'sdt'); $s; $s = Docx::up($s, 'sdt')) {
            if (Docx::val(Docx::kid(Docx::kid(Docx::kid($s, 'sdtPr'), 'docPartObj'), 'docPartGallery')) === 'Table of Contents') {
                return true;
            }
        }
        return false;
    }

    /** Everything before the first section: cover, revision table, contents. @return string[] paragraph ids */
    public static function front(Docx $d, array $marks): array {
        $heads = [];
        foreach (self::sections($d, $marks) as $els) {
            if ($els) {
                $heads[spl_object_id($els[0])] = true;
            }
        }
        $o = [];
        foreach ($heads ? Docx::kids($d->body()) : [] as $el) {
            if (isset($heads[spl_object_id($el)])) {
                break;
            }
            array_push($o, ...self::idsIn($el));
        }
        return $o;
    }

    /** A control emptied in the editor shows its grey hint. That hint is not wording: take it out before comparing. */
    private static function dropHints(Docx $b, Docx $e): void {
        foreach ($e->textParts() as $part) {
            $had = [];
            foreach (isset($b->raw[$part]) ? Docx::all($b->xml($part), 'sdt') : [] as $s) {
                $pr = Docx::kid($s, 'sdtPr');
                $had[Docx::val(Docx::kid($pr, 'id'))] = Docx::kid($pr, 'showingPlcHdr') !== null && Para::sdtText($s) !== '';
            }
            foreach (Docx::all($e->xml($part), 'sdt') as $s) {
                $pr = Docx::kid($s, 'sdtPr');
                $id = Docx::val(Docx::kid($pr, 'id'));
                if (!Docx::kid($pr, 'showingPlcHdr') || !empty($had[$id]) || Docx::all(Docx::kid($s, 'sdtContent'), 'p')) {
                    continue;
                }
                foreach (Docx::all(Docx::kid($s, 'sdtContent'), 't') as $t) {
                    Docx::setT($t, '');
                }
                $e->touch($part);
            }
        }
    }

    /**
     * @param string[] $gone ids of paragraphs in sections that were left out of the view: their absence means nothing
     * @param string[] $front ids of the cover pages: their words may change there, their layout and pictures may not
     * @return array{touched:bool,bytes:string,edit:string,log:list<array{0:string,1:string,2:string}>,spans:array}
     */
    public static function patch(string $masterBytes, string $baseBytes, string $editBytes, array $gone = [], array $front = [], bool $wins = true): array {
        $m = Docx::load($masterBytes);
        $b = Docx::load($baseBytes);
        $e = Docx::load($editBytes);
        $b->nameLost();
        $e->nameLost($b);
        self::dropHints($b, $e);
        $clean = $e->bytes();
        $front = array_flip($front);
        $log = [];
        $gone = array_flip($gone);
        [$mStyle, $mByName] = $m->styles();
        [$bStyle] = $b->styles();
        [$eStyle] = $e->styles();
        /** @var array<string,list<array{0:string,1:\DOMElement}>> $at */
        $at = [];
        foreach ($m->textParts() as $part) {
            foreach (Docx::all($m->xml($part), 'p') as $p) {
                $at[Docx::pid($p)][] = [$part, $p];
            }
        }
        $touchedCtl = [];
        $isFallback = static fn (\DOMElement $p) => Docx::up($p, 'Fallback', Docx::MC) !== null;

        foreach ($b->textParts() as $part) {
            if (!isset($e->raw[$part])) {
                continue;
            }
            $B = $E = $bNum = $bSig = $order = [];
            foreach (Docx::all($b->xml($part), 'p') as $p) {
                if (!$isFallback($p)) {
                    $B[Docx::pid($p)] = $p;
                }
            }
            foreach (Docx::all($e->xml($part), 'p') as $p) {
                if (!$isFallback($p)) {
                    $E[Docx::pid($p)] = $p;
                }
            }
            foreach ($B as $id => $p) {
                $bSig[$id] = self::sigPr(Docx::kid($p, 'pPr'), $bStyle);
                if ($bSig[$id]['num'] !== '' && isset($at[$id])) {
                    $bNum[$bSig[$id]['num']] ??= $id;
                }
            }

            // 1. paragraphs both files have
            foreach ($B as $id => $bp) {
                if (!isset($at[$id])) {
                    continue;
                }
                $ep = $E[$id] ?? null;
                if ($ep === null) {
                    continue;
                }
                if (self::inToc($at[$id][0][1], $mStyle)) {
                    continue;
                }
                $bs = Para::slots($bp);
                $es = Para::slots($ep);
                $old = Para::str($bs);
                $new = Para::str($es);
                if ($old !== $new) {
                    foreach ($at[$id] as [$mp, $p]) {
                        $cur = Para::text($p);
                        if ($cur !== $old && $cur !== $new) {
                            // the master moved on since this copy was made (someone saved from another window): keep both
                            // The copy in use is right about every line that was changed in it. An older copy that hands in late is not.
                            $cand = $wins ? $new : null;
                            if ($cand === null) {
                                $log[] = ['CONFLICT', $cur, $new];
                                continue;
                            }
                            $touchedCtl = array_merge($touchedCtl, Para::retype($p, $cand));
                        } elseif ($cur !== $new) {
                            $touchedCtl = array_merge($touchedCtl, Para::retype($p, $new, array_column($es, 'c')));
                        }
                        $m->touch($mp);
                    }
                    $log[] = ['CHANGED', $old, $new];
                }
                if (isset($front[$id])) {
                    continue;
                }
                $esig = self::sigPr(Docx::kid($ep, 'pPr'), $eStyle);
                if ($esig !== $bSig[$id]) {
                    // how it looked before: new lines are made after the kind of line it was
                    $at[$id][0][2] = $at[$id][0][1]->cloneNode(true);
                }
                self::formatDiff($m, $at[$id], $bs, $es, $old, $new, $log);
                if ($esig !== $bSig[$id]) {
                    foreach ($at[$id] as [$mp, $p]) {
                        self::shape($p, Docx::kid($ep, 'pPr'), $esig, $bSig[$id], $mByName, $bNum, $at, $m, $e);
                        $m->touch($mp);
                    }
                    if (trim($new) !== '') {
                        $log[] = ['STYLE', mb_substr($new, 0, 90), ''];
                    }
                }
                $bd = self::pictures($b, $part, $bp);
                $ed = self::pictures($e, $part, $ep);
                if (array_column($bd, 0) !== array_column($ed, 0)) {
                    [$mp, $p] = $at[$id][0];
                    $md = self::pictures($m, $mp, $p);
                    foreach ($bd as $i => $x) {
                        if (!isset($ed[$i]) && isset($md[$i])) {
                            Docx::drop(Docx::up($md[$i][1], 'AlternateContent', Docx::MC) ?? $md[$i][1]);
                        }
                    }
                    foreach ($ed as $i => $x) {
                        if (isset($bd[$i]) && $bd[$i][0] === $x[0]) {
                            continue;
                        }
                        $g = self::bring($m, $mp, $e, $part, $x[1], $log);
                        if (isset($md[$i]) && isset($bd[$i])) {
                            $old1 = Docx::up($md[$i][1], 'AlternateContent', Docx::MC) ?? $md[$i][1];
                            $old1->parentNode->replaceChild($g, $old1);
                        } else {
                            $r = Docx::mk($p, 'r');
                            $r->appendChild($g);
                            $p->appendChild($r);
                        }
                    }
                    $m->touch($mp);
                    $log[] = ['PICTURE', mb_substr($new, 0, 90), ''];
                }
            }

            // 2. new paragraphs, rows and tables
            $prev = null;
            $doneTbl = [];
            foreach (Docx::all($e->xml($part), 'p') as $ep) {
                if ($isFallback($ep)) {
                    continue;
                }
                $id = Docx::pid($ep);
                if (isset($at[$id]) && isset($B[$id])) {
                    $prev = $ep;
                    continue;
                }
                if (isset($at[$id]) || isset($B[$id]) || self::inToc($ep, $eStyle) || Docx::up($ep, 'txbxContent')) {
                    continue;
                }
                if (isset($e->lost[$id]) && trim(Para::text($ep)) === '' && !self::pictures($e, $part, $ep)) {
                    continue;
                }
                $tbl = Docx::up($ep, 'tbl');
                if (!$tbl && $front) {
                    // a line typed on the cover would push its artwork down the page
                    $near = self::before($ep, $at);
                    if ($near === null || isset($front[Docx::pid(Docx::is($near[1], 'p') ? $near[1] : (Docx::all($near[1], 'p')[0] ?? $near[1]))])) {
                        if (trim(Para::text($ep)) !== '') {
                            $log[] = ['WARN', 'A line added on the cover pages was left out to keep their layout: ' . Para::text($ep), ''];
                        }
                        continue;
                    }
                }
                if ($tbl) {
                    $k = spl_object_id($tbl);
                    if (isset($doneTbl[$k])) {
                        continue;
                    }
                    $known = array_filter(Docx::all($tbl, 'p'), static fn ($x) => isset($at[Docx::pid($x)]));
                    if (!$known) {
                        $doneTbl[$k] = $tbl;
                        $ref = self::before($tbl, $at);
                        $n = self::bring($m, $ref[0] ?? $part, $e, $part, $tbl, $log);
                        self::place($m, $part, $n, $ref);
                        foreach (Docx::all($n, 'p') as $x) {
                            $at[Docx::pid($x)][] = [$part, $x];
                        }
                        $log[] = ['ADDED', 'Table', ''];
                        continue;
                    }
                    $tr = Docx::up($ep, 'tr');
                    if (!array_filter(Docx::all($tr, 'p'), static fn ($x) => isset($at[Docx::pid($x)]))) {
                        self::addRow($m, $tr, $at, $log);
                        continue;
                    }
                }
                self::addPara($m, $part, $ep, $es = Para::slots($ep), $at, $B, $bSig, $bNum, $eStyle, $mByName, $e, $log);
            }

            // 3. removed
            foreach ($B as $id => $bp) {
                if (isset($E[$id]) || isset($gone[$id]) || !isset($at[$id]) || self::inToc($at[$id][0][1], $mStyle)) {
                    continue;
                }
                if (isset($front[$id]) && !Docx::up($at[$id][0][1], 'tr')) {
                    continue;
                }
                foreach ($at[$id] as [$mp, $p]) {
                    if (!$p->parentNode) {
                        continue;
                    }
                    $row = Docx::up($p, 'tr');
                    if ($row && !array_filter(Docx::all($row, 'p'), static fn ($x) => isset($E[Docx::pid($x)]) || isset($gone[Docx::pid($x)]))) {
                        $t = Docx::up($row, 'tbl');
                        Docx::drop(Docx::is($row->parentNode, 'sdtContent') ? Docx::up($row, 'sdt') : $row);
                        if ($t && !Docx::all($t, 'tr')) {
                            Docx::drop($t);
                        }
                    } else {
                        $pp = Docx::kid($p, 'pPr');
                        $only = Docx::is($p->parentNode, 'tc') && count(Docx::kids($p->parentNode, 'p')) < 2;
                        if ($only || Docx::kid($pp, 'sectPr')) {
                            foreach (Docx::kids($p) as $c) {
                                if ($c !== $pp) {
                                    Docx::drop($c);
                                }
                            }
                        } else {
                            Docx::drop($p);
                        }
                    }
                    $m->touch($mp);
                }
                if (trim(Para::text($bp)) !== '') {
                    $log[] = ['REMOVED', Para::text($bp), ''];
                }
                unset($at[$id]);
            }
        }
        self::linked($m, $touchedCtl, $log);
        return ['touched' => $m->changed(), 'bytes' => $m->bytes(), 'edit' => $clean, 'log' => $log, 'spans' => self::readSpans($e)];
    }

    /** Both sides changed the same paragraph. Works when they changed different words. */
    private static function merge3(string $base, string $mine, string $theirs): ?string {
        $a = Para::diff($base, $mine);
        $c = Para::diff($base, $theirs);
        $ops = [];
        foreach ($a as $h) {
            $ops[] = [$h[0], $h[1], mb_substr($mine, $h[2], $h[3] - $h[2])];
        }
        foreach ($c as $h) {
            $o = [$h[0], $h[1], mb_substr($theirs, $h[2], $h[3] - $h[2])];
            foreach ($ops as $x) {
                if ($o === $x) {
                    continue 2;
                }
                if ($o[0] <= $x[1] && $x[0] <= $o[1]) {
                    return null;
                }
            }
            $ops[] = $o;
        }
        usort($ops, static fn ($x, $y) => $y[0] <=> $x[0]);
        foreach ($ops as [$s, $t, $ins]) {
            $base = mb_substr($base, 0, $s) . $ins . mb_substr($base, $t);
        }
        return $base;
    }

    private static function formatDiff(Docx $m, array $homes, array $bs, array $es, string $old, string $new, array &$log): void {
        if (!$es) {
            return;
        }
        $map = [];
        $oi = 0;
        $ni = 0;
        foreach ([...Para::diff($old, $new), [count($bs), count($bs), count($es), count($es)]] as [$os, $oe, $ns, $ne]) {
            while ($oi < $os && $ni < $ns) {
                $map[$ni++] = [$oi++, true];
            }
            for ($k = $ns; $k < $ne; $k++) {
                // new text takes the look of its neighbour
                $map[$k] = [$oe > $os ? $os : ($os > 0 ? $os - 1 : min($os, count($bs) - 1)), false];
            }
            $oi = $oe;
            $ni = $ne;
        }
        $want = [];
        $cache = [];
        $f = static function (array $s) use (&$cache): array {
            $k = spl_object_id($s['r']);
            return $cache[$k] ??= Para::fmt($s['r']);
        };
        foreach ($es as $i => $s) {
            $ref = $map[$i][0] ?? -1;
            $x = $f($s);
            $y = isset($bs[$ref]) ? $f($bs[$ref]) : ['b' => '', 'i' => '', 'u' => '', 'strike' => '', 'vertAlign' => '', 'highlight' => '', 'sz' => $x['sz'], 'rFonts' => $x['rFonts'], 'color' => $x['color']];
            if ($s['s'] !== '' || (isset($bs[$ref]) && $bs[$ref]['s'] !== '') || in_array(strtoupper($x['color']), self::COLOURS, true)) {
                unset($x['color'], $y['color']);
            }
            $want[$i] = array_diff_assoc($x, $y);
        }
        $n = count($es);
        $done = false;
        for ($i = 0; $i < $n; $i = $j) {
            for ($j = $i + 1; $j < $n && $want[$j] === $want[$i]; $j++);
            if ($want[$i]) {
                foreach ($homes as [$part, $p]) {
                    if (count(Para::slots($p)) === $n) {
                        Para::format($p, $i, $j, $want[$i]);
                        $m->touch($part);
                        $done = true;
                    }
                }
            }
        }
        if ($done) {
            $log[] = ['FORMAT', mb_substr($new, 0, 90), ''];
        }
    }

    /** Apply changed paragraph settings only. */
    private static function shape(\DOMElement $p, ?\DOMElement $epp, array $es, array $bs, array $mByName, array $bNum, array $at, ?Docx $m = null, ?Docx $e = null): void {
        $pp = Docx::kid($p, 'pPr');
        if (!$pp) {
            $pp = Docx::mk($p, 'pPr');
            $p->insertBefore($pp, $p->firstChild);
        }
        $order = ['pStyle', 'keepNext', 'keepLines', 'pageBreakBefore', 'framePr', 'widowControl', 'numPr', 'suppressLineNumbers', 'pBdr', 'shd', 'tabs', 'suppressAutoHyphens', 'kinsoku', 'wordWrap', 'overflowPunct', 'topLinePunct', 'autoSpaceDE', 'autoSpaceDN', 'bidi', 'adjustRightInd', 'snapToGrid', 'spacing', 'ind', 'contextualSpacing', 'mirrorIndents', 'suppressOverlap', 'jc', 'textDirection', 'textAlignment', 'textboxTightWrap', 'outlineLvl', 'divId', 'cnfStyle', 'rPr', 'sectPr', 'pPrChange'];
        $put = static function (string $l, ?\DOMElement $e) use ($pp, $order): void {
            foreach (Docx::kids($pp, $l) as $x) {
                Docx::drop($x);
            }
            if (!$e) {
                return;
            }
            $ref = null;
            foreach (Docx::kids($pp) as $c) {
                if (array_search($c->localName, $order, true) > array_search($l, $order, true)) {
                    $ref = $c;
                    break;
                }
            }
            $pp->insertBefore($e, $ref);
        };
        if ($es['style'] !== $bs['style']) {
            $id = $mByName['paragraph:' . $es['style']] ?? null;
            if ($id !== null) {
                $put('pStyle', Docx::mk($p, 'pStyle', ['val' => $id]));
            }
        }
        if ($es['num'] !== $bs['num']) {
            $src = $es['num'] !== '' && isset($bNum[$es['num']], $at[$bNum[$es['num']]]) ? $at[$bNum[$es['num']]][0][2] ?? $at[$bNum[$es['num']]][0][1] : null;
            $np = Docx::kid(Docx::kid($src, 'pPr'), 'numPr');
            [$nid, $lvl] = explode('/', $es['num'] . '/0');
            if ($nid === '0') {
                // "no number" has to be said out loud, or the style's own number comes back
                $np = Docx::mk($p, 'numPr');
                $np->appendChild(Docx::mk($p, 'ilvl', ['val' => 0]));
                $np->appendChild(Docx::mk($p, 'numId', ['val' => 0]));
            } elseif (!$np && $es['num'] !== '' && $m && $e && ($own = self::styleOfList($m, $e, $nid)) !== '') {
                // that list belongs to a style (the report's 5.1, 5.2 and so on): the line gets the style, not a list of its own
                $put('pStyle', Docx::mk($p, 'pStyle', ['val' => $own]));
            } elseif (!$np && $es['num'] !== '' && $m && $e && ($new = self::bringList($m, $e, $nid)) !== '') {
                $np = Docx::mk($p, 'numPr');
                $np->appendChild(Docx::mk($p, 'ilvl', ['val' => $lvl]));
                $np->appendChild(Docx::mk($p, 'numId', ['val' => $new]));
            } else {
                $np = $np?->cloneNode(true);
            }
            $put('numPr', $np);
        }
        foreach (['jc', 'pageBreakBefore', 'keepNext', 'ind', 'spacing'] as $k) {
            if ($es[$k] !== $bs[$k]) {
                $e = Docx::kid($epp, $k);
                $put($k, $e ? $p->ownerDocument->importNode($e, true) : null);
            }
        }
    }

    /** The nearest thing before $e, in the same container, that the master also has. @return array{0:string,1:\DOMElement}|null */
    private static function before(\DOMElement $e, array $at): ?array {
        for ($s = $e->previousSibling; $s; $s = $s->previousSibling) {
            if (!$s instanceof \DOMElement) {
                continue;
            }
            $ids = Docx::is($s, 'p') ? [Docx::pid($s)] : array_reverse(array_map([Docx::class, 'pid'], Docx::all($s, 'p')));
            foreach ($ids as $id) {
                foreach ($at[$id] ?? [] as [$part, $p]) {
                    if (!$p->parentNode) {
                        continue;
                    }
                    // climb to the same level
                    $x = $p;
                    if (!Docx::is($s, 'p') && Docx::up($p, 'tbl')) {
                        $x = Docx::up($p, 'tbl');
                    }
                    while (Docx::is($x->parentNode, 'sdtContent')) {
                        $x = $x->parentNode->parentNode;
                    }
                    return [$part, $x];
                }
            }
        }
        // nothing before it in here: a content control is only a wrapper, so look before the control itself
        $up = $e->parentNode;
        if (Docx::is($up, 'sdtContent') && $up->parentNode instanceof \DOMElement) {
            return self::before($up->parentNode, $at);
        }
        return null;
    }

    private static function place(Docx $m, string $part, \DOMElement $n, ?array $ref): void {
        if ($ref) {
            Docx::after($n, $ref[1]);
            $m->touch($ref[0]);
            return;
        }
        // no neighbour is known: the end of the text, never the top, where it would push the cover down
        $root = $part === 'word/document.xml' ? $m->body() : $m->xml($part)?->documentElement;
        $root?->insertBefore($n, Docx::kid($root, 'sectPr'));
        $m->touch($part);
    }

    private static function addPara(Docx $m, string $part, \DOMElement $ep, array $es, array &$at, array $B, array $bSig, array $bNum, array $eStyle, array $mByName, Docx $e, array &$log): void {
        $ref = self::before($ep, $at);
        if (!$ref) {
            // first in its container: use what follows
            for ($s = $ep->nextSibling; $s; $s = $s->nextSibling) {
                if (Docx::is($s, 'p') && isset($at[Docx::pid($s)])) {
                    $ref = $at[Docx::pid($s)][0];
                    break;
                }
            }
            $first = $ref !== null;
        }
        $sig = self::sigPr(Docx::kid($ep, 'pPr'), $eStyle);
        // borrow the look of the nearest paragraph set up the same way
        $like = null;
        for ($s = $ep->previousSibling, $k = 0; $s; $s = $s->previousSibling) {
            if (Docx::is($s, 'p') && ($bSig[Docx::pid($s)] ?? null) === $sig && isset($at[Docx::pid($s)])) {
                $like = Docx::pid($s);
                break;
            }
        }
        if ($like === null) {
            foreach ($bSig as $id => $x) {
                if ($x === $sig && isset($at[$id])) {
                    $like = $id;
                    break;
                }
            }
        }
        $src = $like !== null ? $at[$like][0][2] ?? $at[$like][0][1] : ($ref && Docx::is($ref[1], 'p') ? $ref[1] : null);
        $near = $src ?? ($ref[1] ?? $m->body());
        $p = Docx::mk($near, 'p');
        Docx::setPid($p, Docx::pid($ep));
        $pp = Docx::kid($src, 'pPr');
        if ($pp) {
            $pp = $pp->cloneNode(true);
            foreach (Docx::kids($pp, 'sectPr') as $x) {
                Docx::drop($x);
            }
            $p->appendChild($pp);
        }
        if ($like === null && $src) {
            self::shape($p, Docx::kid($ep, 'pPr'), $sig, $bSig[Docx::pid($src)] ?? $at[Docx::pid($src)][0][3] ?? ['style' => '', 'num' => '', 'jc' => '', 'pageBreakBefore' => '', 'keepNext' => '', 'ind' => '', 'spacing' => ''], $mByName, $bNum, $at, $m, $e);
        }
        $rp = null;
        $bf = null;
        if ($src) {
            foreach (Para::slots($src) as $s) {
                if ($s['c'] === '') {
                    $rp = Docx::kid($s['r'], 'rPr');
                    // a line that is new itself has no older copy to compare with: its own look is what the new line starts from
                    $bf = Para::fmt($s['r']);
                    break;
                }
            }
            $bp = $B[Docx::pid($src)] ?? null;
            foreach ($bp ? Para::slots($bp) : [] as $s) {
                if ($s['c'] === '' && $s['s'] === '') {
                    $bf = Para::fmt($s['r']);
                    break;
                }
            }
        }
        $n = count($es);
        for ($i = 0; $i < $n; $i = $j) {
            for ($j = $i + 1; $j < $n && $es[$j]['r'] === $es[$i]['r']; $j++);
            $p->appendChild(Para::newRun($p, $rp, implode('', array_column(array_slice($es, $i, $j - $i), 'ch'))));
        }
        for ($i = 0; $i < $n; $i = $j) {
            for ($j = $i + 1; $j < $n && $es[$j]['r'] === $es[$i]['r']; $j++);
            $f = Para::fmt($es[$i]['r']);
            if ($es[$i]['s'] !== '' || in_array(strtoupper($f['color']), self::COLOURS, true)) {
                unset($f['color']);
            }
            $set = array_diff_assoc($f, $bf ?? ['b' => '', 'i' => '', 'u' => '', 'strike' => '', 'vertAlign' => '', 'highlight' => '', 'sz' => $f['sz'], 'rFonts' => $f['rFonts'], 'color' => $f['color'] ?? '']);
            if ($set) {
                Para::format($p, $i, $j, $set);
            }
        }
        if (!empty($first)) {
            $ref[1]->parentNode->insertBefore($p, $ref[1]);
            $m->touch($ref[0]);
        } else {
            self::place($m, $part, $p, $ref);
        }
        $home = $ref[0] ?? $part;
        foreach (self::pictures($e, $part, $ep) as $x) {
            $r = Docx::mk($p, 'r');
            $r->appendChild(self::bring($m, $home, $e, $part, $x[1], $log));
            $p->appendChild($r);
            $log[] = ['PICTURE', 'New picture', ''];
        }
        $at[Docx::pid($ep)] = [[$home, $p, null, $sig]];
        $t = Para::str($es);
        if (trim($t) !== '') {
            $log[] = ['ADDED', $t, ''];
        }
    }

    private static function addRow(Docx $m, \DOMElement $tr, array &$at, array &$log): void {
        $src = null;
        // a row just below the heading row is made like the one after it, not like the heading
        $rows = Docx::kids($tr->parentNode, 'tr');
        $second = isset($rows[1], $rows[2]) && $rows[1] === $tr;
        foreach ($second ? ['nextSibling', 'previousSibling'] : ['previousSibling', 'nextSibling'] as $dir) {
            for ($s = $tr->$dir; $s && !$src; $s = $s->$dir) {
                if (!$s instanceof \DOMElement) {
                    continue;
                }
                foreach (Docx::all($s, 'p') as $x) {
                    if (isset($at[Docx::pid($x)])) {
                        $src = [$at[Docx::pid($x)][0][0], Docx::up($at[Docx::pid($x)][0][1], 'tr'), $dir];
                        break;
                    }
                }
            }
        }
        if (!$src || !$src[1]) {
            return;
        }
        $n = $src[1]->cloneNode(true);
        foreach (Docx::all($n, 'sdt') as $s) {
            if ($s->parentNode) {
                self::unwrap($s);
            }
        }
        $cells = Docx::kids($n, 'tc');
        $want = array_values(array_filter(Docx::all($tr, 'tc'), static fn ($c) => Docx::up($c, 'tr') === $tr));
        $line = [];
        foreach ($cells as $i => $tc) {
            $ps = Docx::kids($tc, 'p');
            $new = isset($want[$i]) ? Docx::all($want[$i], 'p') : [];
            foreach (array_slice($ps, 1) as $x) {
                Docx::drop($x);
            }
            $proto = $ps[0] ?? null;
            if (!$proto) {
                continue;
            }
            foreach (Docx::all($proto, 'drawing') as $g) {
                Docx::drop($g);
            }
            $last = $proto;
            foreach ($new ?: [null] as $k => $np) {
                $q = $k === 0 ? $proto : $proto->cloneNode(true);
                if ($k > 0) {
                    Docx::after($q, $last);
                }
                Docx::setPid($q, $np ? Docx::pid($np) : Docx::newPid());
                $t = $np ? Para::text($np) : '';
                Para::retype($q, $t);
                $at[Docx::pid($q)] = [[$src[0], $q]];
                $last = $q;
                $line[] = $t;
            }
        }
        $src[2] === 'previousSibling' ? Docx::after($n, $src[1]) : $src[1]->parentNode->insertBefore($n, $src[1]);
        $m->touch($src[0]);
        $log[] = ['ADDED', 'Table row: ' . implode(' | ', array_filter($line)), ''];
    }

    /** Controls tied to the file's stored details (address, client, job number) keep every copy the same. */
    private static function linked(Docx $m, array $ctl, array &$log): void {
        $new = [];
        foreach ($ctl as $sd) {
            $db = Docx::kid(Docx::kid($sd, 'sdtPr'), 'dataBinding');
            if ($db && $sd->parentNode) {
                $new[strtoupper(Docx::val($db, 'storeItemID')) . '|' . Docx::val($db, 'xpath')] = Para::sdtText($sd);
            }
        }
        foreach ($new as $key => $v) {
            if (trim($v) === '') {
                // an emptied control in one place never clears the stored detail everywhere
                continue;
            }
            [$store, $xp] = explode('|', $key, 2);
            $part = self::BUILTIN[$store] ?? null;
            if (!$part) {
                foreach ($m->raw as $n => $bytes) {
                    if (preg_match('~^customXml/itemProps\d+\.xml$~', $n) && preg_match('/itemID="([^"]+)"/', $bytes, $mm) && strtoupper($mm[1]) === $store) {
                        $part = str_replace('itemProps', 'item', $n);
                    }
                }
            }
            $node = $part ? $m->xml($part)?->documentElement : null;
            $steps = array_values(array_filter(explode('/', $xp)));
            foreach ($steps as $i => $st) {
                if (!$node || !preg_match('/^(?:[^:]+:)?([^\[]+)(?:\[(\d+)\])?$/', $st, $mm)) {
                    $node = null;
                    break;
                }
                if ($i === 0) {
                    $node = $node->localName === $mm[1] ? $node : null;
                    continue;
                }
                $hits = array_values(array_filter(Docx::kidsAny($node), static fn ($c) => $c->localName === $mm[1]));
                $node = $hits[(int)($mm[2] ?? 1) - 1] ?? null;
            }
            if ($node) {
                while ($node->firstChild) {
                    $node->removeChild($node->firstChild);
                }
                $node->appendChild($node->ownerDocument->createTextNode($v));
                $m->touch($part);
            }
            foreach ($m->textParts() as $n) {
                foreach (Docx::all($m->xml($n), 'sdt') as $sd) {
                    $db = Docx::kid(Docx::kid($sd, 'sdtPr'), 'dataBinding');
                    if (!$db || Docx::val($db, 'xpath') !== $xp || strtoupper(Docx::val($db, 'storeItemID')) !== $store || Para::sdtText($sd) === $v) {
                        continue;
                    }
                    $ts = Docx::all(Docx::kid($sd, 'sdtContent'), 't');
                    foreach ($ts as $i => $t) {
                        Docx::setT($t, $i ? '' : $v);
                    }
                    Para::filled($sd);
                    $m->touch($n);
                }
            }
            $log[] = ['LINKED', $v, $node ? '' : 'stored detail not found'];
        }
    }

    /**
     * Before 9.9.0 a job number typed by hand could slip out of its control, which left the control and the stored detail
     * empty and the cover without its number. Such lines are made again from the template.
     * @param array<string,string> $tokens the template's placeholders and today's values
     */
    public static function heal(Docx $m, Docx $tpl, array $tokens, array &$log): void {
        $gap = static function (\DOMElement $p): array {
            return array_values(array_filter(Docx::all($p, 'sdt'), static fn ($s) => Docx::kid(Docx::kid($s, 'sdtPr'), 'dataBinding') && Docx::up($s, 'p') === $p && trim(Para::sdtText($s)) === ''));
        };
        $prompts = [];
        preg_match_all('~<w:docPart>.*?</w:docPart>~s', $tpl->raw['word/glossary/document.xml'] ?? '', $parts);
        foreach ($parts[0] as $x) {
            if (preg_match('/<w:name w:val="([^"]+)"/', $x, $n)) {
                preg_match_all('/<w:t(?: [^>]*)?>([^<]*)/', $x, $w);
                $prompts[$n[1]] = html_entity_decode(implode('', $w[1]), ENT_QUOTES | ENT_XML1);
            }
        }
        $ctl = [];
        foreach ($m->textParts() as $part) {
            $was = null;
            $seen = [];
            foreach (Docx::all($m->xml($part), 'p') as $p) {
                // the picture of a text box for older programs has the same lines with the same ids
                $twin = ($seen[Docx::pid($p)] = ($seen[Docx::pid($p)] ?? -1) + 1);
                if (!$gap($p)) {
                    continue;
                }
                if ($was === null) {
                    $was = [];
                    foreach ($tpl->xml($part) ? Docx::all($tpl->xml($part), 'p') : [] as $q) {
                        $was[Docx::pid($q)][] = $q;
                    }
                }
                $q = $was[Docx::pid($p)][$twin] ?? $was[Docx::pid($p)][0] ?? null;
                $t = $q ? Para::text($q) : '';
                $say = strtr($t, $tokens);
                $flat = static fn (string $s): string => (string)preg_replace('/\s+/u', '', $s);
                // the line as it should read, without the value, or still with the placeholder; the control's own grey
                // prompt ("[Client]") may have been left behind as text
                $now = $flat(Para::text($p));
                foreach ($gap($p) as $s) {
                    $h = Docx::kid(Docx::kid(Docx::kid($s, 'sdtPr'), 'placeholder'), 'docPart');
                    $h = trim($h ? $prompts[Docx::val($h)] ?? '' : '');
                    if (preg_match('/^\[(.+)\]$/u', $h, $x)) {
                        $now = (string)preg_replace('/[\[\]]' . preg_quote($flat($x[1]), '/') . '[\[\]]/u', '', $now);
                    }
                }
                if ($q && $say !== $t && in_array($now, [$flat($say), $flat($t), $flat(strtr($t, array_fill_keys(array_keys($tokens), '')))], true)) {
                    foreach (iterator_to_array($p->childNodes) as $k) {
                        $p->removeChild($k);
                    }
                    foreach (iterator_to_array($q->childNodes) as $k) {
                        $p->appendChild($m->xml($part)->importNode($k, true));
                    }
                    array_push($ctl, ...Para::retype($p, $say));
                    $log[] = ['CHANGED', 'Detail put back in its place', $say];
                } else {
                    foreach ($gap($p) as $s) {
                        self::unwrap($s);
                    }
                }
                $m->touch($part);
            }
        }
        self::linked($m, $ctl, $log);
    }

    /**
     * What the page shows is what the file says. The editor keeps every copy of a linked detail (address, client, job number)
     * the same by itself, and after an interruption it can leave them halved. Lines on the cover, in headers and footers are
     * made again when a detail in them is not whole; lines of the report take the page's words. A place that was told to
     * differ from the others is no longer linked, or Word would fill in the linked detail when the file is opened.
     * @param array<string,string> $tokens the template's placeholders and today's values
     * @param array<string,string> $lines what the page says, by paragraph id
     * @param array<string,mixed> $skip paragraph ids the page looks after
     */
    public static function truth(Docx $m, Docx $tpl, array $tokens, array $lines, array $skip, array &$log): int {
        $key = static function (\DOMElement $sd): string {
            $db = Docx::kid(Docx::kid($sd, 'sdtPr'), 'dataBinding');
            return $db ? strtoupper(Docx::val($db, 'storeItemID')) . '|' . Docx::val($db, 'xpath') : '';
        };
        $flat = static fn (string $s): string => trim((string)preg_replace('/\s+/u', ' ', Para::norm($s)));
        $value = $was = $ctl = [];
        foreach ($tpl->textParts() as $part) {
            foreach (Docx::all($tpl->xml($part), 'sdt') as $sd) {
                $t = trim(Para::sdtText($sd));
                if (isset($tokens[$t]) && ($k = $key($sd)) !== '') {
                    $value[$k] = $tokens[$t];
                }
            }
            foreach (Docx::all($tpl->xml($part), 'p') as $q) {
                $was[$part][Docx::pid($q)][] = $q;
            }
        }
        $n = 0;
        $write = static function (\DOMElement $sd, string $v): void {
            $ts = Docx::all(Docx::kid($sd, 'sdtContent'), 't');
            foreach ($ts as $i => $t) {
                Docx::setT($t, $i ? '' : $v);
            }
        };
        foreach ($m->textParts() as $part) {
            $seen = [];
            foreach (Docx::all($m->xml($part), 'p') as $p) {
                $id = Docx::pid($p);
                $twin = ($seen[$id] = ($seen[$id] ?? -1) + 1);
                $q = $was[$part][$id][$twin] ?? $was[$part][$id][0] ?? null;
                if (isset($lines[$id]) && $part === 'word/document.xml') {
                    if (Docx::all($p, 'instrText') || Docx::all($p, 'fldSimple') || Docx::all($p, 'txbxContent')) {
                        continue;
                    }
                    $want = trim((string)preg_replace('/[^\S\n]+/u', ' ', Para::norm($lines[$id])));
                    $any = false;
                    $hold = [];
                    foreach (Docx::all($p, 'sdt') as $sd) {
                        if (($k = $key($sd)) === '' || !isset($value[$k])) {
                            continue;
                        }
                        $v = $flat($value[$k]);
                        $at = mb_strpos($want, $v);
                        if ($at === false || !Docx::all(Docx::kid($sd, 'sdtContent'), 't')) {
                            self::unwrap($sd);
                            $any = true;
                            continue;
                        }
                        // one sign stands for the detail while the words around it are put right, so none of them ends up in it
                        $sign = mb_chr(0xE100 + count($hold));
                        $want = mb_substr($want, 0, $at) . $sign . mb_substr($want, $at + mb_strlen($v));
                        $any = $any || $flat(Para::sdtText($sd)) !== $v;
                        $hold[] = [$sd, $v, $sign, Docx::val(Docx::kid(Docx::kid($sd, 'sdtPr'), 'id')) ?: 'x', Para::sdtText($sd)];
                        $write($sd, $sign);
                        $ctl[] = $sd;
                    }
                    if ($flat($cur = Para::text($p)) !== $flat($want)) {
                        $of = array_map(static fn ($c) => array_column($hold, 3, 2)[$c] ?? '', Para::chars($want));
                        Para::retype($p, $want, $of);
                        $log[] = ['CHANGED', strtr($cur, array_column($hold, 4, 2)), strtr($want, array_column($hold, 1, 2))];
                        $any = true;
                        $n++;
                    }
                    foreach ($hold as [$sd, $v]) {
                        $write($sd, $v);
                    }
                    if ($any) {
                        $m->touch($part);
                    }
                    continue;
                }
                // the page only looks after the lines of the report itself, not after the artwork of the cover, headers and footers
                if (!$q || Docx::all($p, 'txbxContent') || (isset($skip[$id]) && $part === 'word/document.xml' && !Docx::up($p, 'txbxContent'))) {
                    continue;
                }
                $t = Para::text($q);
                $say = strtr($t, $tokens);
                if ($say === $t) {
                    continue;
                }
                $cur = $flat(Para::text($p));
                $lost = false;
                foreach ($tokens as $tok => $v) {
                    $lost = $lost || (str_contains($t, (string)$tok) && !str_contains($cur, $flat($v)));
                }
                if (!$lost) {
                    continue;
                }
                foreach (iterator_to_array($p->childNodes) as $k) {
                    $p->removeChild($k);
                }
                foreach (iterator_to_array($q->childNodes) as $k) {
                    $p->appendChild($m->xml($part)->importNode($k, true));
                }
                array_push($ctl, ...Para::retype($p, $say));
                $log[] = ['CHANGED', $cur, $say];
                $m->touch($part);
                $n++;
            }
        }
        self::linked($m, $ctl, $log);
        return $n;
    }

    /** The revision letter behind the report number in the cover's artwork. */
    public static function revision(Docx $m, string $rev): void {
        foreach (Docx::all($m->body(), 'p') as $p) {
            if (!Docx::up($p, 'txbxContent') || Docx::all($p, 'txbxContent')) {
                continue;
            }
            $t = Para::text($p);
            if (!preg_match('/^(.*\\d{3,}.*\\s[-\\x{2013}]\\s*)([A-Z]\\w?)\\s*$/u', $t, $x) || $x[2] === $rev || mb_strlen($t) > 60) {
                continue;
            }
            Para::retype($p, $x[1] . $rev);
            $m->touch('word/document.xml');
        }
    }

    /**
     * The revision table stands at a fixed height on its page, and with a second issue in it the sentence below it goes to a page
     * of its own. So with two issues the table starts a little higher and the empty lines around it are closed;
     * with one issue everything stands as in the template.
     */
    public static function roomForIssues(Docx $m, Docx $tpl, int $issues): void {
        $said = static fn (\DOMElement $c): string => trim(implode('', array_map(static fn ($t) => $t->textContent, Docx::all($c, 't'))));
        $find = static function (Docx $d) use ($said): array {
            foreach (Docx::kids($d->body(), 'tbl') as $t) {
                $c = Docx::kids(Docx::kids($t, 'tr')[0] ?? null, 'tc');
                $at = Docx::kid(Docx::kid($t, 'tblPr'), 'tblpPr');
                if ($at && count($c) > 2 && stripos($said($c[0]), 'Date') !== false && stripos($said($c[1]), 'Rev') === 0) {
                    $gaps = [];
                    for ($p = $t->previousSibling, $k = 0; $p && $k < 4; $p = $p->previousSibling) {
                        if (Docx::is($p, 'p')) {
                            $k++;
                            if (trim(Para::text($p)) === '' && !Docx::all($p, 'br') && !Docx::all($p, 'drawing') && !Docx::all($p, 'sectPr')) {
                                $gaps[] = $p;
                            } elseif (str_contains(Para::text($p), '©')) {
                                $gaps[] = $p;
                            }
                        }
                    }
                    return [$at, $gaps];
                }
            }
            return [null, []];
        };
        [$at, $gaps] = $find($m);
        [$at0, $gaps0] = $find($tpl);
        $y0 = $at0 ? (int)$at0->getAttributeNS(Docx::W, 'tblpY') : 0;
        if (!$at || $y0 < 2000 || (int)$at->getAttributeNS(Docx::W, 'tblpY') === ($y = $issues > 1 ? $y0 - 500 : $y0)) {
            return;
        }
        $at->setAttributeNS(Docx::W, 'w:tblpY', (string)$y);
        foreach (count($gaps) === count($gaps0) ? $gaps : [] as $i => $gap) {
            $pr = Docx::kid($gap, 'pPr');
            $new = ($pr0 = Docx::kid($gaps0[$i], 'pPr')) ? $gap->ownerDocument->importNode($pr0, true) : null;
            if (!$new) {
                continue;
            }
            if ($issues > 1) {
                $sp = Docx::kid($new, 'spacing') ?? $new->ownerDocument->createElementNS(Docx::W, 'w:spacing');
                foreach (trim(Para::text($gap)) === '' ? ['before' => '0', 'after' => '0', 'line' => '20', 'lineRule' => 'exact'] : ['after' => '0'] as $k => $v) {
                    $sp->setAttributeNS(Docx::W, 'w:' . $k, $v);
                }
                if (!$sp->parentNode) {
                    $st = Docx::kid($new, 'pStyle');
                    $new->insertBefore($sp, $st ? $st->nextSibling : $new->firstChild);
                }
            }
            $pr ? $gap->replaceChild($new, $pr) : $gap->insertBefore($new, $gap->firstChild);
        }
        $m->touch('word/document.xml');
    }

    /**
     * The revision table as the page shows it: the date of an issue that is out stands still, and every issue by the same
     * author shows him the same way.
     * As many rows as the page has: what undo put back or took out is not left to the editor.
     * @param array<int,array{0:?string,1:bool,2?:string,3?:string}> $rows per row: the date if it is typed text (null: Word's own date), same author as the first, revision, comment
     */
    public static function revisionRows(Docx $m, array $rows): void {
        foreach (Docx::all($m->body(), 'tbl') as $tbl) {
            $trs = Docx::kids($tbl, 'tr');
            $said = static fn (\DOMElement $c): string => trim(implode(' ', array_map(static fn ($p) => Para::text($p), Docx::all($c, 'p'))));
            $h = $trs ? array_map($said, Docx::kids($trs[0], 'tc')) : [];
            if (count($h) < 3 || strcasecmp($h[0], 'Date') || stripos($h[1], 'Rev') !== 0) {
                continue;
            }
            $first = Docx::kids($trs[1] ?? null, 'tc')[2] ?? null;
            if (!$rows || !$first) {
                return;
            }
            $spare = $trs[1]->cloneNode(true);
            foreach (array_slice($trs, count($rows) + 1) as $x) {
                Docx::drop($x);
            }
            for ($i = count($trs); $i <= count($rows); $i++) {
                $x = $spare->cloneNode(true);
                foreach (Docx::all($x, 'p') as $q) {
                    Docx::setPid($q, Docx::newPid());
                }
                Docx::after($x, $trs[$i - 1]);
                $trs[$i] = $x;
            }
            $m->touch('word/document.xml');
            foreach (array_values($rows) as $i => $row) {
                $tc = Docx::kids($trs[$i + 1] ?? null, 'tc');
                if (count($tc) < 3 || !is_array($row)) {
                    continue;
                }
                $p = Docx::all($tc[0], 'p')[0] ?? null;
                $say = is_string($row[0] ?? null) ? trim($row[0]) : '';
                if ($p && $say !== '' && (Docx::all($p, 'instrText') || Docx::all($p, 'fldSimple'))) {
                    $r = null;
                    foreach (Docx::all($p, 'r') as $x) {
                        $r ??= Docx::all($x, 't') ? $x->cloneNode(true) : null;
                    }
                    if ($r) {
                        foreach (Docx::kidsAny($p) as $k) {
                            if ($k->localName !== 'pPr') {
                                Docx::drop($k);
                            }
                        }
                        foreach (Docx::all($r, 't') as $n => $t) {
                            Docx::setT($t, $n ? '' : $say);
                        }
                        $p->appendChild($r);
                    }
                }
                foreach ([1 => $row[2] ?? '', 3 => $row[3] ?? ''] as $c => $t) {
                    $q = array_values(array_filter(Docx::all($tc[$c] ?? null, 'p'), static fn ($q) => trim(Para::text($q)) !== ''))[0] ?? Docx::all($tc[$c] ?? null, 'p')[0] ?? null;
                    if ($q && is_string($t) && trim($t) !== '' && trim(Para::text($q)) !== trim($t)) {
                        Para::retype($q, trim($t));
                    }
                }
                if ($i && !empty($row[1]) && $first) {
                    foreach (Docx::kidsAny($tc[2]) as $k) {
                        Docx::drop($k);
                    }
                    foreach (Docx::kidsAny($first) as $k) {
                        $n = $k->cloneNode(true);
                        foreach (Docx::all($n, 'p') as $q) {
                            Docx::setPid($q, Docx::newPid());
                        }
                        if ($n->localName === 'p') {
                            Docx::setPid($n, Docx::newPid());
                        }
                        $tc[2]->appendChild($n);
                    }
                    // the empty lines above and below the author only in the first row: the room on this page is short
                    $ps = Docx::kids($tc[2], 'p');
                    foreach ([$ps[0] ?? null, end($ps) ?: null] as $q) {
                        if ($q && $q->parentNode && trim(Para::text($q)) === '' && count(Docx::kids($tc[2], 'p')) > 1 && ($q !== end($ps) || count($ps) > 1)) {
                            Docx::drop($q);
                        }
                    }
                }
                $m->touch('word/document.xml');
            }
            return;
        }
    }

    /**
     * Cover, headers and footers follow the values shown in Strata, whatever happened to them in between.
     * @param array<string,list<array>> $spans where values sit: updated to match
     * @param array<string,string> $values
     * @param array<string,mixed> $skip paragraph ids that are looked after elsewhere
     */
    public static function settle(Docx $m, array &$spans, array $values, array $skip, array &$log): void {
        $ctl = [];
        foreach ($m->textParts() as $part) {
            foreach (Docx::all($m->xml($part), 'p') as $p) {
                $id = Docx::pid($p);
                if (empty($spans[$id]) || !is_array($spans[$id]) || isset($skip[$id])) {
                    continue;
                }
                $list = $spans[$id];
                usort($list, static fn ($a, $b) => $a[0] <=> $b[0]);
                $cur = Para::text($p);
                $new = '';
                $at = 0;
                $out = [];
                foreach ($list as $s) {
                    $old = Para::norm((string)$s[1]);
                    $pos = $old === '' ? false : mb_strpos($cur, $old, $at);
                    if ($pos === false) {
                        $out[] = $s;
                        continue;
                    }
                    $key = str_starts_with((string)$s[2], 'st:f:') ? substr((string)$s[2], 5) : null;
                    $want = $key !== null ? trim(Para::norm((string)($values[$key] ?? ''))) : '';
                    $say = $want === '' ? $old : $want;
                    $new .= mb_substr($cur, $at, $pos - $at);
                    $out[] = [mb_strlen($new), $say, $s[2], $s[3] ?? 'g'];
                    $new .= $say;
                    $at = $pos + mb_strlen($old);
                }
                $new .= mb_substr($cur, $at);
                if ($new === $cur) {
                    continue;
                }
                array_push($ctl, ...Para::retype($p, $new));
                $m->touch($part);
                if (!Docx::up($p, 'Fallback', Docx::MC)) {
                    $done[$id] = $out;
                    $log[] = ['CHANGED', $cur, $new];
                }
            }
        }
        $spans = ($done ?? []) + $spans;
        self::linked($m, $ctl, $log);
    }

    /**
     * Put a picture in its place in the report: the original file, cropped by Word itself, with the aerial marks as copies of
     * the template's own shapes, so they can still be moved in Word.
     * @param Docx $tpl the firm's template (its paragraph is the pattern)
     * @param array{0:float,1:float,2:float,3:float} $crop left, top, right, bottom, each 0 to 1
     * @param list<array> $labels marks in picture pixels
     */
    public static function figure(Docx $m, Docx $tpl, string $pid, string $bytes, string $ext, int $w0, int $h0, array $crop, array $labels, array &$log, bool $page = false): bool {
        $part = 'word/document.xml';
        $find = static fn (Docx $d) => array_values(array_filter(Docx::all($d->xml($part), 'p'), static fn ($x) => Docx::pid($x) === $pid && !Docx::up($x, 'Fallback', Docx::MC)))[0] ?? null;
        $p = $find($m);
        $tp = $find($tpl);
        $PIC = 'http://schemas.openxmlformats.org/drawingml/2006/picture';
        $WP = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
        if (!$p || $w0 < 1 || $h0 < 1) {
            return false;
        }
        $wide = 0;
        if (!$tp || !Docx::all($tp, 'pic', $PIC)) {
            // an added photo row, or the place for a drawing: framed like the template's photographs
            $tp = null;
            foreach (Docx::all($tpl->xml($part), 'inline', $WP) as $in) {
                if (Docx::up($in, 'tbl') && Docx::all($in, 'pic', $PIC)) {
                    $tp = Docx::up($in, 'p');
                    break;
                }
            }
            if (!$tp) {
                return false;
            }
            $wide = Docx::up($p, 'tbl') ? 0 : 1;
            $token = preg_match('/^\s*(XPut\w+X|PutDrawingHereX)\s*$/', $p->textContent) === 1;
            foreach (Docx::kids($p) as $k) {
                if ($k->localName !== 'pPr' && $token) {
                    Docx::drop($k);
                }
            }
        }
        // start from the template's paragraph each time: its picture frame, and one of each mark to copy
        $runs = [];
        $proto = [];
        foreach (Docx::kids($tp) as $k) {
            if ($k->localName === 'pPr') {
                continue;
            }
            $kind = '';
            foreach (Docx::all($k, 'AlternateContent', Docx::MC) as $ac) {
                $geom = Docx::all($ac, 'prstGeom', Docx::A)[0] ?? null;
                $kind = match (true) {
                    $ac->getElementsByTagNameNS('http://schemas.microsoft.com/office/word/2010/wordprocessingGroup', 'wgp')->length > 0 => 'north',
                    $ac->getElementsByTagNameNS('http://schemas.microsoft.com/office/word/2010/wordprocessingShape', 'txbx')->length > 0 => 'label',
                    $geom?->getAttribute('prst') === 'straightConnector1' => 'line',
                    default => 'box',
                };
                $proto[$kind] ??= $ac;
            }
            if (Docx::all($k, 'pic', $PIC) && $kind === '') {
                $runs[] = $k;
            }
        }
        if (!$runs) {
            return false;
        }
        // marks this place has none of itself are copied from the template's other pictures
        foreach (count($proto) < 4 && $labels ? Docx::all($tpl->xml($part), 'AlternateContent', Docx::MC) : [] as $ac) {
            $geom = Docx::all($ac, 'prstGeom', Docx::A)[0] ?? null;
            if (Docx::all($ac, 'pic', $PIC) || !Docx::up($ac, 'p') || !Docx::all($ac, 'anchor', $WP)) {
                continue;
            }
            $group = $ac->getElementsByTagNameNS('http://schemas.microsoft.com/office/word/2010/wordprocessingGroup', 'wgp')->length > 0;
            $text = $ac->getElementsByTagNameNS('http://schemas.microsoft.com/office/word/2010/wordprocessingShape', 'txbx')->length > 0;
            $red = str_contains($ac->ownerDocument->saveXML($ac), 'FF0000');
            $kind = match (true) {
                $group => str_contains($ac->textContent, 'North') ? 'north' : '',
                $geom?->getAttribute('prst') === 'straightConnector1' && $red => 'line',
                $geom?->getAttribute('prst') === 'rect' && !$text && $red && Docx::all($ac, 'prstDash', Docx::A) => 'box',
                default => '',
            };
            if ($kind !== '') {
                $proto[$kind] ??= $ac;
            }
        }
        // the label is the one that stands with an arrow and an outline: the aerial's
        if ($labels && !isset($proto['label'])) {
            foreach (Docx::all($tpl->xml($part), 'p') as $q) {
                if (Docx::up($q, 'Fallback', Docx::MC) || !Docx::all($q, 'pic', $PIC) || !array_filter(Docx::all($q, 'prstGeom', Docx::A), static fn ($g) => $g->getAttribute('prst') === 'straightConnector1')) {
                    continue;
                }
                foreach (Docx::kids($q) as $k) {
                    foreach (Docx::all($k, 'AlternateContent', Docx::MC) as $ac) {
                        // never a box that shows a value of the report, such as the client on the cover: Word would write that value in it
                        if (!Docx::all($ac, 'pic', $PIC) && !Docx::all($ac, 'sdt') && !Docx::all($ac, 'fldSimple') && !Docx::all($ac, 'instrText') && $ac->getElementsByTagNameNS('http://schemas.microsoft.com/office/word/2010/wordprocessingShape', 'txbx')->length > 0 && !$ac->getElementsByTagNameNS('http://schemas.microsoft.com/office/word/2010/wordprocessingGroup', 'wgp')->length) {
                            $proto['label'] ??= $ac;
                        }
                    }
                }
            }
        }
        foreach (Docx::kids($p) as $k) {
            if (Docx::all($k, 'drawing') || Docx::all($k, 'AlternateContent', Docx::MC) || Docx::all($k, 'pict')) {
                Docx::drop($k);
            }
        }
        $r = $m->xml($part)->importNode($runs[0], true);
        $p->appendChild($r);
        $pic = Docx::all($r, 'pic', $PIC)[0];
        $blip = Docx::all($pic, 'blip', Docx::A)[0];
        $box = $pic->parentNode;
        while ($box instanceof \DOMElement && !in_array($box->localName, ['inline', 'anchor'], true)) {
            $box = $box->parentNode;
        }
        $blip->setAttributeNS(Docx::R, 'r:embed', $m->addPicture($part, $bytes, $ext));
        $blip->removeAttributeNS(Docx::R, 'link');
        foreach (Docx::kids($blip) as $x) {
            Docx::drop($x);
        }
        $fill = Docx::kid($pic, 'blipFill', $PIC);
        foreach (Docx::kids($fill, 'srcRect', Docx::A) as $x) {
            Docx::drop($x);
        }
        $src = $fill->ownerDocument->createElementNS(Docx::A, 'a:srcRect');
        foreach (['l' => $crop[0], 't' => $crop[1], 'r' => 1 - $crop[2], 'b' => 1 - $crop[3]] as $k => $v) {
            if ($v > 0) {
                $src->setAttribute($k, (string)(int)round($v * 100000));
            }
        }
        $fill->insertBefore($src, Docx::kid($fill, 'stretch', Docx::A));
        $cw = ($crop[2] - $crop[0]) * $w0;
        $ch = ($crop[3] - $crop[1]) * $h0;
        $cx = (int)Docx::kid($box, 'extent', $WP)->getAttribute('cx');
        $cy = $cx * $ch / $cw;
        $row = Docx::kid(Docx::kid(Docx::up($p, 'tr'), 'trPr'), 'trHeight');
        // a photo row has a fixed height; elsewhere a tall picture has to fit on the page with its caption
        // the drawing of an appendix has an empty line and the page break of the template behind it: they stay on its page
        $end = false;
        for ($q = $row ? null : $p->nextSibling, $i = 0; $q && $i < 4 && !$end; $q = $q->nextSibling) {
            if ($q instanceof \DOMElement) {
                if (!Docx::is($q, 'p') || trim(Para::text($q)) !== '' || Docx::all($q, 'drawing')) {
                    break;
                }
                $end = (bool)array_filter(Docx::all($q, 'br'), static fn ($b) => Docx::val($b, 'type') === 'page');
                $i++;
            }
        }
        $tall = $row && Docx::val($row, 'hRule') === 'exact' ? (int)Docx::val($row) * 635 - 6000 : ($wide && !$end ? 8000000 : ($wide ? 7450000 : 7200000));
        $size = static function (\DOMElement $an, float $x, float $y) use ($WP): void {
            foreach ([Docx::kid($an, 'extent', $WP), Docx::kid(Docx::all($an, 'xfrm', Docx::A)[0] ?? null, 'ext', Docx::A)] as $e) {
                $e?->setAttribute('cx', (string)(int)round($x));
                $e?->setAttribute('cy', (string)(int)round($y));
            }
        };
        // where the picture starts across the column
        $sec = null;
        for ($t = $p; $t && !Docx::is($t->parentNode, 'body'); $t = $t->parentNode);
        for ($s = $t; $s && !$sec; $s = $s->nextSibling) {
            $sec = Docx::is($s, 'sectPr') ? $s : Docx::kid(Docx::kid($s, 'pPr'), 'sectPr');
        }
        $mar = Docx::kid($sec, 'pgMar');
        $col = ((int)Docx::val(Docx::kid($sec, 'pgSz'), 'w') - (int)Docx::val($mar, 'left') - (int)Docx::val($mar, 'right')) * 635;
        if ($wide) {
            // a drawing takes the whole page; a picture in the text the room the template gives its own figures
            $text = str_starts_with($pid, '00F0') && !$page;
            $cx = $text ? min($col, 5040000) : $col;
            $cy = $cx * $ch / $cw;
            $tall = $text ? 3780000 : $tall;
        }
        $cell = null;
        if ($row && Docx::val($row, 'hRule') === 'exact') {
            // a photograph fills the height of its row; the row itself never changes size
            $tc = Docx::up($p, 'tc');
            $cell = max(1, ((int)Docx::val(Docx::kid(Docx::kid($tc, 'tcPr'), 'tcW'), 'w') ?: 10070) - 216) * 635;
            $cy = $tall;
            $cx = $cy * $cw / $ch;
            if ($cx > $cell) {
                $cy = $cy * $cell / $cx;
                $cx = $cell;
            }
        } elseif ($cy > $tall) {
            $cx = $cx * $tall / $cy;
            $cy = $tall;
        }
        $size($box, $cx, $cy);
        $jc = Docx::val(Docx::kid(Docx::kid($p, 'pPr'), 'jc'));
        $col = $cell ?? $col;
        $x0 = $jc === 'center' ? ($col - $cx) / 2 : ($jc === 'right' ? $col - $cx : 0);
        $k = $cx / $cw;
        $X = static fn ($v) => $x0 + ((float)$v - $crop[0] * $w0) * $k;
        $Y = static fn ($v) => ((float)$v - $crop[1] * $h0) * $k;
        // labels and the north mark stay inside the picture, as they do on screen
        $in = static fn (float $x, float $y, float $w, float $h) => [max($x0 + $w / 2, min($x0 + $cx - $w / 2, $x)), max($h / 2, min($cy - $h / 2, $y))];
        $next = 1000;
        foreach (Docx::all($m->xml($part), 'docPr', $WP) as $d) {
            $next = max($next, (int)$d->getAttribute('id'));
        }
        Docx::kid($box, 'docPr', $WP)?->setAttribute('id', (string)++$next);
        $put = static function (string $kind) use ($proto, $m, $part, $p, $WP, &$next, &$log): ?\DOMElement {
            if (!isset($proto[$kind])) {
                $log[] = ['WARN', 'The template has no ' . ['label' => 'label', 'line' => 'arrow', 'box' => 'outline', 'north' => 'north arrow'][$kind] . ' on this picture to copy, so that mark was left out', ''];
                return null;
            }
            $ac = $m->xml($part)->importNode($proto[$kind], true);
            foreach (Docx::kids($ac, 'Fallback', Docx::MC) as $f) {
                Docx::drop($f);
            }
            $an = Docx::all($ac, 'anchor', $WP)[0];
            foreach (['anchorId', 'editId'] as $a) {
                $an->removeAttributeNS('http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing', $a);
            }
            Docx::kid($an, 'docPr', $WP)?->setAttribute('id', (string)++$next);
            foreach (Docx::all($an, 'p') as $q) {
                Docx::setPid($q, Docx::newPid());
            }
            $r = Docx::mk($p, 'r');
            $r->appendChild($ac);
            $p->appendChild($r);
            return $an;
        };
        $pos = static function (\DOMElement $an, float $x, float $y) use ($WP): void {
            foreach (['positionH' => ['column', $x], 'positionV' => ['paragraph', $y]] as $l => [$from, $v]) {
                $e = Docx::kid($an, $l, $WP);
                while ($e->firstChild) {
                    $e->removeChild($e->firstChild);
                }
                $e->setAttribute('relativeFrom', $from);
                $o = $e->ownerDocument->createElementNS($WP, 'wp:posOffset');
                $o->appendChild($e->ownerDocument->createTextNode((string)(int)round($v)));
                $e->appendChild($o);
            }
        };
        $turn = static function (\DOMElement $an, array $set): void {
            $x = Docx::all($an, 'xfrm', Docx::A)[0] ?? null;
            foreach ($set as $a => $v) {
                $v ? $x?->setAttribute($a, (string)$v) : $x?->removeAttribute($a);
            }
        };
        foreach ($labels as $L) {
            $t = $L['t'] ?? '';
            // a mark on a part that was cropped away stays away
            $mx = $X($L['ax'] ?? $L['cx'] ?? $L['x'] ?? 0);
            $my = $Y($L['ay'] ?? $L['cy'] ?? $L['y'] ?? 0);
            if ($cell && ($mx < $x0 - 1000 || $mx > $x0 + $cx + 1000 || $my < -1000 || $my > $cy + 1000)) {
                continue;
            }
            if ($t === 'arrow' && ($ln = $put('line'))) {
                [$sx, $sy, $tx, $ty] = [$X($L['x']), $Y($L['y']), $X($L['ax']), $Y($L['ay'])];
                $pos($ln, min($sx, $tx), min($sy, $ty));
                $size($ln, max(1, abs($tx - $sx)), max(1, abs($ty - $sy)));
                $turn($ln, ['flipH' => $tx < $sx ? 1 : 0, 'flipV' => $ty < $sy ? 1 : 0, 'rot' => 0]);
            } elseif (($t === 'box' || $t === 'circle') && ($an = $put('box'))) {
                if ($t === 'circle') {
                    (Docx::all($an, 'prstGeom', Docx::A)[0] ?? null)?->setAttribute('prst', 'ellipse');
                }
                $w = max(1, $L['w'] * $k);
                $h = max(1, $L['h'] * $k);
                $pos($an, $X($L['cx']) - $w / 2, $Y($L['cy']) - $h / 2);
                $size($an, $w, $h);
                $turn($an, ['rot' => (int)round((((float)($L['rot'] ?? 0)) + 360) * 60000) % 21600000]);
            } elseif ($t === 'north' && ($an = $put('north'))) {
                $e = Docx::kid($an, 'extent', $WP);
                [$nx, $ny] = $in($X($L['x']), $Y($L['y']), (int)$e->getAttribute('cx'), (int)$e->getAttribute('cy'));
                $pos($an, $nx - (int)$e->getAttribute('cx') / 2, $ny - (int)$e->getAttribute('cy') / 2);
            } elseif ($t === 'tag' && ($an = $put('label'))) {
                $text = (string)($L['text'] ?? '');
                $ts = Docx::all($an, 't');
                $was = implode('', array_map(static fn ($n) => $n->textContent, $ts)) ?: 'Subject Property';
                $e = Docx::kid($an, 'extent', $WP);
                $pw = (int)$e->getAttribute('cx');
                $bh = (int)$e->getAttribute('cy');
                $bw = max($pw * 0.45, $pw * mb_strlen($text) / max(8, mb_strlen($was)));
                [$lx, $ly] = $in($X($L['x']), $Y($L['y']), $bw, $bh);
                $pos($an, $lx - $bw / 2, $ly - $bh / 2);
                $size($an, $bw, $bh);
                foreach ($ts as $i => $n) {
                    Docx::setT($n, $i ? '' : $text);
                }
                if (isset($L['ax'], $L['ay']) && ($ln = $put('line'))) {
                    $tx = $X($L['ax']);
                    $ty = $Y($L['ay']);
                    $dx = $tx - $lx;
                    $dy = $ty - $ly;
                    $f = min(abs($dx) > 1 ? $bw / 2 / abs($dx) : 1e9, abs($dy) > 1 ? $bh / 2 / abs($dy) : 1e9, 1);
                    $sx = $lx + $dx * $f;
                    $sy = $ly + $dy * $f;
                    $pos($ln, min($sx, $tx), min($sy, $ty));
                    $size($ln, max(1, abs($tx - $sx)), max(1, abs($ty - $sy)));
                    $turn($ln, ['flipH' => $tx < $sx ? 1 : 0, 'flipV' => $ty < $sy ? 1 : 0, 'rot' => 0]);
                }
            }
        }
        $m->touch($part);
        $log[] = ['PICTURE', 'Picture and marks placed from Strata', ''];
        return true;
    }

    /** The words behind the number that Word counts itself. The number and the look of the line stay. */
    private static function afterNumber(\DOMElement $p, string $text): bool {
        $after = null;
        foreach (Docx::kids($p) as $r) {
            if ($after === null) {
                if (Docx::val(Docx::kid($r, 'fldChar'), 'fldCharType') === 'end') {
                    $after = [];
                }
                continue;
            }
            $after[] = $r;
        }
        if (!$after || preg_replace('/\s+/u', ' ', implode('', array_map(static fn ($r) => implode('', array_map(static fn ($t) => $t->textContent, Docx::all($r, 't'))), $after))) === $text) {
            return false;
        }
        $first = null;
        foreach ($after as $r) {
            if (!$first && Docx::is($r, 'r') && Docx::kid($r, 't')) {
                $first = $r;
                foreach (Docx::kids($r, 't') as $i => $t) {
                    Docx::setT($t, $i ? '' : $text);
                }
            } elseif (Docx::is($r, 'r') || Docx::is($r, 'sdt') || Docx::is($r, 'proofErr')) {
                Docx::drop($r);
            }
        }
        return $first !== null;
    }

    /**
     * The fields of a paragraph that Word works out itself. @return list<array{0:string,1:\DOMElement[],2:?\DOMElement}>
     * what it is, the texts of its result, and the run it starts with
     */
    private static function fields(\DOMElement $p): array {
        $o = [];
        $on = null;
        foreach (Docx::all($p, 'r') as $r) {
            if (Docx::up($r, 'p') !== $p) {
                continue;
            }
            foreach (Docx::kidsAny($r) as $k) {
                if (Docx::is($k, 'fldChar')) {
                    $t = Docx::val($k, 'fldCharType');
                    if ($t === 'begin') {
                        $on = ['', [], $r, false];
                    } elseif ($t === 'separate' && $on) {
                        $on[3] = true;
                    } elseif ($t === 'end' && $on) {
                        $o[] = array_slice($on, 0, 3);
                        $on = null;
                    }
                } elseif ($on && Docx::is($k, 'instrText')) {
                    $on[0] .= $k->textContent;
                } elseif ($on && $on[3] && Docx::is($k, 't')) {
                    $on[1][] = $k;
                }
            }
        }
        return $o;
    }

    /** A field in Word's short form is written out in full: the editor hands over only those. */
    public static function longFields(Docx $m): void {
        $part = 'word/document.xml';
        foreach (Docx::all($m->xml($part), 'fldSimple') as $f) {
            if (!$f->parentNode) {
                continue;
            }
            $in = Docx::kids($f);
            $rp = $in && Docx::is($in[0], 'r') ? Docx::kid($in[0], 'rPr') : null;
            $run = static function (string $kid, array $at, string $text = '') use ($f, $rp): void {
                $r = Docx::mk($f, 'r');
                if ($rp) {
                    $r->appendChild($rp->cloneNode(true));
                }
                $k = Docx::mk($r, $kid, $at);
                if ($text !== '') {
                    $k->setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
                    $k->appendChild($r->ownerDocument->createTextNode($text));
                }
                $r->appendChild($k);
                $f->parentNode->insertBefore($r, $f);
            };
            $run('fldChar', ['fldCharType' => 'begin']);
            $run('instrText', [], Docx::val($f, 'instr'));
            $run('fldChar', ['fldCharType' => 'separate']);
            foreach ($in as $k) {
                $f->parentNode->insertBefore($k, $f);
            }
            $run('fldChar', ['fldCharType' => 'end']);
            Docx::drop($f);
            $m->touch($part);
        }
    }

    /** Figures are numbered through, in the order they stand in the report. */
    public static function figureNumbers(Docx $m): void {
        $part = 'word/document.xml';
        $n = 0;
        foreach (Docx::all($m->xml($part), 'p') as $p) {
            if (Docx::up($p, 'Fallback', Docx::MC) || !Docx::all($p, 'instrText')) {
                continue;
            }
            foreach (self::fields($p) as [$what, $ts, $r]) {
                if (!preg_match('/^\s*SEQ\s+Figure\b/i', $what)) {
                    continue;
                }
                $n++;
                // before 9.11.0 the number could be typed in front of the field a second time ("Figure 11")
                for ($b = $r->previousSibling; $b && !Docx::is($b, 'r'); $b = $b->previousSibling);
                $t = $b ? (Docx::kids($b, 't') ?: [null]) : [null];
                $t = end($t);
                if ($t && preg_match('/^(.*Figure\s+)\d+$/su', $t->textContent, $x)) {
                    Docx::setT($t, $x[1]);
                    $m->touch($part);
                }
                foreach ($ts as $i => $t) {
                    if ($t->textContent !== ($i ? '' : (string)$n)) {
                        Docx::setT($t, $i ? '' : (string)$n);
                        $m->touch($part);
                    }
                }
            }
        }
    }

    /**
     * A page break in a line of its own makes an empty page when the text before it fills its page to the end: it goes behind
     * the last words, as one does by hand. And nothing but breaks and empty lines after the last picture makes empty pages too.
     */
    public static function breaks(Docx $d): void {
        $only = static fn (?\DOMNode $n): bool => Docx::is($n, 'p') && trim(Para::text($n)) === '' && !Docx::all($n, 'drawing') && !Docx::all($n, 'pict') && !Docx::all($n, 'object') && !Docx::all($n, 'sectPr') && !Docx::all($n, 'instrText');
        $page = static fn (\DOMNode $n): array => array_values(array_filter(Docx::all($n, 'br'), static fn ($b) => Docx::val($b, 'type') === 'page'));
        $els = Docx::kids($d->body());
        foreach ($els as $i => $e) {
            $at = $els[$i - 1] ?? null;
            // behind a drawing the empty lines in between are not needed either
            $gap = [];
            for ($k = $i - 1; $k > 0 && $only($els[$k]) && !$page($els[$k]) && !Docx::all($els[$k], 'bookmarkStart') && !Docx::all($els[$k], 'bookmarkEnd'); $k--) {
                $gap[] = $els[$k];
            }
            $pic = Docx::is($els[$k] ?? null, 'p') && trim(Para::text($els[$k])) === '' && Docx::all($els[$k], 'drawing');
            $at = $pic ? $els[$k] : $at;
            if (!$only($e) || count($page($e)) !== 1 || !Docx::is($at, 'p') || (!$pic && trim(Para::text($at)) === '') || Docx::all($at, 'sectPr') || $page($at) || Docx::up($at, 'sdt')) {
                continue;
            }
            $run = Docx::up($page($e)[0], 'r');
            if ($run) {
                // the contents list may find the next part by a bookmark in here
                foreach ([...Docx::all($e, 'bookmarkStart'), ...Docx::all($e, 'bookmarkEnd')] as $b) {
                    $e->parentNode->insertBefore($b, $e);
                }
                $at->appendChild($run);
                Docx::drop($e);
                array_map(Docx::drop(...), $pic ? $gap : []);
                $d->touch('word/document.xml');
            }
        }
        $els = Docx::kids($d->body());
        $drop = [];
        for ($i = count($els) - 1; $i >= 0; $i--) {
            if (Docx::is($els[$i], 'sectPr')) {
                continue;
            }
            if (!$only($els[$i])) {
                // only behind a page that holds nothing but a picture
                if ($drop && Docx::is($els[$i], 'p') && trim(Para::text($els[$i])) === '' && Docx::all($els[$i], 'drawing') && Docx::kid(Docx::kid($els[$i], 'pPr'), 'pageBreakBefore')) {
                    array_map(Docx::drop(...), $drop);
                    $d->touch('word/document.xml');
                }
                break;
            }
            if (Docx::all($els[$i], 'bookmarkStart') || Docx::all($els[$i], 'bookmarkEnd')) {
                break;
            }
            $drop[] = $els[$i];
        }
    }

    /** Dates that Word fills in itself say today's date, as they will as soon as Word opens the file. */
    public static function dates(Docx $d, string $today): void {
        $day = preg_match('/^\d{4}-\d\d-\d\d$/', $today) ? \DateTimeImmutable::createFromFormat('!Y-m-d', $today) : false;
        if (!$day) {
            return;
        }
        $as = ['dddd' => 'l', 'ddd' => 'D', 'dd' => 'd', 'd' => 'j', 'MMMM' => 'F', 'MMM' => 'M', 'MM' => 'm', 'M' => 'n', 'yyyy' => 'Y', 'yy' => 'y'];
        foreach ($d->textParts() as $part) {
            foreach (Docx::all($d->xml($part), 'p') as $p) {
                foreach (Docx::all($p, 'instrText') ? self::fields($p) : [] as [$what, $ts]) {
                    if (!$ts || !preg_match('/^\s*DATE\b(?:.*?\\\\@\s*(?:"([^"]*)"|(\S+)))?/s', $what, $x)) {
                        continue;
                    }
                    $f = ($x[1] ?? '') ?: ($x[2] ?? '') ?: 'd/MM/yyyy';
                    if (preg_match('/[hHms]/', $f)) {
                        continue;
                    }
                    foreach (Docx::all($p, 'highlight') as $h) {
                        Docx::drop($h);
                        $d->touch($part);
                    }
                    $say = (string)preg_replace_callback('/d{1,4}|M{1,4}|y{4}|y{2}/', static fn ($q) => $day->format($as[$q[0]]), $f);
                    foreach ($ts as $i => $t) {
                        if ($t->textContent !== ($i ? '' : $say)) {
                            Docx::setT($t, $i ? '' : $say);
                            $d->touch($part);
                        }
                    }
                }
            }
        }
    }

    /**
     * Pictures put into the text in Strata: each gets a line for the picture and a caption line below it, made like the
     * template's own figure. Lines of pictures that were taken out again go.
     * @param list<array{0:string,1:string,2:string,3:string,4?:string}> $want ids of the picture's line, of its caption ('' for none), of
     *        the line before it, the caption's words, and 'drawing' for one that takes a page of its own  @param string[] $had ids placed here before
     * @return string[] ids that are in the file now
     */
    public static function textPics(Docx $m, Docx $tpl, array $want, array $had): array {
        $part = 'word/document.xml';
        $doc = $m->xml($part);
        $at = [];
        foreach (Docx::all($doc, 'p') as $p) {
            if (!Docx::up($p, 'Fallback', Docx::MC)) {
                $at[Docx::pid($p)] ??= $p;
            }
        }
        $id = static fn ($s): string => is_string($s) && preg_match('/^[0-9A-F]{8}$/', $s) ? $s : '';
        $cap = null;
        foreach (Docx::all($tpl->xml($part), 'p') as $p) {
            if (preg_match('/SEQ\s+Figure\b/i', implode('', array_map(static fn ($n) => $n->textContent, Docx::all($p, 'instrText'))) . implode('', array_map(static fn ($n) => Docx::val($n, 'instr'), Docx::all($p, 'fldSimple')))) && !Docx::up($p, 'Fallback', Docx::MC)) {
                $cap = $p;
                if (Docx::all($p, 'fldChar')) {
                    break;
                }
            }
        }
        $now = [];
        foreach ($want as $w) {
            [$pic, $c, $after] = [$id($w[0] ?? ''), $id($w[1] ?? ''), $id($w[2] ?? '')];
            if ($pic === '') {
                continue;
            }
            if (!isset($at[$pic])) {
                $ref = $at[$after] ?? null;
                if (!$ref) {
                    continue;
                }
                while (Docx::up($ref, 'tbl') && Docx::up($ref, 'tbl')->parentNode) {
                    $ref = Docx::up($ref, 'tbl');
                }
                $n = Docx::mk($doc->documentElement, 'p');
                $pp = Docx::mk($n, 'pPr');
                if (($w[4] ?? '') === 'drawing') {
                    $pp->appendChild(Docx::mk($pp, 'pageBreakBefore'));
                    $pp->appendChild(Docx::mk($pp, 'spacing', ['before' => '0', 'after' => '0']));
                } else {
                    $pp->appendChild(Docx::mk($pp, 'keepNext'));
                    $pp->appendChild(Docx::mk($pp, 'spacing', ['before' => '120', 'after' => '120']));
                }
                $pp->appendChild(Docx::mk($pp, 'jc', ['val' => 'center']));
                $n->appendChild($pp);
                Docx::setPid($n, $pic);
                Docx::after($n, $ref);
                $at[$pic] = $n;
                $m->touch($part);
            } elseif (isset($at[$after]) && !Docx::up($at[$after], 'tbl') && $at[$after]->parentNode === $at[$pic]->parentNode) {
                // moved on the page: words between it and the line it stands behind now, or it stands in front of that line
                for ($q = $at[$pic]->previousSibling, $between = false; $q && $q !== $at[$after]; $q = $q->previousSibling) {
                    $between = $between || Docx::is($q, 'tbl') || (Docx::is($q, 'p') && trim(Para::text($q)) !== '');
                }
                if (!$q || $between) {
                    Docx::after($at[$pic], $at[$after]);
                    if ($c !== '' && isset($at[$c])) {
                        Docx::after($at[$c], $at[$pic]);
                    }
                    $m->touch($part);
                }
            }
            // a caption that is only words (the file was made from the page just now) gets its number as well
            if ($c !== '' && $cap && (!isset($at[$c]) || !Docx::all($at[$c], 'instrText'))) {
                $n = $doc->importNode($cap, true);
                Docx::setPid($n, $c);
                Docx::after($n, $at[$pic]);
                Docx::drop($at[$c] ?? null);
                $at[$c] = $n;
                $m->touch($part);
                self::longFields($m);
                self::afterNumber($n, ': ' . Para::norm((string)($w[3] ?? '')));
                foreach (Docx::all($n, 'highlight') as $h) {
                    Docx::drop($h);
                }
            }
            array_push($now, ...array_filter([$pic, $c]));
        }
        foreach (array_diff($had, $now) as $gone) {
            if (isset($at[$gone]) && $at[$gone]->parentNode) {
                Docx::drop($at[$gone]);
                $m->touch($part);
            }
        }
        return array_values(array_unique($now));
    }

    private static function para(Docx $d, string $pid): ?\DOMElement {
        foreach (Docx::all($d->xml('word/document.xml'), 'p') as $x) {
            if (Docx::pid($x) === $pid && !Docx::up($x, 'Fallback', Docx::MC)) {
                return $x;
            }
        }
        return null;
    }

    /**
     * Put the good copy of a picture in, cut to the part that shows. Its size, place and marks stay as they are, also when
     * they were changed in Word.
     * @param callable(): ?array{0:string,1:string,2:int,3:int} $get bytes, type, width, height
     */
    public static function crisp(Docx $d, string $pid, callable $get): void {
        $p = self::para($d, $pid);
        $pics = $p ? Docx::all($p, 'pic', 'http://schemas.openxmlformats.org/drawingml/2006/picture') : [];
        if (count($pics) !== 1 || !function_exists('imagecreatefromstring')) {
            return;
        }
        $fill = Docx::kid($pics[0], 'blipFill', 'http://schemas.openxmlformats.org/drawingml/2006/picture');
        $blip = Docx::all($pics[0], 'blip', Docx::A)[0] ?? null;
        $ext = Docx::kid(Docx::all($pics[0], 'xfrm', Docx::A)[0] ?? null, 'ext', Docx::A);
        $img = $fill && $blip && $ext ? $get() : null;
        if (!$img || $img[2] * $img[3] > 45000000) {
            return;
        }
        $r = Docx::kid($fill, 'srcRect', Docx::A);
        $c = array_map(static fn ($k) => max(0, min(0.99, (int)($r?->getAttribute($k) ?: 0) / 100000)), ['l' => 'l', 't' => 't', 'r' => 'r', 'b' => 'b']);
        [$sx, $sy] = [(int)round($c['l'] * $img[2]), (int)round($c['t'] * $img[3])];
        $sw = max(1, (int)round((1 - $c['l'] - $c['r']) * $img[2]));
        $sh = max(1, (int)round((1 - $c['t'] - $c['b']) * $img[3]));
        $k = min(1, (int)$ext->getAttribute('cx') / 914400 * 300 / $sw);
        if ($k > 0.97 && !array_filter($c) && $img[1] === 'jpg' && strlen($img[0]) < 1200000) {
            $out = $img[0];
        } else {
            $im = @imagecreatefromstring($img[0]);
            if (!$im) {
                return;
            }
            [$w, $h] = [max(1, (int)round($sw * $k)), max(1, (int)round($sh * $k))];
            $to = imagecreatetruecolor($w, $h);
            imagefill($to, 0, 0, imagecolorallocate($to, 255, 255, 255));
            imagecopyresampled($to, $im, 0, 0, $sx, $sy, $w, $h, $sw, $sh);
            imageinterlace($to, false);
            ob_start();
            imagejpeg($to, null, 88);
            $out = (string)ob_get_clean();
            imagedestroy($im);
            imagedestroy($to);
            if ($r) {
                Docx::drop($r);
            }
        }
        $blip->setAttributeNS(Docx::R, 'r:embed', $d->addPicture('word/document.xml', $out, 'jpg'));
        $d->touch('word/document.xml');
    }

    /**
     * The template's photo table shows a sample photograph, of another building. It never belongs in a report: frames without a
     * photograph get a plain grey picture that says so. For the finished file,
     * rows at the end with neither a photograph nor a caption go. One in between stays: the report refers to photographs by number.
     */
    public static function samples(Docx $m, Docx $tpl, bool $final = false): void {
        $part = 'word/document.xml';
        $rows = static function (Docx $d): array {
            $o = [];
            foreach (Docx::all($d->body(), 'tbl') as $t) {
                $l = Docx::kids($t, 'tr');
                foreach ($l as $i => $tr) {
                    if ($i && preg_match('/SEQ\s+Photo\b/i', implode('', array_map(static fn ($n) => $n->textContent, Docx::all($tr, 'instrText')))) === 1) {
                        $o[] = [$l[$i - 1], $tr];
                    }
                }
            }
            return $o;
        };
        $bytes = static function (Docx $d, \DOMElement $b) use ($part): string {
            $n = $d->target($part, $b->getAttributeNS(Docx::R, 'embed'));
            return $n === null ? '' : sha1($d->raw[$n] ?? '');
        };
        $grey = (string)@file_get_contents(__DIR__ . '/../../img/no-photo.jpg');
        $old = ['' => 1];
        foreach ($rows($tpl) as [$a]) {
            foreach (Docx::all($a, 'blip', Docx::A) as $b) {
                $old[$bytes($tpl, $b)] = 1;
            }
        }
        $L = $rows($m);
        // only the first photograph starts a page. Rows made like the first carried that along, and Word then puts one on a page
        foreach (array_slice($L, 1) as [$a]) {
            foreach (Docx::all($a, 'pageBreakBefore') as $x) {
                Docx::drop($x);
                $m->touch($part);
            }
        }
        $left = count($L);
        $used = false;
        foreach (array_reverse($L) as [$a, $c]) {
            $pics = Docx::all($a, 'blip', Docx::A);
            $sum = $pics ? $bytes($m, $pics[0]) : '';
            $none = !$pics || isset($old[$sum]) || $sum === sha1($grey);
            if ($final && $none && $left > 1 && !$used && preg_match('/^\s*Photograph\s*\d*\s*:?\s*x{4,}\.?\s*$/i', implode('', array_map(static fn ($t) => $t->textContent, Docx::all($c, 't')))) === 1) {
                Docx::drop($a);
                Docx::drop($c);
                $left--;
                $m->touch($part);
                continue;
            }
            $used = true;
            foreach ($grey !== '' && isset($old[$sum]) ? $pics : [] as $b) {
                $b->setAttributeNS(Docx::R, 'r:embed', $m->addPicture($part, $grey, 'jpg'));
                $b->removeAttributeNS(Docx::R, 'link');
                foreach (Docx::kids($b) as $x) {
                    Docx::drop($x);
                }
                foreach ($b->parentNode instanceof \DOMElement ? Docx::kids($b->parentNode, 'srcRect', Docx::A) : [] as $x) {
                    Docx::drop($x);
                }
                $m->touch($part);
            }
        }
    }

    public static function hasPicture(Docx $m, string $pid): bool {
        $p = self::para($m, $pid);
        return $p && Docx::all($p, 'blip', Docx::A);
    }

    /** A drawing stands here: the words that kept its place go, also when only part of them was left. */
    public static function noToken(Docx $m, string $pid): void {
        $p = self::para($m, $pid);
        if ($p && preg_match('/^\s*X?PutDrawingHereX\s*$/', $p->textContent)) {
            foreach (Docx::kids($p, 'r') as $r) {
                if (Docx::kid($r, 't') && !Docx::all($r, 'drawing') && !Docx::all($r, 'pict')) {
                    Docx::drop($r);
                    $m->touch('word/document.xml');
                }
            }
        }
    }

    /** Take a picture out again: what the template had there comes back. */
    public static function noFigure(Docx $m, Docx $tpl, string $pid): bool {
        $p = self::para($m, $pid);
        if (!$p) {
            return true;
        }
        $t = self::para($tpl, $pid);
        foreach (Docx::kids($p) as $k) {
            if ($k->localName !== 'pPr') {
                Docx::drop($k);
            }
        }
        foreach ($t ? Docx::kids($t) : [] as $k) {
            if ($k->localName === 'pPr') {
                continue;
            }
            $n = $m->xml('word/document.xml')->importNode($k, true);
            foreach (Docx::all($n, 'blip', Docx::A) as $b) {
                $name = $tpl->target('word/document.xml', $b->getAttributeNS(Docx::R, 'embed'));
                if ($name !== null && isset($tpl->raw[$name])) {
                    $b->setAttributeNS(Docx::R, 'r:embed', $m->addPicture('word/document.xml', $tpl->raw[$name], strtolower(pathinfo($name, PATHINFO_EXTENSION))));
                }
            }
            $p->appendChild($n);
        }
        $m->touch('word/document.xml');
        return true;
    }

    /**
     * The photo table has the rows Strata shows: rows that are not used go, extra ones are made like the last, and the
     * photographs are numbered through. Rows an engineer added in Word themselves are left alone.
     * @param list<array{0:string,1:string,2?:string}> $want paragraph ids of each picture and its caption, in order, and the caption
     */
    public static function photoRows(Docx $m, array $want): void {
        $want = array_values(array_filter($want, static fn ($x) => is_array($x) && count($x) >= 2 && preg_match('/^[0-9A-F]{8}$/', (string)$x[0]) && preg_match('/^[0-9A-F]{8}$/', (string)$x[1])));
        if (!$want) {
            return;
        }
        $row = [];
        $tbl = null;
        $ids = array_flip(array_column($want, 0));
        foreach (Docx::all($m->body(), 'tbl') as $t) {
            foreach (Docx::kids($t, 'tr') as $tr) {
                foreach (Docx::all($tr, 'p') as $p) {
                    $row[Docx::pid($p)] = $tr;
                    if (isset($ids[Docx::pid($p)])) {
                        $tbl ??= $t;
                    }
                }
            }
        }
        if (!$tbl) {
            return;
        }
        $keep = [];
        $last = null;
        foreach ($want as $w) {
            [$a, $b] = $w;
            if (!isset($row[$a], $row[$b])) {
                if (!$last) {
                    continue;
                }
                $new = [$last[0]->cloneNode(true), $last[1]->cloneNode(true)];
                $at = $last[1];
                foreach ($new as $i => $tr) {
                    foreach (Docx::all($tr, 'p') as $j => $p) {
                        Docx::setPid($p, $j ? Docx::newPid() : [$a, $b][$i]);
                    }
                    foreach (Docx::all($tr, 'drawing') as $g) {
                        Docx::drop($g);
                    }
                    Docx::after($tr, $at);
                    $at = $tr;
                }
                [$row[$a], $row[$b]] = $new;
                $m->touch('word/document.xml');
            }
            if (is_string($w[2] ?? null) && trim($w[2]) !== '') {
                foreach (Docx::all($row[$b], 'p') as $p) {
                    if (Docx::pid($p) === $b && self::afterNumber($p, ': ' . Para::norm($w[2]))) {
                        $m->touch('word/document.xml');
                    }
                }
            }
            // in the order of the page, caption straight below its picture
            foreach ([[$row[$a], $last[1] ?? null], [$row[$b], $row[$a]]] as [$tr, $up]) {
                if ($up && $tr !== $up && $up->parentNode === $tr->parentNode && !(Docx::next($up)?->isSameNode($tr))) {
                    Docx::after($tr, $up);
                    $m->touch('word/document.xml');
                }
            }
            $last = [$row[$a], $row[$b]];
            $keep[] = $last[0];
            $keep[] = $last[1];
        }
        // rows are taken out in pairs: a picture row with the caption row below it
        $rows = Docx::kids($tbl, 'tr');
        $caption = static fn (?\DOMElement $r): bool => $r && preg_match('/SEQ\s+Photo\b/i', implode('', array_map(static fn ($n) => $n->textContent, Docx::all($r, 'instrText')))) === 1;
        // a caption that lost its number gets a new one, made like the others
        $like = null;
        foreach ($keep as $i => $tr) {
            $like ??= $i % 2 && $caption($tr) ? $tr : null;
        }
        foreach ($like ? $keep : [] as $i => $tr) {
            if ($i % 2 === 0 || $caption($tr) || $tr === $keep[$i - 1]) {
                continue;
            }
            foreach ($want as $x) {
                if (($row[$x[1]] ?? null) !== $tr) {
                    continue;
                }
                $new = $like->cloneNode(true);
                foreach (Docx::all($new, 'p') as $j => $p) {
                    Docx::setPid($p, $j ? Docx::newPid() : (string)$x[1]);
                    if (!$j && is_string($x[2] ?? null) && trim($x[2]) !== '') {
                        self::afterNumber($p, ': ' . Para::norm($x[2]));
                    }
                }
                Docx::after($new, $tr);
                Docx::drop($tr);
                $keep[$i] = $row[$x[1]] = $new;
                $m->touch('word/document.xml');
            }
        }
        // rows that were already gone from the page when the Word file was made are left empty there
        $empty = static fn (\DOMElement $r): bool => trim($r->textContent) === '' && !Docx::all($r, 'drawing') && !Docx::all($r, 'pict');
        for ($i = 0; $i + 1 < count($rows); $i++) {
            if (!in_array($rows[$i], $keep, true) && !in_array($rows[$i + 1], $keep, true) && !$caption($rows[$i]) && ($caption($rows[$i + 1]) || ($empty($rows[$i]) && $empty($rows[$i + 1])))) {
                Docx::drop($rows[$i]);
                Docx::drop($rows[$i + 1]);
                $m->touch('word/document.xml');
                $i++;
            }
        }
        // a caption without a photograph that only repeats another caption was left behind by an older version
        $said = static fn (\DOMElement $r): string => preg_replace('/^Photograph\s*\d*\s*:\s*/u', '', Para::norm(implode('', array_map(static fn ($p) => Para::text($p), Docx::all($r, 'p')))));
        $real = [];
        foreach ($keep as $i => $tr) {
            if ($i % 2) {
                $real[$said($tr)] = true;
            }
        }
        $before = null;
        foreach (Docx::kids($tbl, 'tr') as $tr) {
            if ($before && $caption($tr) && $caption($before) && !in_array($tr, $keep, true) && isset($real[$said($tr)])) {
                Docx::drop($tr);
                $m->touch('word/document.xml');
                continue;
            }
            $before = $tr;
        }
        // the photographs start on a page of their own, and a picture stays with its caption. The template does this with
        // empty lines, which only works out when every line has exactly the height it had there
        $rows = Docx::kids($tbl, 'tr');
        foreach ($rows as $i => $tr) {
            if (!isset($rows[$i + 1]) || $caption($tr) || !$caption($rows[$i + 1])) {
                continue;
            }
            foreach (Docx::all($tr, 'p') as $p) {
                $pp = Docx::kid($p, 'pPr');
                if (!$pp) {
                    $pp = Docx::mk($p, 'pPr');
                    $p->insertBefore($pp, $p->firstChild);
                }
                // only the first one: rows made like it would each start a page in Word (LibreOffice ignores it inside a table)
                foreach ($i ? Docx::kids($pp, 'pageBreakBefore') : [] as $x) {
                    Docx::drop($x);
                    $m->touch('word/document.xml');
                }
                foreach ($i ? ['keepNext'] : ['pageBreakBefore', 'keepNext'] as $l) {
                    if (!Docx::kid($pp, $l)) {
                        $st = Docx::kid($pp, 'pStyle');
                        $pp->insertBefore(Docx::mk($p, $l), $st ? $st->nextSibling : $pp->firstChild);
                        $m->touch('word/document.xml');
                    }
                }
            }
        }
        for ($e = $tbl->previousSibling; $e; $e = $up) {
            $up = $e->previousSibling;
            if ($e instanceof \DOMElement && !in_array($e->localName, ['bookmarkStart', 'bookmarkEnd'], true)) {
                if (!Docx::is($e, 'p') || trim(Para::text($e)) !== '' || Docx::all($e, 'drawing') || Docx::all($e, 'pict') || Docx::all($e, 'sectPr') || Docx::all($e, 'br')) {
                    break;
                }
                Docx::drop($e);
                $m->touch('word/document.xml');
            }
        }
        $n = 0;
        foreach (Docx::kids($tbl, 'tr') as $tr) {
            if (!$caption($tr)) {
                continue;
            }
            $n++;
            $on = false;
            $set = false;
            foreach (Docx::all($tr, 'r') as $r) {
                $type = Docx::val(Docx::kid($r, 'fldChar'), 'fldCharType');
                if ($type === 'separate') {
                    $on = true;
                } elseif ($type === 'end') {
                    break;
                } elseif ($on) {
                    foreach (Docx::kids($r, 't') as $t) {
                        if ($t->textContent !== ($set ? '' : (string)$n)) {
                            Docx::setT($t, $set ? '' : (string)$n);
                            $m->touch('word/document.xml');
                        }
                        $set = true;
                    }
                }
            }
        }
    }
}
