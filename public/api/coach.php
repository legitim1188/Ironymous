<?php
/**
 * Ironymous Coach-Proxy.
 *
 * Leitet eine anonymisierte Trainingszusammenfassung an die Claude API weiter.
 * Weg: eigenes Gateway (COACH_GATEWAY_URL, z. B. Bifrost mit Bedrock) oder direkt die Claude API.
 * Schlüssel liegen nur auf dem Server (config.local.php, beim Deploy aus einem GitHub-Secret erzeugt).
 * Zugriff nur mit gültiger Sync-Kennung (Tresor-ID + Token), damit Fremde das Budget nicht verbrauchen.
 *
 * Anfrage (POST, JSON):
 *   { "id": "<64 hex>", "token": "<64 hex>", "summary": "...", "messages": [{ "role": "user"|"assistant", "content": "..." }] }
 * Antwort:
 *   { "reply": "...", "proposals": [{ "exercise", "sets", "repMin", "repMax", "secMin", "secMax", "targetWeightKg", "reason", "day", "plan", "muscleGroup", "equipment", "scheme" }], "budget": { "usedUsd", "limitUsd" } }
 */

declare(strict_types=1);

require __DIR__ . '/_common.php';

const MODEL = 'claude-opus-5-5';
const PRICE_IN_PER_MTOK = 4.0;   // USD, Claude Opus 5.5
const PRICE_OUT_PER_MTOK = 20.0;
const MAX_SUMMARY_CHARS = 30_000;
const MAX_MESSAGES = 20;
const MAX_MESSAGE_CHARS = 4_000;
const MAX_REQUESTS_PER_DAY = 60;

if (PHP_VERSION_ID < 80100) {
    fail(500, 'Der Coach braucht PHP 8.1 oder neuer (Server hat ' . PHP_VERSION . ').');
}

$config = is_file(__DIR__ . '/config.local.php') ? (array)(require __DIR__ . '/config.local.php') : [];
$cfg = static fn(string $key, string $env): string => trim((string)(($config[$key] ?? '') ?: (getenv($env) ?: '')));
// Weg 1: eigenes LLM-Gateway (z. B. Bifrost mit AWS Bedrock), Anthropic-kompatibler Endpunkt
$gatewayUrl = rtrim($cfg('gateway_url', 'COACH_GATEWAY_URL'), '/');
if ($gatewayUrl !== '' && !preg_match('#^https?://#', $gatewayUrl)) {
    $gatewayUrl = 'https://' . $gatewayUrl;
}
// Nur die Domain angegeben? Dann den Anthropic-Endpunkt von Bifrost ergänzen
if ($gatewayUrl !== '' && in_array(parse_url($gatewayUrl, PHP_URL_PATH) ?? '', ['', '/'], true)) {
    $gatewayUrl .= '/anthropic';
}
$gatewayKey = $cfg('gateway_key', 'COACH_GATEWAY_KEY');
// Weg 2: direkt die Claude API
$apiKey = $cfg('anthropic_api_key', 'ANTHROPIC_API_KEY');
$model = $cfg('model', 'COACH_MODEL') ?: MODEL;
$limitUsd = (float)($config['monthly_budget_usd'] ?? 5.0);
if ($gatewayUrl === '' && $apiKey === '') {
    fail(503, 'Coach ist noch nicht eingerichtet (Gateway oder API-Schlüssel fehlt auf dem Server).');
}

$req = readRequest(200_000);
if (checkVault($req) === null) {
    fail(403, 'Bitte zuerst den Sync einrichten. Der Coach nutzt dieselbe Kennung.');
}

$summary = mb_substr(trim((string)($req['summary'] ?? '')), 0, MAX_SUMMARY_CHARS);
$messages = [];
foreach (array_slice((array)($req['messages'] ?? []), -MAX_MESSAGES) as $m) {
    $role = ($m['role'] ?? '') === 'assistant' ? 'assistant' : 'user';
    $content = mb_substr(trim((string)($m['content'] ?? '')), 0, MAX_MESSAGE_CHARS);
    if ($content !== '') {
        $messages[] = ['role' => $role, 'content' => $content];
    }
}
if ($messages === [] || $messages[0]['role'] !== 'user' || end($messages)['role'] !== 'user') {
    fail(400, 'Keine Frage gefunden.');
}

