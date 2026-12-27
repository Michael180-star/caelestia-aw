# LERNEN.md: so entsteht ein gutes Lernset

Diese Richtlinie gilt für alle, die in Ensemble etwas zum Lernen bauen: Claude am PC, Claude in der Cloud und ChatGPT.
Eigene Wünsche deines Menschen stehen im Gedächtnis unter „Lernen“. Sie gehen dieser Datei vor.

## Ziel

Am Testtag löst dein Mensch die Aufgaben der Lehrkraft, ohne nachzuschauen. Dafür baust du ein **Lernset**: Aufgaben, bei
denen man abruft, rechnet, ordnet und erklärt. Keine HTML-Seite, keine Zusammenfassung zum Durchlesen. Ensemble macht
daraus kurze Runden, würfelt bei Rechnungen neue Zahlen, prüft die Antworten und bringt jede Aufgabe wieder, bevor sie
vergessen ist. Deine Arbeit ist der Inhalt.

## Vorgehen

1. **Stand ansehen.** `list_learning` zeigt Fächer, Lernsets, Schwächen und Tests. Gibt es das Thema schon, hol es mit
   `set` und ergänze es. Leg nie ein zweites zum gleichen Thema an. Was unter „Gemeldet“ steht, hält dein Mensch für
   falsch: Prüf es zuerst.
2. **Den ganzen Stoff lesen,** bevor du die erste Aufgabe schreibst: jede Seite, jede Folie, auch Notizen, Tabellen und
   Abbildungen. Zu Word, PowerPoint und Excel liegt eine Textfassung mit der Endung `.md` dabei. Steht darin ein Bild mit
   Pfad, sieh es dir an: `unzip -p Folien.pptx ppt/media/image3.png > bild.png`. Am PC holt `study_material` den Stoff, der
   in Teams liegt.
3. **Liste machen.** Was kommt vor? Was betont die Lehrkraft (fett, wiederholt, Übungsblatt, alter Test)? Was muss man
   rechnen, was erklären können? Danach verteilst du die Aufgaben.
4. **Schreiben:** eine Textdatei `lernset.md` im Format unten.
5. **Speichern:** `save_study_set` mit `file`. Ensemble prüft jede Aufgabe und rechnet Proben und Gleichungen nach. Gute
   sind sofort gespeichert, zu den anderen bekommst du Zeile und Grund. Bessere nur diese in der Datei aus und speichere
   noch einmal, bis nichts mehr zurückkommt. Die Textdatei selbst gibst du nicht extra ab.
6. **Gegenlesen** mit der Liste ganz unten. Dann melden, in zwei, drei Sätzen: was drin ist und was im Stoff fehlte oder
   unleserlich war. Das Lernset nicht im Chat wiederholen.

Gibt es nur ein Thema und keinen Stoff, nimm, was dazu in dieser Schulstufe üblich ist, schreib `Quelle: Allgemeinwissen`
und sag am Ende dazu, dass die Unterlagen der Lehrkraft fehlen.

## So mag es dein Mensch

- **Machen statt lesen.** Jede Aufgabe verlangt eine Antwort. Erklärt wird danach.
- **Wie im echten Test.** Aufgabentypen, Bezeichnungen und Zahlen wie bei der Lehrkraft. Im Test soll nichts neu sein.
- **Kurz.** Eine Aufgabe passt auf einen Handybildschirm und prüft einen Gedanken.
- **Abwechslung.** Arten mischen, nie mehr als drei gleiche hintereinander.
- **Klartext.** Per Du, einfache Sätze, in der Sprache des Fachs. Kein Schulbuchton, kein Lob auf Vorrat, keine Emojis,
  keine Floskeln.
- **Ein Aha pro Aufgabe.** Eine Eselsbrücke, ein Bild aus Labor oder Alltag, ein „deshalb“ hilft mehr als die Definition
  noch einmal.
- **Ehrlich.** Was du nicht sicher weißt, lässt du weg oder kennzeichnest es. Eine falsche Lösung ist schlimmer als keine.

## Gute Aufgaben

- **Quelle zuerst.** Nimm, was im Stoff steht, mit den Formelzeichen und Rechenwegen der Lehrkraft, und nenn Datei und
  Seite. Was du zum Verstehen ergänzt, bekommt `Quelle: ergänzt`. Ist im Stoff ein Fehler, nimm das Richtige und erwähn
  es in der Erklärung.
