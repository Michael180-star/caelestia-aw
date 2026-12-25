# Ensemble 0.6 – Tagesplan, Wochenplan, Streak, App per QR-Code

Stand: 25.12.2026 · Grundlage: Nachricht zum Kalender (19.12.), Nachricht zu Tagesplan, Wochenplan, QR-Code, Streak und
Diktieren (25.12.), Recherche zu WebUntis, Android-Installation und GitHub-Downloads

## Absicht

Der Nutzer will seinen Alltag planen, ohne sich um den Plan zu kümmern. Er trägt schnell ein, was ansteht, hakt ab, und
Claude ordnet den Rest: Schule steht fest, vor Tests kommt rechtzeitig Lernzeit in den Plan, Vorlieben (Gym lieber
abends) gelten von selbst. Damit er dranbleibt, wird daraus ein Spiel: Jeder Tag, an dem alles erledigt ist, verlängert
die Streak. Und die App soll so aufs Handy kommen, wie er es erwartet: Code scannen, herunterladen, Symbol antippen.

## Ausgangslage

- Es gibt Aufgaben (Arbeit, die Claude erledigt) und Routinen (Claude tut etwas regelmäßig). Für das, was der Nutzer
  selbst tun muss, gibt es keinen Ort.
- Claude kennt weder Stundenplan noch Tests.
- Der QR-Code am PC ist der Kopplungscode. Mit der Kamera-App gescannt zeigt er nur Text. Die App selbst kommt als Datei
  über den Chat aufs Handy.
- Am PC fehlt neben dem Sprachmodus der Diktierknopf, solange die Spracherkennung nicht geladen ist.
- Nach einem Logout im Terminal zeigt die Konten-Seite bis zu fünf Minuten lang „Bereit“, auch nach „Aktualisieren“.

## Ziele

1. **Tagesplan** und **Wochenplan** als eigene Einträge in der linken Leiste, direkt unter „Routinen“, mit einem
   Schalter „Tag | Woche“ in der Ansicht.
2. **Eintragen in einem Satz**, getippt oder diktiert: „Zahnarzt Do 15 Uhr“, „jeden Montag Training 18 Uhr“,
   „Mathe-Test am Donnerstag“. Das versteht Ensemble selbst, sofort und ohne Limits zu verbrauchen.
3. **Claude plant mit:** im Chat, im Sprachmodus, über den Knopf „Planen“, im Morgen-Brief und auf Wunsch jeden Sonntag.
   Er kennt Schule, Tests, feste Termine und Vorlieben, verschiebt nur Verschiebbares und sagt, was er geändert hat.
4. **Schule kommt von allein:** Stundenplan, Entfall und Tests aus WebUntis, dazu beliebige Kalender-Links.
5. **Rechtzeitig lernen:** Vor jedem Test legt Ensemble Lernblöcke in den Plan.
6. **Streak** links in der Leiste, mit Streak-Schutz nach je sieben Tagen, Meilensteinen und einer kleinen Feier.
7. **App per QR-Code:** Kamera auf den Code, herunterladen, installieren, Symbol auf dem Startbildschirm.
8. **Diktieren neben dem Sprachmodus**, auf jedem Gerät immer sichtbar.

## Nicht-Ziele

- Hausaufgaben und Nachrichten aus WebUntis, Einträge in WebUntis oder in fremden Kalendern ändern.
- Ranglisten, Freunde, Punkte-Shop. Das Spiel gehört dem Nutzer allein.
- Automatische Updates der Handy-App. Neue Versionen kommen über denselben QR-Code.
- Eine Veröffentlichung im Play Store oder auf einer öffentlichen Seite.

## Anti-Ziele (wäre ein Fehlschlag, auch wenn es läuft)

- Der Plan macht Arbeit: Pflichtfelder, Kategorien, Uhrzeiten, die niemand braucht.
- Claude verschiebt Schule oder einen Zahnarzttermin, oder ändert den Plan, ohne es zu sagen.
- Die Streak bricht wegen eines Abgleichfehlers, einer Zeitzone oder weil das Handy offline war.
- Zugangsdaten für WebUntis oder GitHub landen in einem Link, im Datenrepo oder in einem QR-Code, den die Kamera-App
  öffnet.
