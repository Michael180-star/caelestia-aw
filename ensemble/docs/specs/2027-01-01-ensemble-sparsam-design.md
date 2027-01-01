# Ensemble 0.9 – Sparsam, besser hören, einfach drüber installieren

Stand: 1.1.2027 · Grundlage: Nachricht vom 1.1. (Spracherkennung, Update, Token-Effizienz), Messungen mit dem echten
Claude Code 2.1.354 gegen einen nachgebauten Server, Hörtest mit 120 deutschen Aufnahmen

## Absicht

Ensemble verbraucht zu viel vom Limit, und zwar fürs Reden über das Repository statt für die Arbeit. Das muss weg, sonst
ist der normale Chat die bessere Wahl. Dazu kommt eine Spracherkennung, mit der man nichts anfangen kann. Und das Update
darf nichts kosten: drüber installieren, fertig.

## Was heute passiert (gemessen)

„Einheiten“ sind Eingabe-Tokens nach Gewicht: gelesen aus dem Zwischenspeicher ×0,1, geschrieben ×1,25 (5 Minuten) oder
×2 (1 Stunde), sonst ×1.

| Weg | 0.8 | Grund |
| --- | --- | --- |
| Cloud, eine Chat-Nachricht | rund 200.000 | 7 bis 8 Modellaufrufe nur fürs Abholen, Melden und Warten, jeder mit rund 70.000 Tokens Gepäck |
| PC, erste Nachricht | 34.900 | volles Claude Code mit allen Werkzeugen, Stunden-Speicher zum doppelten Preis, eigener Aufruf für einen Titel |
| PC, Nachricht nach einer Pause | wie die erste, plus ganzer Verlauf | der Hauptchat fängt nie neu an |
| Brief, Check-in, Woche | 2 bis 3 Aufrufe | Claude muss den Plan erst holen; läuft auch, wenn nichts ansteht |

## Ziele

1. **Null Modellaufrufe fürs Drumherum.** Abholen, Melden, Warten, Zwischenschritte und Weiterreichen macht Code.
2. **Kleines Gepäck.** Jede Sitzung bekommt nur, was der Auftrag braucht. Alles andere kommt auf Abruf.
3. **Nichts geht verloren.** Verbindungen, Plugins, Browser, Unter-Agenten, Endkontrolle bei Aufgaben, ChatGPT in der Cloud
   und alle Werkzeuge funktionieren weiter.
4. **Update ohne Handgriff.** Keine neue Anmeldung, kein neuer Token, keine Änderung an der Routine bei Claude. Geräte mit
   0.8 und 0.9 dürfen gleichzeitig laufen.
5. **Spracherkennung, die versteht.** Auf dem Gerät, ohne Tokens, mit Satzzeichen, am Handy ohne Download.
6. **Verbrauch sichtbar.** Echte Zahlen pro Antwort und pro Tag, getrennt nach Chat, Aufgaben und Routinen.

## Nicht-Ziele

- Ein anderer Weg in die Cloud. Alles andere als Routinen braucht gekaufte Tokens oder einen eigenen Server.
- Die Spracherkennung aus der Claude-App. Es gibt sie nur in den Programmen von Anthropic, eine Schnittstelle dafür gibt es
  nicht.
- Billigere Modelle hinter dem Rücken des Nutzers. Welches Modell arbeitet, bleibt eine Einstellung.

## Cloud

Das Repository bleibt der Briefkasten. Neu ist, wer ihn leert: nicht mehr Claude, sondern Hooks von Claude Code, die
Ensemble über `.claude/settings.json` mitliefert. Sie laufen vor, während und nach Claudes Antwort und kosten nichts.

- **Vor der Antwort** (`UserPromptSubmit`): `cloud.mjs hook prompt` liest die Lauf-Kennung, wartet auf den Auftrag und legt
  Systemanweisungen, Werkzeugliste und Auftrag direkt ins Gespräch. Ein Hook darf höchstens 10.000 Zeichen liefern, darum
  teilen sich vier Hooks den Text in der richtigen Reihenfolge. Was darüber hinausgeht, steht in einer Datei. Kommt gar
  kein Auftrag, endet die Sitzung ohne einen einzigen Modellaufruf.
- **Während der Arbeit** (`PostToolUse`): Lebenszeichen, Zwischenschritte aus dem, was Claude gerade tut, neue Nachrichten
  und Abbruch.
- **Nach der Antwort** (`Stop`): Die Antwort selbst ist das Ergebnis. Der Hook speichert sie mit den Verbrauchszahlen,
  wartet kostenlos auf den nächsten Auftrag und gibt ihn in derselben Sitzung weiter. Bei Aufgaben verlangt er vorher
  einmal die Endkontrolle; passt alles, antwortet Claude nur mit `PASST` und die Antwort bleibt, wie sie war. Auf eine
  Antwort von ChatGPT wartet ebenfalls der Hook.

