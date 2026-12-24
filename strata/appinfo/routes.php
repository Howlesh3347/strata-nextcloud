<?php
return [
    'routes' => [
        // UI pages
        ['name' => 'page#index', 'url' => '/', 'verb' => 'GET'],
        ['name' => 'page#job', 'url' => '/job/{jobId}', 'verb' => 'GET'],

        // Jobs & Workspace API (session or Bearer token)
        ['name' => 'job_api#listJobs', 'url' => '/api/v1/jobs', 'verb' => 'GET'],
        ['name' => 'job_api#createJob', 'url' => '/api/v1/jobs', 'verb' => 'POST'],
        ['name' => 'deck_api#boards', 'url' => '/api/v1/deck/boards', 'verb' => 'GET'],
        ['name' => 'deck_api#cards', 'url' => '/api/v1/deck/boards/{boardId}', 'verb' => 'GET'],
        ['name' => 'deck_api#card', 'url' => '/api/v1/deck/cards/{cardId}', 'verb' => 'GET'],
        ['name' => 'deck_api#createJob', 'url' => '/api/v1/deck/cards/{cardId}/job', 'verb' => 'POST'],
        ['name' => 'job_api#getJob', 'url' => '/api/v1/jobs/{jobId}', 'verb' => 'GET'],
        ['name' => 'job_api#patchJob', 'url' => '/api/v1/jobs/{jobId}', 'verb' => 'PATCH'],
        ['name' => 'job_api#deleteJob', 'url' => '/api/v1/jobs/{jobId}', 'verb' => 'DELETE'],
        ['name' => 'job_api#jobTemplate', 'url' => '/api/v1/jobs/{jobId}/template', 'verb' => 'GET'],
        ['name' => 'job_api#getVersion', 'url' => '/api/v1/jobs/{jobId}/version', 'verb' => 'GET'],

        // Job documents & purge
        ['name' => 'job_api#uploadDoc', 'url' => '/api/v1/jobs/{jobId}/docs', 'verb' => 'POST'],
        ['name' => 'job_api#downloadDoc', 'url' => '/api/v1/jobs/{jobId}/docs/{docId}', 'verb' => 'GET'],
        ['name' => 'job_api#deleteDoc', 'url' => '/api/v1/jobs/{jobId}/docs/{docId}', 'verb' => 'DELETE'],
        ['name' => 'job_api#purgeJobDocs', 'url' => '/api/v1/jobs/{jobId}/purge', 'verb' => 'POST'],

        // Job cropped source & figure images
        ['name' => 'job_api#uploadSource', 'url' => '/api/v1/jobs/{jobId}/sources', 'verb' => 'POST'],
        ['name' => 'job_api#getSource', 'url' => '/api/v1/jobs/{jobId}/sources/{name}', 'verb' => 'GET'],

        // Word editor inside a job
        ['name' => 'word#state', 'url' => '/api/v1/jobs/{jobId}/word', 'verb' => 'GET'],
        ['name' => 'word#start', 'url' => '/api/v1/jobs/{jobId}/word', 'verb' => 'POST'],
        ['name' => 'word#reset', 'url' => '/api/v1/jobs/{jobId}/word', 'verb' => 'DELETE'],
        ['name' => 'word#open', 'url' => '/api/v1/jobs/{jobId}/word/open', 'verb' => 'POST'],
        ['name' => 'word#save', 'url' => '/api/v1/jobs/{jobId}/word/save', 'verb' => 'POST'],
        ['name' => 'word#gone', 'url' => '/api/v1/jobs/{jobId}/word/gone', 'verb' => 'POST'],
        ['name' => 'word#claim', 'url' => '/api/v1/jobs/{jobId}/word/claim', 'verb' => 'POST'],
        ['name' => 'word#finished', 'url' => '/api/v1/jobs/{jobId}/word/finished', 'verb' => 'POST'],
        ['name' => 'word#review', 'url' => '/api/v1/jobs/{jobId}/word/review', 'verb' => 'POST'],
        ['name' => 'word#toCard', 'url' => '/api/v1/jobs/{jobId}/word/card', 'verb' => 'POST'],
        ['name' => 'word#viewFile', 'url' => '/api/v1/jobs/{jobId}/word/view/{key}', 'verb' => 'GET'],
        ['name' => 'word#callback', 'url' => '/api/v1/jobs/{jobId}/word/callback/{key}', 'verb' => 'POST'],
        ['name' => 'word#getSettings', 'url' => '/api/v1/admin/word', 'verb' => 'GET'],
        ['name' => 'word#saveSettings', 'url' => '/api/v1/admin/word', 'verb' => 'PUT'],

        // Templates (read-only for regular users so Workspace + Export Word work)
        ['name' => 'job_api#listTemplates', 'url' => '/api/v1/templates', 'verb' => 'GET'],
        ['name' => 'job_api#downloadTemplateSource', 'url' => '/api/v1/templates/{slotId}/source', 'verb' => 'GET'],

        // Remote MCP Server (Streamable HTTP JSON-RPC 2.0, personal Bearer token)
        ['name' => 'mcp#handle', 'url' => '/api/v1/mcp', 'verb' => 'POST'],
        ['name' => 'mcp#info', 'url' => '/api/v1/mcp', 'verb' => 'GET'],
        ['name' => 'mcp#options', 'url' => '/api/v1/mcp', 'verb' => 'OPTIONS'],

        // Personal API tokens & user preferences (session only)
        ['name' => 'job_api#listTokens', 'url' => '/api/v1/tokens', 'verb' => 'GET'],
        ['name' => 'job_api#createToken', 'url' => '/api/v1/tokens', 'verb' => 'POST'],
        ['name' => 'job_api#deleteToken', 'url' => '/api/v1/tokens/{tokenId}', 'verb' => 'DELETE'],
        ['name' => 'job_api#getPrefs', 'url' => '/api/v1/prefs', 'verb' => 'GET'],
        ['name' => 'job_api#savePrefs', 'url' => '/api/v1/prefs', 'verb' => 'PUT'],

        // Admin-only API (session + Nextcloud Admin required)
        ['name' => 'admin_api#upsertProcessedTemplate', 'url' => '/api/v1/admin/templates', 'verb' => 'POST'],
        ['name' => 'admin_api#deleteTemplate', 'url' => '/api/v1/admin/templates/{slotId}', 'verb' => 'DELETE'],
        ['name' => 'admin_api#uploadSourceTemplate', 'url' => '/api/v1/admin/templates/{slotId}/source', 'verb' => 'POST'],
        ['name' => 'admin_api#deleteSourceTemplate', 'url' => '/api/v1/admin/templates/{slotId}/source', 'verb' => 'DELETE'],
        ['name' => 'admin_api#getAccess', 'url' => '/api/v1/admin/access', 'verb' => 'GET'],
        ['name' => 'admin_api#saveAccess', 'url' => '/api/v1/admin/access', 'verb' => 'PUT'],
        ['name' => 'admin_api#listStorage', 'url' => '/api/v1/admin/purge', 'verb' => 'GET'],
        ['name' => 'admin_api#runGlobalPurge', 'url' => '/api/v1/admin/purge', 'verb' => 'POST'],
        ['name' => 'admin_api#listDownloads', 'url' => '/api/v1/admin/downloads', 'verb' => 'GET'],
        ['name' => 'admin_api#uploadDownload', 'url' => '/api/v1/admin/downloads', 'verb' => 'POST'],
        ['name' => 'admin_api#getDownload', 'url' => '/api/v1/admin/downloads/{name}', 'verb' => 'GET'],
        ['name' => 'admin_api#deleteDownload', 'url' => '/api/v1/admin/downloads/{name}', 'verb' => 'DELETE'],
    ],
];