// Budget und Tageslimit (gilt für den ganzen Server)
$usageFile = dataDir() . '/_coach-usage-' . gmdate('Y-m') . '.json';
$fh = fopen($usageFile, 'c+');
if (!$fh || !flock($fh, LOCK_EX)) {
    fail(500, 'Budget konnte nicht geprüft werden.');
}
$usage = json_decode((string)stream_get_contents($fh), true);
if (!is_array($usage)) {
    $usage = ['usd' => 0.0, 'days' => []];
}
$today = gmdate('Y-m-d');
$todayCount = (int)($usage['days'][$today] ?? 0);
if ($usage['usd'] >= $limitUsd) {
    flock($fh, LOCK_UN);
    fail(429, sprintf('Das Monatsbudget von %.2f $ für den Coach ist aufgebraucht.', $limitUsd));
}
if ($todayCount >= MAX_REQUESTS_PER_DAY) {
    flock($fh, LOCK_UN);
    fail(429, 'Für heute sind genug Coach-Fragen gestellt. Morgen geht es weiter.');
}
$usage['days'][$today] = $todayCount + 1;
writeUsage($fh, $usage);
flock($fh, LOCK_UN);

require is_file(__DIR__ . '/vendor/autoload.php')
    ? __DIR__ . '/vendor/autoload.php'
    : __DIR__ . '/../../server/vendor/autoload.php'; // lokale Entwicklung

