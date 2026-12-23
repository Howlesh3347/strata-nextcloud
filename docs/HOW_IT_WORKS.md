# The Nextcloud apps, part by part (v9.9.1)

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
| `js/strata-photos.js` | Pictures put in by hand: figures, the photo appendix, the drawing; captions from the Observations; rows |
| `js/strata-wordview.js` | Keeps page and Word file in step: wording, values, line kinds, formatting, new and removed lines |
| `js/strata-word.js` | Builds the first Word file from the template in the browser (also the offline export) |
| `lib/Word/Engine.php` | Everything done to the .docx on the server: merge, coloured copy, values, lists, pictures, photo rows, parts taken out, contents list |
| `lib/Word/Para.php`, `Docx.php` | Changing words inside a paragraph without touching its formatting; reading and writing the package |
| `lib/Service/WordService.php` | Opens and saves editor sessions, brings the master up to date, makes the finished file |
| `lib/Service/JobService.php` | Jobs. One change at a time per job (lock), so the page, a colleague and the AI never overwrite each other |
| `lib/Service/PatchGuard.php` | Checks what the Analysis Module sends and lists what was left out |
| `lib/Controller/McpController.php` | The Analysis Module connection (MCP) |

### 1.3 What a job remembers (`state`)
`off` + `keep`: a part in both is hidden on the page only; in `off` alone it is taken out of Word. `opt`: versions picked. `fig`: pictures, crops and marks, saved one by one. Keys are `fig1`, `fig2`, `w<number>` (a line of the template) or a paragraph id (added photo rows start with `00F0`). `wb`, `wv`, `wl`, `wf`, `wkey`: what both layers looked like when they last agreed. `ai`: counts changes from outside.

### 1.4 Rules that were learned the hard way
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

### 1.5 Analysis Module connection
The client names it should spell exactly are set by an admin under Access & Purge → Client names. Address: `/apps/strata/api/v1/mcp` with a personal token. Tools: `strata_get_briefing`, `strata_list_jobs`, `strata_get_job`, `strata_get_document` (long text in parts with `offset`), `strata_update_job`, `strata_list_templates`. The answer to an update has `notes`: made-up section names, values without a colour, crops out of range, firm details and so on are left out or put right, and said so. Anything that could run in the page (scripts, frames, event attributes) is taken out of drafted text.

## 2. Deck Folders
Pick a folder on a board and every card gets `<board>/<card>/` with its attachments and `Card description.md`. It works both ways, and a job every five minutes catches what was missed. Nothing is ever deleted: folders of deleted cards go to `_Deleted cards`, removed attachments to `_Removed from card`. Strata starts a job from a card and reads the card's files where they are.

## 3. Tests
Never against the live site.

| Test | Covers | Run |
|---|---|---|
| `tests/word/by_hand.py` | 30 checks with mouse, keyboard and clipboard: early typing, values, pasting, closing right after typing, pictures, rows, contents list, last pages, two people | `STRATA_URL STRATA_USER STRATA_PASS` (and `…USER2`, `…PASS2`) |
| `tests/api/mcp.py` | 33 checks of the Analysis Module connection and of saving at the same moment | same |
| `tests/word/engine.php` | The .docx engine on its own, without a browser | `php engine.php template.docx` |
| `tests/card_picker_test.py` | Jobs from Deck cards | see its head |
| `deckfolders/tests/browser_test.py` | 31 checks of Deck Folders | see its README |

`tests/word/onlyoffice_local.sh` starts a private ONLYOFFICE next to a practice Nextcloud; `bump.sh` makes browsers drop the old plugin.
