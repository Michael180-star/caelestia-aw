# Säuren und Basen
Fach: Beispiel
Quellen: Allgemeinwissen

## Merkblatt

**Brønsted:** Eine Säure gibt $\ce{H+}$ ab, eine Base nimmt $\ce{H+}$ auf. Das eine geht nie ohne das andere.

**pH-Wert** (25 °C)

- $\mathrm{pH} = -\lg c(\ce{H3O+})$
- $\mathrm{pH} + \mathrm{pOH} = 14$
- starke Säure: $c(\ce{H3O+}) = c_0$
- schwache Säure: $\mathrm{pH} \approx \frac{1}{2}(\mathrm{p}K_S - \lg c_0)$
- Puffer: $\mathrm{pH} = \mathrm{p}K_S + \lg \frac{c(\ce{A-})}{c(\ce{HA})}$

**Neutralisation:** $\ce{H3O+ + OH- -> 2 H2O}$

| Indikator | sauer | basisch | Umschlag |
|---|---|---|---|
| Methylorange | rot | gelb | pH 3 bis 4,5 |
| Bromthymolblau | gelb | blau | pH 6 bis 7,5 |
| Phenolphthalein | farblos | pink | pH 8 bis 10 |

## Wer gibt, wer nimmt

### Karte leicht
Wie heißt ein Teilchen, das ein Proton abgibt?
= Säure (Protonendonator)
> Donator kommt von „spenden“. Die Säure spendet das Proton, die Base nimmt es an.

### Karte leicht
Konjugierte Base von $\ce{NH4+}$?
= $\ce{NH3}$
Gruppe: Konjugierte Base
> Ein $\ce{H+}$ weg, also ein Wasserstoff weniger und eine positive Ladung weniger.

### Karte leicht
Konjugierte Base von $\ce{H2SO4}$?
= $\ce{HSO4-}$
Gruppe: Konjugierte Base
> Immer nur ein Proton auf einmal. Bis zum Sulfat braucht es zwei Schritte.

### Karte
Konjugierte Base von $\ce{H2CO3}$?
= $\ce{HCO3-}$
Gruppe: Konjugierte Base
> Hydrogencarbonat, bekannt aus Backpulver.

### Karte
Konjugierte Base von $\ce{H3O+}$?
= $\ce{H2O}$
Gruppe: Konjugierte Base
> Gibt das Oxonium-Ion sein Proton ab, bleibt Wasser übrig.

### Wahl mittel
Welche Teilchen können als Säure **und** als Base reagieren?
+ $\ce{H2O}$
+ $\ce{HCO3-}$
- $\ce{Cl-}$ :: Chlorid hat kein Proton, das es abgeben könnte.
- $\ce{NH4+}$ :: Ammonium kann nur abgeben. Am Stickstoff ist kein Elektronenpaar mehr frei.
> Solche Teilchen heißen Ampholyte. Sie brauchen ein Proton zum Abgeben und ein freies Elektronenpaar zum Aufnehmen.

### Lücke
Reagiert Ammoniak mit Wasser, nimmt es ein Proton auf und wird zu [[Ammonium|NH4+|Ammonium-Ion]]. Übrig bleibt ein [[Hydroxid-Ion|Hydroxid|OH-|Hydroxidion]], deshalb ist die Lösung [[basisch|alkalisch]].
Falsch: Nitrat; Oxonium-Ion; sauer; neutral
> $\ce{NH3 + H2O <=> NH4+ + OH-}$

## Der pH-Wert

### Wahl leicht
Der pH-Wert fällt von 5 auf 3. Was macht $c(\ce{H3O+})$?
+ wird 100-mal so groß
- wird 2-mal so groß :: Der pH-Wert ist ein Zehnerlogarithmus. Zwei Schritte sind zwei Zehnerpotenzen.
- wird 100-mal so klein :: Umgekehrt: Je kleiner der pH-Wert, desto mehr $\ce{H3O+}$.
- steigt um 2 mol/L :: Der Logarithmus vervielfacht, er zählt nicht dazu.
> Ein Schritt, ein Faktor 10. Zwei Schritte, Faktor 100.

