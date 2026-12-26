<?php
/** @var array $_ */
$uid = (string)($_['uid'] ?? '');
$displayName = (string)($_['displayName'] ?? $uid);
$isAdmin = !empty($_['isAdmin']);
$initialJobId = (string)($_['initialJobId'] ?? '');
$standalone = !empty($_['standalone']);
$appVersion = (string)($_['appVersion'] ?? '9.17.0');
?>
<div id="strata-root"
     class="strata-shell<?php echo $standalone ? ' strata-standalone' : ''; ?>"
     data-uid="<?php p($uid); ?>"
     data-display-name="<?php p($displayName); ?>"
     data-admin="<?php echo $isAdmin ? '1' : '0'; ?>"
     data-initial-job="<?php p($initialJobId); ?>"
     data-version="<?php p($appVersion); ?>"
     data-word="<?php echo !empty($_['word']) ? '1' : '0'; ?>" data-word-url="<?php p((string)($_['wordUrl'] ?? '')); ?>" data-deck="<?php echo !empty($_['deck']) ? '1' : '0'; ?>"
     data-initial-card="<?php p((string)($_['initialCardId'] ?? '0')); ?>">
  <aside class="st-nav" aria-label="Strata navigation">
    <div class="st-brand">
      <div class="st-logo" aria-hidden="true">
        <svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg"><path d="M43 12H23c-3.5 0-6 2.2-6 5.5v4c0 3.3 2.5 5.5 6 5.5h18c3.5 0 6 2.2 6 5.5v4.5c0 3.3-2.5 5.5-6 5.5H18" fill="none" stroke="#dcaa12" stroke-width="5.2" stroke-linecap="round" stroke-linejoin="round"/><line x1="11" y1="49" x2="53" y2="49" stroke="#dcaa12" stroke-width="3.2" stroke-linecap="round"/><path d="M18 49l-6 9M27 49l-6 9M36 49l-6 9M45 49l-6 9M53 49l-6 9" stroke="#8fd19e" stroke-width="2.6" stroke-linecap="round"/></svg>
      </div>
      <div>
        <strong>Strata</strong>
        <small>v<?php p($appVersion); ?> · Nextcloud</small>
      </div>
    </div>

    <nav class="st-menu">
      <button type="button" class="st-nav-btn on" data-tab="jobs">Jobs</button>
      <button type="button" class="st-nav-btn" data-tab="workspace" id="nav-ws" hidden>Workspace</button>
      <button type="button" class="st-nav-btn" data-tab="tokens">My API Token</button>
      <button type="button" class="st-nav-btn" data-tab="guides">Setup &amp; Guides</button>
      <?php if ($isAdmin): ?>
      <div class="st-nav-sep">Admin</div>
      <button type="button" class="st-nav-btn" data-tab="templates">Templates</button>
      <button type="button" class="st-nav-btn" data-tab="downloads">Skills &amp; Offline</button>
      <button type="button" class="st-nav-btn" data-tab="settings">Access &amp; Purge</button>
      <?php endif; ?>
    </nav>

    <div class="st-foot">
      <button type="button" class="st-nav-btn" id="btn-theme">Toggle Theme</button>
      <?php if (!$standalone): ?>
      <a class="st-nav-btn st-link" id="btn-popout" href="?standalone=1" target="_blank" rel="noopener">Open in New Tab</a>
      <?php endif; ?>
    </div>
  </aside>

  <main class="st-main">
    <!-- JOBS VIEW -->
    <section id="tab-jobs" class="st-tab">
      <header class="st-head">
        <div>
          <h1>Jobs</h1>
          <p class="st-sub">All the team’s jobs. Open one, or start a new one from a Deck card. Click a Job ID to copy it for the AI chat.</p>
        </div>
        <input type="search" id="jobs-find" class="st-input jobs-find" placeholder="Find a job" aria-label="Find a job by address, number or person" hidden>
        <button type="button" class="st-btn pri" id="btn-new-job">+ New Job</button>
      </header>
      <div id="new-job-bar" class="st-card" hidden>
        <div class="nj-tabs" id="nj-tabs" role="tablist" aria-label="How to start the job">
          <button type="button" role="tab" class="nj-tab on" id="nj-tab-card">From a Deck card</button>
          <button type="button" role="tab" class="nj-tab" id="nj-tab-blank">Blank job</button>
        </div>
        <div id="nj-card" hidden>
          <div class="st-row nj-tools">
            <select id="nj-board" class="st-select" aria-label="Deck board"></select>
            <input type="search" id="nj-find" class="st-input" placeholder="Find by address or job number" aria-label="Find a card">
            <button type="button" class="st-btn" id="nj-card-cancel">Cancel</button>
          </div>
          <div id="nj-lists" class="nj-lists" aria-live="polite"></div>
        </div>
        <div class="st-row" id="nj-blank">
          <input type="text" id="nj-addr" class="st-input" placeholder="Property address (or leave blank for Draft)">
          <select id="nj-slot" class="st-select"></select>
          <button type="button" class="st-btn pri" id="nj-create">Create &amp; Open</button>
          <button type="button" class="st-btn" id="nj-cancel">Cancel</button>
        </div>
      </div>
      <div class="st-card">
        <div id="jobs-list">Loading jobs…</div>
      </div>
    </section>

    <!-- SOMEBODY ELSE HAS THE JOB -->
    <section id="tab-locked" class="st-tab" hidden>
      <div class="st-card lk-card">
        <h1 id="lk-title"></h1>
        <p id="lk-text"></p>
        <p class="lk-wait" id="lk-wait" role="status"><i class="ww-spin" aria-hidden="true"></i><span></span></p>
        <div class="st-row"><button type="button" class="st-btn pri" id="lk-open" hidden>Open the job</button><button type="button" class="st-btn" id="lk-back">← Jobs</button></div>
      </div>
    </section>

    <!-- WORKSPACE VIEW (Exact offline Strata Word-dark / Word-light look) -->
    <section id="tab-workspace" class="st-tab" hidden>
      <div class="ws-bar">
        <div class="ws-left">
          <button type="button" class="st-btn sm" id="ws-back">← Jobs</button>
          <input type="text" id="ws-addr" class="ws-addr-in" placeholder="Property address…">
          <button type="button" class="st-badge id-btn" id="ws-copy-id" title="Click to copy Job ID for AI chat">ST-0000</button>
          <select id="ws-slot" class="st-select sm" title="Switch report template"></select>
          <span class="ws-sts"><span id="ws-status" class="ws-status" role="status">Ready</span>
          <button type="button" id="ws-wordst" class="ws-wordst" hidden><i class="ww-spin" aria-hidden="true"></i><span class="t" role="status"></span><span class="s" aria-hidden="true"></span></button></span>
        </div>
        <div class="ws-right">
          <span class="ws-knock" id="ws-knock" role="status" hidden></span>
          <div class="ws-people" id="ws-people" hidden></div>
          <div class="ws-counts" title="Click to jump to next field of this status">
            <button type="button" class="ws-cnt g" id="cnt-g"><i class="dot g"></i><span>0</span></button>
            <button type="button" class="ws-cnt o" id="cnt-o"><i class="dot o"></i><span>0</span></button>
            <button type="button" class="ws-cnt r" id="cnt-r"><i class="dot r"></i><span>0</span></button>
          </div>
          <button type="button" class="st-btn sm" id="ws-undo" title="Undo (Ctrl+Z)" disabled>↶</button>
          <button type="button" class="st-btn sm" id="ws-redo" title="Redo (Ctrl+Y)" disabled>↷</button>
          <button type="button" class="st-btn sm" id="ws-refresh" title="Pull latest AI updates">Refresh</button>
          <button type="button" class="st-btn sm ws-docs-trigger" id="ws-docs-btn">Documents · <span id="ws-docs-cnt">0</span></button>
          <button type="button" class="st-btn sm pri" id="ws-export-btn">Export ▾</button>
        </div>
      </div>

      <!-- Floating Documents Popover (anchored below Documents button) -->
      <div id="ws-docs-drawer" class="ws-docs-pop" hidden>
        <div class="ws-drawer-head">
          <strong>DOCUMENTS</strong>
          <div class="st-row">
            <button type="button" class="st-btn sm dan" id="ws-purge-docs">Purge All</button>
            <button type="button" class="st-btn sm" id="ws-docs-close">✕</button>
          </div>
        </div>
        <div id="ws-docs-list" class="ws-docs-list"></div>
        <div id="ws-drop" class="ws-drop">Drop files here, click to upload, or press <strong>Ctrl+V</strong> to paste<br><small>Emails, PO, inspection PDF, aerial image, photos</small></div>
        <input type="file" id="ws-file-in" multiple hidden>
      </div>

      <div id="ws-word" class="ws-word" hidden>
        <div class="ww-stage" id="ww-stage"></div>
        <div class="ww-cover" id="ww-cover" role="status"><div><i class="ww-spin"></i><span id="ww-cover-t">Opening the Word file…</span><button type="button" class="st-btn sm pri" id="ww-retry" hidden>Try again</button></div></div>
      </div>

      <button type="button" id="ws-peek" class="ws-peek" title="See this place in the Word file" aria-label="See this place in the Word file" aria-pressed="false" hidden></button>

      <div id="ws-page-wrap">
        <aside id="ws-outline" class="ws-outline-rail" aria-label="Report sections"></aside>
        <div id="page" class="strata-doc">
          <div id="pbar" data-gen="1" hidden>
            <button type="button" id="padd" title="Add another item below">+</button>
            <button type="button" id="pdel" title="Remove this item">−</button>
            <button type="button" id="pcopy" title="Copy paragraph text without numbering"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg></button>
            <button type="button" id="ppic" title="Add a picture with a caption below this line"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.8"/><path d="M4 18l5.5-5.5 4 4 2.5-2.5 5 5"/></svg></button>
          </div>
          <div class="cover">
            <div class="ed" data-k="cover" contenteditable="true" spellcheck="true">
              <div class="eb">ENGINEERING REPORT</div>
              <div class="ttl"><x-f k="address">XFullAddressX</x-f></div>
              <div class="cgrid">
                <div><span class="cl">Report Date</span><span class="cv"><span class="fld today" contenteditable="false"></span></span></div>
                <div><span class="cl">Client</span><span class="cv"><x-f k="client">XClientNameX</x-f></span></div>
                <div><span class="cl">Site Address</span><span class="cv"><x-f k="address">XFullAddressX</x-f></span></div>
                <div><span class="cl">Client Reference</span><span class="cv"><x-f k="client_ref">XClientRefX</x-f></span></div>
                <div><span class="cl">Project No.</span><span class="cv"><x-f k="@prefix">XPrefixX</x-f><x-f k="project_no">XInsertPRJX</x-f></span></div>
                <div><span class="cl">Author</span><span class="cv"><x-f k="@engineer">XEngineerX</x-f> | <x-f k="@title">XEngineerTitleX</x-f></span></div>
              </div>
              <div id="rv"></div>
            </div>
          </div>
          <div id="rp"></div>
        </div>
      </div>
    </section>

    <!-- MY API TOKEN VIEW -->
    <section id="tab-tokens" class="st-tab" hidden>
      <header class="st-head">
        <div>
          <h1>My API Token &amp; MCP</h1>
          <p class="st-sub">Connect Claude, ChatGPT, or Google Antigravity live to Strata via Remote MCP (or local CLI). Tokens only access job endpoints — never admin settings.</p>
        </div>
      </header>
      <div class="st-card">
        <div class="st-row">
          <input type="text" id="tok-label" class="st-input" placeholder="Token label (e.g. Work Laptop Antigravity)">
          <button type="button" class="st-btn pri" id="tok-create">Create Token</button>
        </div>
        <div id="tok-once" class="st-alert" hidden></div>
        <div id="tok-list" style="margin-top:14px"></div>
      </div>
    </section>

    <!-- SETUP & GUIDES VIEW -->
    <section id="tab-guides" class="st-tab" hidden>
      <header class="st-head">
        <div>
          <h1>Setup &amp; Guides</h1>
          <p class="st-sub">Step-by-step instructions to connect your AI, use Strata daily, and manage the server.</p>
        </div>
      </header>
      <div class="st-gtabs">
        <button type="button" class="st-gtab on js-gtab" data-g="local">1. Daily User &amp; Local AI</button>
        <?php if ($isAdmin): ?>
        <button type="button" class="st-gtab js-gtab" data-g="server">2. Nextcloud Server (Admin)</button>
        <button type="button" class="st-gtab js-gtab" data-g="dev">3. Master Module Dev (Admin)</button>
        <?php endif; ?>
      </div>

      <div id="guide-local" class="st-guide">
        <h2 class="st-guide-title">Setup: Daily User &amp; AI Installation</h2>
        <div class="st-ptabs">
          <button type="button" class="st-ptab on js-ptab" data-p="antigravity">Google Antigravity</button>
          <button type="button" class="st-ptab js-ptab" data-p="claude">Claude</button>
          <button type="button" class="st-ptab js-ptab" data-p="chatgpt">ChatGPT</button>
          <button type="button" class="st-ptab js-ptab" data-p="grok">Grok / Other AIs</button>
        </div>

        <!-- ANTIGRAVITY -->
        <div id="plat-antigravity" class="st-plat">
          <div class="st-step-card">
            <div class="st-step-head"><span class="st-step-num">1</span><strong>Install the Analysis Module skill in Antigravity</strong></div>
            <div class="st-step-body">
              <p>Ask your Strata admin for <code>forensic-report-antigravity-skill.zip</code> and unzip it into your Antigravity global skills folder (create the <code>skills</code> folder if it does not exist yet):</p>
              <p><strong>Windows:</strong> <code>%USERPROFILE%\.gemini\config\skills\</code> (so <code>SKILL.md</code> is at <code>%USERPROFILE%\.gemini\config\skills\forensic-report\SKILL.md</code>)<br>
                 <strong>Mac / Linux:</strong> <code>~/.gemini/config/skills/forensic-report/</code></p>
            </div>
          </div>
          <div class="st-step-card">
            <div class="st-step-head"><span class="st-step-num">2</span><strong>Connect Strata via MCP (or local CLI)</strong></div>
            <div class="st-step-body">
              <p>Open <strong>My API Token</strong> in the left sidebar and click <strong>Create Token</strong>.</p>
              <p><strong>Option A — Remote MCP (works in every chat):</strong> Copy the <strong>Antigravity MCP Config</strong> into <code>%USERPROFILE%\.gemini\config\mcp_config.json</code>. Strata automatically briefs Antigravity on connect.</p>
              <p><strong>Option B — Local CLI (for boxed PDF crops via <code>snap_pdf.py</code>):</strong> Copy the <strong>Local CLI Setup</strong> command and paste it once into PowerShell.</p>
            </div>
          </div>
          <div class="st-step-card">
            <div class="st-step-head"><span class="st-step-num">3</span><strong>Create a job, upload documents &amp; send the Job ID</strong></div>
            <div class="st-step-body">
              <p>Open <strong>Jobs → + New Job</strong>, enter the property address (or leave blank for Draft), and choose the report template. Click <strong>Documents</strong> to upload emails, PO, inspection PDF, aerial images, and photos.</p>
              <p>Click the gold <strong>Job ID</strong> badge (e.g. <code>ST-2026-0001</code>) to copy it and paste it into Antigravity chat. Your Workspace updates automatically as Antigravity writes, or click <strong>Refresh</strong>.</p>
            </div>
          </div>
          <div class="st-step-card">
            <div class="st-step-head"><span class="st-step-num">4</span><strong>Review, edit, and export to Word</strong></div>
            <div class="st-step-body">
              <p>Check the coloured values (green = sure, orange = check, red = missing) and edit the text in <strong>Simplified View</strong>. The layers button at the right edge shows the same line in the real Word file. Under “Saved” you see whether the Word file has your last changes. One person at a time has a job open; an admin can switch that off under Access &amp; Purge. Without a connection you can go on working; everything is saved when it is back.</p>
              <p>Pictures: click a frame, or drop files on it. In Appendix A, <strong>Add photographs</strong> opens the photographs and observations window: take photographs out of the job’s documents, group them, write one caption for each group. <strong>Done</strong> fills Observations and Appendix A. In Appendix B, <strong>Add drawings</strong> takes one or several drawings. The picture button beside a line puts a picture with a caption in the text.</p>
              <p>Undo and redo (<kbd>Ctrl+Z</kbd>, <kbd>Ctrl+Y</kbd>) work for everything on the page. A click on a value opens its choices.</p>
              <p>Last step: <strong>Export → Final review</strong>. Strata lists what is left over or missing, and the Analysis Module reads the finished report for logic, photographs and layout when you write <em>final review</em> with the Job ID in the chat.</p>
              <p>Then click <strong>Export ▾ → Download Word file (.docx)</strong>. Yellow is left only on what is not decided yet.</p>
            </div>
          </div>
        </div>

        <!-- CLAUDE -->
        <div id="plat-claude" class="st-plat" hidden>
          <div class="st-step-card">
            <div class="st-step-head"><span class="st-step-num">1</span><strong>Upload the Claude Skill zip</strong></div>
            <div class="st-step-body">
              <p>Ask your Strata admin for <code>forensic-report-claude-skill.zip</code>.</p>
              <p>In <strong>Claude (Web or Desktop)</strong>, go to <strong>Settings → Capabilities → Skills</strong> and upload <code>forensic-report-claude-skill.zip</code>. Make sure the skill is enabled.</p>
            </div>
          </div>
          <div class="st-step-card">
            <div class="st-step-head"><span class="st-step-num">2</span><strong>Create a Claude Project</strong></div>
            <div class="st-step-body">
              <p>Create a Project called <strong>Strata — Reports</strong>. Keep Claude's memory off for client or job details (never save addresses, names, or claim numbers to memory).</p>
            </div>
          </div>
          <div class="st-step-card">
            <div class="st-step-head"><span class="st-step-num">3</span><strong>Connect Strata live via Remote MCP (recommended)</strong></div>
            <div class="st-step-body">
              <p><strong>Option A — Remote MCP Connector (Claude Web, Desktop &amp; Mobile):</strong> Open <strong>My API Token → Create Token</strong> and click <strong>Copy MCP URL</strong>. In Claude, go to <strong>Settings → Connectors → Add Custom Connector</strong>, name it <strong>Strata</strong>, and paste the URL. Works in every regular chat and Project chat, and briefs Claude automatically!</p>
              <p><strong>Option B — Offline Save File:</strong> Click <strong>Export ▾ → Export Save (.save.json)</strong> to attach to Claude, then import Claude's updated file via <strong>Export ▾ → Load Save (.save.json)</strong>.</p>
            </div>
          </div>
          <div class="st-step-card">
            <div class="st-step-head"><span class="st-step-num">4</span><strong>Review, edit, and export to Word</strong></div>
            <div class="st-step-body">
              <p>Check the coloured values and edit the text in <strong>Simplified View</strong>. The layers button at the right edge shows the same line in the real Word file. Under “Saved” you see whether the Word file has your last changes. One person at a time has a job open; an admin can switch that off under Access &amp; Purge. Without a connection you can go on working; everything is saved when it is back.</p>
              <p>Pictures: click a frame, or drop files on it. In Appendix A, <strong>Add photographs</strong> opens the photographs and observations window: take photographs out of the job’s documents, group them, write one caption for each group. <strong>Done</strong> fills Observations and Appendix A. In Appendix B, <strong>Add drawings</strong> takes one or several drawings. The picture button beside a line puts a picture with a caption in the text.</p>
              <p>Undo and redo (<kbd>Ctrl+Z</kbd>, <kbd>Ctrl+Y</kbd>) work for everything on the page. A click on a value opens its choices.</p>
              <p>Last step: <strong>Export → Final review</strong>. Strata lists what is left over or missing, and the Analysis Module reads the finished report for logic, photographs and layout when you write <em>final review</em> with the Job ID in the chat.</p>
              <p>Then click <strong>Export ▾ → Download Word file (.docx)</strong>. Yellow is left only on what is not decided yet.</p>
            </div>
          </div>
        </div>

        <!-- CHATGPT -->
        <div id="plat-chatgpt" class="st-plat" hidden>
          <div class="st-step-card">
            <div class="st-step-head"><span class="st-step-num">1</span><strong>Get the ChatGPT Skill zip</strong></div>
            <div class="st-step-body">
              <p>Ask your Strata admin for <code>forensic-report-chatgpt-skill.zip</code> (packaged for ChatGPT's Python environment and file limits).</p>
            </div>
          </div>
          <div class="st-step-card">
            <div class="st-step-head"><span class="st-step-num">2</span><strong>Create a ChatGPT Project (or Custom GPT)</strong></div>
            <div class="st-step-body">
              <p>Create a new <strong>Project</strong> called <strong>Strata — Reports</strong> and upload <code>forensic-report-chatgpt-skill.zip</code> into Project Files (if your plan requires unzipped files, unzip it and upload the contents). Turn off ChatGPT Memory for job details.</p>
            </div>
          </div>
          <div class="st-step-card">
            <div class="st-step-head"><span class="st-step-num">3</span><strong>Connect Strata via Remote MCP (or Save File)</strong></div>
            <div class="st-step-body">
              <p><strong>Option A — Remote MCP Connector (Plus / Pro / Team):</strong> Open <strong>My API Token → Create Token</strong> and click <strong>Copy MCP URL</strong>. In ChatGPT, open <strong>Settings → Connectors / Apps → Add Custom MCP</strong>, name it <strong>Strata</strong>, and paste the URL. Works in regular chats and Projects, and briefs ChatGPT automatically.</p>
              <p><strong>Option B — Save File (.save.json):</strong> Click <strong>Export ▾ → Export Save (.save.json)</strong> and upload it with your job documents into ChatGPT, then import the returned <code>.save.json</code> via <strong>Export ▾ → Load Save (.save.json)</strong>.</p>
            </div>
          </div>
          <div class="st-step-card">
            <div class="st-step-head"><span class="st-step-num">4</span><strong>Review, edit, and export to Word</strong></div>
            <div class="st-step-body">
              <p>Check the coloured values and edit the text in <strong>Simplified View</strong>. The layers button at the right edge shows the same line in the real Word file. Under “Saved” you see whether the Word file has your last changes. One person at a time has a job open; an admin can switch that off under Access &amp; Purge. Without a connection you can go on working; everything is saved when it is back.</p>
              <p>Pictures: click a frame, or drop files on it. In Appendix A, <strong>Add photographs</strong> opens the photographs and observations window: take photographs out of the job’s documents, group them, write one caption for each group. <strong>Done</strong> fills Observations and Appendix A. In Appendix B, <strong>Add drawings</strong> takes one or several drawings. The picture button beside a line puts a picture with a caption in the text.</p>
              <p>Undo and redo (<kbd>Ctrl+Z</kbd>, <kbd>Ctrl+Y</kbd>) work for everything on the page. A click on a value opens its choices.</p>
              <p>Last step: <strong>Export → Final review</strong>. Strata lists what is left over or missing, and the Analysis Module reads the finished report for logic, photographs and layout when you write <em>final review</em> with the Job ID in the chat.</p>
              <p>Then click <strong>Export ▾ → Download Word file (.docx)</strong>. Yellow is left only on what is not decided yet.</p>
            </div>
          </div>
        </div>

        <!-- GROK / OTHER AIS -->
        <div id="plat-grok" class="st-plat" hidden>
          <div class="st-step-card">
            <div class="st-step-head"><span class="st-step-num">1</span><strong>Get the 4 single files (no skill zip needed)</strong></div>
            <div class="st-step-body">
              <p>Ask your Strata admin for the 4 single files from <code>extras/single-files/</code> inside the Strata Kit:</p>
              <ul>
                <li><code>1-RULES.md</code> (includes all drafting rules and setup instructions at the top)</li>
                <li><code>2-EXAMPLES.md</code></li>
                <li><code>3-DISCUSSION-LIBRARY.md</code></li>
                <li><code>6-WORD-MAP.json</code></li>
              </ul>
            </div>
          </div>
          <div class="st-step-card">
            <div class="st-step-head"><span class="st-step-num">2</span><strong>Upload to a Grok Project (or any AI workspace)</strong></div>
            <div class="st-step-body">
              <p>Create a Project called <strong>Strata — Reports</strong> in Grok (or any other AI) and attach those 4 files as project knowledge. No extra system prompt is required.</p>
            </div>
          </div>
          <div class="st-step-card">
            <div class="st-step-head"><span class="st-step-num">3</span><strong>Connect your job</strong></div>
            <div class="st-step-body">
              <p><strong>If your AI has internet + Python/HTTP access:</strong> Create a token in <strong>My API Token</strong> and give your AI your Strata URL, token, and gold <strong>Job ID</strong>.</p>
              <p><strong>If your AI has no outbound internet:</strong> Use <strong>⋯ → Export Save (.save.json)</strong> to send the job to your AI chat, then import its updated <code>.save.json</code> back via <strong>⋯ → Load Save (.save.json)</strong>.</p>
            </div>
          </div>
          <div class="st-step-card">
            <div class="st-step-head"><span class="st-step-num">4</span><strong>Review, edit, and export to Word</strong></div>
            <div class="st-step-body">
              <p>Check the coloured values and edit the text in <strong>Simplified View</strong>. The layers button at the right edge shows the same line in the real Word file. Under “Saved” you see whether the Word file has your last changes. One person at a time has a job open; an admin can switch that off under Access &amp; Purge. Without a connection you can go on working; everything is saved when it is back.</p>
              <p>Pictures: click a frame, or drop files on it. In Appendix A, <strong>Add photographs</strong> opens the photographs and observations window: take photographs out of the job’s documents, group them, write one caption for each group. <strong>Done</strong> fills Observations and Appendix A. In Appendix B, <strong>Add drawings</strong> takes one or several drawings. The picture button beside a line puts a picture with a caption in the text.</p>
              <p>Undo and redo (<kbd>Ctrl+Z</kbd>, <kbd>Ctrl+Y</kbd>) work for everything on the page. A click on a value opens its choices.</p>
              <p>Last step: <strong>Export → Final review</strong>. Strata lists what is left over or missing, and the Analysis Module reads the finished report for logic, photographs and layout when you write <em>final review</em> with the Job ID in the chat.</p>
              <p>Then click <strong>Export ▾ → Download Word file (.docx)</strong>. Yellow is left only on what is not decided yet.</p>
            </div>
          </div>
        </div>
      </div>

      <?php if ($isAdmin): ?>
      <div id="guide-server" class="st-guide" hidden>
        <h2 class="st-guide-title">Setup: Nextcloud Server (Admin)</h2>
        <div class="st-step-card">
          <div class="st-step-head"><span class="st-step-num">1</span><strong>Copy the Strata app zip to your server</strong></div>
          <div class="st-step-body">
            <p>Copy <code>strata-nextcloud-app-vX.zip</code> to the server and unzip it into an empty folder. Make a backup of the database and of the old <code>custom_apps/strata</code> folder first.</p>
          </div>
        </div>
        <div class="st-step-card">
          <div class="st-step-head"><span class="st-step-num">2</span><strong>Copy it in, upgrade, and reload Apache</strong></div>
          <div class="st-step-body">
            <p>For a Nextcloud in Docker, with <code>NC</code> as the name of its container. The files must belong to <code>www-data</code>:</p>
            <pre id="server-deploy-cmd"><code>NC=nextcloud; docker cp strata/. $NC:/var/www/html/custom_apps/strata/ &amp;&amp; docker exec -u 0 $NC chown -R www-data:www-data /var/www/html/custom_apps/strata &amp;&amp; docker exec -u www-data $NC php occ app:enable strata &amp;&amp; docker exec -u www-data $NC php occ upgrade &amp;&amp; docker exec -u www-data $NC php occ maintenance:mode --off &amp;&amp; docker exec $NC apache2ctl graceful</code></pre>
            <div class="st-step-actions">
              <button type="button" class="st-btn sm pri" id="copy-server-cmd">Copy Deploy Command</button>
            </div>
          </div>
        </div>
        <div class="st-step-card">
          <div class="st-step-head"><span class="st-step-num">3</span><strong>Upload templates, skills, and set team access</strong></div>
          <div class="st-step-body">
            <p>Use the Admin tabs in the left sidebar:</p>
            <ul>
              <li><strong>Templates:</strong> Upload each report's <code>.tpl.json</code> (Processed Template) and matching <code>.docx</code> (Source Template).</li>
              <li><strong>Skills &amp; Offline:</strong> Keep compiled AI skill zips and offline <code>Strata.html</code> uploaded for admin downloads.</li>
              <li><strong>Access &amp; Purge:</strong> Choose which Nextcloud users/groups can use Strata and purge old raw uploads whenever needed.</li>
            </ul>
          </div>
        </div>
      </div>

      <div id="guide-dev" class="st-guide" hidden>
        <h2 class="st-guide-title">Setup: Development (Master Module)</h2>
        <div class="st-step-card">
          <div class="st-step-head"><span class="st-step-num">1</span><strong>Create a development chat</strong></div>
          <div class="st-step-body">
            <p>Open a new chat in Antigravity (or any AI coding assistant). Keep memory off, or limit it to working preferences only — never save job or client details.</p>
          </div>
        </div>
        <div class="st-step-card">
          <div class="st-step-head"><span class="st-step-num">2</span><strong>Download and attach the project files</strong></div>
          <div class="st-step-body">
            <p>Download the latest kit and offline hub from <strong>Skills &amp; Offline</strong> and attach them to your new chat:</p>
            <div class="st-step-actions">
              <button type="button" class="st-btn sm pri js-go-tab" data-tab="downloads">Open Skills &amp; Offline Downloads</button>
              <button type="button" class="st-btn sm js-go-tab" data-tab="templates">Open Templates</button>
            </div>
          </div>
        </div>
        <div class="st-step-card">
          <div class="st-step-head"><span class="st-step-num">3</span><strong>Paste the Master Module instructions</strong></div>
          <div class="st-step-body">
            <p>Copy and paste this prompt into your new development chat:</p>
            <pre id="master-prompt"><code>You are the Master Module for Strata (Australian forensic engineering report system).
Open the attached Strata Kit zip and work only inside extras/source/.
Read in order: START_HERE_FOR_AI.md, DEVELOPMENT_GUIDE.md, and TECHNICAL_MANUAL.md.
Follow DEVELOPMENT_GUIDE.md section 2 on every change.

Rules:
- Edit only extras/source/ (never edit compiled zips or single-files directly).
- Keep firm details out of skills, single-files, and the Nextcloud app code.
- Rebuild with tools/build_kit.py, check tools/check_decisions.py, run all 3 test levels (S, B, W), and verify 0 firm leaks.
- Package with tools/package_kit.py to produce Strata.html, strata-nextcloud-app-vX.zip, and Strata Kit vX.zip.
- Write everything I read in plain English with short sentences.</code></pre>
            <div class="st-step-actions">
              <button type="button" class="st-btn sm pri" id="copy-master-prompt">Copy Master Module Prompt</button>
            </div>
          </div>
        </div>
      </div>
      <?php endif; ?>
    </section>

    <?php if ($isAdmin): ?>
    <!-- ADMIN: TEMPLATES VIEW -->
    <section id="tab-templates" class="st-tab" hidden>
      <header class="st-head">
        <div>
          <h1>Templates (Admin Only)</h1>
          <p class="st-sub">Upload Processed Templates (<code>.tpl.json</code>) and Source Templates (<code>.docx</code>) for each report type.</p>
        </div>
        <div>
          <button type="button" class="st-btn pri" id="adm-add-proc">+ Upload Processed Template (.tpl.json)</button>
          <input type="file" id="adm-proc-in" accept=".json,.tpl.json" hidden>
          <input type="file" id="adm-src-in" accept=".docx" hidden>
        </div>
      </header>
      <div class="st-card">
        <div id="adm-tpl-list">Loading templates…</div>
      </div>
    </section>

    <!-- ADMIN: SKILLS & OFFLINE VIEW -->
    <section id="tab-downloads" class="st-tab" hidden>
      <header class="st-head">
        <div>
          <h1>Skills, Guides &amp; Offline Backup (Admin Only)</h1>
          <p class="st-sub">Compiled AI skills, guides, and offline <code>Strata.html</code>. Regular users cannot view or download these files.</p>
        </div>
        <div>
          <button type="button" class="st-btn pri" id="adm-add-dl">+ Upload Skill / Offline File</button>
          <input type="file" id="adm-dl-in" multiple hidden>
        </div>
      </header>
      <div class="st-card">
        <div id="adm-dl-list">Loading files…</div>
      </div>
    </section>

    <!-- ADMIN: ACCESS & GLOBAL PURGE VIEW -->
    <section id="tab-settings" class="st-tab" hidden>
      <header class="st-head">
        <div>
          <h1>Access Control &amp; Global Purge (Admin Only)</h1>
          <p class="st-sub">Choose which Nextcloud users or groups can use Strata, and free disk space by purging old job uploads.</p>
        </div>
      </header>
      <div class="st-card">
        <h2>Allowed Users &amp; Groups</h2>
        <label class="st-check"><input type="checkbox" id="adm-allow-all"> Allow all Nextcloud users</label>
        <div class="st-grid-2">
          <div><h3>Users</h3><div id="adm-users"></div></div>
          <div><h3>Groups</h3><div id="adm-groups"></div></div>
        </div>
        <button type="button" class="st-btn pri" id="adm-save-access" style="margin-top:12px">Save Access</button>
      </div>
      <div class="st-card" style="margin-top:16px">
        <h2>Working in a job</h2>
        <label class="st-check"><input type="checkbox" id="adm-one"> Only one person at a time can have a job open</label>
        <p class="st-sub">On: anybody else sees who has the job, waits, and gets it as soon as it is free. A job nobody has touched for 10 minutes is handed over when somebody is waiting for it. Off: several people can work in one job at the same time. The Analysis Module can fill in a job either way.</p>
      </div>
      <div class="st-card" style="margin-top:16px">
        <h2>Client names</h2>
        <p class="st-sub">The exact names of the clients you work for most, one per line. The Analysis Module uses this spelling when a document names one of them.</p>
        <textarea id="adm-clients" class="st-input st-area" rows="5" aria-label="Client names, one per line"></textarea>
        <button type="button" class="st-btn pri" id="adm-save-clients" style="margin-top:10px">Save names</button>
      </div>
      <div class="st-card" style="margin-top:16px">
        <h2>Word editor <span class="st-badge" id="adm-word-state">Checking…</span></h2>
        <p class="st-sub">The ONLYOFFICE Docs server that opens the Word file inside a job. Leave the address empty to switch Word view off.</p>
        <div class="st-grid-2">
          <label>Address in the browser<input class="st-input" id="adm-word-url" placeholder="https://office.example.com"></label>
          <label>Shared key<input class="st-input" id="adm-word-secret" type="password" autocomplete="off"></label>
          <label>Address from the Nextcloud server<input class="st-input" id="adm-word-inside" placeholder="Same as above if empty"></label>
          <label>Nextcloud’s address from the editor server<input class="st-input" id="adm-word-self" placeholder="This site’s address if empty"></label>
        </div>
        <button type="button" class="st-btn pri" id="adm-word-save" style="margin-top:12px">Save and test</button>
      </div>
      <div class="st-card" style="margin-top:16px">
        <h2>Global Upload Purge</h2>
        <p class="st-sub">Purging removes raw uploaded documents to free SSD space while keeping all report text, values, and cropped hover pictures.</p>
        <div id="adm-storage-summary" class="st-row" style="margin-bottom:10px"></div>
        <div class="st-row">
          <input type="number" id="adm-purge-days" class="st-input" style="max-width:220px" min="0" value="30" placeholder="Older than N days (0 = all)">
          <button type="button" class="st-btn dan" id="adm-purge-old">Purge Uploads Older Than N Days</button>
          <button type="button" class="st-btn dan" id="adm-purge-sel">Purge Selected Jobs</button>
        </div>
        <div id="adm-storage-jobs" style="margin-top:12px"></div>
      </div>
    </section>
    <?php endif; ?>
  </main>

  <!-- Compact Floating Selection Formatting Toolbar -->
  <div id="st-fmtbar" class="st-fmtbar" hidden>
    <button type="button" data-cmd="bold" title="Bold (Ctrl+B)"><strong>B</strong></button>
    <button type="button" data-cmd="italic" title="Italic (Ctrl+I)"><em>I</em></button>
    <button type="button" data-cmd="underline" title="Underline (Ctrl+U)"><u>U</u></button>
    <span class="st-fmt-sep"></span>
    <button type="button" data-cmd="sz-down" title="Smaller text">A−</button>
    <button type="button" data-cmd="sz-up" title="Larger text">A+</button>
    <span class="st-fmt-sep"></span>
    <button type="button" data-cmd="num" title="Numbered paragraph (1.1.)">1.1</button>
    <button type="button" data-cmd="point" title="Point under a paragraph (1)">(1)</button>
    <button type="button" data-cmd="bullet" title="Dot point">•</button>
    <button type="button" data-cmd="abc" title="Points a) b) c)">a)</button>
    <button type="button" data-cmd="quote" title="Quote: indented, italic, no number">Quote</button>
    <button type="button" data-cmd="sub" title="Subheading: bold, no number">Sub</button>
    <span class="st-fmt-sep"></span>
    <button type="button" data-cmd="red" title="Red text, for points still to be checked"><span class="fb-red">A</span></button>
    <button type="button" data-cmd="hilite" title="Highlight yellow">HL</button>
    <button type="button" data-cmd="clear" title="Clear formatting">✕</button>
  </div>
  <div id="st-card" class="card" hidden></div>
  <div id="st-menu" class="st-cmenu" hidden></div>
  <div id="st-toast" class="st-toast" hidden></div>
  <aside id="st-struct-drawer" class="st-struct-drawer" hidden aria-label="Discussion Step 1 Structure">
    <div class="st-struct-head">
      <div><strong>Discussion — Step 1 Structure</strong><small class="st-sub" style="display:block">Working plan only · never exported to Word</small></div>
      <button type="button" class="st-btn sm" id="st-struct-close">✕</button>
    </div>
    <div id="st-struct-ed" class="st-struct-ed" contenteditable="true" data-ph="No structure yet. Ask the Analysis Module to draft Step 1 Discussion, or type your notes here." spellcheck="true"></div>
  </aside>
  <div id="st-modal" class="st-modal" hidden>
    <div class="st-modal-box">
      <div class="st-modal-head"><strong id="st-modal-title"></strong><button type="button" class="st-btn sm" id="st-modal-close">Close</button></div>
      <div id="st-modal-body"></div>
    </div>
  </div>
</div>
