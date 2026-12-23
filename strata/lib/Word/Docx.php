<?php
declare(strict_types=1);

namespace OCA\Strata\Word;

/** A .docx opened as parts. XML parts are parsed on demand; untouched parts are written back byte for byte. */
class Docx {
    public const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    public const W14 = 'http://schemas.microsoft.com/office/word/2010/wordml';
    public const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
    public const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    public const MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006';
    public const REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
    public const CT = 'http://schemas.openxmlformats.org/package/2006/content-types';
    private const XML = 'http://www.w3.org/XML/1998/namespace';

    /** @var array<string,string> */
    public array $raw = [];
    /** @var array<string,\DOMDocument> */
    private array $dom = [];
    /** @var array<string,bool> */
    private array $dirty = [];

    public static function load(string $bytes): self {
        $tmp = tempnam(sys_get_temp_dir(), 'stw');
        file_put_contents($tmp, $bytes);
        $z = new \ZipArchive();
        $d = new self();
        try {
            if ($z->open($tmp) !== true) {
                throw new \RuntimeException('That is not a Word (.docx) file.');
            }
            for ($i = 0; $i < $z->numFiles; $i++) {
                $n = (string)$z->getNameIndex($i);
                if (!str_ends_with($n, '/')) {
                    $d->raw[$n] = (string)$z->getFromIndex($i);
                }
            }
            $z->close();
        } finally {
            @unlink($tmp);
        }
        if (!isset($d->raw['word/document.xml'])) {
            throw new \RuntimeException('That is not a Word (.docx) file.');
        }
        return $d;
    }

    public function bytes(): string {
        foreach (array_keys($this->dirty) as $n) {
            $this->raw[$n] = (string)$this->dom[$n]->saveXML();
        }
        $this->dirty = [];
        $tmp = tempnam(sys_get_temp_dir(), 'stw');
        $z = new \ZipArchive();
        try {
            $z->open($tmp, \ZipArchive::OVERWRITE);
            foreach ($this->raw as $n => $b) {
                $z->addFromString($n, $b);
                if (preg_match('/\.(png|jpe?g|gif|webp)$/i', $n)) {
                    $z->setCompressionName($n, \ZipArchive::CM_STORE);
                }
            }
            $z->close();
            return (string)file_get_contents($tmp);
        } finally {
            @unlink($tmp);
        }
    }

    public function xml(string $name): ?\DOMDocument {
        if (!isset($this->dom[$name])) {
            if (!isset($this->raw[$name])) {
                return null;
            }
            $x = new \DOMDocument();
            $x->preserveWhiteSpace = true;
            if (!$x->loadXML($this->raw[$name], LIBXML_NONET | LIBXML_PARSEHUGE | LIBXML_COMPACT)) {
                throw new \RuntimeException('A part of the Word file could not be read (' . $name . ').');
            }
            $this->dom[$name] = $x;
        }
        return $this->dom[$name];
    }

    public function touch(string $name): void {
        $this->xml($name);
        $this->dirty[$name] = true;
    }

    public function changed(): bool {
        return $this->dirty !== [];
    }

    /** Replace a whole part with new XML text. */
    public function put(string $name, string $bytes): void {
        unset($this->dom[$name], $this->dirty[$name]);
        $this->raw[$name] = $bytes;
    }

    /** @return string[] main text, headers and footers */
    public function textParts(): array {
        return array_values(array_filter(array_keys($this->raw), static fn ($n) => preg_match('~^word/(document|header\d*|footer\d*)\.xml$~', $n) === 1));
    }

    public function body(): \DOMElement {
        return self::kid($this->xml('word/document.xml')->documentElement, 'body');
    }

    // ---- small DOM helpers ----

    public static function is(?\DOMNode $n, string $l, string $ns = self::W): bool {
        return $n instanceof \DOMElement && $n->localName === $l && $n->namespaceURI === $ns;
    }

    /** @return \DOMElement[] */
    public static function kids(?\DOMNode $n, string $l = '', string $ns = self::W): array {
        $o = [];
        for ($c = $n?->firstChild; $c; $c = $c->nextSibling) {
            if ($c instanceof \DOMElement && ($l === '' || ($c->localName === $l && $c->namespaceURI === $ns))) {
                $o[] = $c;
            }
        }
        return $o;
    }

    /** @return \DOMElement[] children in any namespace */
    public static function kidsAny(?\DOMNode $n): array {
        return self::kids($n);
    }

    public static function kid(?\DOMNode $n, string $l, string $ns = self::W): ?\DOMElement {
        for ($c = $n?->firstChild; $c; $c = $c->nextSibling) {
            if ($c instanceof \DOMElement && $c->localName === $l && $c->namespaceURI === $ns) {
                return $c;
            }
        }
        return null;
    }

