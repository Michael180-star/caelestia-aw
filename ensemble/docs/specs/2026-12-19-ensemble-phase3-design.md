# Ensemble Phase 3 – Abo überall, Cloud ohne PC, Sprachmodus, Denker und Ausführer

Stand: 19.12.2026 · Grundlage: Rückmeldung nach Phase 2, Rückfragen vom selben Tag, Recherche zu den Regeln von Anthropic,
OpenAI und GitHub

## Absicht

Ensemble soll ohne gekaufte Tokens auskommen. Der Nutzer hat ein Claude-Pro-Abo, später vielleicht ein zweites und ein
ChatGPT-Abo. Sein PC ist selten an, also muss die Arbeit auch ohne PC weiterlaufen, und zwar über die Abos. Dazu will er
einen Sprachmodus wie in der Claude-App und in den Einstellungen festlegen, wie viel jedes Abo hergeben darf.

## Ausgangslage (was an Phase 1 und 2 falsch ist)

- Cloud, Abgleich zwischen Handy und PC, Routinen ohne PC und Benachrichtigungen im Hintergrund hängen an einem
  API-Schlüssel (Managed Agents, Memory Stores). Ohne Schlüssel gleicht das Handy nichts ab und kann allein nichts tun.
  Für einen reinen Abo-Nutzer ist die Handy-App damit wertlos.
- Abos laufen nur am PC. Die Prozent-Grenze pro Konto gibt es („Wochenreserve“), sie heißt aber andersherum, als der
  Nutzer denkt.
- Der Check-in alle drei Stunden ist ab Werk an und kostet Limits, auch wenn es nichts zu tun gibt.
- Es gibt nur Diktat am Handy, keinen Sprachmodus, keine Sprachausgabe und am PC gar nichts.
- Freigaben für Aufgaben, die vom Handy an den PC gingen, zeigen am Handy „Nicht mehr aktuell“.

## Ziele

1. **Alles läuft mit Abos.** Kein Teil von Ensemble braucht mehr einen API-Schlüssel. Schlüssel bleiben als Option.
2. **Abgleich ohne Schlüssel:** Handy und PC teilen Verlauf, Aufgaben, Routinen, Einstellungen und Gedächtnis über ein
   privates GitHub-Repo des Nutzers.
3. **Cloud mit Abo („Online-Modus“):** Ist der PC aus, arbeitet Claude über das Abo in Anthropics Cloud weiter
   (Claude-Code-Routinen mit API-Auslöser). Aufgaben, Chat und Routinen laufen dort, Ergebnisse kommen über das Repo.
4. **Denker und Ausführer:** Ist ein ChatGPT-Abo verbunden, plant und denkt Claude, ChatGPT (über das offizielle Codex)
   führt aus. Ohne ChatGPT macht Claude alles. ChatGPT ist nur Ausführer, nie Gesprächspartner.
5. **Prozente in den Einstellungen:** pro Konto „Ensemble darf nutzen: bis X % der Woche“, Reihenfolge der Konten,
   nie zwei Konten an derselben Aufgabe, Arbeit nur bei echten Aufgaben.
6. **Sprachmodus** am Handy und am PC: sprechen, Claude antwortet laut, hört wieder zu, Antippen unterbricht.
   Kostenlos und auf dem Gerät.
7. **Sparsam:** schnelleres Modell für Chat und Sprache, Check-in ab Werk aus, Websuche nur über das Abo.

## Nicht-Ziele

- ChatGPT am Handy oder in der Cloud. OpenAI erlaubt das Abo in fremden Programmen nur über Codex auf einem Rechner.
- Ein eigener Server oder bezahlte Dienste. Auch kein „schneller Handy-Chat“ über API-Guthaben (Pro hat keins).
- Gruppenchat zwischen Claude und ChatGPT.
- Die Liste der Claude-Code-Sitzungen des PCs (bleibt offen).

