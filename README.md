# EA TX 27

Ein kleines Pack-Opening-/Kartensammel-Spiel im Stil von FIFA/FC Ultimate Team,
gebaut als lokale Web-App (reines HTML/CSS/JS, kein Build-Schritt nötig).

## Spielen

Die App braucht einen simplen lokalen Server (damit Bilder/Skripte zuverlässig
geladen werden). Node.js ist bereits auf diesem Rechner installiert.

```bash
node server.js
```

Dann im Browser öffnen: http://localhost:5173

> In Claude Code/Claude Desktop läuft das automatisch über die Browser-Vorschau
> (`.claude/launch.json`, Konfiguration "eatx27").

## Spielsystem

- **Karten**: Jede Karte hat 6 Werte (TMX, FRK, KHF, KAF, APR, INS). Das Gesamt-
  rating (OVR) ist der gerundete Durchschnitt davon – genau wie bei den
  Originalkarten.
- **Seltenheit** wird automatisch aus dem OVR abgeleitet:
  - Bronze (0–69), Silber (70–79), Gold (80–89), Elite (90–999)
  - Höhere Seltenheit = kleineres Ziehungsgewicht beim Pack-Opening = seltener.
- **Start**: Sammlung ist komplett leer, 300 Münzen Startgeld – reicht exakt
  für 3 Packs (= 3 Karten), um ins Spiel zu kommen.
- **Packs**: Vier Pack-Stufen, je teurer desto bessere Ziehungswahrscheinlichkeiten.
  Jedes Pack enthält genau **eine** Karte:
  | Pack | Kosten | Elite | Gold | Silber | Bronze |
  | --- | --- | --- | --- | --- | --- |
  | Bronzepack | 100 | 3 % | 8 % | 15 % | 74 % |
  | Silberpack | 200 | 3 % | 8 % | 25 % | 64 % |
  | Goldpack | 300 | 3 % | 16 % | 25 % | 56 % |
  | Elitepack | 400 | 5 % | 20 % | 30 % | 45 % |

  Das Öffnen läuft als mehrstufige Reveal-Animation ab: Pack pulsiert/schüttelt
  → Nationalität (Flagge) → Liga → Verein → große Karten-Enthüllung mit
  rarität-farbigem Glow. Während der Animation einmal irgendwo klicken
  überspringt direkt zur fertigen Karte.
- **Joker**: Jedes 10. geöffnete Pack (egal welcher Stufe) bringt statt einer
  Katalogkarte einen Joker – es gibt einen pro Kategorie (TMX/FRK/KHF/KAF/APR/
  INS), und er ist beim Ziehen immer ein **Elite-Joker** (100er Wertung) in
  seiner Kategorie, in allen anderen Kategorien 0. Joker zählen einzeln in der
  Sammlung, aber nicht zur Mindestsammlungsgröße, und können nicht verkauft
  werden. Sobald ein Joker in eine Aufstellung gewählt wird und das Spiel
  startet, sinkt er sofort eine Stufe ab (Elite → Gold → Silber → Bronze, dann
  bleibt er auf Bronze) – unabhängig davon, ob die Runde gewonnen/verloren
  oder am Ende getauscht/behalten wird. Kommt es zu einem Tausch, wechselt er
  zusätzlich tatsächlich den Besitz – genau wie eine normale Karte – und
  landet bei der Gegenseite in genau der Stufe, die er durchs Benutzen schon
  hat.
- **Quartett-Duell**: Ein Spiel besteht immer aus **3 Runden**:
  1. Vor dem Spiel eine 3er-Aufstellung aus der Sammlung wählen (3 verschiedene
     Karten oder Joker, Auswahlreihenfolge = Rundenreihenfolge).
  2. Jede Runde wird zufällig entschieden, wer die Kategorie
     (TMX/FRK/KHF/KAF/APR/INS) wählen darf – mal du, mal die CPU (die die
     Kategorie wählt, in der ihre eigene Karte am stärksten ist). Die
     Gegnerkarte ist bis zur Auflösung verdeckt. Zum Wählen gibt es einen
     **10-Sekunden-Countdown** – läuft die Zeit ab, wird automatisch eine
     zufällige Kategorie gewählt.
  3. Höherer Wert gewinnt die Runde. Der **Rundensieger** entscheidet: **Tausch**
     (beide Karten wechseln den Besitzer) oder **Behalten** (nichts passiert).
     Verliert der Spieler die Runde, entscheidet die CPU automatisch (sie
     tauscht nur, wenn deine Karte besser ist als ihre eigene) – Tausch ist
     also für die Sammlungsgröße immer neutral, nur welche Karten du hast
     ändert sich. Ein Tausch, der die eigene Sammlung unter 3 verschiedene
     Karten/Joker drücken würde, ist gesperrt (Schutz davor, sich festzuspielen).
  4. Gewinnst du das Spiel (mehr Runden als die CPU, z.B. 2:1), gibt es
     einmalig **+45 Münzen** im Einzelspieler bzw. **+75 Münzen** online. Bei
     Unentschieden oder Niederlage keine Münzen.
  5. **Liga-Leiter (Einzelspieler)**: Man durchläuft nacheinander sechs feste
     Ligen – Bronze, Silber, Gold, Platin, Diamant, Elite. Jede Liga dauert
     10 gewonnene Spiele (Niederlagen und Unentschieden zählen nicht zum
     Aufstiegs-Counter), danach geht es automatisch in die nächste; die
     Eliteliga ist die letzte Stufe und bleibt bestehen. Jede
     Liga hat eine feste Gegner-Aufstellung aus 3 Karten (eine pro Runde),
     die mit steigender Liga immer stärker wird (siehe `LEAGUES` in
     `js/quartett.js`). Im Online-Modus kann jede und jeder gegen jeden
     gematcht werden, unabhängig von der eigenen Liga.
