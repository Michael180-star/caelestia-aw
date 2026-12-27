import type { OutputKind, ToolSpec } from './types'
import { TOPICS } from './memory'

export const OUTPUT_KINDS: OutputKind[] = ['document', 'sheet', 'deck', 'site', 'code', 'image', 'other']

const STUDY_MATERIAL: ToolSpec = {
  name: 'study_material',
  description: 'Zeigt und holt den Stoff eines Fachs aus dem Ordner, den dein Mensch in Teams verbunden hat. Ohne files kommt die Liste. Mit files liegen die Dateien danach auf diesem PC, bei PowerPoint, Word und Excel mit einer Textfassung (.md) daneben.',
  input: {
    subject: { type: 'string', description: 'Name des Fachs wie in list_learning' },
    search: { type: 'string', description: 'Nur Dateien, die das im Ordner oder im Namen haben', optional: true },
    files: { type: 'string', description: 'Dateien aus der Liste, mit Strichpunkt getrennt, zum Beispiel: Puffer/Titration.pptx; Blatt 3.pdf', optional: true },
  },
}

export const TOOL_SPECS: ToolSpec[] = [
  {
    name: 'create_task',
    description: 'Legt eine Aufgabe an, die selbstständig im Hintergrund bearbeitet wird. Für alles, was länger als ein paar Minuten dauert.',
    input: {
      title: { type: 'string', description: 'Kurzer Titel, höchstens sechs Wörter' },
      goal: { type: 'string', description: 'Was am Ende erreicht sein soll, mit allen nötigen Details' },
      start: { type: 'boolean', description: 'Sofort starten (Standard) oder nur speichern', optional: true },
    },
  },
  {
    name: 'list_tasks',
    description: 'Listet Aufgaben mit Status. Optional nach Status filtern.',
    input: {
      status: { type: 'string', description: 'Filter', enum: ['queued', 'running', 'needs-you', 'waiting', 'done', 'failed', 'saved'], optional: true },
    },
  },
  {
    name: 'ask_user',
    description: 'Markiert die laufende Aufgabe als „braucht dich“ und stellt dem Menschen eine Frage. Beende danach deinen Zug.',
    input: { question: { type: 'string', description: 'Die Frage, kurz und konkret' } },
  },
  {
    name: 'create_routine',
    description: 'Legt eine wiederkehrende oder einmalige geplante Aufgabe an.',
    input: {
      title: { type: 'string', description: 'Name der Routine' },
      prompt: { type: 'string', description: 'Was jedes Mal zu tun ist' },
      schedule: { type: 'string', description: 'Art des Zeitplans', enum: ['daily', 'interval', 'once'] },
      time: { type: 'string', description: 'Uhrzeit HH:MM für daily', optional: true },
      days: { type: 'string', description: 'Wochentage als Zahlen 0–6 (0 = Sonntag), kommagetrennt; leer = jeden Tag', optional: true },
      every_hours: { type: 'number', description: 'Abstand in Stunden für interval', optional: true },
      from: { type: 'string', description: 'Beginn HH:MM für interval', optional: true },
      to: { type: 'string', description: 'Ende HH:MM für interval', optional: true },
      at: { type: 'string', description: 'Zeitpunkt ISO 8601 für once', optional: true },
      run_on: { type: 'string', description: 'auto (Standard: am PC, sonst in der Cloud), pc (nur am PC) oder cloud (immer in der Cloud)', enum: ['auto', 'pc', 'cloud'], optional: true },
    },
  },
  {
    name: 'list_routines',
    description: 'Listet alle Routinen mit Zeitplan und nächstem Lauf.',
    input: {},
  },
  {
    name: 'update_routine',
    description: 'Ändert oder pausiert eine Routine.',
    input: {
      id: { type: 'string', description: 'ID aus list_routines' },
      enabled: { type: 'boolean', description: 'An oder aus', optional: true },
      title: { type: 'string', description: 'Neuer Name', optional: true },
      prompt: { type: 'string', description: 'Neue Anweisung', optional: true },
    },
  },
  {
    name: 'list_plan',
    description: 'Zeigt den Plan des Menschen: Schule, Tests, Termine und Einträge pro Tag, dazu alles ohne Tag, Liegengebliebenes, Wöchentliches und die Streak.',
    input: {
      days: { type: 'number', description: 'Wie viele Tage, 1 bis 28 (Standard 7)', optional: true },
      from: { type: 'string', description: 'Erster Tag als JJJJ-MM-TT (Standard heute)', optional: true },
    },
  },
  {
    name: 'change_plan',
    description: 'Ändert den Plan des Menschen, beliebig viele Änderungen in einem Aufruf. Schule lässt sich nicht ändern.',
    input: {
      changes: {
        type: 'string',
        description: [
          'JSON-Liste. Jede Änderung hat "do": add (title), set (id und neue Werte), done, open oder remove (je id).',
          'Werte: day JJJJ-MM-TT oder null für ohne Tag, part morning, afternoon oder evening, time HH:MM, minutes, note, kind todo oder test, repeat Wochentage wie "1,3" (0 = Sonntag) mit until als letztem Tag.',
          'Neues mit time gilt als fester Termin, außer fixed ist false: für Zeiten, die du selbst gewählt hast. Festes verschiebt oder löscht nur "force": true.',
          'Beispiel: [{"do":"add","title":"Gym","day":"2026-12-29","part":"evening"},{"do":"set","id":"p4k2","day":"2026-12-30"}]',
        ].join(' '),
      },
    },
  },
  {
    name: 'learn_guide',
    description: 'Zeigt LERNEN.md, die Richtlinie für alles, was der Mensch lernen soll: wie ein gutes Lernset aussieht, das Textformat mit Beispielen und seine eigenen Wünsche. Lies sie, bevor du etwas zum Lernen baust oder änderst.',
    input: {},
  },
  {
    name: 'list_learning',
    description: 'Zeigt Fächer, Lernsets, Lernstand, Schwächen, gemeldete Aufgaben und Tests ohne Lernset. Mit set kommt ein ganzes Lernset im Textformat.',
    input: { set: { type: 'string', description: 'Kennung eines Lernsets', optional: true } },
  },
  {
    name: 'save_study_set',
    description: 'Speichert ein Lernset, das der Mensch in Ensemble unter „Lernen“ übt. Ensemble prüft jede Aufgabe; fehlerhafte kommen mit Zeile und Grund zurück. Gibt es zu Fach und Titel schon eines, wird es ergänzt und geändert.',
    input: {
      file: { type: 'string', description: 'Pfad der Textdatei mit dem Lernset', optional: true },
      text: { type: 'string', description: 'Das Lernset selbst, falls es keine Datei gibt', optional: true },
      set: { type: 'string', description: 'Kennung des Lernsets, das du änderst. Nötig, wenn sich der Titel ändert', optional: true },
      replace: { type: 'boolean', description: 'true: Das Lernset besteht danach genau aus diesen Aufgaben, alle anderen verschwinden', optional: true },
    },
  },
  {
    name: 'remember',
    description: 'Speichert eine dauerhafte Erinnerung über den Menschen im gemeinsamen Gedächtnis aller Geräte und Konten.',
    input: {
      fact: { type: 'string', description: 'Die Erinnerung als kurzer Satz' },
      topic: { type: 'string', description: 'Thema', enum: [...TOPICS] },
    },
  },
  {
    name: 'forget',
    description: 'Löscht Erinnerungen, die einen Text enthalten, aus dem gemeinsamen Gedächtnis. Für „vergiss …“ oder Überholtes.',
    input: {
      fact: { type: 'string', description: 'Ein Stück Text aus der Erinnerung, mindestens drei Zeichen' },
      topic: { type: 'string', description: 'Nur in diesem Thema suchen', enum: [...TOPICS], optional: true },
    },
  },
  {
    name: 'update_settings',
    description: 'Ändert Aussehen und Verhalten von Ensemble, wenn der Mensch das möchte. Nur angegebene Felder ändern sich.',
    input: {
      theme: { type: 'string', description: 'Design', enum: ['dark', 'light', 'system'], optional: true },
      accent: { type: 'string', description: 'Akzentfarbe als #RRGGBB', optional: true },
      chat_font: { type: 'string', description: 'Schrift im Chat', enum: ['sans', 'serif', 'system', 'custom'], optional: true },
      custom_font: { type: 'string', description: 'Name einer installierten Schrift für chat_font custom', optional: true },
      font_scale: { type: 'number', description: 'Schriftgröße, 0.85 bis 1.3 (1 = normal)', optional: true },
      compact: { type: 'boolean', description: 'Kompakte Darstellung', optional: true },
      motion: { type: 'string', description: 'Animationen', enum: ['full', 'reduced', 'off'], optional: true },
      mascots: { type: 'string', description: 'Wie oft die kleinen Claude-Figuren auftauchen', enum: ['off', 'rare', 'sometimes', 'often'], optional: true },
      tone: { type: 'string', description: 'Ton', enum: ['warm', 'neutral', 'terse'], optional: true },
      length: { type: 'string', description: 'Antwortlänge', enum: ['short', 'normal', 'long'], optional: true },
      proactivity: { type: 'string', description: 'Eigeninitiative', enum: ['reserved', 'normal', 'active'], optional: true },
      address: { type: 'string', description: 'Anrede', enum: ['du', 'sie'], optional: true },
      language: { type: 'string', description: 'Sprache der App und der Antworten', enum: ['de', 'en'], optional: true },
      name: { type: 'string', description: 'Wie der Mensch genannt werden will', optional: true },
      quiet_from: { type: 'string', description: 'Beginn der Ruhezeit HH:MM', optional: true },
      quiet_to: { type: 'string', description: 'Ende der Ruhezeit HH:MM', optional: true },
      study_blocks: { type: 'boolean', description: 'Lernblöcke vor Tests von selbst in den Plan legen', optional: true },
      plan_reminder: { type: 'string', description: 'Uhrzeit HH:MM der Abend-Erinnerung an Offenes im Plan, oder off', optional: true },
      add_rule: { type: 'string', description: 'Neue Regel, ein Satz. Entfernen kann Regeln nur der Mensch.', optional: true },
    },
  },
  {
    name: 'notify',
    description: 'Schickt eine Benachrichtigung aufs Gerät. Nur für Dinge, die nicht warten können.',
    input: {
      title: { type: 'string', description: 'Titel' },
      body: { type: 'string', description: 'Ein Satz' },
    },
  },
  {
    name: 'add_output',
    description: 'Meldet eine fertige Datei, damit sie unter „Erstellen“ erscheint.',
    input: {
      name: { type: 'string', description: 'Anzeigename' },
      path: { type: 'string', description: 'Absoluter Pfad der Datei' },
      kind: { type: 'string', description: 'Art', enum: OUTPUT_KINDS },
    },
  },
]

export const PC_TOOLS: ToolSpec[] = [...TOOL_SPECS, STUDY_MATERIAL]