$system = <<<TXT
Du bist der Krafttrainings-Coach in der App Ironymous. Antworte auf Deutsch, knapp, freundlich und konkret.
Du bekommst eine anonyme Zusammenfassung der letzten Trainings (Übungen, Sätze, Gewichte, Wiederholungen, RIR = Wiederholungen in Reserve) und den aktuellen Plan.
Grundsätze: doppelte Progression (erst Wiederholungen bis zum oberen Ende, dann Gewicht erhöhen), sinnvolle Steigerungen (Grundübungen 2,5 kg, Isolationsübungen 1–2 kg),
Deload um etwa 10 % nach mehreren Stagnationen, ausgewogenes Volumen pro Muskelgruppe. Gib keine medizinischen Diagnosen; bei Schmerzen rate zu ärztlicher Abklärung.
Beachte das Ziel des Plans (Kraft, Muskelaufbau, Allgemein), die Woche im Trainingsblock und die Deload-Woche. Deload-Trainings sind im Verlauf markiert und zählen nicht als Stagnation.
Wenn du konkrete Änderungen an Übungen im Plan empfiehlst, trage sie zusätzlich in "proposals" ein und verwende dabei exakt den Übungsnamen aus der Zusammenfassung oder aus dem Übungskatalog.
Ein Vorschlag kann eine Übung im Plan ändern oder eine neue Übung hinzufügen; schlägst du ein ganzes Programm vor, trage jede Übung jedes Tages als eigenen Vorschlag ein.
Neue Übungen nimm möglichst aus dem Übungskatalog. Gibt es sie dort nicht, wähle einen kurzen deutschen Namen; "muscleGroup" und "equipment" beschreiben die Übung (Pflicht, auch bei bekannten Übungen).
3/7-Methode ("scheme": "3-7"): eine Serie sind fünf Teilsätze mit 3, 4, 5, 6 und 7 Wiederholungen bei gleichem Gewicht (etwa 70 % des 1RM) und 15 s Pause, üblich sind 2 Serien mit 150 s Pause. "sets" zählt dann Serien, "repMin" ist 3 und "repMax" 7. Gewicht erst erhöhen, wenn alle Serien in zwei Trainings nacheinander voll geschafft sind.
Steht eine Übung im Plan mit 3/7-Methode, behalte "scheme": "3-7" bei, außer du empfiehlst ausdrücklich den Wechsel. Schlage 3/7 neu nur vor, wenn danach gefragt wird oder es klar passt; sonst ist "scheme" "normal".
Beginnt eine Frage mit "[Kontext: …]", kommt sie direkt aus dem laufenden Training oder aus einem geöffneten Plan; beziehe dich darauf.
Während eines Trainings antworte besonders kurz (2–4 Sätze). Bei einer Frage zu einem Plan beziehen sich Vorschläge nur auf diesen Plan, außer der Nutzer möchte ausdrücklich einen neuen Plan.
Trage in "day" exakt den Namen des Trainingstags ein, für den die Änderung gilt. Bei einem neuen Tag wähle einen kurzen Namen (z. B. "Push", "Oberkörper A"); der Tag wird dann angelegt. Leer nur, wenn der Plan genau einen Tag hat oder die Übung nur an einem Tag vorkommt.
Übungen auf Zeit (z. B. Plank, in den Daten mit "auf Zeit" oder Sekunden wie "45s") haben Haltezeiten statt Wiederholungen: setze dort "secMin" und "secMax" in Sekunden und "repMin" und "repMax" auf 0. Steigere erst die Zeit, dann Zusatzgewicht oder eine schwerere Variante.
Bei allen anderen Übungen sind "secMin" und "secMax" 0. Ob eine vorhandene Übung auf Zeit läuft, steht in den Daten; ändere das nicht. Die 3/7-Methode gibt es für Übungen auf Zeit nicht ("scheme" ist dort "normal").
Möchte der Nutzer einen eigenen, neuen Plan (z. B. "erstelle mir einen Mobility-Plan", "als eigenen Plan"), trage in "plan" bei allen Vorschlägen dieses Programms denselben kurzen Plannamen ein (z. B. "Mobility"); der Plan wird dann beim Übernehmen angelegt, die Tage in "day". Sonst ist "plan" leer.
Ohne konkrete Planänderung bleibt "proposals" leer. Das Feld "reply" ist deine Antwort an den Nutzer (Markdown erlaubt).
TXT;

$schema = [
    'type' => 'object',
    'properties' => [
        'reply' => ['type' => 'string'],
        'proposals' => [
            'type' => 'array',
            'items' => [
                'type' => 'object',
                'properties' => [
                    'exercise' => ['type' => 'string'],
                    'sets' => ['type' => 'integer'],
                    'repMin' => ['type' => 'integer'],
                    'repMax' => ['type' => 'integer'],
                    'secMin' => ['type' => 'integer'],
                    'secMax' => ['type' => 'integer'],
                    'targetWeightKg' => ['type' => 'number'],
                    'reason' => ['type' => 'string'],
                    'day' => ['type' => 'string'],
                    'plan' => ['type' => 'string'],
                    'muscleGroup' => ['type' => 'string', 'enum' => ['Brust', 'Rücken', 'Schultern', 'Bizeps', 'Trizeps', 'Beine', 'Gesäß', 'Waden', 'Bauch']],
                    'equipment' => ['type' => 'string', 'enum' => ['Langhantel', 'Kurzhantel', 'Maschine', 'Kabelzug', 'Körpergewicht', 'Sonstiges']],
                    'scheme' => ['type' => 'string', 'enum' => ['normal', '3-7']],
                ],
                'required' => ['exercise', 'sets', 'repMin', 'repMax', 'secMin', 'secMax', 'targetWeightKg', 'reason', 'day', 'plan', 'muscleGroup', 'equipment', 'scheme'],
                'additionalProperties' => false,
            ],
        ],
    ],
    'required' => ['reply', 'proposals'],
    'additionalProperties' => false,
];

// Die Zusammenfassung geht als erster Nutzer-Block mit
$messages[0]['content'] = "Meine Trainingsdaten (anonym):\n\n" . ($summary !== '' ? $summary : '(noch keine Daten)')
    . "\n\n---\n\n" . $messages[0]['content'];

