<?php
declare(strict_types=1);

namespace OCA\Strata\Word;

/** Character-level reading and editing of one paragraph, keeping the runs, fonts and content controls it already has. */
class Para {
    /** Order Word expects inside w:rPr. */
    private const ORDER = ['rStyle', 'rFonts', 'b', 'bCs', 'i', 'iCs', 'caps', 'smallCaps', 'strike', 'dstrike', 'outline', 'shadow', 'emboss', 'imprint', 'noProof', 'snapToGrid', 'vanish', 'webHidden', 'color', 'spacing', 'w', 'kern', 'position', 'sz', 'szCs', 'highlight', 'u', 'effect', 'bdr', 'shd', 'fitText', 'vertAlign', 'rtl', 'cs', 'em', 'lang', 'eastAsianLayout', 'specVanish', 'oMath'];
    private const FMT = ['b', 'i', 'u', 'strike', 'vertAlign', 'highlight', 'sz', 'rFonts', 'color'];

    public static function norm(string $s): string {
        return str_replace(["\u{00A0}", "\u{2007}", "\u{202F}"], ' ', str_replace("\u{200B}", '', $s));
    }

    /** @return string[] */
    public static function chars(string $s): array {
        return $s === '' ? [] : (preg_split('//u', $s, -1, PREG_SPLIT_NO_EMPTY) ?: []);
    }

    public static function strata(\DOMElement $sdt): string {
        $t = Docx::val(Docx::kid(Docx::kid($sdt, 'sdtPr'), 'tag'));
        return str_starts_with($t, 'st:') ? $t : '';
    }

    /**
     * One entry per visible character. Field results (page numbers, dates) and empty-control hints are left out.
     * @return list<array{ch:string,n:\DOMElement,i:int,r:\DOMElement,c:string,s:string,sd:?\DOMElement}>
     */
    public static function slots(\DOMElement $p): array {
        $o = [];
        $fld = [];
        $walk = static function (\DOMElement $n, string $c, string $s, ?\DOMElement $sd) use (&$walk, &$o, &$fld): void {
            for ($k = $n->firstChild; $k; $k = $k->nextSibling) {
                if (!$k instanceof \DOMElement) {
                    continue;
                }
                if ($k->namespaceURI === Docx::MC || in_array($k->localName, ['pPr', 'del', 'rPr', 'drawing', 'pict', 'object', 'fldSimple'], true)) {
                    continue;
                }
                if ($k->localName === 'sdt') {
                    $pr = Docx::kid($k, 'sdtPr');
                    if (Docx::kid($pr, 'showingPlcHdr') && (self::strata($k) !== '' && Docx::kid($pr, 'dataBinding') === null)) {
                        continue;
                    }
                    $tag = self::strata($k);
                    $own = $tag !== '' && Docx::val(Docx::kid($pr, 'alias')) === 'strata';
                    $in = Docx::kid($k, 'sdtContent');
                    if ($in) {
                        $walk($in, $own ? $c : (Docx::val(Docx::kid($pr, 'id')) ?: 'x'), $tag !== '' ? $tag : $s, $own ? $sd : $k);
                    }
                    continue;
                }
                if ($k->localName === 'r' && $k->namespaceURI === Docx::W) {
                    for ($t = $k->firstChild; $t; $t = $t->nextSibling) {
                        if (!$t instanceof \DOMElement || $t->namespaceURI !== Docx::W) {
                            continue;
                        }
                        if ($t->localName === 'fldChar') {
                            $ty = Docx::val($t, 'fldCharType');
                            if ($ty === 'begin') {
                                $fld[] = 1;
                            } elseif ($ty === 'end') {
                                array_pop($fld);
                            }
                            continue;
                        }
                        if ($fld) {
                            continue;
                        }
                        if ($t->localName === 't') {
                            foreach (self::chars($t->textContent) as $i => $ch) {
                                $o[] = ['ch' => $ch, 'n' => $t, 'i' => $i, 'r' => $k, 'c' => $c, 's' => $s, 'sd' => $sd];
                            }
                        } elseif ($t->localName === 'tab' || $t->localName === 'ptab') {
                            $o[] = ['ch' => "\t", 'n' => $t, 'i' => 0, 'r' => $k, 'c' => $c, 's' => $s, 'sd' => $sd];
                        } elseif (($t->localName === 'br' && Docx::val($t, 'type') !== 'page' && Docx::val($t, 'type') !== 'column') || $t->localName === 'cr') {
                            $o[] = ['ch' => "\n", 'n' => $t, 'i' => 0, 'r' => $k, 'c' => $c, 's' => $s, 'sd' => $sd];
                        } elseif ($t->localName === 'noBreakHyphen') {
                            $o[] = ['ch' => "\u{2011}", 'n' => $t, 'i' => 0, 'r' => $k, 'c' => $c, 's' => $s, 'sd' => $sd];
                        }
                    }
                    continue;
                }
                $walk($k, $c, $s, $sd);
            }
        };
        $walk($p, '', '', null);
        return $o;
    }