    /** @return \DOMElement[] */
    public static function all(\DOMDocument|\DOMElement|null $n, string $l, string $ns = self::W): array {
        return $n ? iterator_to_array($n->getElementsByTagNameNS($ns, $l), false) : [];
    }

    public static function val(?\DOMElement $e, string $a = 'val'): string {
        return $e ? $e->getAttributeNS(self::W, $a) : '';
    }

    public static function up(?\DOMNode $n, string $l, string $ns = self::W): ?\DOMElement {
        for ($x = $n?->parentNode; $x instanceof \DOMElement; $x = $x->parentNode) {
            if ($x->localName === $l && $x->namespaceURI === $ns) {
                return $x;
            }
        }
        return null;
    }

    public static function mk(\DOMNode $near, string $l, array $attrs = []): \DOMElement {
        $doc = $near instanceof \DOMDocument ? $near : $near->ownerDocument;
        $e = $doc->createElementNS(self::W, 'w:' . $l);
        foreach ($attrs as $k => $v) {
            $e->setAttributeNS(self::W, 'w:' . $k, (string)$v);
        }
        return $e;
    }

    public static function next(\DOMNode $n): ?\DOMElement {
        do {
            $n = $n->nextSibling;
        } while ($n && !$n instanceof \DOMElement);
        return $n;
    }

    public static function after(\DOMNode $new, \DOMNode $ref): void {
        $ref->parentNode->insertBefore($new, $ref->nextSibling);
    }

    public static function drop(?\DOMNode $n): void {
        $n?->parentNode?->removeChild($n);
    }

    public static function setT(\DOMElement $t, string $v): void {
        while ($t->firstChild) {
            $t->removeChild($t->firstChild);
        }
        $t->appendChild($t->ownerDocument->createTextNode($v));
        $t->setAttributeNS(self::XML, 'xml:space', 'preserve');
    }

    public static function pid(\DOMElement $p): string {
        return strtoupper($p->getAttributeNS(self::W14, 'paraId'));
    }

    public static function setPid(\DOMElement $p, string $id): void {
        $p->setAttributeNS(self::W14, 'w14:paraId', $id);
    }

    public static function newPid(): string {
        return sprintf('%08X', random_int(0x01000000, 0x7FFFFFFE));
    }

    /** Give every paragraph an identity. @return int how many were missing one */
    public function ensurePids(): int {
        $n = 0;
        foreach ($this->textParts() as $part) {
            foreach (self::all($this->xml($part), 'p') as $p) {
                if (self::pid($p) === '') {
                    self::setPid($p, self::newPid());
                    $this->touch($part);
                    $n++;
                }
            }
        }
        return $n;
    }

    /** Ids made up here for lines the editor saved without one. @var array<string,bool> */
    public array $lost = [];

    /**
     * The editor sometimes saves a line with no identity (or 00000000, or somebody else's). Such a line gets one worked out
     * from the line before it, so the same line gets the same id in every copy and is never taken for a new one.
     */
    public function nameLost(?self $like = null): void {
        foreach ($this->textParts() as $part) {
            // the same line in the earlier copy, if it had an identity there: it gets that one back
            $after = $have = [];
            if ($like && isset($like->raw[$part])) {
                $was = '';
                foreach (self::all($like->xml($part), 'p') as $p) {
                    if (!self::up($p, 'Fallback', self::MC)) {
                        $id = self::pid($p);
                        $after[$was] = $id;
                        $was = $id;
                    }
                }
                foreach (self::all($this->xml($part), 'p') as $p) {
                    if (!self::up($p, 'Fallback', self::MC)) {
                        $have[self::pid($p)] = true;
                    }
                }
            }
            $seen = [];
            $prev = '';
            $n = 0;
            foreach (self::all($this->xml($part), 'p') as $p) {
                if (self::up($p, 'Fallback', self::MC)) {
                    continue;
                }
                $id = self::pid($p);
                if ($id !== '' && $id !== '00000000' && !isset($seen[$id])) {
                    $seen[$id] = true;
                    $prev = $id;
                    $n = 0;
                    continue;
                }
                $back = $n === 0 ? ($after[$prev] ?? '') : '';
                if ($back !== '' && $back !== '00000000' && !isset($have[$back]) && !isset($like->lost[$back])) {
                    $seen[$back] = true;
                    $prev = $back;
                    self::setPid($p, $back);
                    $this->touch($part);
                    continue;
                }
                do {
                    $new = sprintf('%08X', hexdec(substr(sha1($part . '|' . $prev . '|' . $n++), 0, 8)) & 0x7FFFFFFF);
                } while (isset($seen[$new]));
                $seen[$new] = true;
                $this->lost[$new] = true;
                self::setPid($p, $new);
                $this->touch($part);
            }
        }
    }

