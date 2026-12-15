# Mindbase – Architecture & Data Quality Report

Stand: 15. Dezember 2026. Projekt `philipps-mind`, Firestore `(default)`, Region `europe-west8`.

Dieser Bericht ist die Bestandsaufnahme und das Zielmodell. Es wurden keine Knowledge-Daten geschrieben, kein Schema geändert und kein Refactoring begonnen. Die Umsetzung wartet auf Freigabe.

Lesepfad der Daten: Firestore REST, nur lesend, mit dem eingeloggten Konto `philipp.von.spinn@gmail.com`. Das Produktions-MCP verlangt ein OAuth-Token dieser Sitzung und wurde dafür nicht aufgerufen. Die Salto-Research-MCP-Schnittstelle gehört zu einem anderen System und ist nicht die Mindbase. OAuth-Refresh-Tokens wurden nicht gelesen.

Der gesamte Bestand entstand am 15. Dezember 2026 zwischen 18:37 und 20:21 UTC. Die Datenbank selbst wurde am selben Tag um 08:07 UTC angelegt. Die Zahlen unten sind der vollständige Bestand, keine Stichprobe.

## Kurzfassung

Die laufende Architektur ist der richtige Kern: eine Firestore-Datenbank unter `users/{uid}`, Schreiben nur über Cloud Functions, lexikalische Suche über einen abgeleiteten Index, sechs MCP-Tools.

Was Clients heute tatsächlich können, ist enger als das Domain-Modell. `save_discussion` legt ausschließlich eine Source vom Typ `discussion` an. Bücher, Artikel und Projektdokumente haben einen Domain-Service und kein MCP-Tool. Topics haben einen Domain-Service und kein MCP-Tool. Deshalb hat der Bestand 37 Knowledge-Einträge, 10 Discussions, 0 Topics und 0 Relationships.

Jede Erkenntnis hängt an der Diskussion, in der sie formuliert wurde. Die Originalquelle (Greene, Tetlock, Produktspezifikation, X-Beitrag) steht im Freitext, nicht als eigenes Dokument. `provenance.sourceReference` ist mal eine Dokument-ID, mal ein Buchtitel, mal ein Dateiname.

Der Suchindex ist mit den 37 Einträgen deckungsgleich. Es gibt keine verwaisten Source-IDs, keine doppelten Titel und keine doppelten Inhaltanfänge. Die Qualitätslücken sind Modell- und Herkunftslücken, keine zerstörten Referenzen.

Empfohlene Richtung: das bestehende Modell um optionale Felder erweitern, Originalquellen als weitere Sources anlegen, Discussions darauf zeigen lassen, Topics und Relationships über neue, additive MCP-Tools pflegen. Bestehende IDs, Source-Referenzen und Tool-Eingaben bleiben gültig. Keine automatische Umtypisierung, keine Zusammenführung, keine Löschung.

## 1. Ist-Architektur

### Vorhanden und im Betrieb

| Schicht  | Was läuft                                                                                                                           |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Client   | Vite-SPA für Google-Login und OAuth-Consent. Keine Knowledge-Oberfläche.                                                            |
| Hosting  | `philipps-mind.web.app`. `/mcp` und OAuth-Pfade gehen an Cloud Functions in `europe-west8`.                                         |
| MCP      | Sechs Tools: `search_knowledge`, `get_knowledge`, `get_context`, `save_discussion`, `update_knowledge`, `create_relationship`.      |
| Domain   | Services für Knowledge, Sources, Topics, Relationships, Search, `saveDiscussion`. Valibot an der Speichergrenze.                    |
| Speicher | Firestore, nur unter `users/{uid}`. Security Rules: Eigentümer darf lesen, Client-Writes sind verboten.                             |
| Suche    | Abgeleitete Collection `search_index`. Ein `array-contains` auf das längste Token, Rest im Speicher, Cursor, Budget 100 Kandidaten. |

Auth: Google-Login, danach OAuth Authorization Code mit PKCE für ChatGPT, zusätzlich Firebase-ID-Token für lokale Clients. Die Function prüft die uid selbst und schreibt nur unter dieser uid. Anonyme Tokens werden abgelehnt.

### Im Code vorgesehen, über MCP nicht erreichbar

| Fähigkeit                                                                      | Wo sie existiert                                  | Was Clients tun können                                                                                            |
| ------------------------------------------------------------------------------ | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Source-Typen `book`, `article`, `study`, `podcast`, `note`, `project`, `other` | `SOURCE_TYPES`, `SourceService.create`            | `save_discussion` akzeptiert nur `type: "discussion"`.                                                            |
| Topic anlegen, per normalisiertem Namen wiederverwenden                        | `TopicService.create`                             | Kein Tool. `save_discussion` verlangt vorhandene Topic-IDs und bricht bei unbekannten IDs ab.                     |
| Mehrere `sourceIds` (bis 10)                                                   | Schema und `StoredKnowledge`                      | `saveDiscussion` setzt immer genau eine ID, die der Discussion. `update_knowledge` kann `sourceIds` nicht ändern. |
| Provenance mit Seite, Kapitel, Ort                                             | Schema                                            | Speicherbar, wenn der Client sie schickt. Seite ist im Bestand leer.                                              |
| Relationships der sechs Typen                                                  | `RelationshipService.create`, beidseitige Abfrage | Tool existiert. Bestand: 0.                                                                                       |
| Knowledge-Typ ändern, Provenance ändern                                        | Felder liegen auf dem Dokument                    | `update_knowledge` ändert nur Titel, Inhalt, Summary, `topicIds`.                                                 |

### Nicht vorhanden

Es gibt keinen Migrations- oder Backfill-Code, keine Lösch-API, keine Topic-Hierarchie, keine Volltextsuche über Sources oder Topics, kein Stemming, keine semantische Suche, keine zweite Datenbank und keinen externen Suchdienst. Der Index ist nur für `entityType: "knowledge"` definiert.

Das Nutzerprofil-Dokument `users/NeFNcZkPlkbM4tHtuwerQmgpOCc2` existiert nicht (HTTP 404). Die Subcollections hängen an diesem fehlenden Elterndokument. Das ist mit dem Admin SDK gültig. Die Profil-Rules und der Knowledge-Baum sind getrennt. MCP-Lesen funktioniert darüber.

### Datenfluss beim Speichern

`save_discussion` läuft in einer Transaktion:

1. Valibot prüft eine Discussion (Titel, optionale Beschreibung) und 1 bis 10 Knowledge-Entwürfe.
2. Doppelte Typ-plus-Titel-Paare in demselben Request werden abgelehnt.
3. Alle genannten Topic-IDs müssen schon existieren. Eine leere Liste ist erlaubt.
4. Die Discussion wird über `type + normalisierter Titel` dedupliziert, weil keine URL gesetzt wird. Dieselbe Discussion wird wiederverwendet, ihre Beschreibung wird dabei nicht aktualisiert.
5. Knowledge wird über `Typ + normalisierter Titel` dedupliziert. Gleicher Inhalt: `reused`. Gleicher Titel, anderer Inhalt: `conflict`, das bestehende Dokument bleibt. Ein neuer Source-Link wird in beiden Fällen nicht angehängt.
6. Neue Knowledge-Dokumente bekommen `sourceIds: [discussionId]`. `provenance.origin` fällt auf `"discussion"` zurück, `provenance.sourceReference` auf die Discussion-ID, wenn der Client nichts schickt.
7. Knowledge und Index-Eintrag werden in derselben Transaktion geschrieben. Die Index-ID ist die Knowledge-ID.

`update_knowledge` schreibt Knowledge und Index in einer Transaktion neu. Ein neuer Titel, der bei einem anderen Dokument schon als Dedup-Schlüssel liegt, ist ein Conflict. Typ, Provenance und Sources bleiben die alten Werte, auch wenn der Titel sich ändert. Der Dedup-Schlüssel wird neu berechnet, die Dokument-ID bleibt.

`create_relationship` verlangt zwei verschiedene, vorhandene Knowledge-IDs. Die ID ist `sha256(from + to + type)`, gekürzt auf 32 Zeichen. Dieselbe Richtung und derselbe Typ werden wiederverwendet. Die Gegenrichtung ist ein zweites Dokument. Eine Begründung ist optional.

### Datenfluss beim Lesen

