<?php
/**
 * Ironymous Sync-Endpunkt.
 *
 * Der Server speichert ausschließlich verschlüsselte Blöcke unter einer zufälligen Tresor-ID.
 * Er kennt weder den Schlüssel noch Inhalte, Namen oder E-Mail-Adressen und protokolliert keine IP-Adressen.
 *
 * Neue Tresore gibt es nur mit Einladungscode (SYNC_INVITE_CODE). Sonst könnte sich jeder eine Kennung
 * anlegen und damit auch den Coach nutzen. Bestehende Tresore brauchen den Code nicht.
 *
 * Anfrage (POST, JSON):
 *   { "op": "create", "id": "<64 hex>", "token": "<64 hex>", "invite": "..." }   -> { "ok": true }
 *   { "op": "push", "id": "<64 hex>", "token": "<64 hex>", "blob": "<base64>" }  -> { "seq": n }
 *   { "op": "pull", "id": "<64 hex>", "token": "<64 hex>", "since": n }          -> { "items": [{ "seq": n, "blob": "..." }], "last": n }
 */

declare(strict_types=1);

const MAX_BLOB_BYTES = 2_000_000;      // pro Block
const MAX_VAULT_BYTES = 200_000_000;   // pro Tresor
const MAX_PULL_ITEMS = 500;

require __DIR__ . '/_common.php';

$req = readRequest(MAX_BLOB_BYTES * 2);
$op = (string)($req['op'] ?? '');
$vault = checkVault($req);

if ($vault === null) {
    if ($op !== 'create') {
        fail(403, 'Diesen Sync gibt es auf dem Server nicht. Prüfe den Code vom anderen Gerät.');
    }
    if (!inviteValid((string)($req['invite'] ?? ''))) {
        fail(403, 'Der Einladungscode stimmt nicht, oder auf dem Server ist keiner hinterlegt.');
    }
    $vault = dataDir() . '/' . $req['id'];
    if (!mkdir($vault, 0700, true) && !is_dir($vault)) {
        fail(500, 'Tresor konnte nicht angelegt werden');
    }
    file_put_contents(
        $vault . '/meta.json',
        json_encode(['tokenHash' => hash('sha256', (string)$req['token']), 'created' => gmdate('Y-m-d')]),
        LOCK_EX
    );
}
$logFile = $vault . '/log.jsonl';

if ($op === 'create') {
    echo json_encode(['ok' => true]);
    exit;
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
