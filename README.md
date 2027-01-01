# Ironymous

Persönliche Krafttrainings-App: Eintragen im Gym auf dem iPhone, Dashboard und Verwaltung auf dem Laptop, mit Coach für die nächste Steigerung. Datenschutz zuerst: kein Konto, kein Name, keine E-Mail.

## Aufbau

- **Web-App (PWA)** mit React, TypeScript und Vite. Auf dem iPhone in Safari öffnen und über „Teilen → Zum Home-Bildschirm“ installieren; sie läuft dann offline.
- **Lokale Datenbank** mit Dexie (IndexedDB). Alle IDs sind zufällige UUIDs, damit später verschlüsselt zwischen iPhone und Laptop synchronisiert werden kann.
- **Zwei Ansichten aus einer Codebasis:** Auf schmalen Bildschirmen startet die App im Training, auf dem Laptop im Dashboard.

## Sync

Der Sync ist Ende-zu-Ende-verschlüsselt (AES-GCM, WebCrypto). Aus einem zufälligen Kopplungscode werden Tresor-ID, Zugangstoken und Schlüssel abgeleitet. Der PHP-Endpunkt `public/api/sync.php` speichert nur verschlüsselte Blöcke unter `api/data/<tresor-id>/` und kennt weder Code noch Inhalte. Konflikte löst die App per Last-Write-Wins über `updatedAt`.

Ein neuer Sync lässt sich nur mit Einladungscode anlegen, weil die Sync-Kennung auch den KI-Coach freischaltet. Der Code ist das Repo-Secret `SYNC_INVITE_CODE` (zufällig, mindestens 16 Zeichen) und wirkt nach dem nächsten Deploy. Ohne Secret nimmt der Server keine neuen Kennungen an. Bestehende Kennungen und das Koppeln weiterer Geräte brauchen ihn nicht.

## Körperwerte

Unter „Verlauf → Körper“ lassen sich Gewicht und Körperfett mit Datum eintragen, höchstens ein Eintrag pro Tag. Die Kurven stehen auf derselben Zeitachse wie das Training (Volumen, Anzahl oder Kraft einer Übung), auch im Dashboard. Die Werte laufen über den verschlüsselten Sync und gehen nicht an den KI-Coach.

## Entwickeln

```bash
npm install
npm run dev      # lokaler Server
SYNC_INVITE_CODE=lokaler-testcode php -S 127.0.0.1:8099 -t public   # Sync-Endpunkt lokal (wird von Vite unter /api weitergeleitet)
npm test         # Tests (Vitest)
npm run lint     # oxlint
npm run build    # Produktions-Build inkl. Service Worker
```

## Roadmap

| Phase | Inhalt | Stand |
| --- | --- | --- |
| 0 | Grundgerüst, PWA, Datenmodell, Übungskatalog | erledigt |
| 1 | Eintragen auf dem iPhone: freies Training, Training nach Plan, Pausentimer | erledigt |
| 2 | Verschlüsselter Sync, Dashboard und Verwaltung auf dem Laptop | erledigt |
| 3 | Regel-Coach und KI-Coach (Claude API, anonymisiert) | offen |
| 4 | Ausbau: Import, weitere Geräte | offen |

## Coach (Phase 3)

- **Regel-Coach** (auf dem Gerät): doppelte Progression. Sind alle Sätze am oberen Ende der Spanne, schlägt er mehr Gewicht vor, nach drei Trainings ohne Fortschritt etwa 10 % weniger Gewicht („Heute leichter“). Wer eine Übung mindestens 3 Wochen nicht gemacht hat, steigt etwa 10 % leichter ein, ab 8 Wochen etwa 20 %, und geht danach in Schritten von etwa 10 % zurück zum alten Gewicht. Sichtbar in der Vorschau des Plantags, im Training und im Dashboard.
- **Plan-Check** (auf dem Gerät, `src/lib/review.ts`): schlägt nach dem Training, auf der Trainingsseite und im Dashboard Planänderungen vor, etwa bei dreimal getauschten oder ausgelassenen Übungen, nie geschafften Sätzen, Stagnation oder zu wenigen Sätzen pro Woche. „Nicht jetzt“ blendet einen Vorschlag vier Wochen aus.
- **Körpergewichtsübungen**: Bei Klimmzügen und Dips zählt das volle, bei Liegestützen 65 % des eingetragenen Körpergewichts mit (`src/lib/load.ts`). Ohne eingetragenes Gewicht und bei Übungen wie Crunches zählen die Wiederholungen.
- **Warmmachen**: Vor dem ersten Arbeitssatz schlägt die App Aufwärmsätze passend zum Arbeitsgewicht vor. Muskeln, die in diesem Training schon gearbeitet haben, brauchen weniger oder keine (Regeln in `src/lib/warmup.ts`). Eigene Aufwärmsätze gehen dort auch, etwa bei Klimmzügen. Das Gewicht der Stange lässt sich je Übung umstellen (z. B. Multipresse, auch 0 kg).
- **3/7-Methode**: im Plan unter „Sätze als“ oder im Training im Menü der Übung (drei Punkte) per „Heute mit 3/7-Methode“. Eine Serie sind 3-4-5-6-7 Wdh. mit gleichem Gewicht und 15 s Pause, Standard sind 2 Serien mit 150 s Pause. Mehr Gewicht gibt es, wenn alle Serien zweimal nacheinander voll geschafft sind (Protokoll nach Stragier et al. 2019).
- **KI-Coach** (Seite „Coach“): schickt eine anonyme Text-Zusammenfassung (Übungen, Gewichte, Wiederholungen, Plan, keine IDs) an `public/api/coach.php`. Der Proxy ruft die Claude API (Claude Opus 5.5) mit dem offiziellen PHP-SDK auf. Planvorschläge lassen sich per „Übernehmen“ in den Plan schreiben.
- Zugang nur mit gültiger Sync-Kennung. Monatsbudget (Standard 5 $) und 60 Fragen pro Tag als Obergrenze.
- **Über ein eigenes Gateway** (z. B. Bifrost mit AWS Bedrock): Repo-Variablen `COACH_GATEWAY_URL` (Anthropic-kompatibler Endpunkt, bei Bifrost `https://…/anthropic`) und `COACH_MODEL` (Modellname im Gateway, z. B. `bedrock/…`, alternativ als Secret `COACH_MODEL_IRONYMOUS`), Repo-Secret `COACH_GATEWAY_KEY` (virtueller Schlüssel, wird als `Authorization: Bearer` gesendet). Ist `COACH_GATEWAY_URL` gesetzt, hat das Gateway Vorrang.
- Direkt: der API-Schlüssel kommt aus dem Repo-Secret `ANTHROPIC_API_KEY` und wird beim Deploy in `api/config.local.php` geschrieben (nie im Repo). Optional: Repo-Variable `COACH_BUDGET_USD`.
- Lokal testen: `cd server && composer install`, dann `ANTHROPIC_API_KEY=… php -S 127.0.0.1:8099 -t public` und `npm run dev`.
