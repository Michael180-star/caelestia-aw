# Ensemble

Ein Claude, der mitdenkt: Chat, Aufgaben, Routinen, Morgen-Brief, dein Tagesplan und Lernen, am PC und auf dem Handy.
Ensemble nutzt beliebig viele Claude-Abos und API-Schlüssel gemeinsam, hält sich an deine Limits und macht von selbst
weiter, sobald wieder etwas frei ist.

Ensemble ist ein privates Projekt und nicht von Anthropic.

## Installieren

Die fertigen Pakete baut GitHub Actions bei jedem Push (Reiter *Actions*, Lauf *Ensemble*, unten bei *Artifacts*).
In einem Fork muss Actions dafür einmal eingeschaltet werden.

| System | Datei | Installation |
| --- | --- | --- |
| Android | `Ensemble.apk` | Am einfachsten vom PC aus: *Einstellungen → Handy*, den Code mit der Kamera scannen, laden, installieren. Oder die Datei am Handy öffnen. |
| Arch Linux | `Ensemble-*.pacman` | `sudo pacman -U Ensemble-*.pacman` |
| Debian / Ubuntu | `Ensemble-*.deb` | `sudo apt install ./Ensemble-*.deb` |
| Jede Linux-Distribution | `Ensemble-*.AppImage` | `chmod +x Ensemble-*.AppImage` und starten |
| Windows | `Ensemble Setup *.exe` | Starten |

Ein Tag `ensemble-v*` hängt alle Pakete zusätzlich an ein Release.

**Neue Version:** genauso installieren, einfach über die alte. Chats, Plan, Einstellungen, Anmeldungen und Zugänge bleiben,
und an der Cloud-Routine ändert sich nichts.

## Erster Start

1. **PC:** Mit der E-Mail deines Claude-Abos anmelden. Ensemble lädt dafür Claude Code (etwa 300 MB) und öffnet den
   Browser. Weitere Abos meldest du genauso an.
2. **Abgleich & Cloud:** ein privates Repo `ensemble-daten` anlegen, ein Token nur für dieses Repo erstellen (Rechte:
   „Contents“ und „Pull requests“) und beides einfügen. Ensemble führt mit vorbefüllten Links durch.
