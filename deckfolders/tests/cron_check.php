<?php // No one signed in: a file placed by hand (no events) must still get attached by the background sync.
define('OC_CONSOLE', 1); require $argv[1] . '/lib/base.php'; use OCP\Server; \OC_App::loadApps();
$sync = Server::get(\OCA\DeckFolders\Service\Sync::class); $store = Server::get(\OCA\DeckFolders\Service\Store::class);
$card = $store->card((int)$argv[2]); $board = $store->board($card['board_id']); $folder = $sync->nodeFor($board['user_id'], $card['folder_id']);
$before = count($sync->attachments($card['card_id'])); $m = new ReflectionProperty($sync, 'busy'); $m->setValue($sync, true); $folder->newFile('quiet.txt', 'x'); $m->setValue($sync, false);
$sync->syncAll(); echo count($sync->attachments($card['card_id'])) === $before + 1 ? "PASS background sync works with no one signed in\n" : "FAIL background sync\n";