### Rechnen leicht
Salzsäure mit $c = <c>$ mol/L. Welchen pH-Wert hat sie?
c = 0,001 | 0,002 | 0,005 | 0,01 | 0,02 | 0,05 | 0,1
= -lg(c) ± 0,05
1. Salzsäure ist stark, also gilt $c(\ce{H3O+}) = <c>$ mol/L.
2. $\mathrm{pH} = -\lg(<c>) = <ergebnis>$
? 14 + lg(c) :: Das ist der pOH-Wert. Bei einer Säure rechnest du direkt mit $c(\ce{H3O+})$.
Probe: c = 0,01 -> 2

### Rechnen mittel
Natronlauge mit $c = <c>$ mol/L. Welchen pH-Wert hat sie?
c = 0,001 | 0,002 | 0,005 | 0,01 | 0,02 | 0,05 | 0,1
= 14 + lg(c) ± 0,05
1. Natronlauge ist eine starke Base: $c(\ce{OH-}) = <c>$ mol/L
2. $\mathrm{pOH} = -\lg(<c>) = <-lg(c)>$
3. $\mathrm{pH} = 14 - \mathrm{pOH} = <ergebnis>$
? -lg(c) :: Das ist der pOH-Wert. Zieh ihn noch von 14 ab.
Probe: c = 0,01 -> 12

### Rechnen mittel
Eine Lösung hat pH $<pH>$. Wie groß ist $c(\ce{H3O+})$?
pH = 1,5..6,5 (0,5)
= 10^(-pH) [mol/L] ± 3 %
1. Umkehren: $c(\ce{H3O+}) = 10^{-\mathrm{pH}}$
2. $c(\ce{H3O+}) = 10^{-<pH>} = <ergebnis>$ mol/L
? 10^(pH - 14) :: Das ist $c(\ce{OH-})$. Für $\ce{H3O+}$ nimmst du den pH-Wert selbst.
Probe: pH = 3 -> 0,001

### Sortieren mittel
Diese Stoffe kommen in Wasser. Wie wird die Lösung?
- sauer :: $\ce{NH4Cl}$; $\ce{CO2}$; $\ce{SO2}$
- neutral :: $\ce{NaCl}$; $\ce{KNO3}$
- basisch :: $\ce{Na2CO3}$; $\ce{NH3}$; $\ce{CaO}$
> Nichtmetalloxide werden sauer, Metalloxide basisch. Bei Salzen zählt, ob ein Ion zu einer schwachen Säure oder Base gehört.

## Stark und schwach

### Sortieren leicht
Starke oder schwache Säure?
- stark :: $\ce{HCl}$; $\ce{HNO3}$; $\ce{H2SO4}$; $\ce{HClO4}$
- schwach :: $\ce{CH3COOH}$; $\ce{HF}$; $\ce{H2CO3}$; $\ce{HCN}$
> Von den Halogenwasserstoffen ist nur $\ce{HF}$ schwach: Die Bindung zum Fluor ist zu fest.

### Wahl mittel
Essigsäure ist eine schwache Säure. Was heißt das?
+ Nur ein kleiner Teil der Moleküle gibt das Proton ab.
- Die Lösung ist stark verdünnt. :: Verdünnt beschreibt die Konzentration. Die Stärke ist eine Eigenschaft des Stoffs.
- Die Säure ist ungefährlich. :: Konzentrierte Essigsäure verätzt die Haut.
- Zum Neutralisieren reicht weniger Lauge. :: Es braucht gleich viel Lauge: Verbrauchte Protonen werden nachgeliefert.
> Bei 0,1 mol/L hat nur etwa eines von 75 Molekülen sein Proton abgegeben.

### Reihenfolge mittel
Ordne nach der Stärke, die stärkste Säure zuerst.
1. $\ce{HCl}$
2. $\ce{H3PO4}$
3. $\ce{CH3COOH}$
4. $\ce{NH4+}$
> $\mathrm{p}K_S$: etwa $-7$, dann $2{,}1$, $4{,}8$ und $9{,}3$. Je kleiner, desto stärker.

