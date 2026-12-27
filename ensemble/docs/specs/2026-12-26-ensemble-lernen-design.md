# Ensemble 0.8 – Lernen

Stand: 26.12.2026 · Grundlage: Nachricht zum Lerntool (26.12.), Recherche zu Microsoft 365, SharePoint, Lehrplan und
Wiederholverfahren

## Absicht

Der Nutzer will mit Ensemble wirklich lernen: so, wie man es von bekannten Lern-Apps kennt, nur klüger und mit seinem
eigenen Stoff. Der Stoff liegt bei den Fächern in Teams. Ensemble soll ihn holen, daraus Aufgaben bauen und das jederzeit
wiederholen können. Damit das Ergebnis jedes Mal gut wird, gibt es eine Richtlinie als Datei, an die sich jeder hält, der
ein Lernset baut: Claude am PC, Claude in der Cloud, ChatGPT.

## Ausgangslage

- Der Plan kennt Tests (WebUntis) und legt Lernblöcke an. Ein Lernblock ist aber nur ein Kästchen zum Abhaken.
- Lernseiten als HTML-Datei gibt es schon. Der Nutzer findet sie mäßig: keine Wiederholung, kein Fortschritt, nicht auf
  allen Geräten, jede sieht anders aus.
- Claude kann PDF, Bilder und Text lesen, aber keine PowerPoint- und Word-Dateien.

## Ziele

1. **Lernen** als eigener Eintrag in der linken Leiste: Fächer, Themen, Fortschritt, der nächste Test.
2. **Lernrunden** in der App selbst: kurz, Aufgabe für Aufgabe, sofort Rückmeldung, ohne Netz und ohne Limits zu
   verbrauchen.
3. **Aufgaben, die man sonst nicht bekommt:** Rechnungen mit jedes Mal neuen Zahlen und Lösungsweg, Reaktionsgleichungen
   mit Atombilanz, Erklären in eigenen Worten mit Prüfung durch Claude.
4. **Zur richtigen Zeit wiederholen,** auf den Testtag hin. Eine Zahl sagt ehrlich, wie weit man ist: „Bereit zu 64 %“.
5. **Bauen lassen:** Thema nennen, Dateien oder Teams-Ordner dazu, fertig. Auch per Satz im Chat, auch in der Cloud.
6. **`LERNEN.md`:** die Richtlinie. Sie liegt im Datenrepo, ist in der App lesbar und lässt sich um eigene Wünsche
   ergänzen.
7. **Stoff aus Teams:** am PC einmal anmelden, Ordner wählen, ab dann erkennt Ensemble neue Dateien selbst.
8. **Verbunden mit dem Rest:** Lernblöcke im Plan öffnen die passende Runde, eine Runde zählt für die Streak.

## Nicht-Ziele

- Abgaben oder Nachrichten in Teams lesen, schreiben oder hochladen.
- Teams am Handy anbinden. Am Handy kommen Dateien über „Datei anhängen“ und Fotos.
- Lernsets veröffentlichen, Ranglisten, Punkte-Shop.
- Noten vorhersagen.

## Anti-Ziele (wäre ein Fehlschlag, auch wenn es läuft)

- Falsche Lösungen. Ein Lernset mit Fehlern ist schlimmer als keines.
- Die App wertet Richtiges als falsch und der Nutzer kann nichts dagegen tun.
- „Bereit zu 95 %“ nach einem Durchgang mit Auswahlfragen.
- Lange Texte statt Aufgaben. Das hatte er schon.
- Einrichten, das länger dauert als Lernen.

## Rahmen aus der Recherche

- **Microsoft-365-Verbindung von Claude:** Für SharePoint und Teams braucht sie ein Schulkonto **und** die einmalige
  Freigabe durch die Verwaltung der Schule. Ein Schüler kann sie nicht selbst einschalten.
- **SharePoint:** Jeder Kanal ist ein Ordner in der Bibliothek des Teams. Microsoft dokumentiert, wie man Ordner auflistet
  und Dateien lädt (`GetFolderByServerRelativePath`, `GetFileByServerRelativePath`). Dass die Anmeldung aus dem Browser
  dafür genügt, ist üblich, aber von hier nicht prüfbar.