Das Gepäck schrumpft über dieselbe Datei: ein eigener kurzer Agent statt des großen Systemprompts, sechs Werkzeuge,
Verbindungen aus, 5-Minuten-Speicher, mittlere Denkstufe.

**Verbindungen auf Abruf.** Es gibt zwei Fassungen der Einstellungsdatei, `schlank` und `voll`. Vor dem Start schreibt die
App die passende ins Repository, falls sie nicht schon dort liegt. „Voll“ gilt, wenn der Auftrag nach einer Verbindung
klingt (Mails, Drive, Notion …). Merkt Claude es erst selbst, antwortet es mit `VERBINDUNGEN:`, und die App startet den
Auftrag sofort noch einmal in „voll“.

**Länger erreichbar.** Warten kostet nichts mehr, deshalb bleibt ein Lauf 45 statt 10 Minuten offen. Das spart Starts, von
denen es nur wenige am Tag gibt. Ist das Gespräch eines Laufs sehr groß geworden oder läuft er „voll“, endet er früher,
weil ein frischer Start dann billiger ist.

**Rückfall.** Laufen die Hooks aus irgendeinem Grund nicht, liest Claude wie bisher `CLOUD.md` und arbeitet mit den alten
Befehlen. Auch eine Einstellungsdatei, die der Nutzer selbst angelegt hat, bleibt unangetastet und führt auf diesen Weg.

**Dokumente.** Die Anleitungen für Word, PowerPoint, Excel und PDF liegen in der Cloud als Dateien bereit. Statt der ganzen
Liste aller Skills nennt der Hook bei passenden Aufträgen nur den Pfad.

**Webseiten.** `cloud.mjs web <adresse>` liefert den lesbaren Text einer Seite statt des rohen HTML.

## PC

- **Schlanke Sitzung** für Chat, Aufgaben und Routinen: eigener Systemprompt, sechs eingebaute Werkzeuge, Ensemble-Werkzeuge
  direkt geladen, keine Plugins, keine Verbindungen, 5-Minuten-Speicher, kein Titel-Aufruf. Seltene Werkzeuge holt Claude
  über die Werkzeugsuche nach, das lässt den Speicher heil. Gemessen: 8.200 statt 34.900 Einheiten für die erste Nachricht.
- **Volle Sitzung auf Abruf:** Das Werkzeug `load_extensions` startet dieselbe Sitzung mit Browser, Verbindungen, Plugins,
  Skills und Unter-Agenten neu. Seine Beschreibung nennt, was es gibt. Klingt der Auftrag von Anfang an danach, startet
  Ensemble gleich voll.
- **Frisch statt schwer:** Ist die letzte Antwort länger als fünf Minuten her und der Verlauf groß, fängt eine neue Sitzung
  mit einer kurzen Zusammenfassung an. Sonst läuft die alte weiter.
- **Stand in der Nachricht:** Die Uhrzeit steht in jeder Nachricht, der Plan der nächsten sieben Tage nur, wenn die Worte
  danach klingen. Im Systemprompt steht nichts davon. Der bleibt dadurch gleich (wichtig für den Speicher), und Claude weiß
  immer, wie spät es ist.
- **Denkstufe:** Chat und Routinen mittel, Aufgaben wie eingestellt, ab Werk mittel statt hoch.
- **Endkontrolle** bleibt Pflicht, antwortet aber nur mit `PASST`, wenn nichts zu ändern ist.

Ein Schalter „Sparsam arbeiten“ (ab Werk an) schaltet beides, Cloud und PC, auf das alte Verhalten mit allem im Gepäck
zurück.

## Routinen

Code entscheidet zuerst, ob es etwas zu sagen gibt. Check-in ohne Offenes: kein Aufruf. Brief und Wochenplan bekommen Plan,
Tests, offene Aufgaben und Reste von gestern gleich mit und brauchen einen Aufruf.

## Spracherkennung

Hörtest mit denselben 40 deutschen Aufnahmen für jedes Modell (20 vorgelesen, 20 frei gesprochen). Fehler in Prozent der
Wörter:

| | vorgelesen | frei gesprochen | Größe |
| --- | --- | --- | --- |
| Ensemble 0.8 am PC (Whisper small) | 11,4 | 13,9 | 512 MB |
| **TinyASR Deutsch, 8 Bit** | **6,7** | **9,9** | 80 MB |
| Parakeet Ultra, 8 Bit | 5,4 | 11,9 | 672 MB |
| Parakeet Redux, 4 Bit | 8,0 | 12,2 | 389 MB |
| Parakeet v3, 8 Bit | 8,8 | 12,4 | 672 MB |

TinyASR ist so gut wie ein achtmal so großes Modell, rechnet fünfmal so schnell und braucht ein Viertel des
Arbeitsspeichers. Deshalb gibt es nur dieses eine Modell, auf beiden Geräten dasselbe. Am Handy nutzte 0.8 die Erkennung
von Android. Laut Modellkarte von TinyASR macht Googles Erkennung auf dem Gerät bei deutschen Testaufnahmen 13,6 %
Fehler, TinyASR 7,7 %.

