<?php
declare(strict_types=1);

namespace OCA\Strata\Service;

use OCA\Strata\AppInfo\Application;
use OCP\IConfig;
use OCP\IGroupManager;
use OCP\IUserManager;

class AccessService {
    private IConfig $config;
    private IGroupManager $groupManager;
    private IUserManager $userManager;

    public function __construct(IConfig $config, IGroupManager $groupManager, IUserManager $userManager) {
        $this->config = $config;
        $this->groupManager = $groupManager;
        $this->userManager = $userManager;
    }

    public function isAdmin(string $uid): bool {
        return $this->groupManager->isAdmin($uid);
    }

    public function getAccessConfig(): array {
        $users = json_decode($this->config->getAppValue(Application::APP_ID, 'allowed_users', '[]'), true);
        $groups = json_decode($this->config->getAppValue(Application::APP_ID, 'allowed_groups', '[]'), true);
        $allowAll = $this->config->getAppValue(Application::APP_ID, 'allow_all', '0') === '1';
        return [
            'allow_all' => $allowAll,
            'allowed_users' => is_array($users) ? array_values(array_unique(array_map('strval', $users))) : [],
            'allowed_groups' => is_array($groups) ? array_values(array_unique(array_map('strval', $groups))) : [],
            'client_names' => $this->clientNames(),
            'one_person' => $this->onePerson(),
        ];
    }

    /** Only one person at a time can have a job open. On, unless an admin switched it off. */
    public function onePerson(): bool {
        return $this->config->getAppValue(Application::APP_ID, 'one_person', '1') === '1';
    }

    public function saveOnePerson(bool $on): bool {
        $this->config->setAppValue(Application::APP_ID, 'one_person', $on ? '1' : '0');
        return $on;
    }

    /** The exact spelling of the clients the team works for most: the Analysis Module uses these. @return string[] */
    public function clientNames(): array {
        $l = json_decode($this->config->getAppValue(Application::APP_ID, 'client_names', '[]'), true);
        return is_array($l) ? array_values(array_filter(array_map(static fn ($x) => trim((string)$x), $l))) : [];
    }

    public function saveClientNames(array $names): array {
        $l = array_values(array_unique(array_filter(array_map(static fn ($x) => is_scalar($x) ? mb_substr(trim((string)$x), 0, 120) : '', $names))));
        $this->config->setAppValue(Application::APP_ID, 'client_names', json_encode(array_slice($l, 0, 200), JSON_UNESCAPED_UNICODE));
        return $this->clientNames();
    }

    public function saveAccessConfig(bool $allowAll, array $users, array $groups): array {
        $u = array_values(array_unique(array_filter(array_map('strval', $users))));
        $g = array_values(array_unique(array_filter(array_map('strval', $groups))));
        $this->config->setAppValue(Application::APP_ID, 'allow_all', $allowAll ? '1' : '0');
        $this->config->setAppValue(Application::APP_ID, 'allowed_users', json_encode($u));
        $this->config->setAppValue(Application::APP_ID, 'allowed_groups', json_encode($g));
        return $this->getAccessConfig();
    }

    public function canAccess(string $uid): bool {
        if ($this->isAdmin($uid)) {
            return true;
        }
        $cfg = $this->getAccessConfig();
        if ($cfg['allow_all']) {
            return true;
        }
        if (in_array($uid, $cfg['allowed_users'], true)) {
            return true;
        }
        foreach ($cfg['allowed_groups'] as $gid) {
            if ($this->groupManager->isInGroup($uid, $gid)) {
                return true;
            }
        }
        return false;
    }

    public function listAllUsersAndGroups(): array {
        $users = [];
        foreach ($this->userManager->search('') as $u) {
            $uid = $u->getUID();
            $users[] = [
                'uid' => $uid,
                'display_name' => $u->getDisplayName(),
                'is_admin' => $this->isAdmin($uid),
            ];
        }
        $groups = [];
        foreach ($this->groupManager->search('') as $g) {
            $groups[] = [
                'gid' => $g->getGID(),
                'display_name' => $g->getDisplayName(),
            ];
        }
        return ['users' => $users, 'groups' => $groups];
    }

    public function displayName(string $uid): string {
        $u = $this->userManager->get($uid);
        return $u !== null ? $u->getDisplayName() : $uid;
    }
}
