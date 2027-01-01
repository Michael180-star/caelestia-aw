# Ensemble einrichten: Anleitung für Claude Code

Diese Anleitung ist für Claude Code auf dem PC, auf dem Ensemble laufen soll. Du (Claude) erledigst, was im Terminal
geht. Anmeldungen und Klicks im Browser macht der Mensch: Sag ihm dann genau, was er tun soll, und warte auf ihn.

Ensemble nutzt die Claude-Abos des Menschen gemeinsam, am PC und auf dem Handy. Ein privates GitHub-Repo verbindet die
Geräte. Pro Claude-Abo arbeitet eine Claude-Code-Routine in der Cloud weiter, wenn der PC aus ist. Mit ChatGPT Plus oder
höher kann auch ChatGPT in der Cloud mitarbeiten, über dasselbe Repo.

## Regeln

- Tokens nie im Chat wiederholen, nie in Shell-Befehle schreiben (sie landen in der History) und nie committen. Sie
  kommen nur in die Einrichtungsdatei aus Schritt 6.
- Nichts kaufen, keine API-Schlüssel anlegen, keine Abos abschließen. Ensemble arbeitet mit den vorhandenen Abos.
- Das Daten-Repo muss privat sein.
- Steht am Ende ein „Stand in Ensemble“, überspringe, was dort schon abgehakt ist.

## 1. Ensemble installieren

Prüfe mit `command -v ensemble`, ob Ensemble schon da ist. Sonst:

- **Fertiges Paket** (frag den Menschen, wo die Datei liegt):
  - Arch Linux: `sudo pacman -U Ensemble-*.pacman`
  - Debian und Ubuntu: `sudo apt install ./Ensemble-*.deb`
  - Andere: `chmod +x Ensemble-*.AppImage`. Statt `ensemble` rufst du dann diese Datei auf.
- **Aus dem Quellcode:** Braucht Node 24 (`node --version`). Im Ordner `ensemble` des Quellcodes `npm ci` und
  `npm run dist:linux` ausführen. Die Pakete liegen danach in `release/`.

Befehle mit `sudo` führt der Mensch selbst aus.

## 2. Claude-Abos klären

Frag, wie viele Claude-Abos (Pro oder Max) Ensemble nutzen soll, mit welcher E-Mail jedes läuft und welchen Namen es in
Ensemble tragen soll. Mehr brauchst du hier nicht: Angemeldet wird jedes Abo in Schritt 8 in Ensemble selbst, mit der
E-Mail im Browser.

## 3. Privates Repo anlegen

- Mit der GitHub-CLI, wenn `gh auth status` eine Anmeldung zeigt: `gh repo create ensemble-daten --private`
- Sonst öffnet der Mensch <https://github.com/new?name=ensemble-daten&visibility=private> und klickt
  „Create repository“.

Merk dir den vollen Namen, zum Beispiel `DEIN-NAME/ensemble-daten`.

## 4. GitHub-Token (Mensch)

Öffne für den Menschen diesen Link (`xdg-open "…"`):

<https://github.com/settings/personal-access-tokens/new?name=Ensemble&description=Ensemble&expires_in=366&contents=write&pull_requests=write>

Bei „Repository access“ wählt er „Only select repositories“ und nur `ensemble-daten`. „Contents“ und „Pull requests“
stehen schon auf „Read and write“. Über Pull Requests bekommt ChatGPT seine Aufträge. Nach „Generate token“ gibt er dir
den Token (`github_pat_…`).

Gibt es schon ein Token für Ensemble, dem „Pull requests“ fehlt: auf
<https://github.com/settings/personal-access-tokens> öffnen, „Edit“, „Pull requests“ auf „Read and write“ stellen und
mit „Update“ speichern. Das Token bleibt dasselbe, auf den Geräten ändert sich nichts.

## 5. Cloud-Routine pro Abo (Mensch, etwa drei Minuten je Abo)

Für jedes Abo, das in der Cloud arbeiten soll, meldet sich der Mensch auf claude.ai mit genau diesem Abo an:

1. <https://claude.ai/code> öffnen, GitHub verbinden und Claude Zugriff auf `ensemble-daten` geben.
2. Unter <https://claude.ai/code/routines> eine neue Routine anlegen: Name „Ensemble“, Repository `ensemble-daten`,
   Netzwerk „Voll“, Modell Sonnet 5.6. Als Anweisung genau diesen Text:

   ```text
   Du bist der Cloud-Arbeiter von Ensemble. Lies zuerst .ensemble/CLOUD.md in diesem Repository und arbeite genau danach. Die Lauf-Kennung steht im Block <routine-fire-payload>.
   ```

3. Den Auslöser „API“ hinzufügen und ein Token erzeugen. Es wird nur einmal angezeigt.
4. Routine-ID und Token an dich geben. Die ID steht in der Aufruf-Adresse `…/routines/<ID>/fire`. Gibt er dir den
   ganzen `curl`-Befehl, nimm beides daraus.

Spart Limit, muss aber nicht sein: Claude hängt an jede neue Routine alle Konnektoren des Kontos (Gmail, Notion und so
weiter). Was Ensemble in der Cloud nicht benutzen soll, kann der Mensch in der Routine unter „Konnektoren“ entfernen.

## 6. Einrichtungsdatei schreiben

Schreib mit deinem Datei-Werkzeug `~/ensemble-einrichtung.json` und setz danach `chmod 600` darauf. Beispiel mit zwei
Abos:

```json
{
  "ensemble": 1,
  "github": { "repo": "DEIN-NAME/ensemble-daten", "token": "github_pat_…" },
  "claude": [
    {
      "name": "Claude Pro",
      "email": "alex@example.test",
      "routine": { "id": "…", "token": "sk-ant-oat01-…" }
    },
    {
      "name": "Zweites Abo",
      "email": "mia@example.test",
      "allowPct": 80,
      "routine": { "id": "…", "token": "sk-ant-oat01-…" }
    }
  ]
}
```

| Feld | Bedeutung |
| --- | --- |
| `ensemble` | Immer `1`. |
| `github` | Repo und Token aus Schritt 3 und 4. Weglassen, wenn Ensemble schon mit dem Repo verbunden ist. |
| `claude` | Ein Eintrag pro Abo. |
| `name` | Name in Ensemble. Ohne Namen heißt es „Claude-Abo“. |
| `email` | E-Mail, mit der sich der Mensch bei diesem Abo anmeldet. |
| `existingLogin` | Statt `email`: `true` für das Abo, mit dem Claude Code auf diesem PC schon angemeldet ist. |
| `setupToken` | Nur für PCs ohne Browser: Token aus `claude setup-token`. Nie zusammen mit `existingLogin`. |
| `allowPct` | Wie viel Prozent des Wochenlimits Ensemble nutzen darf, 10 bis 100. Ohne Angabe 90. |
| `share` | Anteil an der Arbeit im Verhältnis zu den anderen Abos, 0 bis 100. Ohne Angabe 50. |
| `routine` | Cloud-Zugang aus Schritt 5: `id` und `token`, optional `startsPerDay` (Starts pro Tag, ohne Angabe 5). |

Ein Abo braucht `email`, `existingLogin`, `setupToken` oder `routine`. Unbekannte Felder lehnt Ensemble ab.

## 7. Einlesen

```sh
ensemble --setup ~/ensemble-einrichtung.json
```

Das klappt auch, wenn Ensemble schon läuft. Ensemble verbindet das Repo, legt die Abos an, speichert alle Geheimnisse
im Schlüsselbund des Systems und löscht die Datei.

- Ist die Datei danach weg, hat alles geklappt.
- Liegt sie noch da, stimmte etwas nicht. Ensemble zeigt dazu eine Meldung: Frag den Menschen danach, korrigier die
  Datei und lies sie noch einmal ein. Brichst du ab, lösch die Datei.

Beim allerersten Start fragt Ensemble danach noch nach Name und Morgen-Brief. Das beantwortet der Mensch.

## 8. Prüfen und Handy (Mensch)

1. In Ensemble unter Konten & Limits jedes Abo öffnen, auf „Anmelden“ tippen und im Browser bestätigen. Beim ersten Mal
   lädt Ensemble dafür Claude Code (etwa 300 MB).
2. Unter Einstellungen → Einrichtung haben alle Punkte außer „Handy“ einen Haken.
3. Pro Abo unter Konten & Limits → Abo → „In der Cloud arbeiten“ auf „Testen“ tippen. Nach ein bis zwei Minuten steht
   dort „Bereit · getestet“.
4. Handy: Am PC in Ensemble Einstellungen → Handy öffnen. Der Mensch hält die Kamera seines Handys auf den Code, tippt
   auf den Link und installiert die App. Android fragt dabei einmal, ob der Browser Apps installieren darf. Danach in
   der App „Mit PC verbinden“ → „Code scannen“ wählen und am PC auf „Verbindungscode zeigen“ tippen.
5. Zweiter PC oder Laptop: Ensemble installieren und mit derselben E-Mail anmelden. Repo und Cloud-Zugänge kommen mit
   dem Code vom ersten PC: dort Einstellungen → Handy → „Verbindungscode zeigen“ → „Code kopieren“, hier Einstellungen →
   Abgleich & Cloud → „Code vom anderen PC einfügen“.
6. Nur mit ChatGPT-Abo: Konten & Limits → Konto hinzufügen → ChatGPT → „Bei ChatGPT anmelden“. Ensemble lädt dafür
   einmal Codex von OpenAI und öffnet die Anmeldung im Browser. Danach führt ChatGPT am PC aus, was Claude plant.
   Damit ChatGPT auch bei ausgeschaltetem PC arbeitet (ab ChatGPT Plus): Konten & Limits → ChatGPT → „In der Cloud
   arbeiten“. Ensemble führt durch vier Schritte: Token prüfen, GitHub in ChatGPT verbinden und nur `ensemble-daten`
   freigeben, die Aufgabe in ChatGPT anlegen (der Text steht dort zum Kopieren) und testen. Fragt ChatGPT, ob es
   kommentieren darf, wählt der Mensch „Immer erlauben“. ChatGPT kann danach alles lesen, was im Repo liegt.
7. Schule und Termine, wenn gewünscht: Tagesplan → „Plan einstellen“ (oben rechts) → WebUntis oder Kalender. Die
   Zugangsdaten gibt der Mensch dort selbst ein, nie im Chat.
8. Stoff aus Microsoft Teams, wenn gewünscht: am PC *Lernen* → „Fach aus Teams holen“. Der Mensch meldet sich im Fenster
   selbst mit dem Schulkonto an, öffnet im Fach „Dateien“ → „In SharePoint öffnen“ und nimmt den Ordner.