## Anti-Ziele (wäre ein Fehlschlag, auch wenn es läuft)

- Ein Abo wird außerhalb der offiziellen Programme benutzt (Tokens herausziehen, eigene Aufrufe mit Abo-Zugang).
- GitHub Actions als Gratis-Rechner. GitHub verbietet auf seinen Rechnern alles, was nicht zum Softwareprojekt des Repos
  gehört.
- Ensemble verbraucht Limits, ohne dass es eine Aufgabe gibt (Leerlauf-Abfragen, Wiederholungen ohne Grund).
- Zwei Konten oder Geräte erledigen dieselbe Aufgabe doppelt.
- Private Daten landen in einem öffentlichen Repo, in Commit-Nachrichten oder in Logs.

## Rahmen aus der Recherche

- **Anthropic:** Mit dem Abo dürfen `claude -p`, das Agent SDK und Claude Code GitHub Actions laufen. Sie ziehen aus den
  normalen Abo-Limits („Advertised usage limits … assume ordinary, individual usage of Claude Code and the Agent SDK“).
  Verboten ist, Abo-Zugänge in Produkten für andere anzubieten. Ensemble bleibt Eigengebrauch.
- **Claude-Code-Routinen:** laufen auf Pro, Max, Ultra, Team und Enterprise und ziehen aus den Abo-Limits wie eine
  normale Sitzung. Zusätzlich gibt es ein Tageskontingent an Starts pro Konto (bisher Pro 5, Max 15) und
  Stundengrenzen.
  - Der API-Auslöser ist `POST https://api.anthropic.com/v1/claude_code/routines/{trig_…}/fire`.
  - Er braucht ein eigenes Token pro Routine (`sk-ant-oat01-…`, im Web erzeugt) und `anthropic-version`. Der
    Text-Body hat bis 65 536 Zeichen.
  - Die Antwort enthält Sitzungs-ID und -Link. Ergebnisse lassen sich nicht per API lesen.
  - Bei Grenzen kommt 429 mit `Retry-After`.
  - Die Sitzung klont das Repo und pusht auf `claude/…`-Zweige. Sie läuft im Auto-Modus und hat die
    claude.ai-Konnektoren.
- **OpenAI:** Ein ChatGPT-Abo läuft programmgesteuert nur über Codex (CLI oder `@openai/codex-sdk`, angemeldet mit
  ChatGPT). Ein OpenAI-API-Schlüssel ist getrennt und kostet pro Nutzung. Codex meldet seine Limits über den
  App-Server (`account/rateLimits/read`: Fenster mit Prozent und Reset).
- **GitHub:** Ein privates Repo für persönliche Daten ist in Ordnung. Auf GitHubs eigenen Actions-Rechnern ist alles
  untersagt, was nicht zum Softwareprojekt gehört. Bedingte Abfragen (ETag, 304) zählen nicht gegen das Limit.

## Ansätze für die Cloud mit Abo

| | Ansatz | Bewertung |
|---|---|---|
| A | GitHub Actions führt Claude Code mit `CLAUDE_CODE_OAUTH_TOKEN` aus | Technisch elegant, aber laut GitHub-Bedingungen nicht erlaubt. Verworfen. |
| B | Managed Agents mit API-Schlüssel (bisher) | Kostet Geld, Pro hat kein Guthaben. Verworfen und ausgebaut. |
| **C (gewählt)** | Claude-Code-Routine pro Claude-Konto, Ensemble startet sie per API und tauscht Aufträge und Ergebnisse über das private Repo aus | Offizieller Weg, läuft über das Abo, hat die claude.ai-Konnektoren. Nachteile: einmalige Einrichtung im Web pro Konto, Tageskontingent, erste Antwort braucht 1–2 Minuten. |
| D | Eigener Server rund um die Uhr | Kostet oder braucht Bastelei, PC ist selten an. Verworfen. |