`search_knowledge` tokenisiert die Frage (NFKC, Kleinbuchstaben, Umlaute gefaltet, Stoppwörter weg, keine Stammform). Das längste Token wählt die Firestore-Query. Alle übrigen Tokens, Topic-IDs und Typen müssen zusätzlich passen. Sortierung ist `updatedAt` absteigend, dann Dokument-ID. Standard 5 Treffer, Maximum 20, höchstens 100 Index-Dokumente pro Request. Der Cursor ist an den Query-Fingerabdruck gebunden.

`get_knowledge` lädt den Eintrag, seine Sources, seine Topics und bis zu 20 Relationships, in denen die ID auf einer der beiden Seiten steht. Die 20er-Grenze ist ungeordnet.

`get_context` sucht wie oben, lädt von den Treffern Summary und Provenance, kompakte Sources (`id`, `type`, `title`, `url`) und nur die Relationships, deren beide Enden in dieser Treffermenge liegen. Voller Inhalt wird nicht zurückgegeben.

### Technische Schuld

- Domain-Validierung ist Valibot (`functions/src/domain/schemas.ts`), die MCP-Grenze ist Zod (`functions/src/mcp/schemas.ts`). Die Enums kommen aus `limits.ts`. Felder und Optionalität sind doppelt gepflegt.
- `SourceService` und `TopicService` sind nur in Tests und in der Service-Fabrik verdrahtet.
- `provenance.sourceReference` hat keine feste Bedeutung.
- Die MCP-Anweisung sagt, eine Relationship nur auf ausdrücklichen Wunsch anzulegen. Das erklärt den leeren Relationship-Bestand. Es verhindert auch, dass eine klar begründete Kante beim Speichern mitgeschrieben wird.
- Wiederverwendete Knowledge-Einträge bekommen die neue Discussion nicht in `sourceIds`.
- `listRelationshipsTouching` begrenzt jede Richtung auf 20 Dokumente ohne Sortierung. Bei Wachstum fallen Kanten still weg.
- Die Relevanz einer Suche ist Neuheit unter den lexikalischen UND-Treffern. Es gibt keinen Qualitäts-Score.
- `README.md` beginnt noch mit dem Template-Titel. Der Emulator nutzt die Projekt-ID `demo-react-firebase-template`, Produktion `philipps-mind`.

### Risiko bei Änderungen

Gespeicherte Dokumente werden beim Lesen mit Valibot geprüft. Ein neues Pflichtfeld macht alle 37 Einträge unlesbar. Darum dürfen neue Felder nur optional sein, und bestehende Strings in `origin` und `sourceReference` müssen gültig bleiben.

`save_discussion` auf eine Pflicht-Originalquelle umzustellen würde heutige Clients brechen. `query` in der Suche zur Pflicht zu lassen und daneben einen topic-only-Pfad zu ergänzen ist kompatibel. Eine andere Default-Treffermenge in `get_context` würde Antworten von ChatGPT ändern.

## 2. Tatsächliches Datenmodell

Alles liegt unter `users/NeFNcZkPlkbM4tHtuwerQmgpOCc2/`.

```text
users/{uid}                         Profil, hier fehlend
  sources/{id}                      10 Dokumente, alle type=discussion
  knowledge/{id}                    37 Dokumente
  topics/{id}                       0
  relationships/{id}                0
  search_index/{id}                 37, id = knowledge.id
oauth_requests | oauth_codes | oauth_refresh    Server, Client-Zugriff verboten
```

Es gibt keine Collection für Originalquellen neben `sources`. Eine Discussion ist eine Source. Ein Buch wäre eine andere Source. Diese zweite Art ist im Schema erlaubt und im Bestand nicht da.

### Source, so wie sie gespeichert wird

Pflicht im gespeicherten Dokument: `id`, `type`, `title`, `dedupeKey`, `createdAt`, `updatedAt`. Optional und im Domain-Modell vorhanden: `authors`, `url`, `publisher`, `publishedAt`, `accessedAt`, `description`, `metadata`.

Dedup: URL, wenn vorhanden, sonst `type + normalisierter Titel`.

Im Bestand hat jede Source `type`, `title`, `description`, `dedupeKey` und Zeitstempel. `authors`, `url`, `publisher`, `publishedAt`, `accessedAt` und `metadata` fehlen bei allen 10.

### Knowledge

Pflicht: `id`, `type`, `title`, `content` (max. 8000), `summary` (max. 500), `sourceIds` (1–10), `topicIds` (0–10), `provenance.origin`, `dedupeKey`, `contentHash`, Zeitstempel.

`provenance` zusätzlich optional: `sourceReference`, `page`, `chapter`, `location`. Jeweils max. 200 Zeichen. Es gibt kein Feld für „direkte Aussage / Interpretation / Ableitung“ und keines für „wie viel davon belegt ist“. Der Knowledge-Typ trägt diese Unterscheidung allein.

Typverteilung: 16 `principle`, 10 `finding`, 9 `interpretation`, 1 `hypothesis`, 1 `question`, 0 `observation`.

Jeder Eintrag hat genau eine Source-ID. Jede dieser IDs existiert. `topicIds` ist bei allen 37 leer. Kein Eintrag hat eine `page`. 12 haben ein `chapter`, 14 eine `location`. 7 haben `origin: "discussion"`. 8 haben als `sourceReference` die ID ihrer Discussion. Die übrigen 29 tragen Freitext (Buchtitel, Abschnittsnummern, Dateiname, Beschreibung eines X-Beitrags).

### Topic

Felder: `id`, `name`, optionale `description`, `dedupeKey`, Zeitstempel. Die ID ist eine Zufalls-ID, nicht der Name. Dedup über den normalisierten Namen. Keine Aliase, kein Status, kein Elternthema. Die Zuordnung liegt nur auf `knowledge.topicIds` und gespiegelt auf dem Index. Es gibt keine Abfrage „alle Einträge eines Topics“ ohne Suchwort.

### Relationship

Felder: `id`, `fromKnowledgeId`, `toKnowledgeId`, `type`, optionale `description`, `createdAt`. Kein `updatedAt`. Typen: `supports`, `contradicts`, `extends`, `applies_to`, `related_to`, `derived_from`. Die Kante ist gerichtet. `related_to` ist fachlich symmetrisch und technisch trotzdem gerichtet.

### Search-Index

Felder: `id`, `entityType: "knowledge"`, `entityId`, `title`, `summary`, `tokens` (max. 200, frühere Tokens gewinnen), `knowledgeType`, `topicIds`, `sourceIds`, `updatedAt`. Tokens entstehen aus Titel, Summary und Inhalt.

Abgleich am 15. Dezember 2026: die 37 Index-IDs sind genau die 37 Knowledge-IDs. Titel, Typ, Topic-IDs und Source-IDs stimmen überein. Token-Zahlen liegen zwischen 39 und 111. Die 200er-Grenze schneidet diesen Bestand nicht ab.

Ein Composite-Index existiert für `entityType + tokens array-contains + updatedAt desc + documentId desc`.

### Klassifikation, wie sie heute verwendet wird

Die sechs Typen sind fachlich brauchbar. Der Code erzwingt keine Regel außer dem Enum. Beobachtungen wurden bisher nicht verwendet.

| Typ              | Regel für neue Einträge                                                                                                                                                                                        |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `finding`        | Eine Aussage, die an einer benannten Stelle einer Originalquelle oder an einem datierten Projektdokument hängt. Die Formulierung sagt, was die Quelle berichtet, und hält unsichere Details als unsicher fest. |
| `principle`      | Eine übertragbare Regel. Das Beispiel, aus dem sie entstand, bleibt ein eigener Eintrag oder eine knappe Stellenangabe, nicht eine zweite volle Erzählung.                                                     |
| `hypothesis`     | Eine Annahme mit dem Hinweis, welche Beobachtung sie stützen oder widerlegen würde.                                                                                                                            |
| `interpretation` | Eine Deutung, die über den belegten Satz hinausgeht, einschließlich einer bewussten Grenze („daraus folgt nicht …“).                                                                                           |
| `question`       | Eine offene Frage ohne angehängte Antwort im selben Dokument.                                                                                                                                                  |
| `observation`    | Eine selbst festgehaltene Beobachtung mit Zeitpunkt und Kontext. Noch kein Bestand.                                                                                                                            |