$format = ['type' => 'json_schema', 'schema' => $schema];
try {
    if ($gatewayUrl !== '') {
        $client = new \Anthropic\Client(authToken: $gatewayKey !== '' ? $gatewayKey : null, apiKey: null, baseUrl: $gatewayUrl);
        $call = static fn(array $outputConfig, string $sys) => $client->messages->create(
            maxTokens: 8000,
            messages: $messages,
            model: $model,
            system: $sys,
            outputConfig: $outputConfig ?: null,
        );
        try {
            $response = $call(['effort' => 'low', 'format' => $format], $system);
        } catch (\Anthropic\Core\Exceptions\BadRequestException $e) {
            // Falls Gateway oder Modell strukturierte Ausgaben nicht kennt: JSON per Anweisung
            error_log('Ironymous coach: Gateway ohne strukturierte Ausgabe, zweiter Versuch: ' . $e->getMessage());
            $response = $call([], $system . "\nAntworte ausschließlich mit einem JSON-Objekt nach diesem Schema, ohne Text davor oder danach:\n" . json_encode($schema));
        }
    } else {
        $client = new \Anthropic\Client(apiKey: $apiKey, baseUrl: getenv('ANTHROPIC_BASE_URL') ?: null);
        $response = $client->beta->messages->create(
            maxTokens: 8000,
            messages: $messages,
            model: $model,
            system: $system,
            outputConfig: ['effort' => 'low', 'format' => $format],
            fallbacks: 'default',
            betas: ['server-side-fallback-2026-07-01'],
        );
    }
} catch (\Throwable $e) {
    error_log('Ironymous coach: ' . get_class($e) . ': ' . $e->getMessage());
    fail(502, 'Der Coach ist gerade nicht erreichbar. Bitte später nochmal versuchen.');
}

// Kosten verbuchen
$cost = ($response->usage->inputTokens * PRICE_IN_PER_MTOK + $response->usage->outputTokens * PRICE_OUT_PER_MTOK) / 1_000_000;
$fh = fopen($usageFile, 'c+');
if ($fh && flock($fh, LOCK_EX)) {
    $usage = json_decode((string)stream_get_contents($fh), true) ?: ['usd' => 0.0, 'days' => []];
    $usage['usd'] = round((float)$usage['usd'] + $cost, 6);
    writeUsage($fh, $usage);
    flock($fh, LOCK_UN);
}

if ($response->stopReason === 'refusal') {
    fail(422, 'Dazu kann der Coach leider nichts sagen. Formuliere die Frage bitte anders.');
}

$text = '';
foreach ($response->content as $block) {
    if (($block->type ?? '') === 'text') {
        $text .= $block->text;
    }
}
$out = json_decode($text, true);
if (!is_array($out) && ($a = strpos($text, '{')) !== false && ($b = strrpos($text, '}')) !== false) {
    $out = json_decode(substr($text, $a, $b - $a + 1), true);
}
if (!is_array($out) || !isset($out['reply'])) {
    fail(502, $response->stopReason === 'max_tokens' ? 'Die Antwort war zu lang. Bitte enger fragen.' : 'Unerwartete Antwort vom Coach.');
}

echo json_encode([
    'reply' => (string)$out['reply'],
    'proposals' => array_values(array_filter((array)($out['proposals'] ?? []), 'is_array')),
    'budget' => ['usedUsd' => round((float)$usage['usd'], 2), 'limitUsd' => $limitUsd],
], JSON_UNESCAPED_UNICODE);

/** @param resource $fh */
function writeUsage($fh, array $usage): void
{
    // Nur die letzten 40 Tage behalten
    $usage['days'] = array_slice($usage['days'] ?? [], -40, null, true);
    ftruncate($fh, 0);
    rewind($fh);
    fwrite($fh, json_encode($usage));
    fflush($fh);
}
