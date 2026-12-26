# The Nextcloud apps, part by part (v9.17.0)

For whoever changes the apps. Installing is in the README.

| Folder | What it is |
|---|---|
| `strata/` | The Strata app: jobs, Simplified View, Word View, Analysis Module connection, admin pages |
| `strata-editor-plugin/` | A small helper that runs inside ONLYOFFICE and lets Strata read and change the open Word file |
| `deckfolders/` | Deck Folders: each Deck board and card is a real folder with the card's attachments and description |
| `tests/` | Tests for all of them. They make their own jobs, use made-up data and clean up |

## 1. Strata

### 1.1 Two layers
- **Simplified View** (the page) is where the work happens. **Word View** is the job's real Word file, open in ONLYOFFICE underneath. The layers button at the right edge swaps them at the same line.
- The server keeps one **master .docx** per job and template. The editor works on a coloured copy of it (`view-…`), and what is typed there is merged back into the master paragraph by paragraph. Untouched parts of the firm's file stay byte for byte as they were.
- Every paragraph has an id. `wp` maps a line of the processed template to the paragraph id in this job's file.

### 1.2 Who does what
| File | Does |
|---|---|
| `js/strata-app.js` | Jobs, the page, saving, hover cards, choices, figures with crop and marks, pasting, admin pages |
| `js/strata-sync.js` | Puts two versions of a job together: sections line by line (`section`), settings (`value`), and keeps on this computer what is not saved yet |
| `js/strata-status.js` | Tells the person what is going on: the line for the Word file (`WV.phase()`) and the panel for work that takes a while (`work`, `step`, `end`, `bad`). It holds nothing up |
| `js/strata-photos.js` | Pictures put in by hand: figures and the drawing; the photo appendix as the page shows it, its rows |
| `js/strata-obs.js` | The photographs and observations window: sources, gallery, large photograph with zoom and marks, observations, captions; writes the result into the report and reads changes back |
| `js/strata-extract.js` | Whole pages (`sheets`) and readable emails (`mail`); photographs out of PDF, Word, email and zip files, in reading order, in the browser. The PDF reader (pdf.js, Apache 2.0) is in `js/vendor/` |
| `js/strata-wordview.js` | Keeps page and Word file in step: wording, values, line kinds, formatting, new and removed lines |
| `js/strata-word.js` | Builds the first Word file from the template in the browser (also the offline export) |
| `lib/Word/Engine.php` | Everything done to the .docx on the server: merge, coloured copy, values, lists, pictures, photo rows, parts taken out, contents list |
| `lib/Word/Para.php`, `Docx.php` | Changing words inside a paragraph without touching its formatting; reading and writing the package |
| `lib/Word/Review.php` | Reads the finished report line by line with its numbers and finds what needs no judgement |
| `lib/Service/WordService.php` | Opens and saves editor sessions, brings the master up to date, makes the finished file |
| `lib/Service/JobService.php` | Jobs. One change at a time per job (lock), so the page, a colleague and the AI never overwrite each other |
| `lib/Service/Together.php` | Who has a job open, which window looks after the Word file, and the server's half of putting settings together |
| `lib/Service/PatchGuard.php` | Checks what the Analysis Module sends and lists what was left out |
| `lib/Controller/McpController.php` | The Analysis Module connection (MCP) |

### 1.3 What a job remembers (`state`)
`off` + `keep`: a part in both is hidden on the page only; in `off` alone it is taken out of Word. `opt`: versions picked. `fig`: pictures, crops and marks, saved one by one. Keys are `fig1`, `fig2`, `w<number>` (a line of the template) or a paragraph id (added photo rows start with `00F0`). `wb`, `wv`, `wl`, `wf`, `wkey`: what both layers looked like when they last agreed. `ttl`: headings chosen or typed. `revapp`: the appendix of reviewed documents was put back by hand although Document Review is out (`withPart`, `matchParts`). `ai`: counts changes from outside.

Undo (`strata-app.js`): one list of snapshots with the page, the values and the state. Typing in one line is one step. Changes from colleagues and from Word are worked into the older snapshots (`rebase`), so undo never takes back somebody else's work.