Für den Abgleich ist das private GitHub-Repo der einzige kostenlose Weg, den auch die Cloud-Routine lesen und schreiben
kann. Der Nutzer hat zugestimmt.

## Architektur

```
 Handy (Capacitor)                 PC (Electron)                       Anthropic-Cloud (Claude Code, Abo)
 ─────────────────                 ─────────────                       ──────────────────────────────────
 Kern + UI + Sprachmodus           Kern + UI + Sprachmodus             Routine „Ensemble“ pro Claude-Konto
 Hintergrund: Ergebnisse,          Claude Agent SDK (Abos)             liest .ensemble/CLOUD.md, holt Aufträge
 fällige Routinen starten          Codex (ChatGPT, Ausführer)          mit .ensemble/cloud.mjs, pusht auf
        │                          Whisper + Piper (Sprache)           claude/ensemble-<lauf>
        │                                  │                                     │
        └──────────── privates GitHub-Repo „ensemble-daten“ (Contents-/Git-API) ──┘
                      state/ · memory/ · claims/ · cloud/inbox/ · files/ · .ensemble/
```

### 1. Datenrepo und Abgleich

- Ein privates Repo des Nutzers, Standardname `ensemble-daten`. Der Nutzer legt es an und erstellt ein
  fein granuliertes Token nur für dieses Repo (Contents lesen und schreiben). Ensemble führt mit vorbefüllten Links
  durch. Token und Repo-Name kommen auf jedes Gerät, am Handy per QR-Code vom PC.
- Aufbau:
  - `state/` hat dieselben Dokumente wie bisher im Sync-Speicher (`threads.json`, `messages/<kanal>/<tag>.json`,
    `tasks/<id>.json`, `routines.json`, `settings.json`, `accounts.json`, `devices/`, `relay/`).
  - Außerdem gibt es `memory/` (Gedächtnis), `claims/` (wer was übernimmt), `cloud/inbox/` (Aufträge an die Cloud),
    `files/` (Ergebnisdateien) und `.ensemble/` (Anleitung, Hilfsskript, aktueller Systemprompt, Werkzeugliste).
- Die bestehende Sync-Logik bleibt. Nur die Speicher-Schnittstelle (`MemoryApi`) bekommt eine GitHub-Umsetzung:
  - Liste über den Git-Tree, Lesen über Contents.
  - Anlegen per PUT ohne `sha`; 422 heißt, die Datei gibt es schon (Konflikt).
  - Ändern per PUT mit `sha`; 409 heißt Konflikt.
  - Löschen per DELETE.
  - Vor jedem Abgleich prüft eine bedingte Abfrage auf den Zweig, ob sich überhaupt etwas geändert hat.
- Commit-Nachrichten enthalten nur Pfadarten („ensemble: state“), keine Inhalte.
- Managed Agents, Memory Stores, Cloud-Deployments und der API-Hintergrundabruf werden ausgebaut. API-Schlüssel bleiben
  für den PC-Motor.

### 2. Cloud-Arbeiter (Claude-Code-Routine)

**Einrichtung pro Claude-Konto** (Assistent in Ensemble, etwa 3 Minuten):

1. Claude in claude.ai mit GitHub verbinden und Zugriff auf `ensemble-daten` geben.
2. Neue Routine:
   - Name „Ensemble“.
   - Prompt zum Kopieren (siehe unten).
   - Repo `ensemble-daten`.
   - Netzwerk „Voll“, Modell Sonnet empfohlen.
   - Auslöser „API“, Token erzeugen.
3. Routine-ID und Token in Ensemble einfügen. Mit „Testen“ startet Ensemble einen kurzen Probe-Auftrag und wartet auf
   die Antwort im Repo.

Gespeicherter Prompt der Routine (einmal kopiert): „Du bist der Cloud-Arbeiter von Ensemble. Lies zuerst
`.ensemble/CLOUD.md` in diesem Repository und arbeite genau danach. Die Lauf-Kennung steht im Block
<routine-fire-payload>.“

