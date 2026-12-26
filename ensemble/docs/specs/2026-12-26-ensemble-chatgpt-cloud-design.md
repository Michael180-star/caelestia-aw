# Ensemble 0.7 – ChatGPT arbeitet in der Cloud mit

Stand: 26.12.2026 · Grundlage: Nachricht „ChatGPT soll auch in der Cloud arbeiten“ (26.12.), Recherche zu geplanten
Aufgaben in ChatGPT, zur GitHub-Verbindung und zu den Rechten von GitHub-Tokens

## Absicht

Claude und ChatGPT sollen als ein Team arbeiten, auch wenn der PC aus ist. Beide reden über das private Datenrepo
miteinander und mit Ensemble. Der Nutzer will dafür nichts neu einrichten: Das Update kommt über die alte Version, alles
Vorhandene bleibt, und die Verbindung mit ChatGPT kostet einmalig wenige, geführte Schritte.

## Ausgangslage

- ChatGPT arbeitet bisher nur am PC mit: Claude gibt ihm dort über Codex Aufträge.
- Die Cloud besteht aus Claude-Abos: Ensemble startet eine Claude-Routine, legt den Auftrag ins Datenrepo, der Lauf
  schreibt Schritte und Ergebnis auf den Zweig `claude/ensemble-<lauf>`, jedes Gerät sammelt sie dort ein.
- Ist kein Claude-Abo frei, wartet die Arbeit, bis ein Limit zurückgesetzt ist.

## Ziele

1. **ChatGPT springt in der Cloud ein**, wenn kein Claude-Abo frei ist: Chat, Aufgaben, Routinen. Abschaltbar.
2. **Claude gibt in der Cloud Teile an ChatGPT weiter**, wartet auf das Ergebnis und prüft es, so wie am PC.
3. **Alles läuft über das Datenrepo**, in das beide schreiben. Kein Server, kein API-Schlüssel, kein kopierter Login.
4. **Einrichtung in der App**, am PC und am Handy: prüfen, kopieren, einfügen, testen. Jeder Schritt sagt, was zu tun ist.
5. Man sieht, was von ChatGPT kommt.

## Nicht-Ziele

- `@codex`-Kommentare: Der Weg klappt bei vielen neuen Nutzern nicht zuverlässig, und zwei Wege heißt doppelte Pflege.
- ChatGPT im kostenlosen Tarif. Aufgaben, die auf GitHub-Ereignisse starten, gibt es ab Plus.
- Live-Fortschritt aus ChatGPT. Man sieht „ChatGPT arbeitet daran“ und kann den Pull Request öffnen.

## Anti-Ziele (wäre ein Fehlschlag, auch wenn es läuft)

- Der Nutzer muss Konten, Claude-Routinen oder das Handy neu einrichten.
- Ensemble schickt Arbeit an ChatGPT, bevor ein Test gezeigt hat, dass Antworten ankommen.
- Ein Auftrag bleibt still liegen, weil ChatGPT auf eine Erlaubnis wartet oder sein Limit erreicht hat.
- Dieselbe Arbeit wird zweimal gemacht, weil zwei Geräte dieselbe Antwort verarbeiten.
- Ein Text von ChatGPT sieht aus, als käme er von Claude.

## Rahmen aus der Recherche

- **Geplante Aufgaben in ChatGPT** laufen in OpenAIs Cloud und können auf ein GitHub-Ereignis starten, zum Beispiel
  „Pull Request geöffnet“, gefiltert nach Repository und Titel. Ab Plus, höchstens 30 Starts pro Stunde und 720 pro Tag.
  Mehrere Ereignisse können in einem Lauf landen. Anlegen geht im Web und am Handy, nicht über eine Schnittstelle.
- **Schreiben** (Kommentar) kann eine Erlaubnis brauchen. Beim ersten Mal fragt ChatGPT, „Immer erlauben“ merkt es sich.
  Kommentare erscheinen unter dem GitHub-Konto des Nutzers. Antworten erkennt Ensemble darum an einer Kennung im Text.
- **GitHub-Token:** Einen Pull Request öffnen braucht das Recht „Pull requests: Read and write“. Das bisherige Token hat nur
  „Contents“. Rechte lassen sich nachträglich ergänzen, das Token bleibt dabei dasselbe.