    /** @param list<array> $sl */
    public static function str(array $sl): string {
        return self::norm(implode('', array_column($sl, 'ch')));
    }

    public static function text(\DOMElement $p): string {
        return self::str(self::slots($p));
    }

    /** Word-level differences. @return list<array{0:int,1:int,2:int,3:int}> [old from, old to, new from, new to] in characters */
    public static function diff(string $a, string $b): array {
        $tok = static function (string $s): array {
            preg_match_all('/\s+|[\p{L}\p{N}\'’]+|[^\s\p{L}\p{N}]/u', $s, $m);
            return $m[0];
        };
        $A = $tok($a);
        $B = $tok($b);
        $n = count($A);
        $m = count($B);
        for ($pre = 0; $pre < $n && $pre < $m && $A[$pre] === $B[$pre]; $pre++);
        for ($suf = 0; $suf < $n - $pre && $suf < $m - $pre && $A[$n - 1 - $suf] === $B[$m - 1 - $suf]; $suf++);
        $pa = $pb = [0];
        foreach ($A as $t) {
            $pa[] = end($pa) + mb_strlen($t);
        }
        foreach ($B as $t) {
            $pb[] = end($pb) + mb_strlen($t);
        }
        $N = $n - $pre - $suf;
        $M = $m - $pre - $suf;
        if ($N === 0 && $M === 0) {
            return [];
        }
        if ($N * $M > 4000000 || $N === 0 || $M === 0) {
            return [[$pa[$pre], $pa[$n - $suf], $pb[$pre], $pb[$m - $suf]]];
        }
        $L = array_fill(0, $N + 1, array_fill(0, $M + 1, 0));
        for ($i = $N - 1; $i >= 0; $i--) {
            for ($j = $M - 1; $j >= 0; $j--) {
                $L[$i][$j] = $A[$pre + $i] === $B[$pre + $j] ? $L[$i + 1][$j + 1] + 1 : max($L[$i + 1][$j], $L[$i][$j + 1]);
            }
        }
        $out = [];
        $i = $j = 0;
        while ($i < $N || $j < $M) {
            if ($i < $N && $j < $M && $A[$pre + $i] === $B[$pre + $j]) {
                $i++;
                $j++;
                continue;
            }
            $i0 = $i;
            $j0 = $j;
            while (($i < $N || $j < $M) && !($i < $N && $j < $M && $A[$pre + $i] === $B[$pre + $j])) {
                if ($j < $M && ($i >= $N || $L[$i][$j + 1] >= $L[$i + 1][$j])) {
                    $j++;
                } else {
                    $i++;
                }
            }
            $out[] = [$pa[$pre + $i0], $pa[$pre + $i], $pb[$pre + $j0], $pb[$pre + $j]];
        }
        return $out;
    }

    /** Cut the run so that slot $s starts a run of its own. */
    public static function splitBefore(array $s): \DOMElement {
        $r = $s['r'];
        $before = $r->cloneNode(false);
        $moved = false;
        $stop = $s['n'];
        for ($c = $r->firstChild; $c; $c = $nx) {
            $nx = $c->nextSibling;
            if (Docx::is($c, 'rPr')) {
                $before->appendChild($c->cloneNode(true));
                continue;
            }
            if ($c === $stop) {
                if ($s['i'] > 0) {
                    $ch = self::chars($c->textContent);
                    $t = Docx::mk($r, 't');
                    $before->appendChild($t);
                    Docx::setT($t, implode('', array_slice($ch, 0, $s['i'])));
                    Docx::setT($c, implode('', array_slice($ch, $s['i'])));
                    $moved = true;
                }
                break;
            }
            $before->appendChild($c);
            $moved = $moved || $c instanceof \DOMElement;
        }
        if ($moved) {
            $r->parentNode->insertBefore($before, $r);
        }
        return $r;
    }

