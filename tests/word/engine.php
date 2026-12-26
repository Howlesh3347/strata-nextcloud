<?php
// Regression checks for the Word engine, run with: php engine.php <template.docx>
declare(strict_types=1);
$lib = __DIR__ . '/../../strata/lib/Word/';
foreach (['Docx', 'Para', 'Engine'] as $f) require $lib . $f . '.php';
use OCA\Strata\Word\Docx; use OCA\Strata\Word\Engine; use OCA\Strata\Word\Para;
$tpl = file_get_contents($argv[1]);
$bad = 0;
$ok = function (string $n, bool $c, string $x = '') use (&$bad) { echo ($c ? 'PASS ' : 'FAIL ') . $n . ($c ? '' : '  ' . $x) . "\n"; $bad += $c ? 0 : 1; };
$tops = fn (string $b) => array_map(fn ($e) => $e->localName . ':' . sha1($e->ownerDocument->saveXML($e)), array_slice(Docx::kids(Docx::load($b)->body()), 0, 12));
$ps = fn (Docx $d) => array_values(array_filter(Docx::all($d->xml('word/document.xml'), 'p'), fn ($p) => !Docx::up($p, 'Fallback', Docx::MC)));

// 1. the editor saves lines without an identity, or with 00000000
$e = Docx::load($tpl); $n = 0;
foreach ($ps($e) as $i => $p) if ($i % 40 === 7) { $n % 2 ? $p->removeAttributeNS(Docx::W14, 'paraId') : Docx::setPid($p, '00000000'); $n++; }
$e->touch('word/document.xml');
$r = Engine::patch($tpl, $tpl, $e->bytes());
$ok("lines that lost their identity ($n) add nothing at the top", $tops($r['bytes']) === $tops($tpl));
// 2. a new empty nameless line inside an emptied dropdown
$e = Docx::load($tpl); $sd = null;
foreach (Docx::kids($e->body(), 'sdt') as $s) if (str_contains($s->textContent, 'Choose One')) $sd = $s;
if ($sd) {
    $c = Docx::kid($sd, 'sdtContent'); while ($c->firstChild) $c->removeChild($c->firstChild);
    $q = Docx::mk($c, 'p'); Docx::setPid($q, '00000000'); $c->appendChild($q); $e->touch('word/document.xml');
    $r = Engine::patch($tpl, $tpl, $e->bytes());
    $ok('an emptied dropdown puts no line on the cover', $tops($r['bytes']) === $tops($tpl));
}
// 3. a control showing its grey hint is not read as wording
$e = Docx::load($tpl); $hit = null;
foreach (Docx::all($e->xml('word/document.xml'), 'sdt') as $s) if (!$hit && Docx::kid(Docx::kid($s, 'sdtPr'), 'dataBinding') && Docx::is($s->parentNode, 'p') && Para::sdtText($s) !== '' && !Docx::kid(Docx::kid($s, 'sdtPr'), 'showingPlcHdr')) $hit = $s;
if ($hit) {
    foreach (Docx::all($hit, 't') as $i => $t) Docx::setT($t, $i ? '' : ']Client[');
    $pr = Docx::kid($hit, 'sdtPr'); $pr->appendChild(Docx::mk($pr, 'showingPlcHdr')); $e->touch('word/document.xml');
    $r = Engine::patch($tpl, $tpl, $e->bytes());
    $ok('a grey hint never becomes text', !str_contains(Docx::load($r['bytes'])->raw['word/document.xml'], ']Client['));
}
// 4. parts taken out leave the cover alone, and the contents list follows
$d = Docx::load($tpl); $els = Docx::kids($d->body()); $rng = []; $k = 0;
foreach ($els as $i => $x) if (Docx::is($x, 'p') && Docx::val(Docx::kid(Docx::kid($x, 'pPr'), 'pStyle')) === 'Heading1') $rng['s-' . $k++] = [$i, $i + 5];
$m = Engine::marks($d, $rng); Engine::leaveOut($d, $m, ['s-1', 's-6']); Engine::contents($d); $b = $d->bytes();
$ok('cover the same with parts taken out', array_slice($tops($b), 0, 3) === array_slice($tops($tpl), 0, 3));
$toc = array_values(array_filter(array_map(fn ($p) => str_starts_with(Docx::val(Docx::kid(Docx::kid($p, 'pPr'), 'pStyle')), 'TOC1') ? $p->textContent : '', $ps(Docx::load($b)))));
$ok('contents list closes up', count($toc) > 5 && (bool)preg_match('/2\./', $toc[1]) && !str_contains(implode($toc), 'Maintenance'), implode(' / ', $toc));
// 6. "ABC" + job number reads as one word: the number stays in its own control, everywhere
$m = Docx::load($tpl); $spans = []; $log = [];
foreach ($m->textParts() as $part) foreach (Docx::all($m->xml($part), 'p') as $p) if (($k = mb_strpos(Para::text($p), 'XInsertPRJX')) !== false) $spans[Docx::pid($p)] = [[$k, 'XInsertPRJX', 'st:f:project_no', 'r']];
Engine::settle($m, $spans, ['project_no' => '123456'], [], $log);
$in = []; foreach ($m->textParts() as $part) foreach (Docx::all($m->xml($part), 'sdt') as $x) { $b = Docx::kid(Docx::kid($x, 'sdtPr'), 'dataBinding'); if ($b && str_contains(Docx::val($b, 'xpath'), 'Company[')) $in[] = Para::sdtText($x); }
$ok('job number sits in its control in every place', $in !== [] && array_unique($in) === ['123456'], implode('|', $in));
// 7. a number that slipped out of its control goes back in, however the line was left behind; other wording is kept
foreach (['the number typed beside it' => ['123456', true], 'only the letters left' => ['', true], 'the raw placeholder beside it' => ['XInsertPRJX', true], 'the control\'s own prompt beside it' => [']Client[', true], 'wording of your own beside it' => ['to be confirmed', false]] as $n => [$left, $fix]) {
    $m = Docx::load($tpl); $lines = 0; $good = 0; $keep = [];
    foreach ($m->textParts() as $part) foreach (Docx::all($m->xml($part), 'sdt') as $x) {
        $b = Docx::kid(Docx::kid($x, 'sdtPr'), 'dataBinding');
        if (!$b || !str_contains(Docx::val($b, 'xpath'), 'Company[') || !($p = Docx::up($x, 'p')) || !str_contains(Para::text($p), 'XInsertPRJX')) continue;
        foreach (Docx::all($x, 't') as $t) Docx::setT($t, '');
        $own1 = $left; if ($left === ']Client[') { $h = Docx::kid(Docx::kid(Docx::kid($x, 'sdtPr'), 'placeholder'), 'docPart'); preg_match('~w:val="' . ($h ? Docx::val($h) : '-') . '"[^>]*>(.*?)</w:docPart>~s', $m->raw['word/glossary/document.xml'] ?? '', $g); $own1 = isset($g[1]) ? ']' . trim(strip_tags($g[1]), " \n[]") . '[' : ''; }
        if ($own1 !== '') { $r = Docx::mk($p, 'r'); $t = Docx::mk($p, 't'); $r->appendChild($t); Docx::setT($t, $own1); $x->parentNode->insertBefore($r, $x); }
        $m->touch($part); $keep[] = $p; $lines++;
    }
    $m = Docx::load($m->bytes()); $log = []; Engine::heal($m, Docx::load($tpl), ['XInsertPRJX' => '123456'], $log);
    $m = Docx::load($m->bytes()); $full = 0; $own = 0; $junk = 0;
    foreach ($m->textParts() as $part) { $junk += preg_match('/XInsertPRJX|\\][A-Z]\\w+(?: \\w+)?\\[/', $m->xml($part)->textContent); foreach (Docx::all($m->xml($part), 'sdt') as $x) { $b = Docx::kid(Docx::kid($x, 'sdtPr'), 'dataBinding'); if ($b && str_contains(Docx::val($b, 'xpath'), 'Company[') && Para::sdtText($x) === '123456') $full++; } foreach (Docx::all($m->xml($part), 'p') as $p) if (str_contains(Para::text($p), 'to be confirmed')) $own++; }
    $ok('put right: ' . $n, $lines > 3 && ($fix ? $full === $lines && !$junk : $own > 0), "$lines lines, $full put right, $own kept, $junk left over");
}
// 8. photo rows: rows left empty go, captions come with the rows, the number is written once
$m = Docx::load($tpl); $tb = null; foreach (Docx::all($m->body(), 'tbl') as $t) if (str_contains($t->textContent, 'SEQ Photo')) $tb = $t;
if ($tb) {
    $rows = Docx::kids($tb, 'tr'); $id = fn ($r) => Docx::pid(Docx::all($r, 'p')[0]);
    foreach ([4, 5] as $i) foreach (Docx::all($rows[$i], 'p') as $p) foreach (Docx::kids($p) as $k) if ($k->localName !== 'pPr') Docx::drop($k);
    $want = [[$id($rows[0]), $id($rows[1]), 'First caption.'], [$id($rows[2]), $id($rows[3]), 'Second caption.'], ['00F0AAAA', '00F0AAAB', 'Third caption.']];
    Engine::photoRows($m, $want); $got = array_values(array_filter(array_map(fn ($r) => trim(implode('', array_map(fn ($t) => $t->textContent, Docx::all($r, 't')))), Docx::kids($tb, 'tr'))));
    $ok('photo rows and captions', $got === ['Photograph 1: First caption.', 'Photograph 2: Second caption.', 'Photograph 3: Third caption.'] && count(Docx::kids($tb, 'tr')) === 6, count(Docx::kids($tb, 'tr')) . ' ' . implode(' | ', $got));
    // out of order, and one caption that lost its number
    $rows = Docx::kids($tb, 'tr'); foreach (Docx::all($rows[3], 'p') as $p) foreach (Docx::kids($p) as $k) if ($k->localName !== 'pPr') Docx::drop($k);
    Engine::photoRows($m, [$want[2], $want[0], $want[1]]); $got = array_values(array_filter(array_map(fn ($r) => trim(implode('', array_map(fn ($t) => $t->textContent, Docx::all($r, 't')))), Docx::kids($tb, 'tr'))));
    $ok('photo rows in page order, number put back', array_map(fn ($g) => preg_replace('/\d+/', '#', $g), $got) === ['Photograph #: Third caption.', 'Photograph #: First caption.', 'Photograph #: Second caption.'] && count(Docx::kids($tb, 'tr')) === 6, implode(' | ', $got));
    // a caption left behind by an old version goes, one that says something of its own stays
    foreach (['Third caption.', 'My own words.'] as $w) { $l = Docx::kids($tb, 'tr'); $x = end($l)->cloneNode(true); foreach (Docx::all($x, 'p') as $p) Docx::setPid($p, Docx::newPid()); $ts = Docx::all($x, 't'); $last = end($ts); foreach ($ts as $t) if (!preg_match('/^(Photograph|\d+|\s*)$/', trim($t->textContent))) Docx::setT($t, ''); Docx::setT($last, ': ' . $w); Docx::after($x, end($l)); }
    Engine::photoRows($m, [$want[2], $want[0], $want[1]]); $got = array_values(array_filter(array_map(fn ($r) => trim(implode('', array_map(fn ($t) => $t->textContent, Docx::all($r, 't')))), Docx::kids($tb, 'tr'))));
    $ok('a caption without a photograph that repeats another goes, other words stay', array_map(fn ($g) => preg_replace('/\d+/', '#', $g), $got) === ['Photograph #: Third caption.', 'Photograph #: First caption.', 'Photograph #: Second caption.', 'Photograph #: My own words.'], implode(' | ', $got));
}
// what the page says is what the file says: halved details, a place that differs, yellow copies, the revision table
$say = fn (Docx $d, string $id) => Para::text(array_values(array_filter($ps($d), fn ($p) => Docx::pid($p) === $id))[0]);
$T = Docx::load($tpl); $m = Docx::load($tpl); $v = ['XFullAddressX' => '56 Fifth Cl, Testville QLD 4000', 'XClientNameX' => 'Some Client'];
$in = array_values(array_filter($ps($T), fn ($p) => str_contains(Para::text($p), 'XFullAddressX') && !Docx::up($p, 'txbxContent') && !Docx::up($p, 'tbl')));
if (count($in) > 1) {
    [$one, $two] = [Docx::pid($in[0]), Docx::pid($in[1])]; $w = strtr(Para::text($in[1]), $v); $L = [$one => strtr(Para::text($in[0]), ['XFullAddressX' => '9 Old Rd, Elsewhere QLD 1'] + $v), $two => $w]; $log = [];
    foreach ($m->textParts() as $part) foreach (Docx::all($m->xml($part), 'sdt') as $sd) if (Para::sdtText($sd) === 'XFullAddressX') { foreach (Docx::all($sd, 't') as $i => $t) Docx::setT($t, $i ? '' : ', '); $m->touch($part); }
    Engine::truth($m, $T, $v, $L, array_fill_keys(array_map(fn ($p) => Docx::pid($p), $ps($T)), 1), $log); $m = Docx::load($m->bytes());
    $all = fn (string $x) => implode('|', array_map(fn ($part) => implode('|', array_map(fn ($p) => Para::text($p), Docx::all($m->xml($part), 'p'))), array_values(array_filter($m->textParts(), fn ($n) => $n !== 'word/document.xml' || $x === 'doc'))));
    $ok('a halved address is whole again on the cover, in the footer and in the text', substr_count($all('doc'), $v['XFullAddressX']) >= 4 && str_contains($all(''), $v['XFullAddressX']) && $say($m, $two) === $w, $say($m, $two));
    $ok('a place that differs keeps its own and is not linked any more', $say($m, $one) === $L[$one] && !array_filter(Docx::all(array_values(array_filter($ps($m), fn ($p) => Docx::pid($p) === $one))[0], 'dataBinding'), fn ($b) => str_contains(Docx::val($b, 'xpath'), 'Abstract')), $say($m, $one));
}
$m = Docx::load($tpl); $y = null; foreach ($ps($m) as $p) if (!$y && !Docx::up($p, 'tbl') && !Docx::up($p, 'txbxContent') && ($h = Docx::all($p, 'highlight')) && mb_strlen(Para::text($p)) > 40 && count(Docx::all($p, 'r')) === count(array_filter(Docx::all($p, 'r'), fn ($r) => Docx::all($r, 'highlight')))) $y = $p;
if ($y) {
    $c = $y->cloneNode(true); Docx::setPid($c, Docx::newPid()); foreach (Docx::all($c, 't') as $i => $t) Docx::setT($t, $i ? '' : 'My own words.'); Docx::after($c, $y); $id = Docx::pid($c);
    Engine::specks($m, $T, [], [], [], [], true); $m->touch('word/document.xml'); $m = Docx::load($m->bytes()); $c = array_values(array_filter($ps($m), fn ($p) => Docx::pid($p) === $id))[0];
    $ok('a line typed below a yellow one is not yellow in the report', !array_filter(Docx::all($c, 'highlight'), fn ($h) => Docx::up($h, 'pPr') || trim(implode('', array_map(fn ($t) => $t->textContent, Docx::all(Docx::up($h, 'r') ?? $c, 't')))) !== ''));
}
$m = Docx::load($tpl); $tb = null; foreach (Docx::all($m->body(), 'tbl') as $x) if (!$tb && str_starts_with(trim(implode('', array_map(fn ($t) => $t->textContent, Docx::all(Docx::kids($x, 'tr')[0], 't')))), 'Date')) $tb = $x;
if ($tb) {
    $r1 = Docx::kids($tb, 'tr')[1]; $r2 = $r1->cloneNode(true); foreach (Docx::all($r2, 'p') as $p) Docx::setPid($p, Docx::newPid()); $c = Docx::kids($r2, 'tc')[2]; foreach (array_slice(Docx::all($c, 'p'), 1) as $p) Docx::drop($p); Docx::after($r2, $r1);
    Engine::revisionRows($m, [['20/12/2026', true], ['24/12/2026', true]]); $m->touch('word/document.xml'); $m = Docx::load($m->bytes()); foreach (Docx::all($m->body(), 'tbl') as $x) if (count(Docx::kids($x, 'tr')) === 3 && str_contains($x->textContent, '20/12/2026')) $tb = $x; $rs = Docx::kids($tb, 'tr'); $c = fn ($r, $i) => trim(implode('/', array_map(fn ($p) => Para::text($p), Docx::all(Docx::kids($r, 'tc')[$i], 'p'))));
    $ok('dates of issues stand still, the author is complete in every row', $c($rs[1], 0) === '20/12/2026' && $c($rs[2], 0) === '24/12/2026' && !Docx::all($rs[1], 'instrText') && trim($c($rs[1], 2), "/ ") === trim($c($rs[2], 2), "/ "), $c($rs[1], 0) . ' ' . $c($rs[2], 0) . ' ' . $c($rs[2], 2));
}
exit($bad ? 1 : 0);