### Rechnen schwer
Essigsäure ($\mathrm{p}K_S = 4{,}76$) mit $c_0 = <c>$ mol/L. Welchen pH-Wert hat sie ungefähr?
c = 0,01 | 0,02 | 0,05 | 0,1 | 0,2 | 0,5 | 1
= (4,76 - lg(c)) / 2 ± 0,05
1. Schwache Säure, also die Näherung: $\mathrm{pH} \approx \frac{1}{2}(\mathrm{p}K_S - \lg c_0)$
2. $\mathrm{pH} \approx \frac{1}{2}(4{,}76 - (<lg(c)>)) = <ergebnis>$
? -lg(c) :: So rechnest du bei starken Säuren. Hier gibt nur ein kleiner Teil sein Proton ab.
? 4,76 - lg(c) :: Es fehlt noch der Faktor ½.
Probe: c = 0,1 -> 2,88

## Neutralisation und Titration

### Gleichung leicht
Schwefelsäure trifft auf Natronlauge.
H2SO4 + NaOH -> Na2SO4 + H2O
> Schwefelsäure hat zwei Protonen, sie braucht also zwei Hydroxid-Ionen.

### Gleichung schwer
Phosphorsäure trifft auf Kalkwasser.
Ca(OH)2 + H3PO4 -> Ca3(PO4)2 + H2O
> Fang beim Calciumphosphat an: drei Calcium, zwei Phosphat. Das Wasser ergibt sich am Schluss.

### Rechnen mittel
<Vs> mL Salzsäure werden mit Natronlauge ($c = <cb>$ mol/L) titriert. Der Umschlag kommt nach <Vb> mL. Welche Konzentration hat die Salzsäure?
Vs = 10 | 20 | 25
cb = 0,1 | 0,2 | 0,5
Vb = 12..30 (0,5)
= cb * Vb / Vs [mol/L] ± 2 %
1. Verbrauchte Lauge: $n(\ce{OH-}) = <cb> \cdot <Vb / 1000> = <cb * Vb / 1000>$ mol
2. Am Äquivalenzpunkt gilt $n(\ce{H3O+}) = n(\ce{OH-})$.
3. $c = \frac{<cb * Vb / 1000>}{<Vs / 1000>} = <ergebnis>$ mol/L
? cb * Vs / Vb :: Du hast die Volumina vertauscht. Geteilt wird durch das Volumen der Säure.
Probe: Vs = 20, cb = 0,1, Vb = 15 -> 0,075

### Rechnen schwer
Du brauchst <V> mL Lösung mit $c = <c>$ mol/L. Wie viel Gramm <stoff> wiegst du ein?
stoff = NaOH | KOH | LiOH
V = 100 | 250 | 500
c = 0,1 | 0,2 | 0,5 | 1
= c * V / 1000 * M(stoff) [g] ± 2 %
1. Stoffmenge: $n = <c> \cdot <V / 1000> = <c * V / 1000>$ mol
2. Molare Masse: $M(\ce{<stoff>}) = <M(stoff)>$ g/mol
3. $m = n \cdot M = <ergebnis>$ g
? c * V / 1000 / M(stoff) :: Masse ist Stoffmenge **mal** molare Masse.
Probe: stoff = NaOH, V = 250, c = 0,2 -> 2,0

### Paare mittel
Welche Farbe hat der Indikator in starker Säure?
- Phenolphthalein :: farblos
- Bromthymolblau :: gelb
- Methylorange :: rot
> In Lauge sind sie pink, blau und gelb.

### Wahl mittel
Die Kurve gehört zu einer Titration mit Natronlauge. Was wurde vorgelegt?
```svg
<svg viewBox="0 0 320 210" fill="none" stroke="currentColor" stroke-width="1.5" font-size="13">
  <path d="M46 14V176H306" />
  <path d="M46 95H306" stroke-dasharray="3 5" opacity=".45" />
  <path d="M46 141C58 130 78 124 110 118C140 113 158 108 168 98C176 88 174 54 184 44C196 34 240 31 298 29" stroke-width="2.5" />
  <g fill="currentColor" stroke="none">
    <text x="12" y="20">pH</text>
    <text x="28" y="100">7</text>
    <text x="28" y="180">0</text>
    <text x="196" y="198">Volumen Lauge</text>
  </g>
</svg>
```
+ eine schwache Säure
- eine starke Säure :: Dann finge die Kurve tiefer an, und der Sprung läge genau um pH 7.
- eine schwache Base :: Eine Base hätte schon am Anfang einen pH-Wert über 7.
- reines Wasser :: Wasser beginnt bei pH 7, und es gäbe keinen Sprung.
> Zwei Zeichen: Am Anfang läuft die Kurve flach durch den Pufferbereich, und die Mitte des Sprungs liegt über pH 7.