**Ablauf** (die Mechanik steckt in `.ensemble/cloud.mjs`, damit Claude nur Befehle aufruft):

1. Ein Gerät will einen Auftrag in die Cloud geben. Ist für das gewählte Konto ein Lauf noch wach, schreibt es den
   Auftrag nach `cloud/inbox/<lauf>/<auftrag>.json`. Sonst legt es einen neuen Lauf an, schreibt den Auftrag dorthin
   und startet die Routine mit dem Text `lauf=<lauf>`. Sitzungs-ID und -Link merkt sich Ensemble („In Claude ansehen“).
2. Die Sitzung ruft `node .ensemble/cloud.mjs start <lauf>` auf. Das Skript legt den Zweig `claude/ensemble-<lauf>` an
   und gibt aus, was Claude braucht: Systemprompt, Gedächtnis, Auftrag.
3. Claude arbeitet und benutzt dabei:
   - `progress` für sichtbare Schritte. Die Ausgabe enthält neue Notizen vom Menschen oder einen Abbruch.
   - `tool` für Ensemble-Werkzeuge wie merken, Aufgabe anlegen, Routine, Einstellungen oder Frage an den Menschen.
     Die Werkzeuge werden gegen `.ensemble/tools.json` geprüft und erst auf einem Gerät ausgeführt.
   - `file` für Ergebnisdateien.
   - `done` mit dem Antworttext, oder `ask`, wenn eine Entscheidung des Menschen fehlt.
4. `next` wartet ohne Tokens auf den nächsten Auftrag. Es fragt alle 10 Sekunden das Repo ab, Bash-Timeout 10 Minuten.
   Der Lauf bleibt nach dem letzten Auftrag „Wach bleiben“ Minuten lang an (Standard 10, einstellbar) und endet dann.
   Folgenachrichten kosten so keinen neuen Start und kommen in etwa 20 Sekunden zurück. Alle 2 Minuten schreibt das
   Skript `alive.json` (Herzschlag).
5. Jedes Gerät sammelt Ergebnisse ein:
   - Es prüft die `claude/ensemble-*`-Zweige bedingt (ETag), liest `progress/`, `out/` und `alive.json` und macht
     daraus Schritte, Antworten und Aufgabenstände.
   - Das Anwenden ist idempotent (feste Nachrichten-IDs). Werkzeuge führt nur das Gerät aus, das den Claim
     `cloud-<auftrag>` bekommt.
   - Dateien wandern ohne erneutes Hochladen nach `files/` (Git-Data-API, Blob wiederverwenden).
   - Fertige Läufe werden aufgeräumt: Zweig und Inbox-Ordner löschen.
6. Fehlerfälle:
   - Startet ein Lauf nicht oder schweigt sein Herzschlag länger als 5 Minuten, nimmt das Gerät des Auftrags ihn
     zurück und startet neu.
   - Ein 429 sperrt die Cloud des Kontos bis `Retry-After`. Dann übernimmt das nächste Konto oder der Auftrag wartet.
   - Bleibt ein Lauf hängen (etwa an einer Rückfrage in claude.ai), zeigt die Aufgabe „Wartet in der Cloud“ mit Link
     zur Sitzung.
7. Abbrechen und Lenken: Das Gerät schreibt `<auftrag>.cancel` oder `<auftrag>.note-<n>.json` in die Inbox. `progress`
   und `next` reichen das an Claude weiter.

**Grenzen:**

- In der Cloud gibt es keinen Bildschirm, keine PC-Ordner und kein Codex.
- Es gilt der Auto-Modus von Claude Code. Die Ensemble-Regeln (nichts kaufen, niemandem schreiben, …) stehen im
  Systemprompt.
- Welches Modell die Routine nutzt, stellt der Nutzer in claude.ai ein.

### 3. Wo gearbeitet wird

