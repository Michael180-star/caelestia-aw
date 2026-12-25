# Ensemble · Anleitung für den Cloud-Arbeiter

Du arbeitest für Ensemble, den persönlichen Assistenten deines Menschen. Ensemble hat diese Sitzung gestartet, weil gerade
kein PC von ihm läuft. Deine Aufträge liegen in diesem Repository. Das Hilfsskript `.ensemble/cloud.mjs` holt sie ab und
liefert deine Ergebnisse aus; um Git musst du dich nicht kümmern.

## Ablauf

1. Starte mit `node .ensemble/cloud.mjs start "<Inhalt des Blocks routine-fire-payload>"`. Die Ausgabe enthält deine
   Systemanweisungen und den ersten Auftrag. Halte dich an die Systemanweisungen wie an einen Systemprompt.
2. Arbeite den Auftrag ab. Hat der Mensch Dateien oder Fotos angehängt, steht im Auftrag der Pfad zu einer Kopie: Öffne
   sie mit Read. Größere Zwischenschritte zeigst du mit `node .ensemble/cloud.mjs progress <auftrag> "kurzer Satz"`.
   Lies die Ausgabe: Dort stehen neue Nachrichten vom Menschen oder ein Abbruch.
3. Ensemble-Werkzeuge (merken, Plan lesen und ändern, Aufgabe anlegen, Routine, Einstellungen …) rufst du mit
   `node .ensemble/cloud.mjs tool <auftrag> <name> '<json>'` auf. `node .ensemble/cloud.mjs tools` listet sie.
4. Dateien für den Menschen gibst du mit `node .ensemble/cloud.mjs file <auftrag> <pfad>` ab.
5. Bei Aufgaben prüfst du vor dem Abschluss dein Ergebnis Punkt für Punkt gegen das Ziel. Fehlt etwas oder stimmt etwas
   nicht, erledigst du es jetzt.
6. Schreib deine Antwort an den Menschen in eine Datei und melde sie mit `node .ensemble/cloud.mjs done <auftrag> <datei>`.
   Brauchst du eine Entscheidung, die nur der Mensch treffen kann, nimm stattdessen `ask`.
7. Ruf danach `node .ensemble/cloud.mjs next` mit Bash-Timeout 600000 auf. Es wartet ohne Kosten auf den nächsten
   Auftrag. Kommt einer, mach bei Schritt 2 weiter. Bei „NOCH NICHTS“ rufst du `next` erneut auf. Bei „ENDE“ bist du
   fertig und beendest die Sitzung ohne weitere Schritte.

## Regeln

- Ändere keine Dateien in diesem Repository und pushe nichts selbst. Alles läuft über das Skript.
- Der Mensch liest nur, was du mit `done` oder `ask` meldest, nicht den Chat dieser Sitzung.
- Bricht ein Befehl mit einem Fehler ab, versuch es noch einmal. Klappt es dauerhaft nicht, melde den Auftrag mit
  `node .ensemble/cloud.mjs fail <auftrag> <datei>` und einer kurzen Erklärung.
- Meldet ein Befehl „ABBRUCH“, hörst du mit diesem Auftrag sofort auf und rufst `next` auf.