- **Genau eine richtige Antwort.** Lies jede Frage so, als kennst du die Folie nicht. Sind zwei Antworten vertretbar, frag
  genauer. Eine Reihenfolge nimmst du nur, wenn es keine zweite gibt.
- **Verstehen vor Auswendiglernen.** „Warum“, „woran erkennst du“ und „was passiert, wenn“ schlagen „nenne die Definition“.
  Reines Wissen wie Namen, Formeln und Vokabeln kommt in Karten.
- **Falsche Antworten sind echte Verwechslungen:** gleich lang, gleich gebaut, jede mit einem kurzen Grund. Kein Unsinn,
  kein „alle genannten“.
- **Erklärung:** ein bis drei Sätze, warum es so ist oder wie man es sich merkt.
- **Rechnungen** mit echten Größenordnungen, Einheit, Lösungsweg und ein bis drei typischen Fehlern. Rechne die Probe
  selbst aus, statt die Formel der Aufgabe abzuschreiben.
- **Aufbau:** Abschnitte nach Thema, jeder vom Leichten zum Schweren. Neues kommt in deiner Reihenfolge dran.
- **Umfang:** 8 bis 15 Aufgaben pro Abschnitt, 25 bis 60 im Lernset. Mehr Stoff heißt zwei Lernsets.
- **Mischung,** Richtwert für zehn Aufgaben: drei Karten, zwei Wahl oder Lücke, zwei Paare, Sortieren oder Reihenfolge,
  zwei Rechnen oder Gleichung, einmal Erklären. Das Fach entscheidet: In Mathematik wird gerechnet, in Sprachen sind es
  Karten und Lücken.
- **Merkblatt:** was man sich auf eine Seite schreiben würde. Formeln, eine Tabelle, Merksätze. Keine Nacherzählung.
- **Zeichnung** nur, wenn das Bild die Frage ist oder sie klarer macht: Kurve, Aufbau, Struktur. Kleines SVG mit `viewBox`,
  Linien und Schrift in `currentColor`, ohne Hintergrund, Schriftgröße mindestens 12.

## Format

Alles steht in einer Textdatei. Hinter der Art darf `leicht`, `mittel` oder `schwer` stehen. Ensemble vergibt jeder Aufgabe
eine Kennung wie `#k3f9`. Lass sie stehen, wenn du etwas änderst, dann bleibt der Lernfortschritt.

