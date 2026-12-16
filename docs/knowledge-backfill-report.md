# Abschlussbericht: Knowledge-Datenmodell und Backfill

Stand: 16. Dezember 2026. Projekt `philipps-mind`, Nutzer `NeFNcZkPlkbM4tHtuwerQmgpOCc2`.

Die Migration `knowledge-backfill-v1` wurde ausgeführt. Lauf-Dokument: `users/NeFNcZkPlkbM4tHtuwerQmgpOCc2/migration_runs/knowledge-backfill-v1-1797398744060`. Abschluss: `2026-12-16T05:25:44.059Z`. Fehlerliste leer.

Ein zweiter Dry-Run danach schreibt nichts Neues: 4 Topics wiederverwendet, 2 Bücher wiederverwendet, 0 Knowledge-Updates, 0 neue Discussion-Links, 0 neue `claimKind`-Werte, 0 neue Relationships, 19 vorhandene Relationships erhalten.

## 1. Geänderte Dateien und Architekturentscheidungen

Neue Dateien:

- `functions/src/domain/migration/catalog.ts` — kuratierte Zuordnung, keine erfundenen Quellen
- `functions/src/domain/migration/backfill.ts` — Dry-Run und Apply, idempotent
- `functions/src/migration/cli.ts` — CLI, nicht als MCP-Tool exportiert
- `functions/src/domain/sources/requireSources.ts` — Existenz- und Originaltyp-Prüfung
- `functions/test/mcpSchemas.test.ts`, `functions/test/migration.test.ts`
- dieser Bericht

Geändert: Domain-Typen und Schemas, Source-, Topic-, Knowledge- und Discussion-Services, Suche, Firestore-Repository, MCP-Schemas und Tools, Rules, der Topic-Index, README, Unit- und Emulator-Tests.

Entscheidungen:

- Firestore bleibt die einzige Datenbank. Keine Collection wurde geleert oder ersetzt.
- `originalSourceIds`, `provenance.claimKind` und Topic-`aliases` sind optional. Dokumente ohne diese Felder bleiben gültig.
- `originalSourceIds` darf nur auf `discussion` und `note` stehen. Ziele müssen existieren und vom Typ `book`, `article`, `study`, `podcast`, `project` oder `other` sein. Eine Discussion ist keine Originalquelle.
- `claimKind` (`direct`, `interpretation`, `derived`, `unverified`) ist nicht der Knowledge-Typ.
- Topics werden über den normalisierten Namen dedupliziert. Aliases liegen zusätzlich als `aliasKeys` im Dokument und sind nicht Teil der öffentlichen Antwort. Ein Alias, der schon einem anderen Topic gehört, ist ein Konflikt. Eine vorhandene Beschreibung wird nicht überschrieben.
- `update_knowledge` prüft, dass `sourceIds` und `topicIds` existieren. Aufrufe ohne die neuen Felder lassen diese Felder unverändert.
- Die Migration läuft nur über die CLI gegen `philipps-mind` und die feste Nutzer-ID. Es gibt kein MCP-Tool `apply_migration`. Apply bricht ab, wenn weniger als 30 Katalog-Einträge vorhanden sind. Der Dry-Run schreibt auch kein `migration_runs`-Dokument.
- Die Suche bleibt lexikalisch. Topic-Name und Aliases werden in den vorhandenen Token-Index übernommen. Eine Suche nur nach `topicIds` nutzt einen neuen Composite-Index. `get_context` ergänzt Topics, Originalquellen von Discussions und eine Nachbar-Kante. Die bisherige Trefferliste bleibt.

## 2. MCP-Tools

Neu:

- `upsert_topic` — anlegen oder über den Dedupe-Key wiederverwenden, inklusive Beschreibung und Aliases
- `upsert_source` — anlegen oder wiederverwenden; Typ, Titel, Autoren, URL, Verlag, Datum, Metadaten

Erweitert, alte Aufrufe bleiben gültig:

- `update_knowledge` — zusätzlich `sourceIds`, `topicIds`, `provenance.claimKind`
- `save_discussion` — optionale `originalSourceIds` und `claimKind` für neue Einträge
- `search_knowledge` — Topic-Namen, Aliases und eine Topic-Seite ohne Query
- `get_knowledge` und `get_context` — Topics, Originalquellen und Provenance in der Antwort

Unverändert im Werkzeugkatalog: `create_relationship`. Acht Tools insgesamt.

## 3. Topics

Angelegt: **4**. Keine Duplikate.

| Topic                    | Einträge |
| ------------------------ | -------: |
| Forecasting              |        7 |
| Power and Human Behavior |       16 |
| Meine Gemeinde           |       10 |
| Bitcoin Treasury         |        4 |

Alle 37 Knowledge-Einträge hatten vorher keine `topicIds` und haben jetzt genau dieses eine Topic.

## 4. Original Sources

Angelegt: **2**.

- `40c150dc-a7b8-4f2f-b92e-73a72bd062c9` — Buch _The 48 Laws of Power_, Robert Greene
- `fda8a008-d243-40cf-90d8-7bbf09cbaee6` — Buch _Superforecasting_, Philip Tetlock und Dan Gardner

Sources gesamt: 10 vorher, 12 nachher. Die bisherigen 10 Discussions bleiben eigene Datensätze.

## 5. Knowledge-Einträge

Aktualisiert: **37** von 37. Bestand bleibt 37. Titel, Inhalt, `origin` und `sourceReference` wurden nicht umgeschrieben.

Jeder der 37 Einträge hat ein Topic erhalten. Zusätzlich haben die 16 Power-Einträge und die 7 Forecasting-Einträge die jeweilige Buch-ID in `sourceIds` bekommen. Die Discussion-ID blieb erhalten. Meine Gemeinde und Bitcoin Treasury haben keine neue Source bekommen.

