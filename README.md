# Ironymous

Persönliche Krafttrainings-App: Eintragen im Gym auf dem iPhone, Dashboard und Verwaltung auf dem Laptop, mit Coach für die nächste Steigerung. Datenschutz zuerst: kein Konto, kein Name, keine E-Mail.

## Aufbau

- **Web-App (PWA)** mit React, TypeScript und Vite. Auf dem iPhone in Safari öffnen und über „Teilen → Zum Home-Bildschirm“ installieren; sie läuft dann offline.
- **Lokale Datenbank** mit Dexie (IndexedDB). Alle IDs sind zufällige UUIDs, damit später verschlüsselt zwischen iPhone und Laptop synchronisiert werden kann.
- **Zwei Ansichten aus einer Codebasis:** Auf schmalen Bildschirmen startet die App im Training, auf dem Laptop im Dashboard.

## Sync

Der Sync ist Ende-zu-Ende-verschlüsselt (AES-GCM, WebCrypto). Aus einem zufälligen Kopplungscode werden Tresor-ID, Zugangstoken und Schlüssel abgeleitet. Der PHP-Endpunkt `public/api/sync.php` speichert nur verschlüsselte Blöcke unter `api/data/<tresor-id>/` und kennt weder Code noch Inhalte. Konflikte löst die App per Last-Write-Wins über `updatedAt`.

## Entwickeln

```bash
npm install
npm run dev      # lokaler Server
php -S 127.0.0.1:8099 -t public   # Sync-Endpunkt lokal (wird von Vite unter /api weitergeleitet)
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