- **Lernen:** Gut belegt sind Abrufen statt Wiederlesen, Verteilen auf mehrere Tage, Mischen von Themen und Rückmeldung,
  die erklärt. Ohne Rückmeldung bringt Abrufen wenig, wenn man die Antwort nicht weiß.
- **Wiederholverfahren:** FSRS ist frei beschrieben und in vielen Programmen im Einsatz. Es schätzt für jede Aufgabe, wie
  wahrscheinlich man sie an einem bestimmten Tag noch kann.
- **Formeln:** KaTeX (MIT) setzt Mathematik und Reaktionsgleichungen ohne Netz.

## Ansätze

| Frage | Möglichkeiten | Entscheidung |
|---|---|---|
| Womit lernt man? | HTML-Datei pro Thema · Oberfläche in der App | **In der App.** Fortschritt, Wiederholung, Handy und PC gleich, ohne Netz. |
| In welcher Form kommt ein Lernset? | JSON · eigenes Textformat | **Textformat.** Lesbar, in der App bearbeitbar, kürzer, keine Probleme mit Backslashes in Formeln. |
| Wer prüft die Aufgaben? | Claude liest gegen · die App rechnet nach | **Beides.** Die App prüft alles, was sich prüfen lässt: Rechnungen mit Gegenprobe, Gleichungen, Lücken, Aufbau. |
| Wann wiederholen? | feste Stufen · FSRS | **FSRS**, begrenzt durch den Testtag. |
| Wie kommt Stoff aus Teams? | Verbindung von Claude · eigenes Anmeldefenster | **Eigenes Fenster** am PC. Braucht keine Freigabe der Schule. |
| Wer bewertet freie Antworten? | nur man selbst · immer Claude | **Checkliste sofort, Claude auf Knopfdruck.** So geht es auch ohne Netz. |

## Aufbau

### 1. Lernset

Ein Lernset gehört zu einem Fach und hat Titel, Quellen, Merkblatt und Abschnitte mit Aufgaben. Neun Arten:

| Art | Was man tut | Was die App prüft |
|---|---|---|
| Karte | erinnern, umdrehen, selbst einschätzen; bei Gruppen zuerst als Auswahl | – |
| Wahl | eine oder mehrere richtige Antworten | mindestens eine richtig, eine falsch, keine doppelt |
| Lücke | tippen, beim ersten Mal aus Bausteinen wählen | Lücken vorhanden, Zahlen und Formeln eigens verglichen |
| Paare | verbinden | drei bis acht Paare, keine Seite doppelt |
| Sortieren | in Gruppen legen | zwei bis vier Gruppen, nichts doppelt |
| Reihenfolge | ordnen | drei bis acht Schritte |
| Rechnen | ausrechnen, jedes Mal neue Zahlen | Formel rechenbar, Gegenprobe stimmt |
| Gleichung | ausgleichen | jede Formel lesbar, Gleichung lösbar |
| Erklären | in eigenen Worten schreiben oder diktieren | Checkliste vorhanden |

Dazu bei jeder Aufgabe: Erklärung, Quelle, auf Wunsch Tipp, Schwierigkeit und Zeichnung (SVG).

```
# Säuren und Basen
Fach: AC
Quellen: 03 Säuren.pdf; 04 pH-Wert.pptx

## Merkblatt
Kurzes Markdown mit Formeln.

## Verdünnen

### Rechnen
<V> mL Salzsäure mit c = <c> mol/L werden mit Wasser auf <V2> mL verdünnt. Welche Konzentration hat die Lösung?
V = 10..50 (5)
c = 0,1..1 (0,1)
V2 = 100 | 250 | 500
= c * V / V2 [mol/L] ± 2 %
1. Die Stoffmenge bleibt gleich: $c_1 V_1 = c_2 V_2$
2. $c_2 = \frac{<c> \cdot <V>}{<V2>} = <ergebnis>$ mol/L
? c * V2 / V :: Du hast die Volumina vertauscht.
Probe: V = 25, c = 0,4, V2 = 100 -> 0,1
Quelle: 04 pH-Wert.pptx, Folie 12
```