    private static function fill(\DOMElement $r, string $text): void {
        foreach (preg_split('/(\n|\t)/', $text, -1, PREG_SPLIT_DELIM_CAPTURE) as $bit) {
            if ($bit === '') {
                continue;
            }
            if ($bit === "\n" || $bit === "\t") {
                $r->appendChild(Docx::mk($r, $bit === "\n" ? 'br' : 'tab'));
                continue;
            }
            $t = Docx::mk($r, 't');
            $r->appendChild($t);
            Docx::setT($t, $bit);
        }
    }

    public static function newRun(\DOMElement $near, ?\DOMElement $rPr, string $text): \DOMElement {
        $r = Docx::mk($near, 'r');
        if ($rPr) {
            // a copy first: importNode hands back the very same node when it comes from this document, which would take the
            // look away from the line it was borrowed from
            $pr = $near->ownerDocument->importNode($rPr->cloneNode(true), true);
            foreach (Docx::kids($pr, 'rPrChange') as $x) {
                Docx::drop($x);
            }
            foreach (Docx::kids($pr, 'rStyle') as $x) {
                if (stripos(Docx::val($x), 'placeholder') !== false) {
                    Docx::drop($x);
                }
            }
            $r->appendChild($pr);
        }
        self::fill($r, $text);
        return $r;
    }