- **Verkaufen**: Karten können in Bundles von 1/3/5/10 gleichen Karten verkauft
  werden – je mehr auf einmal, desto besser der Preis pro Karte. Die Sammlung
  darf dabei nie unter 3 Karten (gesamt) fallen.
- **Fähigkeiten**: Für bestimmte Karten kann man in der Sammlung für **50
  Münzen** eine Fähigkeits-Ladung kaufen (siehe `js/abilities.js` für die
  vollständige Liste und Effekte aller 13 Karten-Fähigkeiten). Beim
  Zusammenstellen einer Aufstellung kann eine gekaufte Ladung für genau dieses
  eine Spiel aktiviert werden – das verbraucht sie sofort, der Effekt gilt
  dann für das ganze Spiel. Die meisten Effekte funktionieren in Einzelspieler
  und Online gleichermaßen (beide Seiten berechnen sie unabhängig, aber nach
  denselben Regeln); Castelots "Poolbusiness" (auch nach einer Niederlage
  tauschen) funktioniert absichtlich nur im Einzelspieler.
- **Siegesserien**: Aufeinanderfolgende Spielsiege (Einzelspieler + Online
  zählen zusammen) bilden eine Serie – ab 3 Siegen in Folge wird sie mit einer
  🔥-Flamme angezeigt (Dashboard, Spielende, Rangliste neben dem Namen). Bei
  5/10/20/40/80/160 in Folge gibt es automatisch einen Joker geschenkt (Bronze
  → Silber → Gold → Elite, je höher die Serie). Eine Niederlage oder ein
  Unentschieden setzt die Serie zurück.
- **Glücksspiel**: Über die Münzenanzeige oben rechts erreichbar. **Lose**
  kosten 10 Münzen und zahlen zwischen 0 und 1000 Münzen aus (Erwartungswert
  exakt 10 – meistens wenig, ganz selten viel), plus 10% Chance auf 1 Gem.
  **Roulette** (europäisch, 0-36) erlaubt Einsätze auf Zahl (36-fach), Farbe
  oder Gerade/Ungerade (je 2-fach), genau wie beim echten Roulette.
  **Blackjack** gegen den Dealer (Blackjack zahlt 3:2). Im **Reaktionsspiel**
  gibt es pro richtigem Klick 2 Münzen, plus 1 Gem, sobald in einem Durchlauf
  100 Münzen gesammelt wurden.
- **Gems**: seltene Zweitwährung, über den eigenen Shop-Button (💎-Anzeige)
  gegen Münzen eintauschbar (2→100, 5→300, 10→750). Man bekommt sie durch
  gewonnene Online-Runden (immer 1), zufällig bei Rubbellosen und im
  Reaktionsspiel (siehe oben).
- **Täglicher Bonus**: einmal pro Kalendertag 250 Münzen geschenkt.
- Speicherstand liegt im `localStorage` des Browsers (pro Browserprofil).

### Preise

| Seltenheit | 1× | 3× gleiche | 5× gleiche | 10× gleiche |
| --- | --- | --- | --- | --- |
| Bronze | 16 | 60 | 120 | 280 |
| Silber | 50 | 200 | 350 | 800 |
| Gold | 180 | 600 | 1100 | 2400 |
| Elite | 600 | 2000 | 4000 | 10000 |

## Online-Modus

