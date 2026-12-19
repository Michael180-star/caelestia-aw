# Ensemble – Design

Stand: 12.12.2026 · Grundlage: zwei Nachrichten mit den Anforderungen, Recherche zu Claude Duet

## Absicht

Gewünscht ist ein persönlicher, proaktiver Agent nach dem Vorbild von **Claude Duet** (Anthropic, Research Preview seit
21.10.2026, allgemein verfügbar seit 10.12.2026): ein Agent, der von sich aus kommt, im Hintergrund arbeitet und nur
stört, wenn etwas wirklich den Nutzer braucht. Das Ganze nur für den Eigengebrauch, als eigenständige Desktop- und
Android-App, die sich anfühlt wie von einer Profifirma gebaut, mit mehr Spaß beim Benutzen (kleine Claude-Männchen,
Animationen).

**Name: Ensemble.** „Duet" heißt so, weil zwei zusammen spielen. *Ensemble* ist Französisch für „zusammen" und in der Musik
eine Gruppe, die gemeinsam spielt. Das passt, weil hier nicht nur du und ein Agent zusammenarbeiten, sondern mehrere
Claude-Konten und -Agenten an einem Treffpunkt. Den Namen „Claude Duet" und Anthropics Logos verwende ich nicht, weil das
Repo öffentlich ist; im Stil bleibt alles so nah wie möglich am Original.

## Ziele

