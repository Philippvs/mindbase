import type { ClaimKind, RelationshipType } from '../types'

export const BACKFILL_NAME = 'knowledge-backfill-v1'

export interface TopicSpec {
  name: string
  description: string
  aliases: string[]
  memberIds: string[]
}

export interface BookSpec {
  type: 'book'
  title: string
  authors: string[]
  discussionIds: string[]
  memberIds: string[]
}

export interface ClaimSpec {
  knowledgeId: string
  claimKind: ClaimKind
  reason: string
}

export interface RelationshipSpec {
  fromId: string
  toId: string
  type: RelationshipType
  description: string
  /** False keeps the edge in the report and does not write it. */
  apply: boolean
  skipReason?: string
}

export interface UnresolvedItem {
  kind: 'source' | 'topic' | 'claimKind' | 'relationship' | 'provenance'
  path: string
  reason: string
}

export interface BackfillSpec {
  topics: TopicSpec[]
  books: BookSpec[]
  claimKinds: ClaimSpec[]
  relationships: RelationshipSpec[]
  held: UnresolvedItem[]
}

const forecasting = [
  '56c675fe-c3c7-407a-9882-9ae03758719f',
  'b425c677-fa57-4e17-b20f-0b0307fca8de',
  'cad74c9b-5866-425b-a77a-3ae1e36f2cc4',
  'bdd202c8-fa3b-4e3f-b6f8-beb7e32c84ec',
  'c4f63904-354e-4c94-b129-f7c4b25314c3',
  'd7bb8e13-3782-4c80-90d8-7bbbcf1d9a03',
  'ec8e3930-619c-416b-80e2-ffc52f213a2d',
]

const power = [
  '05d81460-16ef-42b4-811f-6926f7196d2e',
  '0ec9a4a9-d5e7-47c2-b2c4-b1eb6148a982',
  '1d6c88aa-b68d-43c6-85de-7568f053969a',
  '7531ffa6-ebef-43a7-87d2-ee7a3207b766',
  '10a0879b-ca5b-48e2-9013-3d34dc0267db',
  '99a94374-2da7-44d9-b23f-6f9ae9e24385',
  '1b9f4928-125e-4470-be50-cfdb5714706b',
  '2f65505e-e792-4dc4-93a8-840b85c76ddb',
  '36a6b235-7ed2-4730-b5c8-83d202e02c1d',
  '4bc11232-6eb9-4459-975d-c1811e17aefc',
  '91a5531c-08c6-4ce4-83fd-0b3762502bfa',
  'd44fe6fc-b6cd-4860-b719-61ebfcc85361',
  '8096f026-b9d6-48c6-817f-6d0330d19325',
  'd925bc9d-eda8-4ae9-909a-0025febeb49f',
  'f2d4465a-246f-423a-8760-dbb10d4cdc7b',
  'fac31c82-3c6d-440d-948d-f2519f3febeb',
]

const gemeinde = [
  '0d1f3faf-1f48-46ac-9ead-3287af444a66',
  '4c762036-f97f-4c84-8ce2-969bbd0e3cd2',
  '59028ab9-1320-4cfc-a4c4-826de3b07fa2',
  '602e1322-42ae-4a94-b14c-24ca8dc091f9',
  '88c38442-5be7-42cf-959b-ae70519d271c',
  '8ef3463a-2a1c-4269-85c1-9b0bd7307daa',
  'd8504a95-2a60-41ff-a380-4e55b5b5971a',
  'd8b080c0-1959-4958-b4db-9a5327c05869',
  'e0e1f62d-eb89-4302-a79e-c1b18ad5cf43',
  'e71cbca9-33df-427a-912f-7a397cc27ff5',
]

const bitcoin = [
  '5c912288-de47-4dcd-bd70-34892ff2ccd4',
  '6eeef808-4f80-4a55-8bd0-853143b7a365',
  '89381bbb-2fe1-4c22-9d18-86bd698b8ff3',
  'b07aa58e-2170-4d3b-9c80-f54cf045fad2',
]

const greeneDiscussions = [
  '13e3bb3d-7d46-48fd-a393-ad95fc27fac5',
  '3d136454-c2c0-42f9-9a10-b9fe3d10875b',
  '4b3c1bad-1550-41f6-a34a-8fb99b8e194e',
  '6d28bb38-ee8d-4544-8316-c1611fba860b',
  'f6c11751-02b8-40df-921b-eca74cb37fad',
  '11804912-9638-469b-a108-5a024fdda6d3',
]