- **Handy:** Das Modell steckt in der App. Kein Download, kein Netz nötig. Die Erkennung von Android bleibt für andere
  Sprachen als Deutsch, als Rückfall, falls das Modell auf einem Gerät nicht läuft, und als Schalter in den Einstellungen.
- **PC:** Die Handy-App liegt dem PC-Paket ohnehin bei, das Modell wird von dort gelesen. Englisch lädt Ensemble nach. Die
  alten Whisper-Dateien löscht Ensemble, sobald das neue Modell einmal gelaufen ist.
- **Mitlesen:** Beide Geräte teilen sich dieselbe Logik (`src/core/voice/follow.ts`). Der Text erscheint beim Sprechen. Am
  Ende hört das Modell den ganzen Satz noch einmal, damit Zusammenhang und Satzzeichen stimmen. Im Sprachmodus gilt ein
  ganzer Satz nach 0,9 s Stille als fertig, ein angefangener erst nach 2,2 s.
- **Aufnahme zuerst:** Die Aufnahme beginnt beim Antippen, das Modell lädt daneben (am PC rund 2 s). So geht nichts
  verloren.
- **Claudes eigene Spracherkennung** gibt es nur in den offiziellen Programmen (`/voice` in Claude Code, Mikrofon in der
  App). Das Agent SDK bietet keinen Zugang dazu.

## Verbrauch

Jede Antwort bringt ihre Zahlen mit: am PC aus dem Ergebnis des Agent SDK, in der Cloud aus dem Protokoll der Sitzung.
Einstellungen → „Verbrauch“ zeigt die letzten sieben Tage nach Chat, Aufgaben und Routinen und wie viel davon aus dem
Zwischenspeicher kam. An einer Antwort steht die Zahl unter den Zwischenschritten, an einer Aufgabe in den Details.

## Update

- Gleicher Paketname, gleiche Signatur, höhere Nummer: Android und die Linux-Pakete ersetzen die App und lassen alle Daten,
  Anmeldungen und Tokens stehen.
- Die neuen Cloud-Dateien schreibt das erste Gerät mit 0.9 selbst ins Datenrepo. Der Text in der Routine bleibt gleich.
- Neue Einstellungen bekommen neue Namen. Ein Gerät mit 0.8 übersieht sie, statt sie zu überschreiben.

## Ergebnis (gemessen)

Dieselben Abläufe mit 0.8 und 0.9, echtes Claude Code gegen den nachgebauten Server, in Modellaufrufen und Einheiten:

| Ablauf | 0.8 | 0.9 |
| --- | --- | --- |
| Cloud, drei Chat-Nachrichten | 14 Aufrufe, 68.400 | 4 Aufrufe, 10.300 |
| Cloud, eine Aufgabe mit vier Arbeitsschritten und Endkontrolle | 10 Aufrufe, 74.500 | 6 Aufrufe, 21.200 |
| PC, sechs Chat-Nachrichten, dazwischen 75 Minuten Pause | 9 Aufrufe, 86.700 | 6 Aufrufe, 20.000 |
| PC, eine Aufgabe mit vier Arbeitsschritten und Endkontrolle | 8 Aufrufe, 58.700 | 6 Aufrufe, 18.700 |
| PC, Morgen-Brief | 4 Aufrufe, 42.100 | 1 Aufruf, 8.600 |
| Check-in, wenn nichts ansteht | jedes Mal ein Lauf | kein Aufruf |

In einer echten Cloud-Sitzung kommen bei 0.8 rund 70.000 Tokens Gepäck von Claude Code pro Aufruf dazu, die der
nachgebaute Server nicht kennt. Der Abstand ist dort eher größer.

Update von 0.8 auf 0.9 mit den fertigen Paketen: Zwei angemeldete Konten, Chat, Plan, Lernset und Repo bleiben, niemand
muss sich neu anmelden, und ein Gerät mit 0.8 im selben Repo überschreibt die neuen Cloud-Dateien nicht. Diktieren läuft im
fertigen PC-Paket mit dem Modell aus der beiliegenden Handy-App.

## Grenzen

- Die Zahlen sind mit dem echten Claude Code gemessen, aber ohne echte Cloud-Sitzung. Wie viel Anthropic dort selbst noch
  dazulegt, weiß man erst nach dem ersten echten Lauf; die Anzeige „Verbrauch“ macht es sichtbar.
- Namen und englische Wörter mitten im deutschen Satz bleiben für das kleine Modell schwer.
- Das nachgebaute Handy ist zu langsam, um sein Mikrofon rechtzeitig abzufragen, und liefert der App nur Stille. Dieselben
  Klassen mit dem Android-Modell haben dort stattdessen eine echte Aufnahme aus einer Datei bekommen und fehlerfrei erkannt.