    /** @return array<string,\DOMElement> relationship id => element */
    public function rels(string $part): array {
        $x = $this->xml(self::relName($part));
        $o = [];
        foreach (self::kids($x?->documentElement) as $r) {
            $o[$r->getAttribute('Id')] = $r;
        }
        return $o;
    }

    public static function relName(string $part): string {
        return dirname($part) . '/_rels/' . basename($part) . '.rels';
    }

    /** Bytes of the part a relationship points at. */
    public function target(string $part, string $rid): ?string {
        $r = $this->rels($part)[$rid] ?? null;
        if (!$r || $r->getAttribute('TargetMode') === 'External') {
            return null;
        }
        $t = $r->getAttribute('Target');
        return ltrim(str_starts_with($t, '/') ? $t : dirname($part) . '/' . $t, '/');
    }

    public function addRel(string $part, string $type, string $target, bool $external = false): string {
        $name = self::relName($part);
        if (!isset($this->raw[$name])) {
            $this->put($name, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="' . self::REL . '"/>');
        }
        $have = $this->rels($part);
        for ($i = count($have) + 1; isset($have['rIdS' . $i]); $i++);
        $root = $this->xml($name)->documentElement;
        $e = $root->ownerDocument->createElementNS(self::REL, 'Relationship');
        $e->setAttribute('Id', 'rIdS' . $i);
        $e->setAttribute('Type', $type);
        $e->setAttribute('Target', $target);
        if ($external) {
            $e->setAttribute('TargetMode', 'External');
        }
        $root->appendChild($e);
        $this->touch($name);
        return 'rIdS' . $i;
    }

    public function addPicture(string $part, string $bytes, string $ext): string {
        $name = 'strata_' . substr(sha1($bytes), 0, 16) . '.' . $ext;
        $this->raw['word/media/' . $name] ??= $bytes;
        $ct = $this->xml('[Content_Types].xml')->documentElement;
        $known = false;
        foreach (self::kids($ct, 'Default', self::CT) as $d) {
            $known = $known || strtolower($d->getAttribute('Extension')) === $ext;
        }
        if (!$known) {
            $d = $ct->ownerDocument->createElementNS(self::CT, 'Default');
            $d->setAttribute('Extension', $ext);
            $d->setAttribute('ContentType', 'image/' . ($ext === 'jpg' ? 'jpeg' : $ext));
            $ct->insertBefore($d, $ct->firstChild);
            $this->touch('[Content_Types].xml');
        }
        return $this->addRel($part, self::R . '/image', 'media/' . $name);
    }

    /** Pictures nothing in the report points to any more are taken out of the file. */
    public function sweep(): void {
        $kept = [];
        foreach ($this->textParts() as $part) {
            $rel = self::relName($part);
            $r = $this->xml($rel)?->documentElement;
            if (!$r) {
                continue;
            }
            $x = (string)$this->xml($part)->saveXML();
            foreach (iterator_to_array($r->childNodes) as $e) {
                if (!$e instanceof \DOMElement || !str_ends_with($e->getAttribute('Type'), '/image') || $e->getAttribute('TargetMode') === 'External') {
                    continue;
                }
                if (!str_contains($x, '="' . $e->getAttribute('Id') . '"')) {
                    $r->removeChild($e);
                    $this->touch($rel);
                }
            }
        }
        foreach (array_keys($this->raw) as $n) {
            if (str_ends_with($n, '.rels')) {
                $kept[] = isset($this->dom[$n]) ? (string)$this->dom[$n]->saveXML() : $this->raw[$n];
            }
        }
        $all = implode('', $kept);
        foreach (array_keys($this->raw) as $n) {
            if (preg_match('~^word/media/(.+)$~', $n, $m) && !str_contains($all, 'media/' . $m[1] . '"')) {
                unset($this->raw[$n]);
            }
        }
    }

    /** @return array{0:array<string,string>,1:array<string,string>} [id => name, name => id] */
    public function styles(): array {
        $a = $b = [];
        foreach (self::kids($this->xml('word/styles.xml')?->documentElement, 'style') as $s) {
            $n = strtolower(self::val(self::kid($s, 'name')));
            $a[self::val($s, 'styleId')] = $n;
            $b[self::val($s, 'type') . ':' . $n] = self::val($s, 'styleId');
        }
        return [$a, $b];
    }
}