- Einstellung „Wo arbeiten“: Automatisch (Standard) / Nur PC / Nur Cloud.
- Automatisch heißt:
  - Am PC arbeitet der PC.
  - Am Handy gehen Aufträge an den PC, wenn er online ist und ein Konto frei hat (wie bisher, jetzt über GitHub).
  - Sonst gehen sie in die Cloud.
- Fährt der PC herunter (App beenden), übergibt er laufende Aufgaben an die Cloud. Der Auftrag enthält das Ziel, die
  bisherigen Schritte und „mach weiter“.
- Routinen (Morgen-Brief usw.):
  - Ist der PC an, startet er sie.
  - Sonst startet sie das Handy, entweder beim Öffnen oder im Hintergrund (Android prüft etwa alle 15 Minuten), und
    zwar in der Cloud.
  - Ein Claim im Repo verhindert doppelte Läufe.

### 4. Denker und Ausführer (Claude + ChatGPT, nur PC)

- Neue Kontoart **ChatGPT** (nur am PC).
  - Ensemble lädt Codex beim ersten Mal von npm (Prüfsumme aus den npm-Metadaten).
  - Anmeldung mit `codex login` im Browser, eigenes `CODEX_HOME` pro Konto.
  - Alternativ ein OpenAI-API-Schlüssel mit Hinweis „kostet pro Nutzung“.
- Ist ein ChatGPT-Konto frei und die Einstellung „ChatGPT führt aus“ an (Standard), läuft jede Aufgabe und jede Chat-Arbeit
  am PC so:
  1. **Claude plant und denkt.** Claudes eigene Ausführungswerkzeuge sind gesperrt (Bash, Schreiben, Bearbeiten,
     Browser, Bildschirm). Claude hat die Ensemble-Werkzeuge und dazu `ausfuehren(auftrag)`.
  2. **`ausfuehren` gibt einen Schritt oder Plan an Codex.** Ein Codex-Thread pro Auftrag, fortgesetzt bei jedem
     Aufruf. Codex arbeitet mit Dateien, Terminal, Websuche, dem Hintergrund-Browser und den Ensemble-Werkzeugen. Die
     Werkzeuge kommen über einen lokalen MCP-Server im Hauptprozess, nur 127.0.0.1, mit Zufalls-Token.
  3. Codex' Schritte erscheinen live als Aktivität mit „ChatGPT“ davor. Die Antwort geht an Claude zurück, Claude prüft
     und antwortet dem Menschen.
- Berechtigungsstufen für Codex:
  - Auto: Arbeitsordner beschreibbar, Netz an.
  - Vollzugriff: ohne Sandbox.
  - „Immer fragen“: kein Ausführer, Claude macht es mit Rückfragen.
- Ist Codex am Limit (Fehler oder eigenes Prozent-Limit erreicht): Einstellung „Wenn ChatGPT am Limit ist“ =
  Claude übernimmt (Standard) / warten. Mitten in einer Aufgabe wird sie angehalten und neu eingeplant.
- In der Cloud macht Claude alles, weil es dort kein Codex gibt.
- Codex-Limits liest Ensemble über `codex app-server` (`account/rateLimits/read`), ohne Tokens zu verbrauchen, wie die
  Claude-Limits.

### 5. Konten und Limits

- Kontoarten: **Claude-Abo** (PC und Cloud), **ChatGPT** (Ausführer, nur PC), **API-Schlüssel** (Anthropic, nur PC).
- Pro Abo-Konto ein Regler **„Ensemble darf nutzen: bis X % der Woche“** (10–100 %, Standard 90 %). Intern bleibt es
  die Wochenreserve (100 − X). Das 5-Stunden-Limit wird nur abgewartet.
- Cloud pro Claude-Konto:
  - Status der Routine (eingerichtet, getestet, gesperrt bis …).
  - „Cloud-Starts pro Tag“ (Standard 5, passend zu Pro). Ensemble zählt die Starts über alle Geräte im Repo.
