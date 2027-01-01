<?php
/** Gemeinsame Helfer für die Ironymous-Endpunkte. Wird nicht direkt aufgerufen. */

declare(strict_types=1);

if (basename($_SERVER['SCRIPT_FILENAME'] ?? '') === '_common.php') {
    http_response_code(404);
    exit;
}

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function fail(int $code, string $msg): void
{
    http_response_code($code);
    echo json_encode(['error' => $msg]);
    exit;
}

function dataDir(): string
{
    $dir = getenv('IRONYMOUS_DATA_DIR') ?: __DIR__ . '/data';
    if (!is_dir($dir) && !mkdir($dir, 0700, true)) {
        fail(500, 'Speicher nicht verfügbar');
    }
    $guard = $dir . '/.htaccess';
    if (!file_exists($guard)) {
        file_put_contents($guard, "Require all denied\nDeny from all\n");
    }
    return $dir;
}

/** Liest den JSON-Body einer POST-Anfrage. */
function readRequest(int $maxBytes): array
{
    if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
        http_response_code(204);
        exit;
    }
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
        fail(405, 'Nur POST');
    }
    $raw = file_get_contents('php://input', false, null, 0, $maxBytes);
    $req = json_decode($raw ?: '', true);
    if (!is_array($req)) {
        fail(400, 'Ungültige Anfrage');
    }
    return $req;
}

/** Kürzere Einladungscodes wären zu leicht zu erraten und gelten als nicht gesetzt. */
const MIN_INVITE_CHARS = 16;

/** Stimmt der Einladungscode? Ist auf dem Server keiner hinterlegt, lautet die Antwort immer nein. */
function inviteValid(string $given): bool
{
    $file = __DIR__ . '/config.local.php';
    $config = is_file($file) ? (array)(require $file) : [];
    $code = trim((string)(($config['sync_invite_code'] ?? '') ?: (getenv('SYNC_INVITE_CODE') ?: '')));
    return strlen($code) >= MIN_INVITE_CHARS && hash_equals($code, trim($given));
}

/** Prüft Tresor-ID und Token. Gibt den Tresor-Ordner zurück oder null, wenn er noch nicht existiert. */
function checkVault(array $req): ?string
{
    $id = (string)($req['id'] ?? '');
    $token = (string)($req['token'] ?? '');
    if (!preg_match('/^[a-f0-9]{64}$/', $id) || !preg_match('/^[a-f0-9]{64}$/', $token)) {
        fail(400, 'Ungültige Kennung');
    }
    $vault = dataDir() . '/' . $id;
    $metaFile = $vault . '/meta.json';
    if (!is_file($metaFile)) {
        return null;
    }
    $meta = json_decode((string)file_get_contents($metaFile), true);
    if (!is_array($meta) || !hash_equals((string)($meta['tokenHash'] ?? ''), hash('sha256', $token))) {
        fail(403, 'Zugriff verweigert');
    }
    return $vault;
}