- Ein Ausfall von WebUntis löscht den Stundenplan oder sperrt das Schulkonto durch wiederholte Fehlversuche.

## Rahmen aus der Recherche

- **WebUntis** hat keine offene Schnittstelle für Schüler. Die Web-Oberfläche und die App benutzen aber stabile Wege, die
  mehrere freie Programme seit Jahren nutzen: Schulsuche, Anmeldung mit Benutzername und Passwort oder mit dem
  App-Schlüssel aus dem Profil (geht auch bei Microsoft- oder Schulkonten), Stundenplan und Tests als JSON. Untis hat für
  2027 eine neue, strengere Schnittstelle angekündigt. Darum steckt alles in einer Datei, und der Kalender-Link ist der
  zweite Weg.
- **Android** erlaubt Apps außerhalb des Play Stores. Einmalig fragt es nach der Erlaubnis für den Browser. Die neue
  Entwickler-Prüfung gilt seit 30.09.2026 nur in Brasilien, Indonesien, Singapur und Thailand und soll 2027 weltweit
  kommen; für Schüler und Hobby gibt es dafür ein kostenloses Konto mit begrenzter Geräteanzahl.
- **Chrome auf Android** warnt vor Downloads über `http` und bei APK-Dateien allgemein. `https` ist also Pflicht, die
  APK-Rückfrage bleibt.
- **GitHub** gibt für Release-Dateien in privaten Repos signierte Links aus, die ohne Anmeldung wenige Minuten gelten.
  Das vorhandene Token (Inhalte lesen und schreiben) reicht für Entwürfe und deren Dateien.
- **Launcher** legen Apps aus dem Browser nicht von allein auf den Startbildschirm. Eine App darf es aber anbieten, und
  Android fragt dann einmal nach.

## Ansätze

| Frage | Möglichkeiten | Entscheidung |
|---|---|---|
| Wer versteht Einträge? | Claude für jeden Satz · eigener Parser | **Eigener Parser**, sofort und kostenlos. Lange oder mehrteilige Texte gehen auf Knopfdruck an Claude. |
| Wie greift Claude zu? | Ein Werkzeug pro Handgriff · eine Liste von Änderungen | **`list_plan` und `change_plan` mit einer Liste.** Eine Woche umplanen ist ein Aufruf statt fünfzehn. |
| Wo liegt die Schule? | Nur auf dem Gerät · im Datenrepo | **Datenrepo**, damit Handy, PC und Cloud dasselbe sehen. Zugangsdaten bleiben auf dem Gerät. |
| Streak | aus allen Einträgen jedes Mal neu berechnen · pro Tag festschreiben | **Pro Tag festschreiben** („geschafft“ schlägt „verpasst“), Zahl und Schutz daraus berechnen. |
| App aufs Handy | Server im WLAN · öffentliche Release-Seite · private Release-Datei mit signiertem Link | **Private Release-Datei.** WLAN hieße `http`-Warnung und Firewall, öffentlich hieße veröffentlichen. |

## Architektur

```
 Handy                                   PC                                      Cloud (Routine)
 ─────                                   ──                                      ───────────────
 Tagesplan · Wochenplan · Streak         Tagesplan · Wochenplan · Streak         list_plan   liest state/plan, feeds
 Eingabe · Diktat                        Eingabe · Diktat · Ziehen               change_plan wird vorgemerkt, ein Gerät
 WebUntis / Kalender holen ─┐            WebUntis / Kalender holen ─┐                         führt es aus
 Hintergrund: Erinnerung    │            Handy-App als Release-Datei │
                            ▼                                        ▼
               privates Repo: state/plan/<monat>.json · state/series.json · state/feeds/<id>.json · state/streak.json
```

### 1. Daten

- **Eintrag** (`PlanItem`): Titel, Notiz, Tag oder kein Tag (Eingang), Tageszeit (`morning`, `afternoon`, `evening` oder
  offen), Uhrzeit, Dauer, Art (`todo`, `study`, `test`), „fest“, erledigt am, von wem (`me`, `claude`, `auto`),
  verpasste Tage (`slips`), Bezug auf Test oder Serie. Tage sind Texte `JJJJ-MM-TT`, damit Zeitzonen nichts verschieben.