Im Tab "Online" kannst du echte Partien gegen andere Spieler spielen statt
gegen die CPU – unabhängig von der eigenen Kartensammlung, jede und jeder
online kann gematcht werden. Technisch läuft das über
[Supabase](https://supabase.com) Realtime (Presence + Broadcast), ohne eigenes
Backend und ohne Datenbank-Tabellen:

- Beim Klick auf "Gegner suchen" tritt man einem einzigen, gemeinsamen
  Presence-Channel bei (`lobby-global`). Ist gleichzeitig noch jemand dort,
  wird automatisch gematcht.
- Das Spiel selbst läuft dann über Broadcast-Nachrichten auf einem privaten
  Match-Channel: beide Seiten tauschen ihre 3er-Aufstellung aus, pro Runde
  wird (aus matchId + Rundennummer, bei beiden Seiten identisch berechnet)
  zufällig bestimmt, wer die Kategorie wählen darf, und Tausch/Behalten-
  Entscheidungen werden symmetrisch auf die eigene Sammlung angewendet – es
  gibt keinen Server, der Spielstände verwaltet, jede Seite rechnet
  unabhängig mit denselben Regeln.
- Die Zugangsdaten stehen in `js/online-config.js` (Supabase-URL + öffentlicher
  "anon"/"publishable" Key – unbedenklich im Client-Code, dafür sind diese Keys
  gemacht).
- Bricht eine Seite die Verbindung ab (Tab geschlossen o.ä.), bleibt die andere
  Seite im Wartezustand hängen; "Abbrechen" verlässt das Match jederzeit ohne
  Nebenwirkungen auf die eigene Sammlung.

## Konto & Rangliste

Beim ersten Start fragt die App nach einem Spielernamen. Dieser Name ist das
"Konto": der komplette Spielstand (Münzen, Sammlung, Statistiken) wird
zusätzlich zum `localStorage` auch in einer Supabase-Tabelle (`players`)
gespeichert und bei jeder Änderung automatisch synchronisiert – die Datenbank
ist dabei die eigentliche Quelle der Wahrheit (existiert der Account dort
nicht mehr, z.B. weil er gelöscht wurde, zeigt die App beim nächsten Start
wieder das Namens-Gate statt eines alten lokalen Spielstands).

- **Name erneut eingeben** (z.B. auf einem anderen Gerät/Browser, über
  "wechseln" oben rechts) lädt den zugehörigen Cloud-Spielstand und macht ihn
  zum aktuellen – so lässt sich mit demselben Namen von überall weiterspielen.
- Ein **neuer** Name legt ein neues, eigenständiges Profil mit frischem
  Spielstand an (300 Münzen, keine Karten).
- Der Tab **"Rangliste"** zeigt alle Konten sortiert nach Match-Siegen.
- Kein Passwort-Schutz: Namen sind nicht durch ein Login gesichert, da es sich
  um ein Familienspiel ohne echtes Nutzerkonto-System handelt. Die Supabase-
  Tabelle `players` muss einmalig per SQL angelegt werden (siehe
  Kommentar/Historie im Projekt bzw. frag nach, falls die Tabelle fehlt).

## Neue Karten hinzufügen

1. Fertiges Kartenbild (z.B. aus einem Kartengenerator, wie die vier Beispiele)
   als `.webp`/`.png` nach `images/cards/` legen.
2. In `data/cards.js` einen neuen Eintrag im Array `CARD_DEFINITIONS` ergänzen:

   ```js
   {
     id: "eindeutige-id",
     name: "Nachname",
     club: "SC Paderborn 07",
     league: "Kreisliga Paderborn",
     nationFlag: "🇩🇪",
     nationName: "Deutschland",
     image: "images/cards/dateiname.webp",
     stats: { tmx: 90, frk: 80, khf: 70, kaf: 85, apr: 75, ins: 88 },
   }
   ```

3. `league` und `nationName` sind reiner Anzeigetext für die Pack-Reveal-
   Animation (Liga-/Nationalitäts-Badge) und haben keinen Einfluss auf Stats
   oder Seltenheit.
4. Fertig – OVR und Seltenheit werden automatisch berechnet, die Karte taucht
   ab sofort in Packs auf.

## Projektstruktur

```
index.html          Grundgerüst, bindet alle Skripte ein
styles.css           Gesamtes Styling
data/cards.js        Kartendatenbank + Seltenheitsstufen
js/storage.js        Speicherstand, Wirtschaft (Coins, Dubletten verkaufen, Kartenverlust)
js/packs.js          Pack-Opening (gewichtete Zufallsziehung)
js/quartett.js       CPU-Gegnerkarten-Generierung & Duell-Logik
js/online-config.js  Supabase-Zugangsdaten (URL + anon Key)
js/account.js        Konto (Name, Cloud-Speicherstand, Rangliste) über Supabase
js/online.js         Online-PvP: Matchmaking & Match-Sync über Supabase Realtime
js/app.js            UI-Rendering & Event-Handling
images/cards/        Kartenbilder
server.js            Minimaler lokaler Server zum Testen/Spielen
```