Line classes on the page: `n n2 n3` numbered, `u` plain, `bl` bullet, `al` with `a b c` letters, `q` quote, `sb` subheading, `cap` caption, `h3`. The plugin's `makeKind` gives them their look in Word, `again` starts a list afresh.

`pho`: the photographs and observations window. `ph` is the gallery (`img` the good copy, `lo` the light one, both in the job's `sources`), `docs` the documents already read, `list` the headings (`h`) and observations (`c` the caption, `p` its photographs with `crop`, marks `m` and an `own` caption), `view` the zoom of gallery photographs. A line in the report belongs to an entry of `list` through `data-ob`, a photo row through `pl` in `state.fig`.

### 1.3a Who is right (from 9.14.0)
**Page and Word.** While Simplified View is in front, the page always wins: `pass()` in `strata-wordview.js` only ever writes to Word. Word counts while Word View is in front; `hide()` takes the last look and only then changes sides. A line that Word loses is put in again. `wd` remembers lines that were taken out, so an older copy cannot bring them back.

**One window has the Word file.** Every window reports to `GET /jobs/{id}/version?win=…&at=…&front=…&do=…` (table `strata_seen`), every 4 seconds alone and every 1.3 with company. The answer says who else is there (`people`), whether this window has the Word file (`lead`) and whether another one asks for it (`ask`). `do=want` asks, `give` hands over, `bye` leaves. `front` 1 is Word View (nobody gets it then), 2 is a finished file being made (the others wait). A window that is silent for 14 seconds has lost it. All other windows run without an editor.

**Saving.** Each piece (`b:` section, `f:` value, `s:` setting) remembers in `state.rv` the version it changed in and by which window. A window sends the version it knows (`had`), its name (`win`) and a running number (`seq`). A piece somebody else changed since then is not overwritten: it comes back in `stale` or `staleF`, the window fetches the job (`pull`), puts base, own and theirs together (`absorb`) and saves again. An answer older than the window's own last save (`TOPV`) is not used. Lines get their id the moment they are made (`giveIds`), or the same line would have two names in two windows.

**Typing is never blocked by an update.** An update waits for a pause of a second, at most a few seconds, and puts the cursor back by line and by the words around it (`caretIn`, `putCaret`, `moved1`). The line somebody else types in is marked by a style sheet of its own (`hold`), so nothing of it is ever saved in the text.

**No connection.** `api()` marks such errors with `off`. `lineDown` keeps the unsaved pieces with their base in localStorage and tries again with longer pauses; `lineUp` lets Word start from a fresh copy. `bringBack` works leftovers of a closed window into the job.

**Safety net.** While page and Word say different things and nothing is on its way, everything is sent once more, then Word gets a fresh copy, for as long as it takes. A download sends along what every line says; `finished()` refuses when the file says something else, and the window starts from a fresh copy.

**From 9.15.0.** A window that gets the Word file while its page is older than the job fetches the job first (`startWord`), also when that has to wait for the photographs window. At a download `Engine::truth()` puts every place of a linked detail right by the page (cover, headers, footers, text) before the lines are compared, so such a line needs no second try. `groups.parts` says which lines stand in which part now; `Engine::sections()` uses it, so a part can be taken out when all of the template's lines are gone. `Engine::breaks()` puts page breaks behind the last words and drops empty pages after the last picture. The same merge rules exist twice, in `strata-sync.js` (`value`) and `Together::merge`: change both. Job numbers are counted in the app setting `last_job_<year>`, never from the jobs that are left.

**From 9.16.0.** Originals of photographs wait in IndexedDB (`strata-photographs`, 30 days) until they are up; `OB.resume()` sends what was cut off when the job is opened again. A window with Word View in front counts as busy only for two minutes after the last thing done in it (`WV.quiet()`), then it hands the Word file over. `Engine::roomForIssues()` makes room for a second issue in the revision table, in the download only, and measures from the template.

**From 9.17.0: one person at a time.** App setting `one_person` (on by default, Access & Purge). A window asks with `do=enter` before it loads a job; when somebody else (another user, not another window) is in it, the answer has `locked` and the window waits outside (`front` 3 in `strata_seen`, `do=wait` every 4 seconds). The one inside gets the names in `knock`; after 10 minutes without a key, a mouse move or anything in Word it saves everything and leaves (`knocked`). A window counts as inside for 75 seconds after its last sign of life, because a tab in the background reports once a minute. Saving is never refused: words typed without a connection go in first, then that window is closed (`thrown`). When two are in at the switch, the one with the Word file stays. `GET /jobs?only=open` says which jobs are open and by whom.

### 1.4 Pictures: light and good
Pictures are kept twice: 1,100 pixels for the page and the editor, up to 2,600 for the report. The download puts the good copy in (`Engine::crisp`): cut to the part that shows, 300 dots per inch, JPG. A photograph always fills the height of its row (5,670 twips in the template) and never changes it. Captions are held at two lines, measured in Segoe UI at the width of the cell.

Drawings: the first one stands in the template's own place (`w<number>`), further ones are lines of their own (`00F0…`) with `draw: 1` in `state.fig`; the server starts each on a new page (`textPics`, `figure`). `Engine::samples` swaps the template's sample photograph for `img/no-photo.jpg` and, in the finished file, takes out unused rows at the end.

### 1.5 Fresh copies of the Word file
Wording goes into the open file at once. Pictures, marks, photo rows and parts taken out need a fresh copy: it loads out of sight behind the one in use (`mountNext`), waits until nobody is typing, takes over the last words, the cursor and the scroll position (`here`, `there` in the plugin) and then changes places.

### 1.6 Rules that were learned the hard way
- Something two windows can both make from the same facts (an observation's line, a photo row) gets an id that follows from the facts (`lineId`, `rowId`). With ids made up at random it would be there twice, or each window would remove the other's.
- A line with a number that Word counts itself (photo captions) is only ever reworded. Written anew, the number stands there twice.
- Before a download, lines in tables have to agree as well. New photo rows are copies of the row above and carry its caption until then; that is why captions also travel with the rows.
- An older copy of the Word file can hand in its changes late. Only the copy in use may win over what stands in the master (`Engine::patch`, `$wins`).
- New lines are modelled on a line of the same kind as it was before this save, not on what that line has just become.
- Two windows that both write to one Word file will lose words sooner or later, whatever the merging. That is why there is one.
- The editor takes the keyboard while it opens. The frame gets the permission `focus-without-user-activation 'none'` before it goes into the page; set later it has no effect. Browsers without it fall back to handing the keyboard back.
- Word squeezes the spaces of justified lines. The page does too (`word-spacing`), so that lines end at nearly the same words.
- In the editor's copy yellow is darker, because white letters on yellow cannot be read when the editor is set to dark. Coloured values have no yellow there at all.
- The editor takes the keyboard when it opens. While it is underneath, the page takes it straight back.
- What is typed while the Word file is still being made is compared with what the page said at that moment, and sent afterwards.
- The editor hands its changes to the server only after some seconds. The plugin asks it to do so at once (`flush`), and lines that a copy never had are put back from the page.
- "Synced" is only shown when the page itself is saved too.
- Letters + job number (`ABC123456`) read as one word. Only the letters that differ may move, or the number leaves its control and the cover goes empty.
- An emptied control in one place never clears the stored detail everywhere.
- Photo rows: the first starts on its own page and pictures keep with their caption. The template did this with empty lines.
- The template's yellow means "decide this". It goes once something is decided, and stays on the rest.
- In the editor's copy only: trailing blanks in the header are cut and photo rows are a hair lower, so pages fall where they do in Word.
- Change `LINK_VERSION` in `WordService.php` whenever the plugin changes; browsers keep the old one otherwise.
- A photo row made like the first one must not keep `pageBreakBefore`: Word obeys it in every row, LibreOffice and ONLYOFFICE do not show it. What only Microsoft Word shows has to be checked in the file itself.
- The server's `key` is the newest copy, not always the one a window works in. Every save, download and fresh copy says which one that is (`using`), and that one has to answer (`settle`).
- Enter after a heading makes the browser start a bare block. `bareLines` turns it into a line with a kind; anything else in a section never reaches Word.
- A line taken out on the page is remembered (`dels`, and `state.wd` with the job). A fresh copy made just before would otherwise bring it back.
- A new line in Word takes the look of its neighbour, bold and italics included. `own` clears that first.
- New points take the list of the template's points (`styleOfList`), or they count 1.1 in section 7.
- Numbers of figures may be a `fldSimple` in the template. It is a result, never wording.
- Highlighting can sit on the paragraph mark or an empty run as well as on the words.

### 1.7 Analysis Module connection
The client names it should spell exactly are set by an admin under Access & Purge → Client names. Address: `/apps/strata/api/v1/mcp` with a personal token. Tools: `strata_get_briefing`, `strata_list_jobs`, `strata_get_job`, `strata_get_document` (long text in parts with `offset`), `strata_update_job`, `strata_list_templates`, `strata_review_report` (the finished report as text, checks and rules; with `pages` the pages as one picture, drawn by ONLYOFFICE and kept for an hour in the server's temporary folder). `rules/final-review.md` is a copy of the skill's rule 15, made by `tools/build_kit.py`. Findings come back as `check` in a patch and are kept in `state.check`; they do not count as a change to the report. The answer to an update has `notes`: made-up section names, values without a colour, crops out of range, firm details and so on are left out or put right, and said so. Anything that could run in the page (scripts, frames, event attributes) is taken out of drafted text.

## 2. Deck Folders
Pick a folder on a board and every card gets `<board>/<card>/` with its attachments and `Card description.md`. It works both ways, and a job every five minutes catches what was missed. Nothing is ever deleted: folders of deleted cards go to `_Deleted cards`, removed attachments to `_Removed from card`. Strata starts a job from a card and reads the card's files where they are.

## 3. Tests
Never against the live site.

| Test | Covers | Run |
|---|---|---|
| `tests/word/together.py` | Bad internet, a window closed with unsaved work, several people typing at once, handing over the Word file, the Analysis Module writing meanwhile, a deleted job. `ROUNDS` and `PEOPLE` say how long and with how many | same as below |
| `tests/unit/sync_test.py` | How two versions of a job are put together, in a browser but without a server | nothing |
| `tests/word/one_person.py` | 38 checks of what went wrong for one person in ten real reports | same as below |
| `tests/word/second_round.py` | 39 checks of what the second rebuilding of the reports turned up | same as below |
| `tests/word/status.py` | 43 checks: what Strata says while Word is syncing, a download runs or fails, files go up; one person at a time with all its ways out. The other tests switch that setting off | an admin and a second user |
| `tests/word/pictures.py` | Pictures moved, cut and pasted, Appendix C, two people with photographs, two downloads at once | same as below |
| `tests/word/everyday.py` | 47 checks of a normal working day: undo, pasting, lists, looks reaching Word, pictures in the text, choices, addresses, search, emails | same as below |
| `tests/word/appendices.py` | 31 checks: unused photo slots, one and several drawings, Appendix C with Document Review, up to the downloaded file | same as below |
| `tests/word/review.py` | 21 checks: two photographs on a page, the automatic checks, the assistant's tool with page pictures, findings shown in Strata | same as below |
| `tests/word/photos.py` | 30 checks of the photographs and observations window, up to the downloaded file, and that Word stays usable while a picture changes | same as below |
| `tests/word/by_hand.py` | 33 checks with mouse, keyboard and clipboard: early typing, values, pasting, closing right after typing, pictures, rows, contents list, last pages, two people | `STRATA_URL STRATA_USER STRATA_PASS` (and `…USER2`, `…PASS2`) |
| `tests/api/mcp.py` | 33 checks of the Analysis Module connection and of saving at the same moment | same |
| `tests/word/engine.php` | The .docx engine on its own, without a browser | `php engine.php template.docx` |
| `tests/card_picker_test.py` | Jobs from Deck cards | see its head |
| `deckfolders/tests/browser_test.py` | 31 checks of Deck Folders | see its README |

`tests/word/onlyoffice_local.sh` starts a private ONLYOFFICE next to a practice Nextcloud; `bump.sh` makes browsers drop the old plugin.