- **Serie** (`PlanSeries`): dasselbe mit Wochentagen, erstem und letztem Tag. Ein Termin der Serie entsteht erst, wenn er
  abgehakt, verschoben oder gelöscht wird, und hat die feste Kennung `<serie>@<tag>`. So legen zwei Geräte nie zwei an.
- **Schule und Kalender** (`Feed`): Ereignisse (Stunde, Termin, Test) mit Tag, von, bis, Titel, Ort, Zustand (normal,
  entfällt, geändert, zusätzlich), dazu Ferien und Zeitpunkt des Abrufs.
- **Streak**: pro Tag `kept` oder `missed`.
- Einträge liegen nach Monat der Anlage im Repo und werden wie alles andere einzeln zusammengeführt (neuer gewinnt,
  gelöscht bleibt gelöscht, `kept` schlägt `missed`).

### 2. Eintragen

Das Feld „Was steht an?“ sitzt in beiden Ansichten unten, wo auch im Chat geschrieben wird. Beim Tippen erscheinen darüber
kleine Marken mit dem, was verstanden wurde (Tag, Zeit, Dauer, „Test“, „jeden Mo“); ein Tipp auf eine Marke nimmt sie weg.

- Verstanden werden: heute, morgen, übermorgen, Wochentage lang und kurz, „nächsten Freitag“, „in 3 Tagen“, Daten,
  Uhrzeiten („15 Uhr“, „um halb 4“, „15:30“, „3pm“), Spannen („15 bis 16:30 Uhr“), Tageszeiten, Dauer („45 min“, „eine
  Stunde“), Wiederholung („jeden Montag“, „Mo und Mi“, „täglich“, „werktags“), Tests („Mathe-Test“, „Deutsch
  Schularbeit“, „Vokabeltest“). Deutsch und Englisch.
- „Um 3“ meint nachmittags, außer jemand sagt „früh“. Eine genannte Uhrzeit macht den Eintrag fest.
- Ohne Tag landet ein Eintrag beim gezeigten Tag (Tagesansicht) oder im Eingang (Wochenansicht).
- „Für den Mathe-Test lernen“ ist eine Aufgabe, kein Test.
- Mehrere Zeilen ergeben mehrere Einträge, beim Diktieren jeder Satz. Der Knopf mit der Figur gibt den Text an Claude; bei
  Sätzen, die nach Planen klingen („Gym zweimal diese Woche“), ist das der Hauptknopf.

### 3. Ansichten

**Tagesplan.** Oben Datum, Pfeile und eine Leiste mit sieben Tagen (Punkt pro Tag: geschafft, offen, verpasst, leer).
Darunter eine Liste in Zeitfolge mit schmaler Zeitspalte: Schule als ein grauer, aufklappbarer Block mit Schloss, Termine,
Einträge nach Tageszeit, zuletzt „irgendwann“. Erledigtes bleibt durchgestrichen stehen, damit man sieht, was geschafft
ist. Am heutigen Tag steht zuerst „Offen von gestern“ mit „Heute“, „Später“ und „Weg“.

**Wochenplan.** Am breiten Fenster sieben Spalten mit Ziehen und Ablegen, darunter der Eingang. Am Handy und im schmalen
Fenster die sieben Tage untereinander. Im Tagesplan steht der Eingang zugeklappt unter der Liste und schiebt Einträge mit einem Tipp auf den gezeigten Tag. Ein Tipp auf einen Eintrag öffnet ein Blatt, dessen erste Zeile aus Tagen besteht:
ein Tipp verschiebt.

**Blatt.** Titel, Tag, Tageszeit oder Uhrzeit, Dauer, Wiederholung, Notiz, „fest“, Löschen mit „Rückgängig“.

**Einstellungen des Plans** (Zahnrad): WebUntis, Kalender-Link, Lernblöcke, Abend-Erinnerung, Wochenplanung am Sonntag,
Vorlieben.

### 4. Claude plant mit

- `list_plan` liefert die nächsten Tage als kurzen Text mit Kennungen: Schule, Tests, feste Termine, Einträge, Eingang,
  Offenes, Streak. In der Cloud beantwortet das Hilfsskript den Aufruf aus dem Repo, mit demselben Code.
- `change_plan` nimmt eine Liste aus Hinzufügen, Ändern, Erledigen und Löschen. Feste Einträge verschiebt es nur, wenn die
  Änderung ausdrücklich `force` trägt, Schule gar nicht. Die Antwort nennt, was geändert wurde und was nicht.