3. **Pro Abo „In der Cloud arbeiten“:** in claude.ai eine Routine anlegen, ID und Token einfügen und testen. Dann
   arbeitet Ensemble weiter, wenn der PC aus ist. Mit ChatGPT geht das auch, siehe
   [ChatGPT in der Cloud](#chatgpt-in-der-cloud).
4. **Handy:** Am PC *Einstellungen → Handy* öffnen und den ersten Code mit der Handy-Kamera scannen. Er lädt die App.
   Danach in der App „Mit PC verbinden“ antippen und den zweiten Code scannen.

Schneller geht es mit Claude Code: unter *Einstellungen → Einrichtung* „Anleitung für Claude kopieren“ und in Claude
Code einfügen (oder [`EINRICHTUNG.md`](EINRICHTUNG.md) direkt nehmen). Claude erledigt, was im Terminal geht, sagt dir,
wo du selbst klicken musst, und schreibt eine Einrichtungsdatei, die `ensemble --setup <datei>` einliest und danach
löscht.

Schlüssel bleiben auf deinen Geräten: am PC verschlüsselt im Schlüsselbund des Systems (unter KDE Plasma KWallet, sonst
zum Beispiel `gnome-keyring`), auf Android im geschützten Speicher der App, an den andere Apps nicht herankommen. Das
Handy bekommt Repo-Token und Cloud-Zugänge über den Code vom PC. Abo-Anmeldungen bleiben am PC.

## Handy-App laden

Unter *Einstellungen → Handy* zeigt der PC einen QR-Code mit einem Download-Link. Die App liegt dafür als Entwurf in deinem
privaten Repo, der Link gilt nur ein paar Minuten und erneuert sich von selbst.

- **Was Android fragt:** Der Browser warnt vor jeder App, die nicht aus dem Play Store kommt („Trotzdem herunterladen“),
  und beim ersten Mal erlaubst du ihm, Apps zu installieren. Danach nicht mehr.
- **Neue Version:** denselben Code noch einmal scannen. Sie kommt über die alte, deine Daten bleiben.
- **Ohne Code:** „APK-Datei zeigen“ antippen und die Datei selbst aufs Handy kopieren.
- **Symbol:** Fehlt es auf dem Startbildschirm, hilft in der App *Einstellungen → Auf den Startbildschirm legen*.

## Anmeldung

- **Mit E-Mail:** Die Anmeldung macht das offizielle Claude Code in deinem Browser. Ensemble sieht weder Passwort noch
  Token.
- **Jedes Gerät für sich:** PC und Laptop melden sich einzeln an, auch mit demselben Abo. In Ensemble ist es trotzdem
  ein Konto, erkannt an der E-Mail. Steht bei einem Konto „Nur auf … angemeldet“, läuft dort noch eine ältere Version:
  Nach dem Update auf diesem Gerät wird daraus ein gemeinsames Konto.
- **Getrennt vom Terminal:** Meldest du dich in Claude Code ab oder um, bleibt Ensemble angemeldet. Skills, Plugins,
  Sitzungen und Verbindungen teilen sich beide weiterhin, auch die aus deinem Claude-Konto. Ausnahme: MCP-Server, bei
  denen du dich in Claude Code im Browser angemeldet hast. Diese Anmeldung gilt nur im Terminal.
- **Nach etwa 30 Tagen** beendet Claude eine Anmeldung von sich aus. Ensemble erinnert dich fünf Tage vorher, neu
  anmelden dauert einen Klick.
- **Kurze Störung:** Nimmt Claude die Anmeldung einmal nicht an, versucht es Ensemble nach 1, 5, 15 und 60 Minuten von
  selbst noch einmal.

## Dateien und Fotos

Zieh Dateien einfach ins Fenster, füg sie mit Strg+V ein oder nimm „Dateien anhängen“. „Foto machen“ öffnet am Handy die
Kamera-App, am PC die Webcam.

- **Wohin:** Im Chat landen sie bei deiner Nachricht, in einer offenen Aufgabe bei dieser Aufgabe, sonst legt Ensemble
  damit eine neue an. Das geht auch, während Claude schon daran arbeitet.
- **Bis zu 20 Dateien** auf einmal, jede höchstens 20 MB. Ordner und größere Dateien bleiben am PC, wo sie sind, und
  Claude bekommt ihren Pfad.
- **Claude arbeitet mit einer Kopie**, dein Original bleibt unverändert. Große Fotos verkleinert das Handy auf 2560
  Pixel, Text darauf bleibt lesbar.
- **Auf allen Geräten:** Mit Abgleich liegen die Dateien etwa 30 Tage in deinem privaten Repo, damit Handy, PC und Cloud
  sie öffnen können.

## Tagesplan und Wochenplan

Beide stehen links unter *Routinen*. Tipp unten ein, was ansteht, und hak es ab:

- **Einfach hinschreiben:** „Zahnarzt Do 15 Uhr“, „jeden Montag 18 Uhr Training“ oder nur „Referat vorbereiten“. Ensemble
  erkennt Tag, Uhrzeit, Dauer und Wiederholung. Was noch keinen Tag hat, landet im *Eingang*. Mehrere Zeilen werden
  mehrere Einträge.
- **Claude plant mit:** „Planen“ teilt den Tag oder die Woche ein. Oder du sagst im Chat, was sich geändert hat, und
  Claude räumt um. Schule und feste Termine bleiben stehen.
- **Vorlieben:** Sag Claude zum Beispiel, dass du lieber abends ins Gym gehst. Das merkt sich Ensemble für alle Geräte,
  nachlesen und ändern kannst du es unter *Plan einstellen*.
- **Jede Woche:** Die Routine „Wochenplanung“ teilt auf Wunsch die neue Woche von selbst ein.

### Schule, Tests und Kalender

Unter *Tagesplan → Plan einstellen* (oben rechts):

- **WebUntis:** Schule suchen, dann mit Passwort, mit dem Schlüssel aus deinem WebUntis-Profil (auch als QR-Code) oder über
  den iCal-Link verbinden. Stundenplan, Ausfälle und Tests kommen von selbst in den Plan.
- **Lernblöcke:** Vor jedem Test plant Ensemble Lernzeit ein, je nach Fach und Umfang auf die Tage davor verteilt.
- **Kalender:** Termine aus Google, Outlook oder iCloud über einen Link. Ensemble liest nur mit.

Zugangsdaten bleiben verschlüsselt auf deinen Geräten.

### Streak

Jeder Tag, an dem alles abgehakt ist, zählt. Nachholen geht bis 12 Uhr am nächsten Tag, Tage ohne Einträge schaden nicht.
Sieben geschaffte Tage geben einen *Streak-Schutz*, der einen verpassten Tag auffängt, höchstens zwei auf Vorrat. Mit der
Streak bekommen die kleinen Figuren neue Outfits. Ist abends noch etwas offen, erinnert dich Ensemble einmal.

## Lernen

Unter *Lernen* wird aus deinem Stoff ein Lernset mit kurzen Runden: Karten, Auswahl, Lückentexte, Paare, Sortieren,
Reihenfolgen, Rechnungen mit immer neuen Zahlen, Reaktionsgleichungen und Fragen, die du in eigenen Worten erklärst.

- **Lernset bauen:** „Neues Thema“ antippen und Folien, PDFs oder Fotos vom Heft dazugeben. Im Chat reicht „Bau mir ein
  Lernset zu …“. Ohne Unterlagen nimmt Claude, was in dem Fach üblich ist.
- **Was wackelt, kommt öfter:** Ensemble merkt sich jede Antwort und fragt wieder nach, kurz bevor du es vergisst. Steht
  ein Test an, kommt bis dahin alles noch einmal dran. Die Punkte beim Lernset zeigen, was schon sitzt.
- **Genauer erklären:** Zu jeder Frage kannst du bei Claude nachhaken, und deine eigenen Erklärungen prüft Claude auf
  Wunsch. Das zählt zu deinen Limits. Alles andere in einer Runde geht ohne Claude und ohne Internet.
- **Probetest:** bis zu 20 Fragen ohne Hilfe, die Lösungen kommen am Ende.
- **Falsche Frage:** „Frage stimmt nicht“ antippen, dann bessert Claude sie aus. Fragen kannst du auch selbst ändern.
- **Im Plan:** Tests aus WebUntis stehen beim Fach. Ein Lernblock im Tagesplan öffnet gleich die passende Runde, und eine
  fertige Runde zählt für die Streak.

Wie ein gutes Lernset aussieht, steht in [`LERNEN.md`](src/core/learn/assets/LERNEN.md). Claude und ChatGPT halten sich
daran, am PC und in der Cloud. Deine Wünsche dazu gehen vor: Sag sie im Chat oder trag sie unter *Lernen → So baut Claude
Lernsets* ein.

### Stoff aus Teams

Am PC unter *Lernen → Fach aus Teams holen*:

1. Im Fenster mit dem Schulkonto anmelden. Das Passwort geht direkt an Microsoft, Ensemble sieht es nicht.
2. In Teams das Fach öffnen, zu „Dateien“ gehen, „In SharePoint öffnen“ wählen und den Ordner mit dem Stoff öffnen.
3. Oben auf „Diesen Ordner nehmen“ klicken und aussuchen, was ins Lernset soll.

Ensemble liest nur mit und sagt dir, wenn neue Dateien da sind. „Einbauen“ macht Fragen daraus. Videos und
OneNote-Notizbücher kann Claude nicht lesen. Sperrt deine Schule den Zugriff, lädst du die Dateien herunter und ziehst sie
ins Fenster. Was du einbaust, liegt wie jede andere Datei etwa 30 Tage in deinem privaten Repo.

## Konten und Limits

- **Verteilung:** erst die Abos, nach Anteil oder in fester Reihenfolge (Konten & Limits).
- **Wochenreserve:** pro Abo einstellbar, wie viel Prozent des Wochenlimits übrig bleiben.
- **5-Stunden-Limit:** Ensemble wechselt zum nächsten Konto oder wartet und macht danach von selbst weiter.
- **Budgets:** pro API-Schlüssel ein Tages- und Monatsbudget, dazu ein Budget pro Aufgabe und pro Routine.

### Sparsam arbeiten

Das Limit soll für die Arbeit draufgehen, nicht fürs Drumherum. Der Schalter *Einstellungen → Sparsam arbeiten* ist ab
Werk an:

- **Kleines Gepäck:** Claude bekommt nur mit, was der Auftrag braucht. Verbindungen, Plugins und Browser kommen dazu,
  sobald er sie braucht.
- **Cloud:** Abholen, Melden und Warten erledigt Ensemble selbst, ohne dass Claude dafür rechnet. Ein Lauf bleibt danach
  noch 45 Minuten offen und nimmt neue Nachrichten an.
- **Nach einer Pause** liest Claude nicht den ganzen Verlauf neu, sondern fängt mit einer kurzen Zusammenfassung an.
- **Routinen** mit Plan und Stand im Gepäck brauchen einen einzigen Aufruf. Steht beim Check-in nichts an, läuft er gar
  nicht erst.
- **Denkstufe bei Aufgaben:** ab Werk *Mittel*. Höher ist gründlicher und kostet mehr.

*Konten & Limits → Wofür deine Token draufgehen* zeigt die letzten sieben Tage nach Chat, Aufgaben und Routinen und was am
meisten gebraucht hat. Bei einer einzelnen Antwort steht die Zahl unter den Zwischenschritten, bei einer Aufgabe in den
Details.

## ChatGPT als Ausführer

Mit einem ChatGPT-Abo übernimmt ChatGPT die Handarbeit: Claude plant und prüft, ChatGPT führt aus. Am PC sind das
Befehle, Dateien und der Browser, in der Cloud ganze Teilaufgaben. Das spart Claude-Limit.

- **Am PC einrichten:** Konten & Limits → Konto hinzufügen → ChatGPT → „Bei ChatGPT anmelden“. Beim ersten Mal lädt
  Ensemble das offizielle Codex von OpenAI (etwa 160 MB) und öffnet die Anmeldung im Browser.
- **Limits:** 5 Stunden und Woche wie bei den Claude-Abos, mit eigener Wochenreserve.
- **Am Limit:** Claude macht allein weiter, oder Ensemble wartet. Das stellst du unter Konten & Limits bei ChatGPT ein.
- **„Immer fragen“:** Dann macht Claude am PC alles selbst.

### ChatGPT in der Cloud

Mit ChatGPT Plus oder höher arbeitet ChatGPT auch, wenn der PC aus ist. Claude und ChatGPT reden dabei über dein privates
Repo: Für jeden Auftrag öffnet Ensemble einen Pull Request, ChatGPT antwortet mit einem Kommentar, Ensemble übernimmt die
Antwort und schließt den Pull Request.

- **Teilaufgaben:** Claude gibt in der Cloud passende Teile einer Aufgabe an ChatGPT ab und prüft das Ergebnis.
- **Einspringen:** Ist bei allen Claude-Abos nichts mehr frei, beantwortet ChatGPT den Chat und übernimmt Aufgaben und
  Routinen. Abschalten kannst du das unter Konten & Limits.
- **Einrichten:** Konten & Limits → ChatGPT → „In der Cloud arbeiten“, am PC oder am Handy. Vier Schritte, einmal für alle
  Geräte: dem GitHub-Token „Pull requests“ erlauben, GitHub in ChatGPT verbinden, dort eine Aufgabe mit dem fertigen Text
  anlegen, testen.
- **Was ChatGPT sieht:** alles, was im Repo `ensemble-daten` liegt, also Chats, Plan und Gedächtnis.
- **Limits:** ChatGPT rechnet die Arbeit in der Cloud auf dasselbe Limit an wie Codex am PC. Ensemble hält deine Reserve
  ein, solange es den Stand kennt. Den liest nur der PC aus.
- **Keine Antwort:** Fängt ChatGPT 30 Minuten lang nicht an, geht der Auftrag an ein anderes Konto und ChatGPT macht
  fünf Stunden Pause. Meistens wartet dann in ChatGPT unter „Geplant“ eine Freigabe.

## Gedächtnis

Was Claude über dich weiß, liegt in vier Themen (Profil, Vorlieben, Arbeitsweise, Notizen) und gilt für alle Konten und
Geräte. Mit Cloud wird es zwischen PC und Handy abgeglichen. Unter *Gedächtnis* kannst du alles lesen, ändern oder aus
Claude Code und anderen Claude-Konten übernehmen.

## Diktieren und Sprachmodus

Das Mikrofon im Eingabefeld schreibt mit, was du sagst. Du liest es durch, änderst es und schickst es selbst ab. Das geht
auch im Tagesplan.

Der runde Knopf im Eingabefeld öffnet den Sprachmodus: Du sprichst, Claude antwortet laut, danach hört Ensemble wieder
zu. Antippen unterbricht, das Mikrofon lässt sich stummschalten. Gesprochene Nachrichten stehen mit Mikrofon-Symbol im
Chat.

Der Text erscheint schon, während du sprichst, und wird am Ende des Satzes noch einmal geprüft. Denkpausen schneiden das
Diktat nicht ab.

- **Deutsch** versteht Ensemble mit einem eigenen Modell, das in der App liegt (TinyASR, 80 MB). Es läuft auf dem Gerät,
  braucht kein Internet, und deine Stimme verlässt das Gerät nicht. Namen und englische Wörter trifft es nicht immer.
- **Handy:** Gesprochen wird mit der Stimme von Android. Andere Sprachen als Deutsch erkennt Android. Willst du auch
  Deutsch lieber von Android erkennen lassen, gibt es dafür den Schalter *Mit Android zuhören*.
- **PC:** Für die Stimme im Sprachmodus lädt Ensemble einmalig Piper, etwa 90 MB, für Englisch zusätzlich ein Modell mit
  70 MB. Danach läuft alles offline.
- **Einstellungen → Sprache & Stimme:** freihändig, Antworten im Chat vorlesen, Stimme, Tempo.

Das deutsche Modell ist [TinyASR](https://huggingface.co/TelegramMessenger/TinyASR) in der Fassung
[für die ONNX Runtime](https://huggingface.co/csukuangfj/sherpa-onnx-tiny-asr-zipformer-de-int8), Lizenz GPL-3.0. Die
Lizenztexte liegen in der App unter [`assets/licenses`](android/app/src/main/assets/licenses).

## Am PC

- **Bildschirm sehen:** Claude macht bei Bedarf ein Bildschirmfoto, abschaltbar unter *Einstellungen*. Unter KDE Plasma
  läuft das über Spectacle, unter Hyprland und Sway über `grim`, sonst über das System.
- **Browser im Hintergrund:** Für Webseiten, Anmeldungen und Formulare hat Claude einen eigenen Browser mit eigenem
  Profil, deine Browserdaten bleiben unberührt. Ensemble nimmt Chrome oder ein vorhandenes Chromium, sonst lädt es
  Chromium unter *Dieser PC* nach (etwa 400 MB). Mit *Browser sichtbar* kannst du zuschauen oder selbst übernehmen.
- **Du bist dran:** Muss etwas von dir selbst kommen (anmelden, Captcha), übergibt Claude und wartet, bis du auf
  *Fertig* tippst.
- **Selbst anpassen:** Auf Wunsch ändert Claude Aussehen und Ton, ergänzt Regeln, vergisst Überholtes und baut sich
  neue Fähigkeiten als Plugin. Was es gebaut hat, steht unter *Verbindungen* und lässt sich dort löschen; bringt ein
  Plugin mehr als Skills mit, lädt es erst, wenn du es dort erlaubst. Regeln entfernen, Anweisungen, Konten, Budgets
  und Berechtigungen stellst nur du ein.

## Tastenkürzel

In KDE Plasma unter *Systemeinstellungen → Tastatur → Kurzbefehle* einen neuen Befehl anlegen und eine Taste wählen:

```sh
ensemble --toggle
```

Unter Hyprland: `bind = SUPER, A, exec, ensemble --toggle`. `--toggle` zeigt oder versteckt das Fenster, `--hidden`
startet Ensemble nur im Tray.

## Entwickeln

```sh
npm ci
npm run dev          # Oberfläche im Browser
npm run electron:dev # Desktop-App
npm test
npm run dist:linux   # AppImage, pacman, deb in release/, pacman braucht bsdtar
npm run android:apk      # Handy-App zum Testen, braucht Node 24, JDK 21 und das Android-SDK
npm run android:release  # Handy-App zum Weitergeben, vor dist:linux bauen: Sie liegt dann in den PC-Paketen
```