- **Teilweise übernehmen:** Beim Speichern kommen gültige Aufgaben ins Lernset, ungültige mit Nummer, Zeile und Grund
  zurück. So wird nur nachgebessert, was falsch war.
- **Kennungen:** Jede Aufgabe trägt eine kurze Kennung (`#k3f9`). Sie bleibt beim Bearbeiten, damit der Fortschritt bleibt.
- **Bearbeiten in der App:** Ein Textfeld mit genau diesem Format, mit derselben Prüfung.

### 2. Antworten prüfen

- **Text:** Groß und klein, Umlaute und Leerzeichen zählen nicht. Ein Tippfehler in der Mitte eines längeren Wortes gilt
  als richtig, mit Hinweis. Am Wortende nicht: Sulfat ist nicht Sulfit.
- **Formeln:** `SO42-`, `SO4^2-` und `SO₄²⁻` sind gleich, `CO` und `Co` nicht.
- **Zahlen:** `0,001`, `1e-3` und `1*10^-3` sind gleich. Rechnungen haben eine Toleranz.
- **Typische Fehler:** Zehnerpotenz daneben, Kehrwert, falsches Vorzeichen und die vom Lernset genannten Fehler bekommen
  einen eigenen Hinweis („1000-mal zu groß. mL in L umgerechnet?“).
- **„War doch richtig“** steht bei jeder getippten Antwort, die als falsch gilt.

### 3. Wiederholen

- Jede Aufgabe hat Festigkeit und Schwierigkeit nach FSRS-6 mit den Standardwerten. Fällig ist sie, wenn die geschätzte
  Sicherheit unter 90 % fällt, spätestens am Tag vor dem Test.
- **Bereit** ist der Schnitt über alle Aufgaben: geschätzte Sicherheit am Testtag (ohne Test: heute). Neues zählt 0. Was
  erst an einem Tag gelungen ist, zählt höchstens 60 %, an zwei Tagen 80 %, ab drei Tagen voll.
- Der Fortschritt liegt pro Aufgabe im Datenrepo; die neuere Antwort gewinnt.

### 4. Runde

- Etwa zwölf Aufgaben: erst Fälliges, dann Neues, gemischt über Abschnitte, Leichtes vor Schwerem. Vor einem Test verteilt
  Ensemble das Neue auf die verbleibenden Tage.
- Ablauf: Aufgabe, „Prüfen“, Rückmeldung mit Erklärung, „Weiter“. Falsches kommt in derselben Runde wieder, bis es sitzt.
- Drei Arten: **Lernen**, **Schwächen** (was zuletzt falsch oder unsicher war), **Probetest** (ohne Rückmeldung bis zum
  Schluss, mit Zeit und Punkten, danach die Fehler mit Erklärung).
- In der Rückmeldung: „Genauer erklären“ fragt Claude, „Frage stimmt nicht“ merkt die Aufgabe zum Ausbessern vor.
- Die Antwort erscheint in der Runde, Nachfragen gehen gleich darunter. Man kann weitermachen, am Schluss steht alles noch
  einmal da. Der Verlauf liegt in einem eigenen Kanal pro Fach.
- „Claude prüfen lassen“ hakt bei einer Erklärung ab, welche Stichpunkte vorkamen, im Probetest für alle auf einmal. Das
  letzte Wort hat der Mensch, er kann jeden Haken ändern.
- Am Schluss: was gelungen ist, wie sich „Bereit“ verändert hat, was morgen dran ist. Die Figur feiert mit.
- Tastatur am PC: Ziffern wählen, Enter prüft und geht weiter, Esc schließt.

### 5. Seite „Lernen“

- Oben der nächste sinnvolle Schritt als ein Knopf: „AC lernen, Test am Donnerstag“.
- Darunter die Fächer mit Bereitschaft, Fälligem und nächstem Test. Tests ohne Lernset stehen dabei, mit „Lernset bauen“.
- Fach: Themen, Stoff (Teams-Ordner, Dateien), neues Thema. Thema: Lernen, Schwächen, Probetest, Merkblatt, Aufgaben
  ansehen und bearbeiten.
- Beim Anlegen schlägt Ensemble die Fächer aus dem Stundenplan vor.
- Ein Beispiel-Lernset zeigt alle Arten, bevor man ein eigenes baut.