- Regeln im Systemprompt (gleichbleibend, damit der Cache greift): Vorlieben aus „Planung“ im Gedächtnis beachten und neue
  dort merken, realistisch planen, Puffer lassen, Lernzeit vor Tests, am Ende in ein, zwei Sätzen sagen, was sich
  geändert hat.
- „Planen“ schickt eine normale Nachricht in den Hauptchat. Die Planseite zeigt „Claude plant …“ und danach seine Antwort.
- Der Morgen-Brief schaut in den Plan und ordnet Liegengebliebenes neu. „Wochenplanung“ ist eine eingebaute Routine
  (Sonntag 18 Uhr, ab Werk aus).
- Neues Gedächtnis-Thema „Planung“, sichtbar und änderbar wie die anderen.

### 5. WebUntis und Kalender

- **Verbinden:** Schule suchen, dann einer von drei Wegen: Benutzername und Passwort, App-Schlüssel (am Handy scannen, am PC
  einfügen) oder Kalender-Link. Vor dem Speichern wird einmal abgerufen, damit der Nutzer sofort seinen Stundenplan sieht.
- **Abruf:** auf dem Gerät mit Zugang, höchstens alle zwei Stunden, sofort beim Öffnen des Plans, wenn die Daten älter als
  30 Minuten sind. Ein Anspruch im Repo verhindert doppelte Abrufe. Zeitraum: diese und vier weitere Wochen, Tests zehn
  Wochen.
- **Ablauf:** Anmelden, Token holen, Schuljahr und Person lesen, Stundenplan pro Woche, Tests. Verweigert die Schule die
  Testliste, kommen Tests aus dem Stundenplan.
- **Fehler:** Eine abgelehnte Anmeldung wird nie wiederholt, sondern angezeigt. Eine abgelaufene Sitzung meldet sich einmal
  neu an. Überlast und Netzfehler: höchstens zwei Wiederholungen mit Pause. Eine kaputte Antwort ändert nichts; alte Daten
  bleiben mit Zeitstempel stehen.
- **Zugangsdaten** liegen im Schlüsselspeicher des Geräts. Der Kopplungscode nimmt sie mit aufs Handy, damit auch das Handy
  allein aktuell bleibt.
- **Kalender-Link:** nur `https`, höchstens 5 MB, muss ein Kalender sein. Wiederholungen, Ausnahmen und Zeitzonen rechnet
  `ical.js`.

### 6. Lernblöcke

- Test: 3 Blöcke in den vier Tagen davor. Schularbeit, Klausur, Klassenarbeit, Prüfung: 5 Blöcke ab sieben Tage davor. Je
  45 Minuten, nachmittags, höchstens einer pro Test und Tag, auf den Tagen mit der wenigsten Last. Am Testtag keiner.
- Kennung `study-<test>-<n>`: kein Gerät legt doppelt an, ein gelöschter Block bleibt weg.
- Verschiebt sich der Test, ziehen offene Blöcke mit. Fällt er aus oder ist er vorbei, verschwinden offene Blöcke.
- Einen Block, den der Nutzer oder Claude verschoben hat, fasst Ensemble nur noch an, wenn er sonst nach dem Test läge.
- Abschaltbar. Steht derselbe Test in WebUntis und als eigener Eintrag, zählt er einmal.

### 7. Streak

- **Ein Tag ist geschafft**, wenn alles mit Kästchen für diesen Tag abgehakt ist. Tests und Schule haben kein Kästchen. Ein
  Tag ohne Einträge zählt nicht und schadet nicht.
- **Nachholen** geht bis 12 Uhr am nächsten Tag. Erst dann steht „verpasst“ fest, und nur auf einem Gerät, das seither
  abgeglichen hat.
- **Umplanen ist erlaubt.** Wer am selben Tag verschiebt, bleibt im Rennen. Wer etwas Überfälliges verschiebt, dessen
  gestriger Tag bleibt verpasst (`slips`). Löschen zählt nicht als verpasst, solange der Tag noch läuft oder nachholbar ist.
- **Streak-Schutz:** Je sieben geschaffte Tage in Folge geben einen Schutz, höchstens zwei. Ein verpasster Tag verbraucht
  einen, statt die Streak zu beenden.