Ein Dokument enthält eine Erkenntnis. Ein Beispiel darf die Regel illustrieren. Eine zweite, auch allein sinnvolle Aussage wird ein eigener Eintrag. Fakten und Deutungen bleiben getrennte Typen, wenn beide wiederverwendet werden sollen.

## 3. Datenqualitätsprobleme

Geprüft und ohne Befund: verwaiste `sourceIds`, Topic-IDs ohne Topic (es gibt keine IDs), Relationships auf gelöschte Einträge (es gibt keine), Index-Drift, doppelte normalisierte Titel, gleiche Inhaltsanfänge, ungültige Typen.

### Quellen ohne Originaldokument

Alle 10 Sources sind Discussions. Dieselben Werke sind auf mehrere Discussions verteilt.

| Discussion-ID                          | Titel                                                              | Einträge | Originalquelle, die fehlt           |
| -------------------------------------- | ------------------------------------------------------------------ | -------- | ----------------------------------- |
| `13e3bb3d-7d46-48fd-a393-ad95fc27fac5` | The 48 Laws of Power – Ehrlichkeit, Naivität und das Machtspiel    | 4        | Buch Greene                         |
| `3d136454-c2c0-42f9-9a10-b9fe3d10875b` | The 48 Laws of Power – Indirekter Weg zur Macht                    | 3        | Buch Greene                         |
| `4b3c1bad-1550-41f6-a34a-8fb99b8e194e` | The 48 Laws of Power – Sen no Rikyu und die Grenzen der Gunst      | 3        | Buch Greene                         |
| `6d28bb38-ee8d-4544-8316-c1611fba860b` | Robert Greene – Law 2: Basilius und Michael III.                   | 3        | Buch Greene                         |
| `f6c11751-02b8-40df-921b-eca74cb37fad` | The 48 Laws of Power – Galileo und die Medici                      | 2        | Buch Greene                         |
| `11804912-9638-469b-a108-5a024fdda6d3` | Robert Greene – Chao K'uang-yin und die Entmachtung der Generäle   | 1        | Buch Greene                         |
| `9f7a1bc8-2b9c-40b5-a264-fc0297fbe355` | Superforecasting: Thomas Friedmans Irak-Frage                      | 3        | Buch Tetlock                        |
| `9c017e22-3212-4acf-b9c4-5f907b5aed86` | Superforecasting: Keynesianismus, Austerität, Inflation            | 4        | Buch Tetlock                        |
| `64c4275f-399d-4fb5-aa6e-a0274ac181d9` | Meine Gemeinde – Produkt-, Positionierungs- und Marketinggrundlage | 10       | Produktspezifikation, Version offen |
| `6def4c60-b41c-429a-a3f4-9e448da3d237` | Strategy: Bitcoin-Kapitalmaschine und STRC-Rückkäufe               | 4        | X-Beitrag, URL fehlt                |

### Provenance uneinheitlich

| Muster                                                                                  | IDs                                                                                                                                                                                                    | Empfehlung, erst nach Freigabe                                                                                                                 |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `origin: "discussion"` und `sourceReference` = Discussion-ID. Kein Kapitel.             | `1b9f4928-125e-4470-be50-cfdb5714706b`, `2f65505e-e792-4dc4-93a8-840b85c76ddb`, `36a6b235-7ed2-4730-b5c8-83d202e02c1d`                                                                                 | Buch-Source verknüpfen. Kapitel „Law 2“ ergänzen, sobald die Stelle bestätigt ist. Den alten String behalten, bis die ID steht.                |
| `sourceReference` = Discussion-ID, `origin` nennt Greene oder Tetlock, Kapitel gesetzt. | `10a0879b-ca5b-48e2-9013-3d34dc0267db`, `99a94374-2da7-44d9-b23f-6f9ae9e24385`, `56c675fe-c3c7-407a-9882-9ae03758719f`, `b425c677-fa57-4e17-b20f-0b0307fca8de`, `cad74c9b-5866-425b-a77a-3ae1e36f2cc4` | Discussion-ID bleibt in `sourceIds`. Buch-ID dazu. `sourceReference` nicht mit der Buch-ID überschreiben, bevor das Feld eine feste Rolle hat. |
| `origin: "discussion"`, `sourceReference` ist Freitext zum Buch.                        | `bdd202c8-fa3b-4e3f-b6f8-beb7e32c84ec`, `c4f63904-354e-4c94-b129-f7c4b25314c3`, `d7bb8e13-3782-4c80-90d8-7bbbcf1d9a03`, `ec8e3930-619c-416b-80e2-ffc52f213a2d`                                         | Dieselben zwei Ebenen: Discussion bleibt, Buch wird eigene Source.                                                                             |
| Freitext-Buchtitel in `sourceReference`, keine ID.                                      | die übrigen Greene-Einträge außer den oben genannten                                                                                                                                                   | Nach dem Anlegen der Buch-Source die ID in `sourceIds` ergänzen. Freitext erst entfernen, wenn die Stelle in `chapter`/`location` steht.       |
| Abschnittsnummern einer Spezifikation, die kein Dokument ist.                           | `0d1f3faf-1f48-46ac-9ead-3287af444a66`, `4c762036-f97f-4c84-8ce2-969bbd0e3cd2`, `88c38442-5be7-42cf-959b-ae70519d271c`, `8ef3463a-2a1c-4269-85c1-9b0bd7307daa`, `d8504a95-2a60-41ff-a380-4e55b5b5971a` | Manuelle Review. Spezifikation nur anlegen, wenn Version und Ablageort festliegen.                                                             |
| Dateiname `Tech-Stack.txt`.                                                             | `e0e1f62d-eb89-4302-a79e-c1b18ad5cf43`                                                                                                                                                                 | Manuelle Review. Der Eintrag sagt selbst, dass der Stack der bereitgestellten Datei entspricht und nicht automatisch der Produktion.           |
| X-Beitrag vom 14. Dezember 2026, ohne URL.                                              | `5c912288-de47-4dcd-bd70-34892ff2ccd4`, `6eeef808-4f80-4a55-8bd0-853143b7a365`, `89381bbb-2fe1-4c22-9d18-86bd698b8ff3`, `b07aa58e-2170-4d3b-9c80-f54cf045fad2`                                         | Keine Source anlegen, solange die URL fehlt.                                                                                                   |
| Projektgespräche November–Dezember 2026.                                                | `59028ab9-1320-4cfc-a4c4-826de3b07fa2`, `602e1322-42ae-4a94-b14c-24ca8dc091f9`, `e71cbca9-33df-427a-912f-7a397cc27ff5`                                                                                 | Die Discussion ist der Arbeitskontext. Ein zusätzliches Projektdokument nur, wenn die Gespräche ein festes Dokument haben.                     |

Seite: bei keinem der 37 Einträge gesetzt.

### Topics und Relationships fehlen

Alle 37 `topicIds` sind leer. Alle Beziehungen, die sich aus den Texten ergeben, sind ungespeichert. Es gibt keine ungültigen Topic- oder Relationship-Referenzen, weil keine gespeichert sind.

### Klassifikation und vermischte Ebenen

Keine automatische Umtypisierung. Die folgenden Fälle sind Review, keine defekten Dokumente.