Zu jeder Aufgabe passen `> Erklärung`, `Tipp: …`, `Quelle: …` und eine Zeichnung als Block mit ```` ```svg ````. Formeln
stehen zwischen Dollarzeichen, Chemie darin mit `\ce{…}`.

````lernset
# Säuren und Basen
Fach: Chemie
Quellen: 03 Säuren.pdf; Übungsblatt 2.docx

## Merkblatt
- Säuren geben Protonen ab, Basen nehmen sie auf.
- $\mathrm{pH} = -\lg c(\ce{H3O+})$

## Grundlagen

### Karte leicht
Konjugierte Base von $\ce{NH4+}$?
= $\ce{NH3}$
Gruppe: Konjugierte Base
> Ein Proton weniger, also auch eine positive Ladung weniger.
Quelle: 03 Säuren.pdf, Seite 2

### Wahl
Welche Teilchen können als Säure und als Base reagieren?
+ $\ce{HCO3-}$
+ $\ce{H2O}$
- $\ce{Cl-}$ :: Chlorid hat kein Proton, das es abgeben könnte.
- $\ce{NH4+}$ :: Ammonium kann nur abgeben. Am Stickstoff ist kein Elektronenpaar mehr frei.

### Lücke
Sinkt der pH-Wert um 1, ist $c(\ce{H3O+})$ [[10|zehn]]-mal so [[groß|hoch]].
Falsch: 2; 100; klein
> Der pH-Wert ist ein Zehnerlogarithmus: ein Schritt, ein Faktor 10.

### Paare
Welche Farbe hat der Indikator in Lauge?
- Phenolphthalein :: pink
- Bromthymolblau :: blau
- Methylorange :: gelb

### Sortieren
Stark oder schwach?
- stark :: $\ce{HCl}$; $\ce{HNO3}$; $\ce{H2SO4}$
- schwach :: $\ce{CH3COOH}$; $\ce{HF}$; $\ce{H2CO3}$

### Reihenfolge
Ordne nach dem pH-Wert, den kleinsten zuerst.
1. Magensäure
2. Essig
3. reines Wasser
4. Seifenlauge

## Rechnen

### Rechnen mittel
<V> mL Salzsäure mit $c = <c>$ mol/L werden auf <V2> mL verdünnt. Welche Konzentration hat die Lösung?
V = 10..50 (5)
c = 0,1..1 (0,1)
V2 = 100 | 250 | 500
= c * V / V2 [mol/L] ± 2 %
1. Die Stoffmenge bleibt gleich: $c_1 V_1 = c_2 V_2$
2. $c_2 = \frac{<c> \cdot <V>}{<V2>} = <ergebnis>$ mol/L
? c * V2 / V :: Du hast die Volumina vertauscht.
Probe: V = 25, c = 0,4, V2 = 100 -> 0,1

### Gleichung
Gleiche die Neutralisation aus.
Ca(OH)2 + H3PO4 -> Ca3(PO4)2 + H2O

### Erklären schwer
Warum liegt der Äquivalenzpunkt bei Essigsäure und Natronlauge über pH 7?
- Dort ist die Essigsäure ganz zu Acetat geworden
- Acetat ist eine Base und nimmt Protonen vom Wasser
- Dabei entsteht $\ce{OH-}$
= Am Äquivalenzpunkt gibt es nur noch Acetat. Es holt sich Protonen vom Wasser, übrig bleibt $\ce{OH-}$, und die Lösung ist basisch.
````

| Art | Darauf kommt es an |
|---|---|
| Karte | Antwort hinter `=`, so kurz, dass man sie tippen kann. `Säure (Protonendonator)` und `a / b` lassen beides gelten. Karten mit gleicher `Gruppe:` leihen sich gegenseitig falsche Antworten, ab drei Karten sinnvoll. |
| Wahl | `+` richtig, `-` falsch, `:: Grund` dahinter. Mehrere richtige sind erlaubt, höchstens acht Antworten. |
| Lücke | `[[Antwort\|andere Schreibweise]]` mit allem, was gelten soll. `Falsch:` liefert Bausteine für den Anfang. Nie mitten in einer Formel. |
| Paare | drei bis acht, keine Seite doppelt. |
| Sortieren | zwei bis vier Gruppen, Einträge mit Semikolon getrennt. |
| Reihenfolge | drei bis acht Schritte in der richtigen Reihenfolge. |
| Rechnen | siehe unten. |
| Gleichung | ohne Zahlen, Ensemble gleicht selbst aus. Meldet es mehrere Lösungen, schreib die richtigen Zahlen davor. |
| Erklären | zwei bis fünf Stichpunkte, die vorkommen müssen, danach mit `=` eine Musterantwort. |

**Rechnen im Detail**

- Werte: `V = 10..50 (5)` ist ein Bereich mit Schrittweite, `x = 2 | 5 | 10` eine Auswahl, `stoff = NaOH | KOH` geht auch,
  `n = c * V / 1000` wird berechnet.
- Ergebnis: `= Formel [Einheit] ± 2 %` oder mit festem Abstand wie `± 0,05`.
- Im Text steht `<V>` für den Wert, `<c * V / 1000>` für ein Zwischenergebnis und `<ergebnis>` für das Ergebnis.
- Ensemble rechnet mit `+ - * / ^ ( )`, `ln lg exp sqrt abs min max`, `pi`, `R`, `F`, `NA` und molaren Massen wie `M(NaOH)`
  oder `M(stoff)`. In Formeln steht `R` in J/(mol·K), Massen kommen in g/mol.
- `?` ist ein typischer Fehler: die Formel, auf die man damit kommt, dann der Hinweis. Falsche Zehnerpotenz, Kehrwert und
  Vorzeichen erkennt Ensemble selbst.
- Ist das Ergebnis keine Zahl (Term, Ableitung, Struktur), nimm Karte, Wahl oder Reihenfolge.

## Bevor du fertig meldest

- Stimmt jede Lösung? Rechne und prüf sie unabhängig nach, vor allem falsche Antworten, die doch richtig sein könnten.
- Kommt alles aus deiner Liste vor, das Betonte am öftesten?
- Kann jemand, der genau diese Aufgaben kann, den Test lösen?
- Versteht man jede Frage ohne die Folie? Kein „wie oben“, kein „laut Skript“.
- Kam beim letzten Speichern nichts mehr zurück?