    /**
     * Change the paragraph's wording to $new. Characters change inside the runs they sit in.
     * @param string[] $ctl for each new character, the id of the content control it belongs to ('' = none)
     * @return \DOMElement[] content controls whose text changed
     */
    public static function retype(\DOMElement $p, string $new, array $ctl = []): array {
        $hs = self::diff(self::text($p), $new);
        $nc = self::chars($new);
        // only the letters that differ: letters before a job number ("ABC123456") are not part of the number, though they read as one word
        $s0 = self::slots($p);
        $oc = self::chars(self::str($s0));
        $same = static fn (int $o, int $n): bool => $oc[$o] === $nc[$n] && (!$ctl || ($ctl[$n] ?? '') === ($s0[$o]['c'] ?? ''));
        foreach ($hs as &$h) {
            while ($h[0] < $h[1] && $h[2] < $h[3] && $same($h[0], $h[2])) {
                $h[0]++;
                $h[2]++;
            }
            while ($h[0] < $h[1] && $h[2] < $h[3] && $same($h[1] - 1, $h[3] - 1)) {
                $h[1]--;
                $h[3]--;
            }
        }
        unset($h);
        $touched = [];
        foreach (array_reverse($hs) as [$os, $oe, $ns, $ne]) {
            $ins = implode('', array_slice($nc, $ns, $ne - $ns));
            $sl = self::slots($p);
            for ($k = $os; $k < $oe; $k++) {
                if ($sl[$k]['sd']) {
                    $touched[spl_object_id($sl[$k]['sd'])] = $sl[$k]['sd'];
                }
            }
            if ($ins !== '') {
                $want = $ctl[$ns] ?? null;
                $L = $sl[$os - 1] ?? null;
                $R = $sl[$os] ?? null;
                $D = $oe > $os ? $sl[$os] : null;
                $use = null;
                if ($D && ($want === null || $D['c'] === $want)) {
                    $use = ['R', $D];
                } elseif ($L && ($want === null || $L['c'] === $want)) {
                    $use = ['L', $L];
                } elseif ($R && ($want === null || $R['c'] === $want)) {
                    $use = ['R', $R];
                }
                if ($use) {
                    [$side, $s] = $use;
                    if ($s['sd']) {
                        $touched[spl_object_id($s['sd'])] = $s['sd'];
                    }
                    if ($s['n']->localName === 't' && !str_contains($ins, "\n") && !str_contains($ins, "\t")) {
                        $ch = self::chars($s['n']->textContent);
                        array_splice($ch, $s['i'] + ($side === 'L' ? 1 : 0), 0, [$ins]);
                        Docx::setT($s['n'], implode('', $ch));
                    } else {
                        $run = self::newRun($p, Docx::kid($s['r'], 'rPr'), $ins);
                        if ($side === 'R') {
                            $r = self::splitBefore($s);
                            $r->parentNode->insertBefore($run, $r);
                        } elseif (isset($sl[$os]) && $sl[$os]['r'] === $s['r']) {
                            $r = self::splitBefore($sl[$os]);
                            $r->parentNode->insertBefore($run, $r);
                        } else {
                            Docx::after($run, $s['r']);
                        }
                    }
                } elseif ($L || $R) {
                    // the neighbours sit in another content control: put the text next to it, outside
                    $s = $L ?? $R;
                    $edge = $s['r'];
                    while ($edge->parentNode !== $p) {
                        $edge = $edge->parentNode;
                    }
                    $run = self::newRun($p, Docx::kid($s['r'], 'rPr'), $ins);
                    $L ? Docx::after($run, $edge) : $p->insertBefore($run, $edge);
                } else {
                    $home = null;
                    foreach (Docx::all($p, 'sdt') as $sd) {
                        if ($want && Docx::val(Docx::kid(Docx::kid($sd, 'sdtPr'), 'id')) === $want) {
                            $home = $sd;
                        }
                    }
                    $spare = null;
                    foreach (Docx::kids($p, 'r') as $r) {
                        $spare = $r;
                    }
                    $pr = $home ? (Docx::all($home, 'rPr')[0] ?? null) : ($spare ? Docx::kid($spare, 'rPr') : Docx::kid(Docx::kid($p, 'pPr'), 'rPr'));
                    $run = self::newRun($p, $pr, $ins);
                    if ($home) {
                        Docx::kid($home, 'sdtContent')->appendChild($run);
                        $touched[spl_object_id($home)] = $home;
                    } else {
                        $p->appendChild($run);
                    }
                }
            }
            if ($oe > $os) {
                $sl = self::slots($p);
                // the inserted text sits before or after the old characters depending on where it was put
                $cur = implode('', array_column($sl, 'ch'));
                $old = array_slice($sl, $os, null);
                $at = $os;
                $ic = self::chars(self::norm($ins));
                $curN = self::chars(self::norm($cur));
                if ($ic && array_slice($curN, $os, count($ic)) === $ic) {
                    $at = $os + count($ic);
                }
                unset($old);
                $gone = [];
                for ($k = $at; $k < $at + $oe - $os; $k++) {
                    $gone[spl_object_id($sl[$k]['n'])][] = $sl[$k];
                }
                foreach ($gone as $list) {
                    $n = $list[0]['n'];
                    $r = $list[0]['r'];
                    if ($n->localName === 't') {
                        $ch = self::chars($n->textContent);
                        foreach ($list as $s) {
                            unset($ch[$s['i']]);
                        }
                        $ch ? Docx::setT($n, implode('', $ch)) : Docx::drop($n);
                    } else {
                        Docx::drop($n);
                    }
                    if ($r->parentNode && count(Docx::kids($r)) === count(Docx::kids($r, 'rPr'))) {
                        $box = $r->parentNode;
                        // keep one empty run inside a control so its formatting survives
                        if (!($box instanceof \DOMElement && $box->localName === 'sdtContent' && count(Docx::kids($box)) === 1)) {
                            Docx::drop($r);
                        }
                    }
                }
            }
        }
        foreach ($touched as $k => $sd) {
            self::filled($sd);
            // a dropdown whose words are all gone goes too; Word would show its hint in the finished report
            if (self::sdtText($sd) === '' && !Docx::kid(Docx::kid($sd, 'sdtPr'), 'dataBinding') && Docx::is($sd->parentNode, 'p')) {
                Docx::drop($sd);
                unset($touched[$k]);
            }
        }
        return array_values($touched);
    }

    /** A control that now holds real text is no longer showing its hint. */
    public static function filled(\DOMElement $sd): void {
        $pr = Docx::kid($sd, 'sdtPr');
        foreach (Docx::kids($pr, 'showingPlcHdr') as $x) {
            Docx::drop($x);
        }
        foreach (Docx::all(Docx::kid($sd, 'sdtContent'), 'rStyle') as $x) {
            if (stripos(Docx::val($x), 'placeholder') !== false) {
                Docx::drop($x);
            }
        }
        $dt = Docx::kid($pr, 'date');
        if ($dt && preg_match('~^(\d{1,2})/(\d{1,2})/(\d{4})$~', trim(self::sdtText($sd)), $m)) {
            $dt->setAttributeNS(Docx::W, 'w:fullDate', sprintf('%04d-%02d-%02dT00:00:00Z', $m[3], $m[2], $m[1]));
        }
    }

