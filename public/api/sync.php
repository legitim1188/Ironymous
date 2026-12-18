<?php
/**
 * Ironymous Sync-Endpunkt.
 *
 * Der Server speichert ausschließlich verschlüsselte Blöcke unter einer zufälligen Tresor-ID.
 * Er kennt weder den Schlüssel noch Inhalte, Namen oder E-Mail-Adressen und protokolliert keine IP-Adressen.
 *
 * Anfrage (POST, JSON):
 *   { "op": "push", "id": "<64 hex>", "token": "<64 hex>", "blob": "<base64>" }  -> { "seq": n }
 *   { "op": "pull", "id": "<64 hex>", "token": "<64 hex>", "since": n }          -> { "items": [{ "seq": n, "blob": "..." }], "last": n }
 */

declare(strict_types=1);

const MAX_BLOB_BYTES = 2_000_000;      // pro Block
const MAX_VAULT_BYTES = 200_000_000;   // pro Tresor
const MAX_PULL_ITEMS = 500;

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

if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
    http_response_code(204);
    exit;
}
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    fail(405, 'Nur POST');
}

$raw = file_get_contents('php://input', false, null, 0, MAX_BLOB_BYTES * 2);
$req = json_decode($raw ?: '', true);
if (!is_array($req)) {
    fail(400, 'Ungültige Anfrage');
}

$id = (string)($req['id'] ?? '');
$token = (string)($req['token'] ?? '');
$op = (string)($req['op'] ?? '');
if (!preg_match('/^[a-f0-9]{64}$/', $id) || !preg_match('/^[a-f0-9]{64}$/', $token)) {
    fail(400, 'Ungültige Kennung');
}

$vault = dataDir() . '/' . $id;
$metaFile = $vault . '/meta.json';
$logFile = $vault . '/log.jsonl';
$tokenHash = hash('sha256', $token);

if (is_file($metaFile)) {
    $meta = json_decode((string)file_get_contents($metaFile), true);
    if (!is_array($meta) || !hash_equals((string)($meta['tokenHash'] ?? ''), $tokenHash)) {
        fail(403, 'Zugriff verweigert');
    }
} else {
    if ($op !== 'push') {
        echo json_encode(['items' => [], 'last' => 0]);
        exit;
    }
    if (!mkdir($vault, 0700, true) && !is_dir($vault)) {
        fail(500, 'Tresor konnte nicht angelegt werden');
    }
    file_put_contents($metaFile, json_encode(['tokenHash' => $tokenHash, 'created' => gmdate('Y-m-d')]), LOCK_EX);
}

if ($op === 'push') {
    $blob = (string)($req['blob'] ?? '');
    if ($blob === '' || strlen($blob) > MAX_BLOB_BYTES || !preg_match('/^[A-Za-z0-9+\/=_-]+$/', $blob)) {
        fail(400, 'Ungültiger Block');
    }
    if (is_file($logFile) && filesize($logFile) + strlen($blob) > MAX_VAULT_BYTES) {
        fail(413, 'Tresor ist voll');
    }
    $fh = fopen($logFile, 'c+');
    if (!$fh || !flock($fh, LOCK_EX)) {
        fail(500, 'Schreiben fehlgeschlagen');
    }
    $seq = 0;
    while (($line = fgets($fh)) !== false) {
        $seq++;
    }
    $seq++;
    fseek($fh, 0, SEEK_END);
    fwrite($fh, json_encode(['seq' => $seq, 'blob' => $blob]) . "\n");
    fflush($fh);
    flock($fh, LOCK_UN);
    fclose($fh);
    echo json_encode(['seq' => $seq]);
    exit;
}

if ($op === 'pull') {
    $since = max(0, (int)($req['since'] ?? 0));
    $items = [];
    $last = 0;
    if (is_file($logFile)) {
        $fh = fopen($logFile, 'r');
        if ($fh && flock($fh, LOCK_SH)) {
            while (($line = fgets($fh)) !== false) {
                $last++;
                if ($last > $since && count($items) < MAX_PULL_ITEMS) {
                    $row = json_decode($line, true);
                    if (is_array($row)) {
                        $items[] = $row;
                    }
                }
            }
            flock($fh, LOCK_UN);
            fclose($fh);
        }
    }
    echo json_encode(['items' => $items, 'last' => $last, 'more' => count($items) === MAX_PULL_ITEMS]);
    exit;
}

fail(400, 'Unbekannte Operation');