- Verteilung wie bisher: Nacheinander, nach Anteil oder Abos zuerst. Die Liste zeigt die Reihenfolge immer und lässt
  sie verschieben.
- Rollen in der Liste: Claude = „Denkt und plant“ (mit ChatGPT) oder „Macht alles“ (ohne). ChatGPT = „Führt aus“.
- Verbrauchsdaten:
  - Der PC fragt die Limits der Claude- und ChatGPT-Konten ab und teilt sie über das Repo.
  - In der Cloud sieht Ensemble den Verbrauch nur so frisch wie die letzte PC-Abfrage. Die Karte zeigt deshalb
    „Stand: …“.
  - Ein 429 oder ein gemeldetes Limit sperrt das Konto sofort.
- „Nur arbeiten, wenn es Aufgaben gibt“: Der Check-in ist ab Werk aus (auch bei bestehenden eingebauten Routinen,
  solange der Nutzer ihn nie selbst eingeschaltet hat). Es gibt keine Leerlauf-Aufrufe. Wartende Cloud-Läufe kosten
  keine Tokens.

### 6. Sprachmodus

- **Bedienung:**
  - Der runde Sprachknopf im Eingabefeld öffnet den Sprachmodus als Vollbild: großer Orb, darunter was du sagst und
    was Claude sagt.
  - Zustände: hört zu (Ringe), denkt (Welle), spricht (Pulsieren), wartet auf die Cloud (gedimmt, „läuft in der Cloud,
    etwa 1–2 Minuten“).
  - Antippen unterbricht das Sprechen und hört wieder zu. Ein Knopf schaltet das Mikro stumm, X beendet.
- **Ablauf:**
  1. Zuhören, bis du eine Pause machst.
  2. Die Nachricht geht in den normalen Chat-Thread, markiert als gesprochen.
  3. Die Antwort wird satzweise vorgelesen, schon während sie entsteht.
  4. Danach hört der Modus wieder zu (freihändig, abschaltbar).
- **Gesprochene Nachrichten** bekommen im Prompt den Zusatz: kurz, natürlich, ohne Markdown, Listen oder Links. Fürs
  Vorlesen entfernt Ensemble trotzdem Markdown, Code und Links.
- **Handy:** Spracherkennung über das vorhandene Plugin, Sprachausgabe über `@capacitor-community/text-to-speech`
  (Android-Stimmen, Sprache de-DE).
- **PC:**
  - Spracherkennung mit Whisper (`@huggingface/transformers` mit `onnxruntime-node` im Hauptprozess, Modell
    `whisper-small`; „Schnell“ nimmt `whisper-base`).
  - Sprachausgabe mit Piper (Programm von GitHub, Stimme `de_DE-thorsten-medium`, weitere wählbar).
  - Beides wird nach einer Rückfrage einmalig geladen (etwa 350 MB) und läuft offline.
  - Das Mikro nimmt der Renderer auf, 16 kHz, eine einfache Pausenerkennung über die Lautstärke.
  - Ohne Download funktioniert die Systemstimme über speech-dispatcher als Notlösung.
- **Einstellungen „Sprache & Stimme“:** freihändig, Antworten im Chat vorlesen (aus), Stimme, Tempo, Erkennung
  schnell/genau (PC), Download-Status.

### 7. Sparsamkeit

- Zwei Modelle in den Einstellungen:
  - „Aufgaben und Planung“, Standard Opus 5.5.
  - „Chat und Sprache“, Standard Sonnet 5.5. Routinen wie der Morgen-Brief nutzen dieses.
- Check-in ab Werk aus. Websuche läuft nur noch über das Abo (PC, Cloud) oder über Codex.
- Die Cloud bekommt nur fehlende Gesprächsteile, nicht den ganzen Verlauf.

### 8. Kleinere Lücken

- Freigaben für Aufgaben, die vom Handy an den PC gingen, lassen sich am Handy beantworten. Die Entscheidung geht über
  das Repo an den PC, der sie bereits weiterreicht.
