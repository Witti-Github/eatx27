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
- **Packs**: Ein Standardpack kostet 100 Münzen und enthält genau **eine**
  Karte, gezogen nach festen Wahrscheinlichkeiten: Bronze 74 %, Silber 15 %,
  Gold 8 %, Elite 3 %. Das Öffnen läuft als mehrstufige Reveal-Animation ab:
  Pack pulsiert/schüttelt → Nationalität (Flagge) → Liga → Verein → große
  Karten-Enthüllung mit rarität-farbigem Glow. Während der Animation einmal
  irgendwo klicken überspringt direkt zur fertigen Karte.
- **Liga-Spiel** (ersetzt den früheren 1-Karte-Duell-Modus): Ein Spiel besteht
  immer aus **3 Runden**:
  1. Vor dem Spiel eine 3er-Aufstellung aus der Sammlung wählen (3 verschiedene
     Karten, Auswahlreihenfolge = Rundenreihenfolge).
  2. Jede Runde: eigene Karte ist gesetzt, eine Kategorie wählen
     (TMX/FRK/KHF/KAF/APR/INS) – die Gegnerkarte (eine echte, zufällig aus dem
     gesamten Katalog gezogene Karte) ist bis dahin verdeckt.
  3. Höherer Wert gewinnt die Runde (+35 Münzen für dich bei Rundensieg). Der
     **Rundensieger** entscheidet: **Tausch** (beide Karten wechseln den
     Besitzer) oder **Behalten** (nichts passiert). Verliert der Spieler die
     Runde, entscheidet die CPU automatisch (sie tauscht nur, wenn deine Karte
     besser ist als ihre eigene) – Tausch ist also für die Sammlungsgröße immer
     neutral, nur welche Karten du hast ändert sich.
  4. Gewinnst du mehr Runden als die CPU (z.B. 2:1), **steigst du eine Liga
     auf** (Kreisliga C → Kreisliga A → Bezirksliga → Landesliga →
     Verbandsliga → Champions-Liga). Höhere Liga = stärkere/seltenere
     Gegnerkarten.
- **Verkaufen**: Karten können in Bundles von 1/3/5/10 gleichen Karten verkauft
  werden – je mehr auf einmal, desto besser der Preis pro Karte. Die Sammlung
  darf dabei nie unter 3 Karten (gesamt) fallen.
- **Täglicher Bonus**: einmal pro Kalendertag 50 Münzen geschenkt.
- Speicherstand liegt im `localStorage` des Browsers (pro Browserprofil).

### Preise

| Seltenheit | 1× | 3× gleiche | 5× gleiche | 10× gleiche |
| --- | --- | --- | --- | --- |
| Bronze | 8 | 30 | 60 | 140 |
| Silber | 25 | 100 | 175 | 400 |
| Gold | 90 | 300 | 550 | 1200 |
| Elite | 300 | 1000 | 2000 | 5000 |

## Online-Modus

Im Tab "Online" kannst du echte Partien gegen andere Spieler spielen statt
gegen die CPU – ebenfalls im Liga-System, mit Gegnern aus deiner eigenen Liga.
Technisch läuft das über [Supabase](https://supabase.com) Realtime
(Presence + Broadcast), ohne eigenes Backend und ohne Datenbank-Tabellen:

- Beim Klick auf "Gegner suchen" tritt man einem Presence-Channel für die
  eigene Liga bei (`lobby-league-<index>`). Sind zwei Spieler gleichzeitig dort,
  werden sie automatisch gematcht.
- Das Spiel selbst läuft dann über Broadcast-Nachrichten auf einem privaten
  Match-Channel: beide Seiten tauschen ihre 3er-Aufstellung aus, wählen
  abwechselnd die Kategorie pro Runde und wenden Tausch/Behalten-Entscheidungen
  symmetrisch auf ihre eigene Sammlung an – es gibt keinen Server, der
  Spielstände verwaltet, jede Seite rechnet unabhängig mit denselben Regeln.
- Die Zugangsdaten stehen in `js/online-config.js` (Supabase-URL + öffentlicher
  "anon"/"publishable" Key – unbedenklich im Client-Code, dafür sind diese Keys
  gemacht).
- Bricht eine Seite die Verbindung ab (Tab geschlossen o.ä.), bleibt die andere
  Seite im Wartezustand hängen; "Abbrechen" verlässt das Match jederzeit ohne
  Nebenwirkungen auf die eigene Sammlung.

## Konto & Rangliste

Beim ersten Start fragt die App nach einem Spielernamen. Dieser Name ist das
"Konto": der komplette Spielstand (Münzen, Sammlung, Liga, Statistiken) wird
zusätzlich zum `localStorage` auch in einer Supabase-Tabelle (`players`)
gespeichert und bei jeder Änderung automatisch synchronisiert.

- **Name erneut eingeben** (z.B. auf einem anderen Gerät/Browser, über
  "wechseln" oben rechts) lädt den zugehörigen Cloud-Spielstand und macht ihn
  zum aktuellen – so lässt sich mit demselben Namen von überall weiterspielen.
- Ein **neuer** Name legt ein neues, eigenständiges Profil an.
- Der Tab **"Rangliste"** zeigt alle Konten sortiert nach Liga-Rang.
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