## 6. Discussion Sources

Verknüpft: **8** von 10.

Sechs Greene-Discussions zeigen auf _The 48 Laws of Power_. Zwei Tetlock-Discussions zeigen auf _Superforecasting_.

Nicht verknüpft, weil keine Originalquelle angelegt wurde:

- `64c4275f-399d-4fb5-aa6e-a0274ac181d9` — Produktspezifikation von Meine Gemeinde
- `6def4c60-b41c-429a-a3f4-9e448da3d237` — X-Beitrag zu Strategy ohne URL

## 7. claimKind

Gesetzt: **9**. Die anderen 28 Einträge haben weiterhin kein `claimKind`.

| ID                                   | Wert           |
| ------------------------------------ | -------------- |
| 1b9f4928-125e-4470-be50-cfdb5714706b | derived        |
| 99a94374-2da7-44d9-b23f-6f9ae9e24385 | derived        |
| d925bc9d-eda8-4ae9-909a-0025febeb49f | derived        |
| f2d4465a-246f-423a-8760-dbb10d4cdc7b | derived        |
| cad74c9b-5866-425b-a77a-3ae1e36f2cc4 | derived        |
| 89381bbb-2fe1-4c22-9d18-86bd698b8ff3 | derived        |
| 8ef3463a-2a1c-4269-85c1-9b0bd7307daa | derived        |
| 2f65505e-e792-4dc4-93a8-840b85c76ddb | interpretation |
| c4f63904-354e-4c94-b129-f7c4b25314c3 | unverified     |

## 8. Ungeklärte Zuordnungen

**36** Einträge im Bericht, **0** Schreibfehler. Nichts davon wurde geraten oder geschrieben.

- 3 Quellen nicht angelegt: Produktspezifikation ohne Version und Ablageort, `Tech-Stack.txt` als Dateiname, X-Beitrag ohne URL.
- 4 Provenance-Ergänzungen nicht geschrieben: Kapitel „Law 2“ bei `36a6b235`, `1b9f4928` und `2f65505e`; Person und Jahr bei `c4f63904`. Der vorhandene Provenance-Text bleibt. Bei `c4f63904` ist nur `claimKind: unverified` gesetzt.
- 28 Knowledge-Einträge ohne `claimKind`, weil die Klassifikation nicht sicher genug war.
- 1 Relationship-Hinweis: Die vorhandene Kante `4bc11232` → `d44fe6fc` (`derived_from`) bleibt. Die Titel stützen den Audit-Grund „berufliche Anwendung der Indirektheit“ nicht. Die Kante wurde nicht überschrieben und nicht gelöscht.

Relationships: 18 manuelle Kanten unverändert (dieselben IDs). Keine hängenden Endpunkte, keine widersprüchlichen Paare, kein Paar mit zwei Typen. Neu angelegt wurde eine Kante, weil beide Titel dieselbe Ableitung tragen: `8ef3463a` „Marketingprinzip: Transparenz versprechen, Umsetzung nicht garantieren“ `derived_from` `d8b080c0` „Meine Gemeinde: Produktvision und Kernversprechen“. Beschreibung: „Die Kommunikationsregel folgt aus dem Kernversprechen.“ ID `1b1b8d3df5d566a767f10365d1c017f5`. Bestand danach: 19.

## 9. Dry-Run und Ausführung

Dry-Run vor dem Schreiben, Bestand 37 Knowledge, 10 Sources, 0 Topics, 18 Relationships, 10 Discussions. Geplant und danach so geschrieben:

| Schritt                |                   Topics |                   Bücher | Knowledge | Discussions | claimKind |      Relationships |
| ---------------------- | -----------------------: | -----------------------: | --------: | ----------: | --------: | -----------------: |
| Dry-Run, würde anlegen |                        4 |                        2 |        37 |           8 |         9 | 1 neu, 18 erhalten |
| Apply                  |                        4 |                        2 |        37 |           8 |         9 | 1 neu, 18 erhalten |
| Dry-Run danach         | 0 neu, 4 wiederverwendet | 0 neu, 2 wiederverwendet |         0 |           0 |         0 | 0 neu, 19 erhalten |

Die Nachprüfung der gespeicherten Dokumente fand keine Abweichung: 4 Topics mit den vorgegebenen Aliases, 2 Bücher mit den genannten Autoren, 8 Discussion-Links, 9 `claimKind`-Werte und keine weiteren, die zwei nicht verknüpften Discussions ohne `originalSourceIds`, alle 18 alten Relationship-IDs noch vorhanden.

## 10. Tests

Nach der letzten Codeänderung:

- Functions-Build (`tsc`) und Unit-Tests: 52 bestanden, 0 fehlgeschlagen. Darin Topic- und Source-Deduplizierung, Aliases, `originalSourceIds`, `claimKind`, ungültige Referenzen, alte Dokumente ohne neue Felder, Dry-Run ohne Schreiben, zweiter Apply ohne Duplikate, MCP-Input- und Output-Schemas.

Vor dieser letzten Textänderung an der Migrationsnotiz, am selben Datenmodell:

- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test` (8 Vitest), `pnpm build`
- Functions-Integration mit Firestore-Emulator: 7 bestanden, inklusive Alt-Dokumente, Alias-Suche, Topic-Suche und Rules-Verbot für Client-Writes auf `migration_runs`

E2E wurde nicht ausgeführt. Die SPA, die Routen und die sichtbare Oberfläche sind unverändert.

Der Composite-Index für die Topic-Suche muss mit den Functions und den Rules deployed werden. Bis der Index fertig ist, schlägt eine Suche nur über `topicIds` in Produktion fehl. Die Alias-Suche nutzt den bestehenden Token-Index.