- Ergebnisdateien aus der Cloud lassen sich auf jedem Gerät öffnen (Download aus `files/`).

### 9. Nachträge vom 19.12. (zweite Rückmeldung)

- **Routinen eintragen wie bei Duet.** Neue Routine = ein großes Eingabefeld „Was soll Claude regelmäßig tun?“. Ein
  Satz wie „Fass mir jeden Freitag um 15 Uhr die Woche zusammen“ wird lokal (ohne Tokens) in Titel und Zeitplan zerlegt
  (täglich, werktags, Wochentage, „jeden Morgen“, „alle 2 Stunden“, „morgen um 9“, „am 24.12. um 18 Uhr“, Deutsch und
  Englisch). Darunter eine Vorschau-Karte mit dem Zeitplan als Satz, Chips zum Anpassen (Täglich · Werktags ·
  Wöchentlich · Alle … Stunden · Einmal, Uhrzeit, Wochentage) und „Nächster Lauf: Fr 15:00“. Dazu Vorlagen (Morgen-Brief,
  Wochenrückblick, Erinnerung, Nachrichten-Überblick). Die Liste zeigt Routinen als Karten mit Zeitplan-Satz, nächstem
  und letztem Lauf und Schalter. Wo sie laufen (PC oder Cloud), entscheidet Ensemble automatisch; eine Ausnahme pro
  Routine steht unter „Mehr“.
- **Aufgaben bis zum Ende, mit Prüfung.** Meldet der Agent eine Aufgabe als fertig, schickt Ensemble ihm in derselben
  Sitzung einen Prüfauftrag: Ergebnis gegen das Ziel prüfen, Fehlendes nachholen, Falsches korrigieren, dann knapp
  zusammenfassen. Erst danach gilt die Aufgabe als erledigt (Schritt „Geprüft“). Einstellung „Am Ende prüfen“
  (Standard an). Mit ChatGPT als Ausführer prüft Claude die Arbeit von ChatGPT; in der Cloud steht der Prüfschritt in
  `CLOUD.md` vor `done`.
- **Mehrere Claude-Abos wirken wie ein Claude.** Die Kontenseite zeigt einen Eintrag „Claude“ mit den Abos darunter
  (Prozent-Regler je Abo, Reihenfolge). Dass jedes Abo technisch einen eigenen Cloud-Zugang (Routine) braucht, sieht der
  Nutzer nur als gemeinsamen Status „Cloud bereit · 2 von 2 Abos“. Die Arbeit verteilt sich nach den Prozenten.
- **Einrichtung durch den lokalen Claude-Agenten.** `ensemble/EINRICHTUNG.md` beschreibt in einfachen, nummerierten
  Schritten alles, was ein Claude-Code-Agent auf dem PC des Nutzers tun muss: Ensemble installieren (fertiges Paket oder
  aus dem Quellcode bauen), Claude-Anmeldung prüfen, Repo anlegen (`gh repo create --private` oder Weblink), Token und
  Cloud-Routinen im Browser anlegen (Schritt für Schritt, mit dem, was nur der Mensch tun darf: Anmeldungen), dann eine
  Einrichtungsdatei schreiben. Ensemble liest sie mit `ensemble --setup <datei>` ein (Repo, GitHub-Token, pro Abo
  Routine-ID und -Token, optional Abo-Tokens aus `claude setup-token`), speichert die Geheimnisse im Schlüsselbund und
  löscht die Datei. In den Einstellungen zeigt „Einrichtung“ eine Checkliste mit dem Stand und einen Knopf
  „Anleitung für Claude kopieren“.

## Einrichtung aus Sicht des Nutzers

1. **PC:** Ensemble installieren, Claude-Abo hinzufügen (vorhandene Anmeldung oder `claude setup-token`).
2. **„Abgleich & Cloud“:**
   1. Repo anlegen (Link mit vorbefülltem Namen, privat).
   2. Token erstellen (Link, nur dieses Repo, Contents lesen und schreiben).
   3. Beides einfügen. Ensemble richtet das Repo ein.
