<?php
return ['routes' => [
	['name' => 'api#board', 'url' => '/board/{boardId}', 'verb' => 'GET'],
	['name' => 'api#connect', 'url' => '/board/{boardId}', 'verb' => 'PUT'],
	['name' => 'api#disconnect', 'url' => '/board/{boardId}', 'verb' => 'DELETE'],
	['name' => 'api#card', 'url' => '/card/{cardId}', 'verb' => 'GET'],
	['name' => 'api#zip', 'url' => '/card/{cardId}/zip', 'verb' => 'GET'],
]];