- **Claudes Cloud-Umgebung** hat `gh`, das Pull Requests anlegen und Kommentare lesen kann.

## Ansätze

| Frage | Möglichkeiten | Entscheidung |
|---|---|---|
| Wie erfährt ChatGPT von Arbeit? | Aufgabe, die auf Pull Requests startet · `@codex` · Aufgabe, die jede Stunde nachsieht | **Pull Request.** Startet sofort, ist dokumentiert, verbraucht ohne Arbeit nichts. |
| Wie antwortet ChatGPT? | Commit auf einen Zweig · Kommentar am Pull Request | **Kommentar.** Kleinste Berechtigung, ein Handgriff. Große Dateien dürfen auf den Zweig. |
| Wie kommt die Antwort in die App? | Eigener Weg neben Claude · in das bekannte Laufformat übersetzen | **Übersetzen.** Ab da gelten Abgleich, Sperren, Aufräumen und ältere Geräte unverändert. |
| Fehlendes Recht | Neues Token · vorhandenes ergänzen | **Ergänzen**, dann müssen PC, Laptop und Handy nicht neu verbunden werden. Neues Token als Ausweg. |
| Wer zuerst? | Gleichmäßig verteilen · Claude zuerst | **Claude zuerst.** ChatGPT springt ein und führt aus, Claude plant und prüft. |

## So läuft ein Auftrag

1. Ensemble legt den Zweig `ensemble/chatgpt-<lauf>` mit der Auftragsdatei an und öffnet einen Pull Request „Ensemble:
   <Titel>“. Die Beschreibung ist der ganze Auftrag: wie geantwortet wird, wer der Nutzer ist, Gedächtnis, Plan, Bitte.
2. ChatGPT startet, schreibt `ENSEMBLE-START <auftrag>` und am Ende einen Kommentar, der mit
   `ENSEMBLE-ANTWORT <auftrag> FERTIG`, `FRAGE` oder `FEHLER` beginnt. Darunter steht die Antwort. Änderungen in Ensemble
   (Aufgabe, Plan, Merken) stehen als JSON-Block darin, kleine Dateien als eigener Block.
3. Das erste Gerät, das die Antwort sieht, übersetzt sie in einen Zweig `claude/ensemble-<lauf>`. GitHub lässt diesen
   Zweig nur einmal anlegen, damit verarbeitet genau ein Gerät die Antwort. Dann schließt es den Pull Request.
4. Kommt 30 Minuten kein Lebenszeichen oder drei Stunden nach dem Start keine Antwort, gilt der Auftrag als verloren und
   geht einmal zurück in die Verteilung. ChatGPT bekommt dann fünf Stunden lang nichts Neues, und das Konto sagt warum.

Aus der Cloud von Claude geht es genauso: `cloud.mjs chatgpt` öffnet den Pull Request, `cloud.mjs antwort` wartet auf den
Kommentar. Klappt das nicht, macht Claude die Arbeit selbst.

## Einrichtung

Unter „Konten & Limits“, ChatGPT, „In der Cloud arbeiten“:

1. **GitHub-Schlüssel ergänzen** – nur, wenn die Prüfung zeigt, dass das Recht fehlt.
2. **GitHub in ChatGPT verbinden** – nur das Datenrepo freigeben.
3. **Aufgabe in ChatGPT anlegen** – fertige Nachricht kopieren, in ChatGPT einfügen, bestätigen.
4. **Testen** – Ensemble schickt eine Probe. ChatGPT fragt beim ersten Mal nach, „Immer erlauben“ wählen.

Erst nach einem bestandenen Test zählt ChatGPT als bereit. Der Text sagt offen, dass ChatGPT dann alles im Datenrepo
lesen kann: Chats, Plan und Gedächtnis.

## Was sich nicht hier prüfen lässt

Echte ChatGPT-Konten, die Dauer bis zum Start, ob ein Lauf nach „Immer erlauben“ wirklich nie mehr fragt, und ob Claudes
Cloud im Datenrepo Pull Requests öffnen darf. Der Test in der App zeigt das Erste, der letzte Punkt fällt auf Claude
allein zurück.