3. **Pro Claude-Konto „In der Cloud arbeiten“:** dem Assistenten folgen (Routine im Web anlegen, ID und Token einfügen,
   testen).
4. **Handy:** Ensemble öffnen, „Mit PC verbinden“, QR-Code am PC scannen. Repo, GitHub-Token und Routine-Tokens kommen
   damit aufs Handy.
5. **Optional ChatGPT am PC:** Konto hinzufügen, „Mit ChatGPT anmelden“.

## Prüfen

- **Unit-Tests:**
  - GitHub-Speicher gegen einen nachgebauten GitHub-Server (Konflikte, 304, Claims).
  - Cloud-Postfach: Auftrag schreiben, Ergebnis anwenden, idempotent, Claim, toter Lauf, 429.
  - Planung „wo arbeiten“.
  - Prozent-Logik.
  - Satzzerlegung und Markdown-Bereinigung fürs Vorlesen.
  - Zustandsautomat des Sprachmodus.
  - Codex-Ereignisse.
  - Sperren im Denker-Modus.
- **Im Container:**
  - `cloud.mjs` gegen ein lokales Git-Repo als „origin“: start, next, progress, done, Herzschlag, Ende, Abbruch.
  - Piper und Whisper Ende-zu-Ende: Piper spricht einen deutschen Satz, Whisper erkennt ihn, Wortfehlerrate und Zeit
    messen.
  - Codex installieren und `--version` prüfen. Ohne Anmeldung geht keine echte Ausführung.
- **Nicht prüfbar hier:**
  - Echte Routine-Starts (braucht das Token des Nutzers).
  - Echte ChatGPT-Anmeldung.
  - Android-Stimme und -Mikro auf einem Gerät.
  - Echtes GitHub-Repo des Nutzers. Ich lege keine Repos an und schreibe nicht in fremde.
- **UI:** Screenshots der neuen Bildschirme im Browser-Build und Abgleich mit dem Claude-Stil.
- **Review:** ein fremder Agent sucht grobe Fehler, danach Selbst-Review Zeile für Zeile.

## Entscheidungen, die ich getroffen habe (zum Gegenlesen)

- Managed Agents und Memory Stores fliegen ganz raus, statt als Option zu bleiben. Das spart Code und Verwirrung. Ein
  späterer API-Weg ließe sich auf das Repo aufsetzen.
- Ein Lauf pro Konto bleibt wach und nimmt mehrere Aufträge an, statt pro Nachricht neu zu starten. Das schont das
  Tageskontingent von Pro.
- Ergebnisse kommen auf eigenen `claude/ensemble-<lauf>`-Zweigen zurück, nicht auf `main`. So gibt es keine Konflikte
  mit den Geräten, und die Routine braucht keine Sonderrechte.
- Werkzeuge aus der Cloud führt erst ein Gerät aus, mit denselben Prüfungen wie lokal.
- QR-Code für die Verbindung zum Handy (`@capacitor/barcode-scanner`, `qrcode`), statt lange Tokens abzutippen.
- Whisper im Hauptprozess mit nativem onnxruntime (schneller als im Browser). Der Build packt nur die Linux-Teile ein.
- Piper als Programm, weil es die beste freie deutsche Stimme hat.
- Codex über das offizielle SDK für Läufe und den App-Server nur zum Lesen der Limits.

## Offen für den Bau

- Genaues Layout des Codex-Pakets (Pfad des Programms), Konfigurationsschlüssel für MCP-Server in Codex.
- Ob `whisper-small` auf CPU schnell genug ist (Messung im Container entscheidet den Standard).
- Feinabstimmung der Pausenerkennung.
- Texte des Einrichtungsassistenten nach dem echten Ablauf in claude.ai (Namen der Felder können abweichen).