| ID                                     | Gespeicherter Typ | Beobachtung                                                                                                      | Empfehlung                                                                                                                                                                                                     |
| -------------------------------------- | ----------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0d1f3faf-1f48-46ac-9ead-3287af444a66` | finding           | Problemliste und Positionierungsvorschlag in einem Text.                                                         | Später trennen, wenn beide Teile einzeln zitiert werden sollen. Bis dahin belassen.                                                                                                                            |
| `4c762036-f97f-4c84-8ce2-969bbd0e3cd2` | finding           | MVP-Liste aus der Spezifikation, viele unabhängige Produktfakten.                                                | Als Befund über die Spezifikation belassen. Nicht in Einzelfeatures zerlegen, solange die Spezifikation die Quelle ist.                                                                                        |
| `88c38442-5be7-42cf-959b-ae70519d271c` | finding           | Zielgruppen plus Marketinghinweise.                                                                              | Belassen. Marketinghinweis ist an den Produktbefund gebunden.                                                                                                                                                  |
| `d8b080c0-1959-4958-b4db-9a5327c05869` | finding           | Vision, Ablauf und der Hinweis, das Versprechen nicht als Garantie zu formulieren.                               | Belassen. Der Garantie-Hinweis lebt zusätzlich als Principle `8ef3463a-2a1c-4269-85c1-9b0bd7307daa`.                                                                                                           |
| `36a6b235-7ed2-4730-b5c8-83d202e02c1d` | finding           | Greenes Erzählung ist als historischer Ablauf formuliert, inklusive der Ermordung 867.                           | Typ kann `finding` bleiben, sobald der Claim lautet „Greene berichtet …“. Ein `claimKind` macht das maschinenlesbar. Nicht in `interpretation` ändern. Die Deutung ist `2f65505e-e792-4dc4-93a8-840b85c76ddb`. |
| `c4f63904-354e-4c94-b129-f7c4b25314c3` | finding           | Der Text selbst verlangt, Person und Jahr am Buch zu prüfen.                                                     | Unverified Detail. Vor einer Quellen-ID den Buchtext gegenlesen.                                                                                                                                               |
| `5c912288-de47-4dcd-bd70-34892ff2ccd4` | finding           | Erklärung von STRC und eine Abwägungsregel im selben Text.                                                       | Belassen, bis der X-Beitrag als Source existiert.                                                                                                                                                              |
| `89381bbb-2fe1-4c22-9d18-86bd698b8ff3` | principle         | Die Regel ist an Strategy gebunden, das Kriterium (Anteil je Anteilsschein statt Gesamtbestand) ist übertragbar. | Typ belassen. Später `applies_to` auf die Strategy-Interpretation.                                                                                                                                             |
| `fac31c82-3c6d-440d-948d-f2519f3febeb` | principle         | Enthält die Chao-Erzählung und die Regel. Die Erzählung hat keinen eigenen Eintrag.                              | Optional später splitten. Nicht automatisch.                                                                                                                                                                   |
| `b425c677-fa57-4e17-b20f-0b0307fca8de` | principle         | Enthält Friedmans Frage als Beispiel und die Regel.                                                              | Belassen. Die Frage illustriert die Regel.                                                                                                                                                                     |
| `e0e1f62d-eb89-4302-a79e-c1b18ad5cf43` | finding           | Stack aus `Tech-Stack.txt`, inklusive Create React App, Jest und Anonymous Auth.                                 | Als Snapshot der Datei korrekt gekennzeichnet. Gegen die aktuelle Datei prüfen, bevor der Text nach außen verwendet wird.                                                                                      |

Nahe beieinander, aber keine Duplikate (keine Zusammenführung):

- `6eeef808-4f80-4a55-8bd0-853143b7a365` und `89381bbb-2fe1-4c22-9d18-86bd698b8ff3` teilen das Kriterium Bitcoin je Aktie.
- `10a0879b-ca5b-48e2-9013-3d34dc0267db` und `99a94374-2da7-44d9-b23f-6f9ae9e24385` teilen den Galileo-Sachverhalt. Der zweite Text ist die Deutung.
- `36a6b235-7ed2-4730-b5c8-83d202e02c1d`, `1b9f4928-125e-4470-be50-cfdb5714706b`, `2f65505e-e792-4dc4-93a8-840b85c76ddb` sind Erzählung, Regel und Deutung. Das ist die gewünschte Schichtung. Es fehlen die Kanten.
- `0d1f3faf-1f48-46ac-9ead-3287af444a66`, `d8b080c0-1959-4958-b4db-9a5327c05869`, `88c38442-5be7-42cf-959b-ae70519d271c` überlappen in der Positionierung und sagen Unterschiedliches.

Widersprüche im Bestand: `c4f63904-354e-4c94-b129-f7c4b25314c3` (gemessene Verbraucherpreisinflation blieb nach 2008/09 niedrig) und `d7bb8e13-3782-4c80-90d8-7bbbcf1d9a03` (CPI blendet Vermögenspreise aus) widersprechen sich nicht. Sie brauchen eine Kante, die den unterschiedlichen Gegenstand feststellt. Eine `contradicts`-Kante wäre falsch.

### Bestandskatalog

| ID                                     | Typ            | Titel                                                                                              |
| -------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------- |
| `05d81460-16ef-42b4-811f-6926f7196d2e` | interpretation | Ehrlichkeit ist nicht automatisch machtneutral                                                     |
| `0ec9a4a9-d5e7-47c2-b2c4-b1eb6148a982` | interpretation | Auch vermeintliche Nichtteilnahme kann soziale Machtwirkungen haben                                |
| `1d6c88aa-b68d-43c6-85de-7568f053969a` | principle      | Soziale Positionen anhand von Intention, Verhalten und Wirkung analysieren                         |
| `7531ffa6-ebef-43a7-87d2-ee7a3207b766` | interpretation | Naivität und Unterschätzung können strategische Wirkungen haben                                    |
| `0d1f3faf-1f48-46ac-9ead-3287af444a66` | finding        | Positionierung: strukturierter Dialog statt Beschwerdeportal                                       |
| `4c762036-f97f-4c84-8ce2-969bbd0e3cd2` | finding        | Produktfunktionen und MVP-Leistungsumfang                                                          |
| `59028ab9-1320-4cfc-a4c4-826de3b07fa2` | interpretation | Strategische Differenzierung: Bottom-up-Beteiligung mit institutioneller Anschlussfähigkeit        |
| `602e1322-42ae-4a94-b14c-24ca8dc091f9` | hypothesis     | Marketinghypothese: Gemeinden als Pilotpartner über konkreten Verwaltungsnutzen gewinnen           |
| `88c38442-5be7-42cf-959b-ae70519d271c` | finding        | Zielgruppen und Nutzenversprechen für Bürger:innen und Gemeinden                                   |
| `8ef3463a-2a1c-4269-85c1-9b0bd7307daa` | principle      | Marketingprinzip: Transparenz versprechen, Umsetzung nicht garantieren                             |
| `d8504a95-2a60-41ff-a380-4e55b5b5971a` | principle      | Marketing- und Content-Leitlinie: lokale Wirkung konkret erzählen                                  |
| `d8b080c0-1959-4958-b4db-9a5327c05869` | finding        | Meine Gemeinde: Produktvision und Kernversprechen                                                  |
| `e0e1f62d-eb89-4302-a79e-c1b18ad5cf43` | finding        | Technische Grundlage und Produktreife-Kommunikation                                                |
| `e71cbca9-33df-427a-912f-7a397cc27ff5` | question       | Offene strategische Frage: Wie werden digitale Anliegen Teil kommunaler Verfahren?                 |
| `10a0879b-ca5b-48e2-9013-3d34dc0267db` | finding        | Galileos Wechsel zu einem gezielten Mäzenatentum                                                   |
| `99a94374-2da7-44d9-b23f-6f9ae9e24385` | principle      | Strategische Konzentration auf einen einflussreichen Förderer                                      |
| `1b9f4928-125e-4470-be50-cfdb5714706b` | principle      | Persönliche Nähe ist keine Garantie für Loyalität                                                  |
| `2f65505e-e792-4dc4-93a8-840b85c76ddb` | interpretation | Die strategische Verwundbarkeit durch Machtkonzentration beim Vertrauten                           |
| `36a6b235-7ed2-4730-b5c8-83d202e02c1d` | finding        | Basilius und Michael III.: Wie ein Vertrauter zum Machtkonkurrenten wurde                          |
| `4bc11232-6eb9-4459-975d-c1811e17aefc` | interpretation | Einfluss durch gemeinsame Interessen und geringe Reibung                                           |
| `91a5531c-08c6-4ce4-83fd-0b3762502bfa` | principle      | Strategische Zurückhaltung bei der Offenlegung von Absichten                                       |
| `d44fe6fc-b6cd-4860-b719-61ebfcc85361` | principle      | Indirektheit als strategischer Weg zum Einfluss                                                    |
| `56c675fe-c3c7-407a-9882-9ae03758719f` | principle      | Konkurrierende Kausalmodelle explizit gegeneinander prüfen                                         |
| `b425c677-fa57-4e17-b20f-0b0307fca8de` | principle      | Gute Kausalfragen sind noch keine guten Prognosen                                                  |
| `cad74c9b-5866-425b-a77a-3ae1e36f2cc4` | principle      | Von einer guten Frage zu einer überprüfbaren probabilistischen Prognose                            |
| `5c912288-de47-4dcd-bd70-34892ff2ccd4` | finding        | STRC-Rückkäufe als Instrument der Kapitalstruktursteuerung                                         |
| `6eeef808-4f80-4a55-8bd0-853143b7a365` | interpretation | Strategy als Bitcoin-Kapitalmaschine                                                               |
| `89381bbb-2fe1-4c22-9d18-86bd698b8ff3` | principle      | Bei Strategy den Bitcoin-Wert je Aktie statt nur den Gesamtbestand beobachten                      |
| `b07aa58e-2170-4d3b-9c80-f54cf045fad2` | finding        | Sats je Aktie und BTC Credit Rate sind modellbasierte Kennzahlen                                   |
| `8096f026-b9d6-48c6-817f-6d0330d19325` | interpretation | Demonstrierter Status kann als Herausforderung der Hierarchie wirken                               |
| `d925bc9d-eda8-4ae9-909a-0025febeb49f` | principle      | Einfluss ausüben, ohne die Autorität des Förderers unnötig zu bedrohen                             |
| `f2d4465a-246f-423a-8760-dbb10d4cdc7b` | principle      | Nähe zur Macht ist nicht dasselbe wie eigene Macht                                                 |
| `bdd202c8-fa3b-4e3f-b6f8-beb7e32c84ec` | principle      | Prognosen wie überprüfbare Wetten behandeln und Überzeugungen anhand von Ergebnissen aktualisieren |
| `c4f63904-354e-4c94-b129-f7c4b25314c3` | finding        | Nach 2008/09 blieben viele Inflationswarnungen der Austerians aus                                  |
| `d7bb8e13-3782-4c80-90d8-7bbbcf1d9a03` | interpretation | Die Ausklammerung von Vermögenspreisen kann Verteilungswirkungen politisch unterbelichten          |
| `ec8e3930-619c-416b-80e2-ffc52f213a2d` | principle      | Inflationsprognosen müssen zum tatsächlich gemessenen Inflationsbegriff passen                     |
| `fac31c82-3c6d-440d-948d-f2519f3febeb` | principle      | Entschärfe Rivalität, indem du die Machtquelle veränderst – nicht zwingend den Rivalen beseitigst  |

## 4. Beispiele aus dem Bestand

### Forecasting ohne Topic

Die Frage „Welche Erkenntnisse habe ich über Prognosen und den Umgang mit Unsicherheit?“ trifft im Bestand diese Einträge:

- `b425c677-fa57-4e17-b20f-0b0307fca8de` — Gute Kausalfragen sind noch keine guten Prognosen.
- `cad74c9b-5866-425b-a77a-3ae1e36f2cc4` — Teilfragen, Basisraten, Wahrscheinlichkeiten, Updates.
- `bdd202c8-fa3b-4e3f-b6f8-beb7e32c84ec` — Prognosen wie überprüfbare Wetten.
- `56c675fe-c3c7-407a-9882-9ae03758719f` — konkurrierende Kausalmodelle.
- `ec8e3930-619c-416b-80e2-ffc52f213a2d` — Prognose und gemessener Inflationsbegriff.
- `c4f63904-354e-4c94-b129-f7c4b25314c3` — Outcome der Austeritätswarnungen.
- `d7bb8e13-3782-4c80-90d8-7bbbcf1d9a03` — Grenze des CPI.

Heute gibt es kein Topic `Forecasting`. Die Suche kann das Thema nicht als Gebiet erkennen. Sie verlangt jedes Token wörtlich. „Prognosen“ trifft „Prognose“ in `cad74c9b` nicht, weil es keine Stammform gibt. `get_context` liefert standardmäßig fünf neueste Volltreffer, ohne die Nachbarkanten, und die Source dazu ist die Discussion, nicht Tetlocks Buch. `url` ist leer, also fehlt auch der kompakte Quellenverweis.

### Macht und Verhalten ohne Topic

Dieselbe Lücke bei den Beispielen aus dem Auftrag:

- `1b9f4928-125e-4470-be50-cfdb5714706b` — Persönliche Nähe ist keine Garantie für Loyalität. Provenance ist nur die Discussion `6d28bb38-ee8d-4544-8316-c1611fba860b`.
- `10a0879b-ca5b-48e2-9013-3d34dc0267db` — Galileos Bindung an die Medici. Hier ist die Stelle am besten gefasst: Kapitel „Observance of the Law“, Ort „Entdeckung der Jupitermonde 1610“, und der Text sagt, dass der Auszug vor der Begründung abbricht.
- `99a94374-2da7-44d9-b23f-6f9ae9e24385` — die daraus gezogene Regel. `origin` sagt „Interpretation des Auszugs“, der Typ ist `principle`. Das ist konsistent mit der Regel oben: die Deutung ist zur übertragbaren Regel verdichtet. Die Kante `derived_from` fehlt.
- `f2d4465a-246f-423a-8760-dbb10d4cdc7b` — Nähe zur Macht ist nicht eigene Macht.

### Eine Discussion ist der Arbeitskontext

`f6c11751-02b8-40df-921b-eca74cb37fad` beschreibt den Galileo-Auszug und dass die Speicherung Beleg und Interpretation trennt. Das ist als Discussion richtig. Sie ist nicht das Buch. Dieselbe Unterscheidung fehlt als Datenkante: die Discussion zeigt auf kein Buch-Dokument, und die Knowledge-Einträge zeigen nur auf die Discussion.

## 5. Zielarchitektur

Firebase und Firestore bleiben die einzige Datenbank. Keine zusätzliche Suchmaschine. Collections, IDs und die sechs Tools bleiben.

Drei unabhängig adressierbare Dinge, alle in den bestehenden Collections:

| Ding           | Speicher                                                                     | Rolle                                                                                                                           |
| -------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Originalquelle | `sources/{id}` mit `book`, `article`, `study`, `podcast`, `project`, `other` | Das Werk oder Dokument. Einmal pro Werk.                                                                                        |
| Discussion     | `sources/{id}` mit `type: "discussion"`                                      | Der Arbeitskontext, in dem Erkenntnisse formuliert wurden. Zeigt auf Originalquellen. Ist selbst keine Originalquelle.          |
| Knowledge      | `knowledge/{id}`                                                             | Eine Erkenntnis. Zeigt auf die Discussion und, sobald sie existiert, auf die Originalquelle. Die Stelle bleibt in `provenance`. |

Eine Notiz (`note`) bleibt für eigene Arbeitsnotizen reserviert, die weder Discussion noch Werk sind. Im Bestand ungenutzt.

### Was auf die Originalquelle gehört und was nicht kopiert wird

Auf der Source: `type`, `title`, `authors`, `publisher`, `url`, `publishedAt`, `accessedAt`, `description`, `metadata`. Dedup über die normalisierte URL, sonst über `type + Titel`, wie heute.

Auf der Discussion, neu und optional: `originalSourceIds`. Damit ist der Kontext referenzierbar, ohne Titel und Autoren des Buchs ein zweites Mal zu speichern.

Auf der Knowledge: `sourceIds` enthält die Discussion und die Originalquelle. `provenance.page`, `chapter`, `location` bleiben die Stelle. Neu und optional: `provenance.claimKind` mit `direct`, `interpretation`, `derived`, `unverified`.

`origin` und `sourceReference` bleiben lesbar, damit alte Dokumente und alte Clients nicht brechen. Neue Schreibvorgänge füllen die IDs und die Stelle. Sie kopieren Autoren und Verlag nicht in die Provenance.

`claimKind` ist enger als der Knowledge-Typ. Ein `principle` kann `derived` sein. Ein `finding` kann `direct` oder `unverified` sein. Der Typ bleibt die Art der Erkenntnis, `claimKind` sagt, wie sie an der Quelle hängt.

### Topics

Topics bleiben flach. Eine Hierarchie ist bei vier Gebieten und 37 Einträgen eine zusätzliche Kante ohne Abfrage, die der Bestand braucht. `parentId` kann später optional dazukommen, wenn ein Gebiet stabil über etwa 30 Einträge wächst und echte Untergebiete hat.

Optionale Felder: `aliases` (Liste kurzer Suchnamen) und `status` (`active` oder `archived`). Ein fehlender Status gilt als aktiv.

Regeln:

- Ein Topic ist ein Gebiet, das über mehrere Quellen hinweg weiter wachsen soll.
- Ein Topic entsteht, wenn mindestens zwei Einträge dasselbe Gebiet tragen oder das Gebiet absehbar weiter befüllt wird.
- Der normalisierte Name und jeder Alias treffen ein vorhandenes Topic. Dann wird dieses wiederverwendet.
- Der Titel einer einzelnen Erkenntnis wird kein Topic.
- Ein Buch wird kein Topic. Das Buch ist eine Source.
- `save_discussion` legt weiterhin keine Topics an.
- Höchstens 10 Topics pro Eintrag, wie heute.

Vorgeschlagene erste Menge, noch nicht angelegt:

| Topic                    | Aliase                                    | Mitglieder                                                                                                                                                                                     |
| ------------------------ | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Forecasting              | Prognosen, Superforecasting, Unsicherheit | `56c675fe`, `b425c677`, `cad74c9b`, `bdd202c8`, `c4f63904`, `d7bb8e13`, `ec8e3930`                                                                                                             |
| Power and Human Behavior | Macht, 48 Laws                            | `05d81460`, `0ec9a4a9`, `1d6c88aa`, `7531ffa6`, `10a0879b`, `99a94374`, `1b9f4928`, `2f65505e`, `36a6b235`, `4bc11232`, `91a5531c`, `d44fe6fc`, `8096f026`, `d925bc9d`, `f2d4465a`, `fac31c82` |
| Meine Gemeinde           | Gemeinde, Bürgerbeteiligung               | `0d1f3faf`, `4c762036`, `59028ab9`, `602e1322`, `88c38442`, `8ef3463a`, `d8504a95`, `d8b080c0`, `e0e1f62d`, `e71cbca9`                                                                         |
| Bitcoin Treasury         | Strategy, MSTR, STRC                      | `5c912288`, `6eeef808`, `89381bbb`, `b07aa58e`                                                                                                                                                 |

`1d6c88aa` ist eine allgemeine Analyseregel aus der Machtdiskussion. Sie bleibt in Power and Human Behavior, bis ein zweites Gebiet dieselbe Regel benutzt. Kein Eintrag braucht in diesem ersten Schnitt zwei Topics. Das Modell erlaubt es.

### Relationships

Eine Kante wird gespeichert, wenn ein Eintrag einen anderen inhaltlich benutzt. Dieselbe Discussion, dasselbe Buch oder ähnliche Wörter sind keine Kante.

| Typ            | Wann                                                                                                                     |
| -------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `derived_from` | Dieser Eintrag wurde aus jenem Eintrag abgeleitet. Richtung: vom Neuen zum Älteren.                                      |
| `extends`      | Dieselbe Linie, zusätzliche Bedingung oder zusätzlicher Schritt.                                                         |
| `supports`     | Ein belegter Befund stützt eine Hypothese oder eine umstrittene Annahme. Eine Illustration ist kein `supports`.          |
| `contradicts`  | Die Aussagen können nicht gleichzeitig in demselben Geltungsbereich stimmen. Der Geltungsbereich steht in `description`. |
| `applies_to`   | Eine Regel wird auf einen konkreten Fall oder ein Projekt angewendet. Richtung: von der Regel zum Fall.                  |
| `related_to`   | Ein inhaltlicher Zusammenhang, der keine der fünf anderen Rollen ist. Sparsam verwenden.                                 |

Die Gegenrichtung wird nicht automatisch geschrieben. `related_to` bleibt eine Kante. Wer beide Richtungen sucht, findet sie über die bestehende zweiseitige Abfrage. Dieselbe Richtung und derselbe Typ bleiben ein Dokument.

Neue Kanten sollen eine `description` mit dem Grund tragen. Das Feld bleibt optional, damit heutige Clients nicht brechen.

Vorgeschlagene Kanten. Noch nicht geschrieben. Schwache thematische Nähe ist weggelassen, insbesondere „beide stammen aus Greene“ und „beide gehören zu Meine Gemeinde“.

| Von        | Nach       | Typ            | Grund                                                                                                                           |
| ---------- | ---------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `2f65505e` | `36a6b235` | `derived_from` | Die Deutung liest die Basilius-Erzählung.                                                                                       |
| `1b9f4928` | `36a6b235` | `derived_from` | Die Loyalitätsregel ist aus dieser Erzählung gezogen.                                                                           |
| `99a94374` | `10a0879b` | `derived_from` | Die Konzentrationsregel ist die Deutung des Galileo-Befunds.                                                                    |
| `d925bc9d` | `f2d4465a` | `derived_from` | Die berufliche Anwendung folgt aus „Nähe ist nicht eigene Macht“.                                                               |
| `f2d4465a` | `8096f026` | `derived_from` | Die Regel verdichtet die Rikyu-Deutung. Die Erzählung hat keinen eigenen Befund.                                                |
| `cad74c9b` | `b425c677` | `derived_from` | Die Operationalisierung folgt aus „gute Frage ist noch keine Prognose“.                                                         |
| `4bc11232` | `d44fe6fc` | `derived_from` | Die berufliche Anwendung folgt aus der Indirektheitsregel.                                                                      |
| `89381bbb` | `6eeef808` | `derived_from` | Das Prüfkriterium folgt aus der Kapitalmaschinen-Deutung.                                                                       |
| `8ef3463a` | `d8b080c0` | `derived_from` | Die Kommunikationsregel folgt aus dem Kernversprechen.                                                                          |
| `bdd202c8` | `cad74c9b` | `extends`      | Wetten und Updates ergänzen die Operationalisierung.                                                                            |
| `ec8e3930` | `bdd202c8` | `extends`      | Dieselbe Messgröße ist eine Bedingung der überprüfbaren Wette.                                                                  |
| `d7bb8e13` | `ec8e3930` | `extends`      | Vermögenspreise begrenzen den CPI als alleinigen Indikator.                                                                     |
| `56c675fe` | `b425c677` | `extends`      | Kausalmodelle gegeneinander prüfen ist der Schritt vor der Prognose.                                                            |
| `91a5531c` | `d44fe6fc` | `extends`      | Diskretion ergänzt den indirekten Weg und grenzt Täuschung aus.                                                                 |
| `0ec9a4a9` | `05d81460` | `extends`      | Von Ehrlichkeit auf jede vermeintlich neutrale Position.                                                                        |
| `5c912288` | `6eeef808` | `related_to`   | STRC-Rückkauf ist ein Instrument desselben Kapitalmodells, keine Ableitung des Modells.                                         |
| `7531ffa6` | `0ec9a4a9` | `related_to`   | Naivität ist einer der Fälle von Nicht-Neutralität.                                                                             |
| `59028ab9` | `e71cbca9` | `related_to`   | Die Differenzierung wirft die offene Verfahrensfrage auf. Die Frage ist nicht aus der Interpretation bewiesen.                  |
| `c4f63904` | `bdd202c8` | `related_to`   | Der Inflationsverlauf ist ein Beispiel für eine geprüfte Vorhersage, kein Beleg, dass die Methode trägt. Darum kein `supports`. |

`602e1322` bleibt ohne `supports`. Die Hypothese sagt selbst, dass Wirkungsdaten fehlen.

Nicht anlegen: Kanten zwischen Galileo-Konzentration und „den Förderer nicht überstrahlen“. Das sind verschiedene Mechanismen im selben Buch.

Bei einem späteren Löschen, das es heute nicht gibt: Relationships, die auf die gelöschte ID zeigen, in demselben Vorgang entfernen oder als `dangling` markieren. Bis es eine Lösch-API gibt, entsteht dieser Fall nur durch einen manuellen Eingriff in der Konsole.

Abfragen bei Wachstum: die bestehende zweiseitige `in`-Query bleibt für einen Eintrag richtig. Die stille 20er-Grenze wird zu einer sortierten Seite mit Cursor, sobald ein Eintrag mehr als 20 Kanten hat. Dafür braucht es keinen neuen Datenspeicher. Für die heutigen 0 Kanten ist das kein erster Schritt.

### Retrieval

Ziel einer Kontextantwort: das kleinste ausreichende Bündel, nicht die meisten Treffer.

Für die Forecasting-Frage, nach den Topics:

1. Topic über Name oder Alias `Forecasting` auflösen.
2. Die Mitglieder laden, paginiert, ohne das ganze Dokument, wenn die Summary reicht.
3. Kanten zwischen diesen Mitgliedern und eine Ebene darüber hinaus in ein separates Feld legen.
4. Sources der Mitglieder laden. Ist eine Source eine Discussion mit `originalSourceIds`, die Originalquelle kompakt mitgeben (`id`, `type`, `title`, `authors`, `url`).
5. Provenance mit Stelle und `claimKind` beilegen.
6. Inhalt nur über `get_knowledge` für die wenigen IDs, die der Client wirklich braucht.

Die lexikalische Suche bleibt für Fragen, die kein Topic treffen. Ranking bleibt vorerst Neuheit innerhalb der UND-Treffer. Stemming ist ein eigener späterer Schritt mit komplettem Reindex, weil es die Treffermenge ändert.

`get_context` behält die bisherige Trefferliste in `items`. Nachbarn kommen in ein neues optionales Feld, damit heutige Clients dieselbe Liste sehen.

Eine Suche mit `topicIds` und ohne `query` listet dieses Topic nach `updatedAt`. Alte Clients schicken weiterhin eine `query`.

## 6. Vorgeschlagene Schemaänderungen

Alle Felder sind optional. Alte Dokumente bleiben gültig.

| Ort                      | Feld                                                                    | Bedeutung                                                                                                                  |
| ------------------------ | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `sources`                | `originalSourceIds?: string[]`                                          | Nur für `discussion` und `note`. IDs anderer Sources desselben Nutzers. Leer oder fehlend heißt: kein Verweis gespeichert. |
| `knowledge.provenance`   | `claimKind?: "direct" \| "interpretation" \| "derived" \| "unverified"` | Wie die Aussage an der Quelle hängt.                                                                                       |
| `topics`                 | `aliases?: string[]`                                                    | Weitere Namen für Wiederverwendung und Auflösung.                                                                          |
| `topics`                 | `status?: "active" \| "archived"`                                       | Fehlend heißt aktiv.                                                                                                       |
| `migration_runs/{runId}` | siehe Abschnitt 7                                                       | Nur die Function schreibt. Client-Writes bleiben verboten.                                                                 |

Unverändert: Knowledge-Typen, Source-Typen, Relationship-Typen, IDs, `dedupeKey`, `contentHash`, Index-Form, Cursor-Version 1.

Nicht in diesem Schritt: `parentId`, Löschstatus, Stemming-Tokens, Pflicht-`description` an Relationships, Umbau von `sourceReference` zu einem typisierten Feld. `sourceReference` bleibt ein String.

Eine Typ-Änderung über `update_knowledge` ist ein neues optionales Eingabefeld, kein neues gespeichertes Feld. Sie muss den Dedup-Schlüssel neu prüfen, weil der Schlüssel Typ plus Titel ist. Dieselbe Prüfung gilt für neu gesetzte `sourceIds`: jede ID muss existieren, höchstens 10, keine Doppelten.

## 7. Migrationsplan

Keine Migration läuft mit diesem Bericht.

Grundsätze: bestehende IDs bleiben, bestehende `sourceIds` bleiben, bestehende Provenance-Strings bleiben, jeder Lauf kann wiederholt werden, ein Dry-Run schreibt nichts, Fehler werden pro Dokument protokolliert, unklare Fälle werden übersprungen und aufgelistet.

### Lauf-Protokoll

`users/{uid}/migration_runs/{runId}`:

- `name`, `dryRun`, `status` (`running`, `completed`, `completed_with_skips`)
- `startedAt`, `finishedAt`
- Zähler: `created`, `updated`, `skipped`, `failed`
- `errors[]` mit Dokumentpfad und Grund
- `skipped[]` mit Dokumentpfad und Grund der Review

Dieselbe `name` plus ein Eingabe-Hash erkennt einen abgeschlossenen Lauf und macht ihn zum No-Op, wenn die Zieldokumente schon die erwarteten IDs haben. Ein Dry-Run legt keinen Lauf an, er gibt denselben Bericht zurück.

### Was ein erster Lauf eindeutig tun kann

Nur dies, und nur wenn der Dry-Run dieselben IDs zeigt:

1. Eine Book-Source „The 48 Laws of Power“, Autor Robert Greene, anlegen oder über den Dedup-Schlüssel wiederverwenden. Verlag und Jahr leer lassen.
2. Die sechs Greene-Discussions über `originalSourceIds` auf dieses Buch zeigen lassen. Idempotent: die ID wird ergänzt, wenn sie fehlt.
3. Eine Book-Source „Superforecasting“, Autor Philip E. Tetlock, anlegen. Dan Gardner nicht automatisch als Autor setzen. Das ist eine Review-Notiz am Lauf, weil nur `c4f63904` ihn nennt.
4. Die zwei Tetlock-Discussions verknüpfen.
5. Bei Knowledge, deren einzige Source eine dieser Discussions ist, die Buch-ID an `sourceIds` anhängen, ohne die Discussion-ID zu entfernen. Obergrenze 10 ist hier kein Problem.

### Was der Lauf nicht tut

- Keine Typ-Änderung.
- Keine Textänderung.
- Kein Löschen und kein Zusammenführen.
- Keine Topics und keine Relationships. Die sind eine kuratierte Freigabe, kein String-Abgleich.
- Keine Source für den X-Beitrag ohne URL.
- Keine Source für `Tech-Stack.txt` und für die Produktspezifikation, solange Version und Ablageort offen sind.
- Kein Überschreiben von `origin` oder `sourceReference`.
- Kein Index-Rebuild. Die angehängte Source-ID ändert `sourceIds` auf Knowledge und muss den Index in derselben Transaktion mitziehen, sonst driftet er. Das ist die eine Index-Schreibung dieses Laufs, pro betroffenem Dokument, wiederholt harmlos.

### Review-Warteschlange des ersten Laufs

- Produktspezifikation Meine Gemeinde: Discussion `64c4275f-399d-4fb5-aa6e-a0274ac181d9`, Abschnittsangaben in den Provenances der Gemeinde-Einträge.
- `Tech-Stack.txt`: `e0e1f62d-eb89-4302-a79e-c1b18ad5cf43`.
- X-Beitrag Saylor, 14. Dezember 2026: Discussion `6def4c60-b41c-429a-a3f4-9e448da3d237` und die vier Bitcoin-Einträge.
- Dan Gardner als möglicher zweiter Autor.
- Person und Jahr in `c4f63904-354e-4c94-b129-f7c4b25314c3`.
- Kapitel für die drei Basilius-Einträge, die heute nur die Discussion-ID tragen.
- Ob `fac31c82` später in Befund plus Regel getrennt wird.

## 8. MCP-Auswirkungen

Die sechs bestehenden Tools behalten ihre Eingaben. Neue Felder in Antworten sind optional und dürfen von alten Clients ignoriert werden.

| Tool                  | Änderung                                                                                                                                                                                           |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `search_knowledge`    | Eingabe unverändert gültig. `query` darf zusätzlich wegfallen, wenn `topicIds` gesetzt ist. Dann ist das Ergebnis die Topic-Seite.                                                                 |
| `get_knowledge`       | Antwort kann `claimKind`, Topic-Aliase und `originalSourceIds` zeigen. Relationships bleiben auf 20 begrenzt, bis die sortierte Seite gebaut ist.                                                  |
| `get_context`         | `items` bleibt die bisherige lexikalische Liste. Ein zusätzliches Feld `related` trägt eine Ebene Nachbarn. Kompakte Originalquellen erscheinen bei den Sources, wenn die Discussion sie verlinkt. |
| `save_discussion`     | Weiterhin eine Discussion. Optional `originalSourceIds` und optionales `claimKind` an den Entwürfen. Unbekannte Source-IDs werden abgelehnt, unbekannte Topics weiterhin auch.                     |
| `update_knowledge`    | Zusätzlich optional: `type`, `provenance`, `sourceIds`. Mindestens ein Feld bleibt Pflicht. Typ- und Titelwechsel prüfen den Dedup-Schlüssel.                                                      |
| `create_relationship` | Unverändert. Die Beschreibung bleibt optional. Die Tool-Beschreibung verlangt einen Grund und verbietet Kanten aufgrund ähnlicher Wörter.                                                          |

Neue Tools, wenige:

| Tool              | Rolle                                                                                                                       |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `upsert_source`   | Legt eine Originalquelle an oder verwendet die deduplizierte Source. Das ist der fehlende Zugang zu `SourceService.create`. |
| `upsert_topic`    | Legt ein Topic an oder verwendet den normalisierten Namen oder Alias. Das ist der fehlende Zugang zu `TopicService.create`. |
| `apply_migration` | `dryRun` standardmäßig wahr. Schreibt nur den in Abschnitt 7 beschriebenen Lauf.                                            |

Die Server-Anweisung wird ergänzt: vor dem Speichern suchen, eine Erkenntnis pro Eintrag, Originalquelle und Discussion getrennt halten, eine Kante nur mit Begründung und nur bei einem der sechs inhaltlichen Fälle. Die Anweisung ist kein API-Bruch.

`ping` bleibt das Callable-Beispiel und hat mit Knowledge nichts zu tun.

## 9. Teststrategie

Bestehende Tests bleiben. Sie decken Dedup von Source, Topic und Knowledge, Conflict ohne Überschreiben, unbekannte Topics, UND-Suche, Umlaute, Cursor, Kandidatenbudget, Typ- und Topic-Filter, Relationship-Dedup, Kontext mit Kanten innerhalb der Treffer, Nutzertrennung und Security Rules ab.

Neue Tests, jeweils zusammen mit der Änderung, in `functions/test/services.test.ts`, `functions/test/schemas.test.ts` und `functions/test/integration/firestore.test.ts`:

| Fall                  | Erwartung                                                                                                                                                                                                                                                                                                                                                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Provenance-Integrität | Knowledge ohne Source wird beim Schreiben abgelehnt. Eine Discussion mit `originalSourceIds` akzeptiert nur vorhandene Sources und lehnt eine Self-ID ab. Alte Dokumente ohne die neuen Felder werden gelesen.                                                                                                                                                |
| Klassifikation        | Die sechs Typen bleiben das Enum. `claimKind` akzeptiert nur die vier Werte und darf fehlen.                                                                                                                                                                                                                                                                  |
| Topics                | Ein zweiter `upsert_topic` mit demselben Namen oder Alias verwendet das erste Topic. `save_discussion` legt keines an. Ein Eintrag trägt zwei Topic-IDs, beide erscheinen im Index.                                                                                                                                                                           |
| Relationships         | Dieselbe Kante wird wiederverwendet. Die Gegenrichtung ist ein zweites Dokument und wird von der zweiseitigen Abfrage gefunden. Eine Kante auf eine fehlende ID wird abgelehnt.                                                                                                                                                                               |
| Duplikate             | Gleicher Typ und Titel mit gleichem Inhalt: `reused`. Gleicher Titel, anderer Inhalt: `conflict`. Gleicher Inhalt unter anderem Titel bleibt ein zweiter Eintrag. Der Test hält dieses Verhalten fest, damit niemand still zusammenführt.                                                                                                                     |
| Cursor                | Ein Topic-only-Aufruf hat einen eigenen Fingerabdruck. Ein Cursor der Wortsuche passt nicht auf die Topic-Suche.                                                                                                                                                                                                                                              |
| Kontext               | `items` bleibt die lexikalische Seite. `related` enthält den Nachbarn außerhalb der Seite und die Kante. Die Originalquelle einer Discussion erscheint kompakt, der volle Inhalt nicht.                                                                                                                                                                       |
| Migration             | Dry-Run schreibt nicht. Ein zweiter Schreib-Lauf legt das Buch nicht ein zweites Mal an und hängt die Buch-ID nicht ein zweites Mal an. Ein unklarer Fall steht in `skipped` und bleibt unverändert. Ein Fehler an einem Dokument bricht den übrigen Lauf nach Protokoll ab oder überspringt ihn, je nach festgelegter Grenze, und der Lauf ist wiederholbar. |
| MCP-Kompatibilität    | Ein `save_discussion`-Body ohne die neuen Felder bleibt gültig. `search_knowledge` mit `query` bleibt gültig. `update_knowledge` mit nur einem alten Feld bleibt gültig.                                                                                                                                                                                      |

`pnpm test:functions` und `pnpm test:functions:integration` sind die passenden Läufe. Die Integration nutzt `demo-react-firebase-template` und berührt `philipps-mind` nicht.

## 10. Roadmap

Jede Zeile ist ein eigener, freizugebender Schritt. Nutzen, Komplexität, Migrationsrisiko und Auswirkung auf bestehende Clients sind als niedrig, mittel oder hoch bewertet.

| Schritt                                                     | Nutzen                     | Komplexität | Risiko  | Auswirkung auf Bestehendes                       | Inhalt                                                                                              |
| ----------------------------------------------------------- | -------------------------- | ----------- | ------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| 1. Optionale Felder und Lesepfad                            | hoch                       | niedrig     | niedrig | keine, alte Dokumente bleiben gültig             | `originalSourceIds`, `claimKind`, `aliases`, `status` in Valibot und Zod. Tests für alte Dokumente. |
| 2. `upsert_source` und `upsert_topic`                       | hoch                       | mittel      | niedrig | additiv                                          | Die vorhandenen Services über MCP erreichbar machen. Dedup und Alias-Wiederverwendung.              |
| 3. `update_knowledge` um Typ, Provenance, Sources erweitern | hoch                       | mittel      | mittel  | additiv, Conflict bei belegtem Dedup-Schlüssel   | Nötig, damit eine spätere Korrektur kein zweites Dokument erzeugt.                                  |
| 4. `get_context.related` und Topic-Auflösung                | hoch                       | mittel      | mittel  | `items` bleibt. Neue Felder kommen dazu.         | Name oder Alias auf ein Topic. Eine Nachbarebene. Kompakte Originalquelle. Topic-Liste ohne Query.  |
| 5. Migrationslauf Bücher                                    | hoch                       | mittel      | mittel  | hängt IDs an, löscht nichts                      | Dry-Run, dann die zwei Bücher und die acht Discussions. Review-Liste aus Abschnitt 7 bleibt liegen. |
| 6. Vier Topics und die Kanten aus Abschnitt 5               | hoch                       | niedrig     | niedrig | neue Dokumente, keine Änderung alter Texte       | Erst nach expliziter Freigabe der Tabellen. Keine weiteren Kanten.                                  |
| 7. Relationship-Seiten statt stiller 20er-Grenze            | mittel                     | mittel      | niedrig | mehr Kanten sichtbar, sobald es mehr als 20 gibt | Erst relevant, wenn die Kanten aus Schritt 6 wachsen.                                               |
| 8. Stemming und Reindex                                     | mittel                     | mittel      | mittel  | Treffermenge ändert sich                         | Eigener Lauf, eigener Fingerabdruck. Nicht mit Schritt 5 mischen.                                   |
| 9. Hierarchie, Löschen, semantische Suche                   | niedrig für diesen Bestand | hoch        | hoch    | groß                                             | Zurückgestellt. Firestore bleibt die einzige Datenbank.                                             |

Schritte 1 bis 4 sind ohne Datenumbau nützlich. Schritt 5 ist die einzige automatische Datenänderung, und sie ist eng begrenzt. Schritte 6 und später sind Kuratierung.

## Freigabe

Bis zu einer Antwort bleibt der Code und bleiben die Daten wie sie sind.

Zur Freigabe reichen Entscheidungen zu diesen Punkten:

1. Die vier Topics mit den genannten Mitgliedern und Aliasen.
2. Die zwei Buch-Sources (Greene, Tetlock) und das Anhängen ihrer IDs an die acht Discussions und die zugehörigen Knowledge-Einträge. Gardner, Verlag und Jahr bleiben leer.
3. Produktspezifikation, `Tech-Stack.txt` und der X-Beitrag bleiben Review und werden nicht angelegt.
4. Die Kanten in der Tabelle von Abschnitt 5, keine weiteren.
5. Keine Änderung von Knowledge-Typ oder Knowledge-Text in der ersten Migration.
6. Schema nur um die optionalen Felder aus Abschnitt 6.