### 6. Bauen

- „Neues Thema“ fragt nur, worum es geht, und nimmt Dateien, Fotos oder den Teams-Ordner. Daraus wird eine Aufgabe mit
  festem Auftragstext. Sie läuft wie jede Aufgabe am PC, in der Cloud oder bei ChatGPT.
- Werkzeuge: `learn_guide` (Richtlinie und eigene Wünsche), `list_learning` (Stand, Schwächen, ein ganzes Lernset),
  `save_study_set` (Lernset als Datei oder Text speichern). In der Cloud prüft das Hilfsskript mit demselben Code sofort.
- Word und PowerPoint bekommen eine Textfassung daneben, mit Foliennummern, Hoch- und Tiefstellung und Notizen.

### 7. `LERNEN.md`

Kurz genug, um jedes Mal ganz gelesen zu werden: Ziel, Vorgehen in Schritten, das Format mit je einem Beispiel, Regeln für
gute Aufgaben, was der Nutzer mag, typische Fehler, Selbstprüfung vor dem Speichern. Eigene Wünsche stehen im Gedächtnis
unter „Lernen“ und gehen vor.

### 8. Stoff aus Teams (PC)

- „Mit Teams verbinden“ öffnet ein eigenes Fenster mit der Seite von Microsoft. Der Nutzer meldet sich dort an, Ensemble
  sieht das Kennwort nicht. Oben erklärt eine Leiste den nächsten Schritt und zeigt „Diesen Ordner nehmen“, sobald ein
  Ordner offen ist. Wer den Link zum Ordner hat, fügt ihn ein.
- Danach liest Ensemble Namen, Größe und Änderungsdatum der Dateien und lädt nur, was der Nutzer nimmt oder was neu ist.
- Alle drei Stunden und beim Öffnen des Fachs schaut der PC nach. Neues erscheint als „3 neue Dateien“ mit „Einbauen“.
- Läuft die Anmeldung ab, versucht Ensemble es still im Hintergrund und bittet sonst um eine neue Anmeldung.
- Die Anmeldung bleibt auf diesem PC und lässt sich trennen.

### 9. Plan und Streak

- Ein Lernblock im Plan bekommt „Lernen“ und öffnet die passende Runde des Fachs (letzter Tag: Schwächen, davor:
  Probetest).
- Nach einer Runde hakt Ensemble den offenen Lernblock des Fachs für heute ab. Gibt es keinen, steht die Runde als
  erledigter Eintrag im Plan. So zählt Lernen für die Streak.
- Claude sieht im Plan eine Zeile zum Lernstand und kann damit planen.

### 10. Formeln

KaTeX setzt Formeln in Aufgaben und Merkblatt und ab jetzt auch in Antworten im Chat. Es wird erst geladen, wenn eine
Formel vorkommt.

## Prüfung

- Test zuerst für Format, Prüfer, Chemie, Rechnen, FSRS (gegen `ts-fsrs`), Runde, Abgleich, Werkzeuge, Cloud-Skript,
  Office-Text, Teams-Adressen und Teams-Abruf (Nachbau-Server).
- Atommassen gegen eine zweite Quelle prüfen. Beispiel-Lernset von Hand und durch den Prüfer.
- Bilder aller Ansichten in Handy- und PC-Breite. Durchspielen der PC-App ohne Netz mit Nachbau-Servern, auch das
  Teams-Fenster. Update von 0.7.0 mit den fertigen Paketen.
- Nicht prüfbar von hier: ein echtes Microsoft-Schulkonto, ein echtes Handy, die Güte eines von Claude gebauten Lernsets.

## Annahmen (ohne Rückfrage getroffen)

- Der Nutzer wollte ausdrücklich keine Fragen. Alles hier ist meine Entscheidung und lässt sich ändern.
- Fächer kommen aus dem Stundenplan oder werden eingetippt. In der App stehen keine fest eingebauten Fächer.
- Die Runde ist kurz (zwölf Aufgaben), weil mehrere kurze Runden besser wirken als eine lange.
- Lernblöcke hakt Ensemble nach der Runde selbst ab, weil doppeltes Abhaken lästig ist.