const tetlockDiscussions = [
  '9f7a1bc8-2b9c-40b5-a264-fc0297fbe355',
  '9c017e22-3212-4acf-b9c4-5f907b5aed86',
]

function edge(
  fromId: string,
  toId: string,
  type: RelationshipType,
  description: string,
): RelationshipSpec {
  return { fromId, toId, type, description, apply: true }
}

/**
 * Curated backfill for the December 2026 knowledge base.
 * Ids come from the architecture audit. Uncertain sources are listed in `held`
 * and are not created.
 */
export const PRODUCTION_SPEC: BackfillSpec = {
  topics: [
    {
      name: 'Forecasting',
      description:
        'Prognosen, probabilistisches Denken, Unsicherheit, Kausalmodelle und die systematische Überprüfung von Vorhersagen.',
      aliases: ['Prognosen', 'Superforecasting', 'Unsicherheit', 'Forecasting'],
      memberIds: forecasting,
    },
    {
      name: 'Power and Human Behavior',
      description:
        'Macht, soziale Dynamiken, strategisches Verhalten, Einfluss, Hierarchien und menschliche Entscheidungsmechanismen.',
      aliases: ['Macht', '48 Laws', 'Robert Greene', 'Machtstrategien'],
      memberIds: power,
    },
    {
      name: 'Meine Gemeinde',
      description:
        'Produktstrategie, Bürgerbeteiligung, kommunale Prozesse, politische Kommunikation und digitale Partizipation.',
      aliases: ['Gemeinde', 'Bürgerbeteiligung', 'Meine Gemeinde'],
      memberIds: gemeinde,
    },
    {
      name: 'Bitcoin Treasury',
      description:
        'Bitcoin als Treasury-Strategie, Strategy, Kapitalstruktur, Kapitalbeschaffung und Kennzahlen wie Sats per Share.',
      aliases: ['Bitcoin', 'Strategy', 'MSTR', 'STRC', 'Bitcoin Treasury'],
      memberIds: bitcoin,
    },
  ],
  books: [
    {
      type: 'book',
      title: 'The 48 Laws of Power',
      authors: ['Robert Greene'],
      discussionIds: greeneDiscussions,
      memberIds: power,
    },
    {
      type: 'book',
      title: 'Superforecasting',
      authors: ['Philip Tetlock', 'Dan Gardner'],
      discussionIds: tetlockDiscussions,
      memberIds: forecasting,
    },
  ],
  claimKinds: [
    {
      knowledgeId: '1b9f4928-125e-4470-be50-cfdb5714706b',
      claimKind: 'derived',
      reason: 'Die Loyalitätsregel ist aus der Basilius-Erzählung gezogen.',
    },
    {
      knowledgeId: '99a94374-2da7-44d9-b23f-6f9ae9e24385',
      claimKind: 'derived',
      reason: 'Die Konzentrationsregel ist aus dem Galileo-Befund abgeleitet.',
    },
    {
      knowledgeId: 'd925bc9d-eda8-4ae9-909a-0025febeb49f',
      claimKind: 'derived',
      reason: 'Die berufliche Anwendung folgt aus „Nähe ist nicht eigene Macht“.',
    },
    {
      knowledgeId: 'f2d4465a-246f-423a-8760-dbb10d4cdc7b',
      claimKind: 'derived',
      reason: 'Die Regel verdichtet die Rikyu-Deutung.',
    },
    {
      knowledgeId: 'cad74c9b-5866-425b-a77a-3ae1e36f2cc4',
      claimKind: 'derived',
      reason: 'Die Operationalisierung folgt aus „eine gute Frage ist noch keine Prognose“.',
    },
    {
      knowledgeId: '89381bbb-2fe1-4c22-9d18-86bd698b8ff3',
      claimKind: 'derived',
      reason: 'Das Prüfkriterium folgt aus der Kapitalmaschinen-Deutung.',
    },
    {
      knowledgeId: '8ef3463a-2a1c-4269-85c1-9b0bd7307daa',
      claimKind: 'derived',
      reason: 'Die Kommunikationsregel folgt aus dem Kernversprechen.',
    },
    {
      knowledgeId: '2f65505e-e792-4dc4-93a8-840b85c76ddb',
      claimKind: 'interpretation',
      reason: 'Der Eintrag ist die Deutung der Basilius-Erzählung, nicht die Erzählung selbst.',
    },
    {
      knowledgeId: 'c4f63904-354e-4c94-b129-f7c4b25314c3',
      claimKind: 'unverified',
      reason: 'Der Eintrag sagt selbst, dass Person und Jahr am Buch geprüft werden müssen.',
    },
  ],
  relationships: [
    edge(
      '2f65505e-e792-4dc4-93a8-840b85c76ddb',
      '36a6b235-7ed2-4730-b5c8-83d202e02c1d',
      'derived_from',
      'Die Deutung liest die Basilius-Erzählung.',
    ),
    edge(
      '1b9f4928-125e-4470-be50-cfdb5714706b',
      '36a6b235-7ed2-4730-b5c8-83d202e02c1d',
      'derived_from',
      'Die Loyalitätsregel ist aus dieser Erzählung gezogen.',
    ),
    edge(
      '99a94374-2da7-44d9-b23f-6f9ae9e24385',
      '10a0879b-ca5b-48e2-9013-3d34dc0267db',
      'derived_from',
      'Die Konzentrationsregel ist aus dem Galileo-Befund abgeleitet.',
    ),
    edge(
      'd925bc9d-eda8-4ae9-909a-0025febeb49f',
      'f2d4465a-246f-423a-8760-dbb10d4cdc7b',
      'derived_from',
      'Die berufliche Anwendung folgt aus „Nähe ist nicht eigene Macht“.',
    ),
    edge(
      'f2d4465a-246f-423a-8760-dbb10d4cdc7b',
      '8096f026-b9d6-48c6-817f-6d0330d19325',
      'derived_from',
      'Die Regel verdichtet die Rikyu-Deutung.',
    ),
    edge(
      'cad74c9b-5866-425b-a77a-3ae1e36f2cc4',
      'b425c677-fa57-4e17-b20f-0b0307fca8de',
      'derived_from',
      'Die Operationalisierung folgt aus „eine gute Frage ist noch keine Prognose“.',
    ),
    {
      fromId: '4bc11232-6eb9-4459-975d-c1811e17aefc',
      toId: 'd44fe6fc-b6cd-4860-b719-61ebfcc85361',
      type: 'derived_from',
      description: 'Die berufliche Anwendung folgt aus der Indirektheitsregel.',
      apply: false,
      skipReason:
        'Die gespeicherten Titel stützen diesen Grund nicht. 4bc11232 ist die Deutung gemeinsamer Interessen, keine berufliche Anwendung des indirekten Wegs. Eine vorhandene Kante bleibt unverändert.',
    },
    edge(
      '89381bbb-2fe1-4c22-9d18-86bd698b8ff3',
      '6eeef808-4f80-4a55-8bd0-853143b7a365',
      'derived_from',
      'Das Prüfkriterium folgt aus der Kapitalmaschinen-Deutung.',
    ),
    edge(
      '8ef3463a-2a1c-4269-85c1-9b0bd7307daa',
      'd8b080c0-1959-4958-b4db-9a5327c05869',
      'derived_from',
      'Die Kommunikationsregel folgt aus dem Kernversprechen.',
    ),
    edge(
      'bdd202c8-fa3b-4e3f-b6f8-beb7e32c84ec',
      'cad74c9b-5866-425b-a77a-3ae1e36f2cc4',
      'extends',
      'Wetten und Updates ergänzen die Operationalisierung.',
    ),
    edge(
      'ec8e3930-619c-416b-80e2-ffc52f213a2d',
      'bdd202c8-fa3b-4e3f-b6f8-beb7e32c84ec',
      'extends',
      'Dieselbe Messgröße ist eine Bedingung der überprüfbaren Wette.',
    ),
    edge(
      'd7bb8e13-3782-4c80-90d8-7bbbcf1d9a03',
      'ec8e3930-619c-416b-80e2-ffc52f213a2d',
      'extends',
      'Vermögenspreise begrenzen den CPI als alleinigen Indikator.',
    ),
    edge(
      '56c675fe-c3c7-407a-9882-9ae03758719f',
      'b425c677-fa57-4e17-b20f-0b0307fca8de',
      'extends',
      'Kausalmodelle gegeneinander prüfen ist der Schritt vor der Prognose.',
    ),
    edge(
      '91a5531c-08c6-4ce4-83fd-0b3762502bfa',
      'd44fe6fc-b6cd-4860-b719-61ebfcc85361',
      'extends',
      'Diskretion ergänzt den indirekten Weg und grenzt Täuschung aus.',
    ),
    edge(
      '0ec9a4a9-d5e7-47c2-b2c4-b1eb6148a982',
      '05d81460-16ef-42b4-811f-6926f7196d2e',
      'extends',
      'Von Ehrlichkeit auf jede vermeintlich neutrale Position.',
    ),
    edge(
      '5c912288-de47-4dcd-bd70-34892ff2ccd4',
      '6eeef808-4f80-4a55-8bd0-853143b7a365',
      'related_to',
      'STRC-Rückkauf ist ein Instrument desselben Kapitalmodells, keine Ableitung des Modells.',
    ),
    edge(
      '7531ffa6-ebef-43a7-87d2-ee7a3207b766',
      '0ec9a4a9-d5e7-47c2-b2c4-b1eb6148a982',
      'related_to',
      'Naivität ist einer der Fälle von Nicht-Neutralität.',
    ),
    edge(
      '59028ab9-1320-4cfc-a4c4-826de3b07fa2',
      'e71cbca9-33df-427a-912f-7a397cc27ff5',
      'related_to',
      'Die Differenzierung wirft die offene Verfahrensfrage auf.',
    ),
    edge(
      'c4f63904-354e-4c94-b129-f7c4b25314c3',
      'bdd202c8-fa3b-4e3f-b6f8-beb7e32c84ec',
      'related_to',
      'Der Inflationsverlauf ist ein Beispiel für eine geprüfte Vorhersage, kein Beleg der Methode.',
    ),
  ],
  held: [
    {
      kind: 'source',
      path: 'sources/64c4275f-399d-4fb5-aa6e-a0274ac181d9',
      reason:
        'Die Produktspezifikation von Meine Gemeinde hat keine feste Version und keinen Ablageort. Es wurde keine Source angelegt.',
    },
    {
      kind: 'source',
      path: 'knowledge/e0e1f62d-eb89-4302-a79e-c1b18ad5cf43',
      reason:
        'Tech-Stack.txt ist ein Dateiname, keine lokalisierte Quelle. Es wurde keine Source angelegt.',
    },
    {
      kind: 'source',
      path: 'sources/6def4c60-b41c-429a-a3f4-9e448da3d237',
      reason:
        'Der X-Beitrag zu Strategy vom 14. Dezember 2026 hat keine URL. Es wurde keine Source angelegt.',
    },
    {
      kind: 'provenance',
      path: 'knowledge/36a6b235-7ed2-4730-b5c8-83d202e02c1d',
      reason:
        'Kapitel „Law 2“ wurde nicht ergänzt. Die Stelle ist nicht bestätigt. Der vorhandene Provenance-Text bleibt.',
    },
    {
      kind: 'provenance',
      path: 'knowledge/1b9f4928-125e-4470-be50-cfdb5714706b',
      reason:
        'Kapitel „Law 2“ wurde nicht ergänzt. Die Stelle ist nicht bestätigt. Der vorhandene Provenance-Text bleibt.',
    },
    {
      kind: 'provenance',
      path: 'knowledge/2f65505e-e792-4dc4-93a8-840b85c76ddb',
      reason:
        'Kapitel „Law 2“ wurde nicht ergänzt. Die Stelle ist nicht bestätigt. Der vorhandene Provenance-Text bleibt.',
    },
    {
      kind: 'provenance',
      path: 'knowledge/c4f63904-354e-4c94-b129-f7c4b25314c3',
      reason:
        'Person und Jahr wurden nicht eingesetzt. Der Eintrag verlangt die Prüfung am Buch. claimKind ist unverified.',
    },
  ],
}

export function catalogMemberIds(spec: BackfillSpec = PRODUCTION_SPEC): string[] {
  return spec.topics.flatMap((topic) => topic.memberIds)
}
