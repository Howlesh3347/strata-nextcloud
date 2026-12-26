# Strata for Nextcloud

A workspace for engineering reports inside Nextcloud. Fill in a report on a clean page, with the real Word file live underneath, and download it in your own firm's template.

- **Two layers.** *Simplified View* shows the report as a page: coloured values (sure, check, not found), the source of each value on hover, choices on a click, undo for everything. *Word View* is the actual .docx in ONLYOFFICE. They stay in step in both directions, also with several people at once.
- **Your template stays yours.** Only what you change is changed. Cover, headers, numbering and formatting are left as they are in your Word file.
- **Pictures.** Drop files on a figure or pick them from the job's documents, crop, add labels, an outline and a north mark. Pictures in the text get a numbered caption.
- **Photographs and observations.** One window takes photographs out of the job's documents, groups them into observations with one caption each, and fills the Observations section and the photo appendix. Word is kept light while you work and gets the good copies in the download.
- **AI connection.** Any assistant that supports remote MCP can read a job's documents and draft into it, with a personal token. It says what it left out and why.
- **Final review.** Strata reads the finished report for what is left over, missing or leads nowhere. The assistant gets the same report as text and as pictures of its pages, with rules on what is worth reporting.
- **It says what is going on.** Whether the Word file has the last changes, each step of a download, and who has a job open. One person at a time works in a job, or several, as the admin sets it.
- **Deck.** With the Deck Folders app, each Deck card is a real folder with its attachments, and a job can start from a card.

## What is here

| Folder | |
|---|---|
| `strata/` | The Strata app (Nextcloud 30 to 35) |
| `strata-editor-plugin/` | The helper that runs inside ONLYOFFICE Docs |
| `deckfolders/` | Deck Folders (Nextcloud 33 to 35, needs Deck) |
| `tests/` | Tests, with made-up data only |
| `docs/HOW_IT_WORKS.md` | Every part, for whoever changes it |

No report templates are included. Strata needs a *processed template* (`.tpl.json`: the page, and a map from its lines to your Word file) and the matching `.docx`. The format is what `js/strata-word.js` and `lib/Word/Engine.php` read.

## Install

1. Back up the database and any older `custom_apps/strata` folder.
2. Copy `strata/` (and `deckfolders/`) into `custom_apps/`, owned by the web server's user, then:

   ```bash
   php occ app:enable strata
   php occ app:enable deckfolders   # optional, needs Deck
   php occ upgrade
   ```

3. For Word View, run ONLYOFFICE Docs with a shared key, and let its web server serve `strata-editor-plugin/` as `sdkjs-plugins/strata/`. Then enter the address and the key in Strata under **Access & Purge → Word editor** and press **Save and test**.
4. In Strata, as an admin: upload the templates, choose who has access.

Without ONLYOFFICE everything but Word View works, and Word files are built in the browser.

## Tests

See `docs/HOW_IT_WORKS.md`, section 3. Use a practice Nextcloud, never a live one.

```bash
pip install playwright lxml pillow && playwright install chromium
export STRATA_URL=http://localhost:8888/index.php STRATA_USER=... STRATA_PASS=...
python3 tests/api/mcp.py
python3 tests/word/by_hand.py
python3 tests/word/everyday.py
python3 tests/word/photos.py
python3 tests/word/appendices.py
python3 tests/word/review.py
python3 tests/word/status.py   # needs STRATA_USER2 and STRATA_PASS2
php tests/word/engine.php your-template.docx
```

The Deck tests also need `NC_DIR` (the practice Nextcloud's folder), `STRATA_PASS2` for a second account, and `STRATA_TEMPLATES`: a folder holding `Processed templates/engineering-report.tpl.json` and `Word templates/*.docx`.

## Licence

AGPL-3.0, see `LICENSE`.