### Reihenfolge schwer
Essigsäure wird mit Natronlauge titriert. Was kommt nacheinander?
1. Es gibt fast nur Essigsäure, der pH-Wert liegt bei etwa 3.
2. Halb so viel Lauge wie nötig: Der pH-Wert ist so groß wie $\mathrm{p}K_S$.
3. Alle Essigsäure ist zu Acetat geworden, der pH-Wert liegt über 7.
4. Übrige Natronlauge bestimmt den pH-Wert, er geht Richtung 13.
> In der Mitte sind Säure und konjugierte Base gleich viel. Der Logarithmus von 1 ist 0, also gilt dort pH = $\mathrm{p}K_S$.

### Erklären schwer
Warum liegt der Äquivalenzpunkt bei Essigsäure und Natronlauge über pH 7?
- Dort ist die Essigsäure ganz zu Acetat geworden
- Acetat ist eine Base und nimmt Protonen vom Wasser
- Dabei entstehen Hydroxid-Ionen
= Am Äquivalenzpunkt gibt es keine Essigsäure mehr, nur noch Acetat. Acetat ist die konjugierte Base einer schwachen Säure und holt sich Protonen vom Wasser. Übrig bleibt $\ce{OH-}$, deshalb ist die Lösung basisch.

## Puffer

### Karte mittel
Woraus besteht ein Puffer?
= Aus einer schwachen Säure und ihrer konjugierten Base, zum Beispiel Essigsäure und Acetat.
> Die Säure fängt $\ce{OH-}$ ab, die Base fängt $\ce{H3O+}$ ab. Deshalb braucht es beide.

### Wahl mittel
In einen Acetatpuffer kommt ein wenig Salzsäure. Was passiert?
+ Acetat nimmt die Protonen auf, der pH-Wert sinkt nur wenig.
- Essigsäure nimmt die Protonen auf, der pH-Wert bleibt genau gleich. :: Essigsäure gibt Protonen ab. Aufnehmen kann sie das Acetat, und ein bisschen sinkt der pH-Wert immer.
- Der pH-Wert fällt wie in Wasser. :: In Wasser fängt niemand die Protonen ab, im Puffer schon.
- Der pH-Wert steigt. :: Dazugekommen ist eine Säure.

### Rechnen mittel
Ein Puffer enthält <cs> mol/L Essigsäure und <cb> mol/L Acetat ($\mathrm{p}K_S = 4{,}76$). Welchen pH-Wert hat er?
cs = 0,05 | 0,1 | 0,2
cb = 0,05 | 0,1 | 0,2 | 0,4
= 4,76 + lg(cb / cs) ± 0,03
1. $\mathrm{pH} = \mathrm{p}K_S + \lg \frac{c(\ce{A-})}{c(\ce{HA})}$
2. $\mathrm{pH} = 4{,}76 + \lg \frac{<cb>}{<cs>} = <ergebnis>$
? 4,76 + lg(cs / cb) :: Oben steht die Base. Mehr Base heißt höherer pH-Wert.
Probe: cs = 0,1, cb = 0,2 -> 5,06

### Erklären mittel
Wie fängt der Kohlensäure-Puffer im Blut überschüssige Säure ab?
- $\ce{HCO3-}$ nimmt die Protonen auf
- Es entsteht $\ce{H2CO3}$, das in $\ce{CO2}$ und Wasser zerfällt
- Das $\ce{CO2}$ wird ausgeatmet
= Hydrogencarbonat nimmt die Protonen auf und wird zu Kohlensäure. Die zerfällt in Wasser und $\ce{CO2}$, und das $\ce{CO2}$ verlässt den Körper über die Lunge. So bleibt der pH-Wert bei etwa 7,4.