1. **Duet-Funktionen, nah am Original:** ein durchgehender Chat, in dem Claude dich zuerst anschreibt (Morgen-Brief,
   Check-ins), die Tabs **Chat · Tasks · Make**, Aufgaben (aktiv, gespeichert, Verlauf, „braucht dich"), Routinen,
   Kanäle, Gedächtnis, Verbindungen (MCP), Plugins und Skills.
2. **Agentisch:** Aufgaben laufen im Hintergrund weiter, auch wenn die App zu ist. Am PC mit vollem Zugriff (Dateien,
   Terminal, MCP-Server), in der Cloud auf einem eigenen Rechner von Anthropic (Managed Agents).
3. **Konten-Pool („Treffpunkt"):** beliebig viele Claude-Abos (Pro/Max/Ultra) und API-Keys parallel. Der Agent zieht aus
   allen Limits, die Verteilung ist einstellbar (siehe „Konten und Limits").
4. **Auto-Modus als Standard:** keine Freigabe-Klickerei. Ein Sicherheits-Klassifikator entscheidet, nur echte Risiken
   (Geld, Löschen großer Mengen) werden gestoppt.
5. **Ein Gedächtnis über alle Konten:** alles, was Claude über dich weiß, an einem Ort zusammengeführt, immer geladen,
   in der Cloud gespeichert, auf Handy und PC gleich.
6. **Funktioniert ohne PC:** Cloud-Arbeit und Routinen laufen über API-Keys bei Anthropic, auch wenn der PC aus ist.
7. **Claude-Stil:** dunkler Hintergrund als Standard, Claude-Farben (Koralle #D97757 auf warmem Dunkelgrau), ruhige
   Typografie, flüssige Übergänge. Dazu ab und zu kleine Claude-Männchen, die etwas tun (Kaffee trinken, lesen, Gitarre
   spielen, schlafen). Clean, nicht verspielt-überladen.
8. **Einfachste Einrichtung:** installieren, Key oder Abo-Token einfügen, fertig. Die App legt alles in der Cloud selbst an.
9. **Mehr Einstellungen** als das Original (siehe „Einstellungen").

## Nicht-Ziele

- Kein Zugriff auf claude.ai-Chats, claude.ai-Gedächtnis oder die dort verbundenen Konnektoren (dafür gibt es keine API).
  Stattdessen: Import per Text (Prompt für jedes Konto) und automatischer Import aus Claude Code auf dem PC.
- Keine Verteilung an andere Leute, kein App-Store, keine Bezahlfunktionen (Link, Shop Pay).
- Keine Telefonie, keine SMS.
- iOS und macOS werden nicht gebaut (der Code würde es erlauben).

## Anti-Ziele (wäre ein Fehlschlag, auch wenn es technisch läuft)

- Abo-Tokens werden außerhalb des offiziellen Claude-Code-Programms benutzt oder Limits werden umgangen. Abos laufen
  **nur** über Claude Code (Agent SDK) und Limits werden respektiert, sonst riskiert der Nutzer seine Konten.
- Eine Aufgabe bleibt nach einem Limit für immer hängen, statt nach dem Reset selbst weiterzumachen.
- Überraschende Kosten auf einem API-Key (deshalb Budgets pro Tag und Monat).
- Generischer „KI-App"-Look: Verläufe, Glitzer, Emojis überall.
- Freigabe-Dialoge, die man wegklickt, ohne sie zu lesen.

## Was Duet ausmacht (Recherche, Grundlage für den Nachbau)

- Kopfzeile: runder Menü-Knopf links, in der Mitte ein runder „Orb" mit orangem Punkt (beim Arbeiten läuft eine
  Wellenlinie durch), rechts ein runder Avatar mit Initiale.
- Ein durchgehender Thread. Claude-Nachrichten in grauen, stark abgerundeten Blasen, linksbündig, große Schrift.
  Zentrierte graue Zeitstempel („Thursday, 7:30 am").
- Morgen-Brief als Block mit Kopfzeile „✓ Morning brief" und einer kleinen Verbindungslinie. Aufgaben als Chips im Text:
  ✋ gelb = braucht dich, ◌ blau = läuft, ✓ grau = erledigt.
- Eingabe: Pille mit „+", Platzhalter „Message", Mikrofon und schwarzer runder Sprach-Knopf.
- Unten eine Pillen-Leiste mit drei Tabs: Chat, Tasks, Make.
- Tasks: gemeinsame To-do-Liste (aktiv, gespeichert, Verlauf), Aufgaben, die Input brauchen, hervorgehoben, jede Aufgabe
  mit eigener Seite und Steuerung während sie läuft. Make: fertige Dateien (Dokumente, Tabellen, Decks, Dashboards).
- Freigabe-Karten mit Aktion, Ziel und Inhalt, „Allow once" oder feste Regel. Bestimmte Dinge sind immer tabu
  (Wertpapierhandel, Geld zwischen Konten verschieben, fremde Konten).
- Prüft verbundene Apps „alle paar Stunden", Morgen-Brief täglich, Routinen per Satz („jeden Freitag um 15 Uhr …"),
  „Alle geplanten Aufgaben pausieren", eigener Cloud-Browser, den man übernehmen kann.

## Ansätze

| | Ansatz | Vorteile | Nachteile |
|---|---|---|---|
| **A (gewählt)** | Eine TypeScript/React-Codebasis. Desktop mit **Electron**, Android mit **Capacitor**. Lokal: **Claude Agent SDK** (Claude Code als Bibliothek). Cloud: **Managed Agents**. | Agent SDK ist der einzige saubere Weg für Abo-Konten und liefert Limits, Auto-Modus, MCP, Skills und Plugins im Claude-Code-Format. Managed Agents liefert Cloud-Rechner, Zeitpläne und Gedächtnis ohne eigenen Server. Ein UI für beide Plattformen. | Electron ist groß (~120 MB). Android läuft im WebView (mit sauberem CSS trotzdem flüssig). |
| B | Tauri 2 (Rust) für Desktop und Android | kleine Programme | Agent SDK ist Node: bräuchte einen Node-Sidecar, doppelte Komplexität |
| C | Flutter, nativ | flüssigste Android-Animationen | kein Agent SDK, Agent-Schleife müsste neu gebaut werden, keine Claude-Code-Kompatibilität |
| D | Nur Web-App (PWA) | am einfachsten | kein Hintergrund, kein PC-Zugriff, keine Abos |

Das „Wie" ist abgegeben, A ist meine Entscheidung.

## Architektur

```
┌────────────── Handy (Android, Capacitor) ──────────────┐   ┌──────────── PC (Electron) ─────────────┐
│ React-UI + Kern (Store, Konten-Pool, Planer, Sync)     │   │ React-UI + Kern (gleicher Code)        │
│ Cloud-Motor (Managed Agents, nur API-Keys)             │   │ Cloud-Motor                            │
│ Hintergrund-Abruf → Benachrichtigungen                 │   │ Lokaler Motor im Hauptprozess:         │
└───────────────┬────────────────────────────────────────┘   │  Claude Agent SDK (Abo + API),         │
                │                                            │  MCP, Ordner, Terminal, Tray, Autostart│
                │      ┌──────── Anthropic (dein API-Key) ───┴─────────┐                              │
                └──────┤ Managed Agents: Agent, Umgebung, Sessions,     ├──────────────────────────────┘
                       │ geplante Deployments (Routinen),               │
                       │ Memory Stores: „Gedächtnis" + „Sync"           │
                       └────────────────────────────────────────────────┘
```

- **Kern im UI-Prozess** (auf beiden Plattformen gleich): Zustand, Konten-Pool, Planer (Routinen, Wiederaufnahme),
  Cloud-Motor, Sync. Plattform-Funktionen (HTTP ohne CORS, Geheimnisse, Benachrichtigungen, lokaler Motor) kommen über
  eine schmale Plattform-Schnittstelle.
- **Lokaler Motor (nur PC):** Agent SDK im Electron-Hauptprozess. Nutzt das installierte `claude` oder lädt das
  offizielle Programm beim ersten Start von npm nach (Prüfsumme aus dem SDK-Manifest). Lädt deine Claude-Code-Einstellungen,
  Skills, Plugins und MCP-Server (`settingSources: user`), dazu Ensembles eigene Werkzeuge als In-Process-MCP-Server.
- **Cloud-Motor:** Managed Agents mit einem API-Key („Heimat-Konto"). Die App legt beim ersten Start Agent, Umgebung und
  zwei Memory Stores an und merkt sich die IDs im Sync. Berechtigung `auto`, Budget pro Session aus dem Tagesbudget.
- **Sync zwischen Geräten:** über einen eigenen Memory Store („Ensemble Sync") des Heimat-Kontos: kleine JSON-Dokumente
  pro Thread-Abschnitt, Aufgabe, Routine, Gerät. Konflikte per Inhalts-Prüfsumme (409 → neu lesen und zusammenführen,
  Nachrichten nach ID vereinigt, Felder nach `updatedAt`). Ohne API-Key arbeitet jedes Gerät allein.
- **Handy → PC:** Ist der PC online (Herzschlag im Sync) und ein Abo frei, gehen Aufgaben vom Handy an den PC (Abo
  zuerst), sonst in die Cloud.

## Konten und Limits

Konten-Arten:

- **Abo (Pro/Max/Ultra):** läuft nur über Claude Code. Entweder der vorhandene Claude-Code-Login am PC oder ein Token aus
  `claude setup-token` (ein Jahr gültig) pro weiterem Konto. Ensemble liest die Limits über das SDK (5-Stunden-Fenster,
  Wochenfenster, Reset-Zeiten) und über `rate_limit_event` während der Arbeit.
- **API-Key:** zahlt pro Token, läuft lokal und in der Cloud. Budget pro Tag und pro Monat (in $).

Regeln (so vorgegeben):

1. **5-Stunden-Limit:** nicht einstellbar. Ist es erreicht, pausiert das Konto bis zum Reset und macht dann von selbst
   weiter, solange das Wochenlimit nicht erreicht ist.
2. **Wochenlimit:** pro Konto einstellbar, wie viel Prozent übrig bleiben sollen („Wochenreserve", Standard 10 %). Ist die
   Reserve erreicht, wird das Konto bis zum Wochen-Reset nicht mehr benutzt.
3. **Wenn kein Konto frei ist,** hält die Aufgabe an, zeigt „Pausiert bis 14:05 (Limit)" und **macht automatisch weiter**,
   sobald ein Konto wieder frei ist. Laufende Claude-Code-Sessions werden mit derselben Session-ID fortgesetzt
   (`resume`), auch auf einem anderen Konto.
4. **Verteilung einstellbar:** „Abos zuerst, dann API" (Standard), „Gleichmäßig nach Anteil" (Prozent pro Konto) oder
   „Feste Reihenfolge".
5. **API-Budgets:** Tages- und Monatsgrenze pro Key. Wird sie erreicht, verhält sich der Key wie ein Konto am Limit.

Hinweis, den der Nutzer kennen soll: Mehrere eigene Abos über Claude Code zu nutzen ist technisch sauber umgesetzt. Ob
Anthropic das Abwechseln zwischen mehreren privaten Abos als Umgehen von Limits wertet, kann ich nicht garantieren. Das
Risiko liegt bei ihm, die App respektiert jedes einzelne Limit.

## Oberfläche

Kopfzeile, Chat, Eingabe und Tab-Leiste wie Duet. Dunkles Claude-Schema als Standard, helles Schema wählbar.

- **Farben (dunkel):** Hintergrund #262624, Flächen #30302E, tiefer #1F1E1D, Text #FAF9F5, gedämpft #A6A39B,
  Koralle #D97757, „braucht dich" Bernstein, „läuft" Blau, Linien in Elfenbein mit wenig Deckkraft.
- **Schrift:** Anthropic Sans und Serif sind nicht frei lizenziert und dürfen nicht ins öffentliche Repo. Ensemble nutzt
  die ähnlichsten freien Schriften (Sans für Oberfläche und Chat, Serif wählbar „wie claude.ai") und liest auf Wunsch
  eine installierte Schrift nach Namen.
- **Orb:** Ruhe (atmet langsam), arbeitet (Welle läuft durch den Punkt), hört zu (Ringe), braucht dich (bernsteinfarbenes
  Leuchten), pausiert wegen Limit (gedimmt, kleiner Ring zeigt die Restzeit), Nacht (schläft).
- **Claude-Männchen:** eigene kleine Pixel-Figur in Koralle (keine Kopie von Anthropics Maskottchen). Taucht ab und zu
  am Rand auf und tut etwas: Kaffee trinken, lesen, tippen, Gitarre bei Denkstufe „Ultra", schlafen bei Limit-Pause
  oder nachts, jubeln wenn eine Aufgabe fertig ist, winken beim Morgen-Brief. Klein (24–32 px), nie über Inhalt, Häufigkeit
  einstellbar (aus/selten/manchmal/oft), respektiert „Bewegung reduzieren".
- **Menü (links):** Kanäle, Routinen, Verbindungen, Gedächtnis, Konten & Limits, Einstellungen, am PC „Dieser PC".
- **Tasks:** Abschnitte „Braucht dich", „Aktiv", „Gespeichert", „Verlauf". Aufgaben-Seite mit Status, Schritten,
  Ergebnissen, Konto, Kosten und Eingabe zum Steuern.
- **Make:** Ergebnisse als Liste mit Typ-Symbolen und Schnell-Aktionen „Dokument, Tabelle, Präsentation, Website,
  Dashboard".

## Einstellungen

Allgemein (Sprache Deutsch/Englisch, Anrede, Autostart, im Tray weiterlaufen, globales Tastenkürzel) · Darstellung (Schema,
Akzentfarbe, Chat-Schrift, Schriftgröße, kompakt, Animationen voll/reduziert/aus, Männchen-Häufigkeit) · Agent (Modell,
Denkstufe Niedrig bis Ultra, Anweisungen, Ton, Antwortlänge, Proaktivität) · Brief & Check-ins (an/aus, Uhrzeit, Wochentage,
Inhalte, Intervall, aktive Stunden, Ruhezeiten, „alles pausieren") · Freigaben (Auto/riskante fragen/immer fragen/Vollzugriff,
Regeln, Ordner, Terminal) · Konten & Limits (siehe oben) · Benachrichtigungen (pro Art) · Verbindungen (MCP, Plugins, Skills,
Import aus Claude Code/Desktop) · Gedächtnis (ansehen, bearbeiten, importieren, zurücksetzen) · Sync & Geräte · Daten
(exportieren, löschen) · Über.

## Phasen

**Phase 1 – Grundsatz (wird zuerst abgegeben):** alles oben. Abgabe: Commit, Push, Android-APK und Linux-Pakete
(AppImage, pacman, deb), Windows über die GitHub-Actions-Pipeline, sobald Actions im Fork aktiviert sind.

**Phase 2 – Zusatzfunktionen:**

- **Bildschirm sehen (nur PC):** Werkzeug, mit dem der Agent einen Screenshot macht (KDE Plasma über Spectacle,
  Hyprland und Sway über `grim`, sonst Electron-Bildschirmaufnahme). Im UI an- und abschaltbar.
- **Playwright-MCP im Hintergrund (nur PC):** ein echter Browser als festes Werkzeug, unsichtbar, auf Wunsch sichtbar zum
  Zuschauen oder Übernehmen.
- **Adaptiv:** sagt der Nutzer „merk dir …" oder „bau … um", ändert der Agent selbst Gedächtnis, Routinen, Einstellungen
  und Aussehen, ergänzt Regeln und schreibt eigene Skills und Plugins (Claude-Code-Format), die er neu lädt. Regeln
  entfernen und Anweisungen ändern bleibt beim Nutzer; Plugins mit mehr als Skills laden erst nach seiner Freigabe.
- Claude-Code-Treffpunkt: Claude-Code-Sessions des PCs anzeigen und fortsetzen.

## Entscheidungen, die ich getroffen habe (zum Gegenlesen)

- Name Ensemble, eigene Figur statt Anthropic-Maskottchen, freie Ersatzschriften.
- Sync über einen Memory Store statt eines eigenen Servers oder GitHub-Repos (kein Zusatz-Setup, braucht einen API-Key).
- Routinen laufen standardmäßig in der Cloud (zuverlässig um 7:30, auch wenn der PC aus ist). Pro Routine auf „PC"
  umstellbar (nutzt dann Abos, verpasste Läufe werden beim Start nachgeholt).
- Spracheingabe zuerst auf Android (Diktat). Am PC nur, wenn das System Spracherkennung bietet.
- Code und Bezeichner auf Englisch, Oberfläche Deutsch (Englisch umschaltbar).

## Offen für den Bau

Genaue Ersatzschrift (per Bildvergleich mit den Duet-Screenshots), genaue Abstände und Größen, Testabdeckung, wie
Managed-Agents-Ereignisse im Detail auf Nachrichten und Schritte abgebildet werden.