    public static function sdtText(\DOMElement $sd): string {
        return implode('', array_map(static fn ($t) => $t->textContent, Docx::all(Docx::kid($sd, 'sdtContent'), 't')));
    }

    // ---- formatting ----

    /** @return array<string,string> */
    public static function fmt(\DOMElement $r, bool $colour = true): array {
        $o = [];
        $pr = Docx::kid($r, 'rPr');
        foreach (self::FMT as $k) {
            $e = Docx::kid($pr, $k);
            if ($k === 'color' && !$colour) {
                continue;
            }
            if (!$e) {
                $o[$k] = '';
            } elseif (in_array($k, ['b', 'i', 'strike'], true)) {
                $o[$k] = in_array(Docx::val($e), ['0', 'false', 'off'], true) ? '0' : '1';
            } elseif ($k === 'rFonts') {
                $o[$k] = str_replace('Selawik', 'Segoe UI', Docx::val($e, 'ascii'));
            } else {
                $o[$k] = strtolower(Docx::val($e));
                if ($k === 'highlight') {
                    // the editor's copy shows the template's yellow darker (see Engine::fonts)
                    $o[$k] = ['none' => '', 'darkyellow' => 'yellow'][$o[$k]] ?? $o[$k];
                }
            }
        }
        return $o;
    }

    public static function put(\DOMElement $pr, \DOMElement $e): void {
        foreach (Docx::kids($pr, $e->localName) as $x) {
            Docx::drop($x);
        }
        $k = array_search($e->localName, self::ORDER, true);
        $ref = null;
        foreach (Docx::kids($pr) as $c) {
            $i = array_search($c->localName, self::ORDER, true);
            if ($i !== false && $i > $k) {
                $ref = $c;
                break;
            }
        }
        $pr->insertBefore($e, $ref);
    }

    /** Set some formatting on characters [$from, $to). @param array<string,string> $set */
    public static function format(\DOMElement $p, int $from, int $to, array $set): void {
        $sl = self::slots($p);
        if (isset($sl[$to]) && $sl[$to]['r'] === $sl[$to - 1]['r']) {
            self::splitBefore($sl[$to]);
            $sl = self::slots($p);
        }
        if ($from > 0 && $sl[$from - 1]['r'] === $sl[$from]['r']) {
            self::splitBefore($sl[$from]);
            $sl = self::slots($p);
        }
        $done = [];
        for ($i = $from; $i < $to; $i++) {
            $r = $sl[$i]['r'];
            if (isset($done[spl_object_id($r)])) {
                continue;
            }
            $done[spl_object_id($r)] = $r;
            $pr = Docx::kid($r, 'rPr');
            if (!$pr) {
                $pr = Docx::mk($r, 'rPr');
                $r->insertBefore($pr, $r->firstChild);
            }
            foreach ($set as $k => $v) {
                if ($v === '') {
                    foreach (Docx::kids($pr, $k) as $x) {
                        Docx::drop($x);
                    }
                    if ($k === 'sz') {
                        foreach (Docx::kids($pr, 'szCs') as $x) {
                            Docx::drop($x);
                        }
                    }
                } elseif (in_array($k, ['b', 'i', 'strike'], true)) {
                    self::put($pr, Docx::mk($r, $k, $v === '0' ? ['val' => '0'] : []));
                } elseif ($k === 'rFonts') {
                    self::put($pr, Docx::mk($r, $k, ['ascii' => $v, 'hAnsi' => $v, 'cs' => $v]));
                } else {
                    self::put($pr, Docx::mk($r, $k, ['val' => $k === 'color' ? strtoupper($v) : ($k === 'vertAlign' && $v === 'baseline' ? 'baseline' : $v)]));
                    if ($k === 'sz') {
                        self::put($pr, Docx::mk($r, 'szCs', ['val' => $v]));
                    }
                }
            }
        }
    }
}