- **Leiste links:** Karte unter „Wochenplan“ mit Zahl, Wochentagen und „2 von 4 heute“. Ein Tipp öffnet die Streak-Seite
  mit Monatsansicht, Bestwert, Schutz, nächstem Meilenstein und den Regeln in drei Sätzen.
- **Meilensteine** bei 3, 7, 14, 30, 50, 100, 200, 365 Tagen schalten kleine Outfits für die Claude-Figur frei.
- **Feier** einmal am Tag, wenn der letzte Haken sitzt. Sie richtet sich nach der Einstellung für Animationen.

### 8. Erinnerungen

Um 19 Uhr (einstellbar) meldet Ensemble offene Einträge, einmal am Tag und nur wenn etwas offen ist. Am PC meldet die App,
am Handy der Hintergrund-Abruf, auch wenn die App zu ist. Ruhezeiten und der Schalter „Plan“ bei den Benachrichtigungen
gelten.

### 9. App aufs Handy

Die Seite „Handy einrichten oder aktualisieren“ am PC hat zwei Schritte:

1. **App laden.** Das PC-Paket bringt die passende Handy-App mit. Ensemble legt sie als Datei an einen Release-Entwurf im
   privaten Datenrepo, holt einen signierten Link, prüft ihn ohne Anmeldung und zeigt ihn als QR-Code. Die Kamera-App
   öffnet ihn, der Browser bietet den Download an. Daneben steht Schritt für Schritt, was Android fragt. Der Link
   erneuert sich, solange die Seite offen ist. Die Datei bleibt für das nächste Mal liegen, ältere Versionen werden
   entfernt.
2. **Verbinden.** Der Kopplungscode, zu scannen in der App. Scannt ihn doch jemand mit der Kamera-App, steht vor dem Code
   ein Satz, der sagt, wo er hingehört.

- Klappt der Link nicht, bietet die Seite die APK-Datei zum Selberübertragen an (KDE Connect, USB, Drive).
- Die Handy-App ist ab dieser Version ein Release-Build ohne Debug-Schalter, nur für ARM-Handys und deutlich kleiner,
  signiert mit demselben Schlüssel, damit sie die alte App ohne Datenverlust ersetzt.
- In der App: „Auf den Startbildschirm legen“ am Ende der Einrichtung und in den Einstellungen.

### 10. Diktieren und Sprachmodus

Im Eingabefeld des Hauptchats stehen immer beide Knöpfe: Mikrofon (schreibt mit) und Sprachmodus (spricht). Fehlt am PC die
Spracherkennung, führt der erste Tipp durch den einmaligen Download und schreibt danach los. Diktieren hört Satz für Satz
zu, bis man es beendet; am PC steht während der Umwandlung „wird umgewandelt“. Dasselbe Mikrofon hat das Feld „Was steht
an?“.

### 11. Kleinigkeiten

- „Aktualisieren“ auf der Konten-Seite prüft auch die Anmeldungen neu.
- `EINRICHTUNG.md` bekommt Kapitel für Plan, WebUntis und die Handy-App per QR-Code.

## Prüfung

- Test zuerst für Parser, Tageslogik, Streak, Lernblöcke, WebUntis (Nachbau-Server), Kalender, Abgleich, Werkzeuge,
  Hilfsskript der Cloud, Release-Upload (Nachbau-GitHub).
- Durchspielen: Desktop-App ohne Netz mit Nachbau-Servern, Handy-Ansicht im Browser, Handy-App im Android-Emulator,
  Update von 0.5.0 auf 0.6.0 mit den fertigen Paketen.
- Nicht prüfbar von hier: ein echtes Handy, ein echter WebUntis-Zugang, der signierte Link eines echten privaten Repos.
  Diese drei Stellen haben darum sichtbare Fehlertexte und einen zweiten Weg.

## Annahmen (ohne Rückfrage getroffen)

- Wie sich der Nutzer bei WebUntis anmeldet, ist offen. Darum gehen alle drei Wege.
- Lernblöcke sind ab Werk an, weil er sie ausdrücklich will, und lassen sich einzeln löschen oder ganz abschalten.
- Die Streak gilt für alles mit Kästchen, auch für Lernblöcke.
