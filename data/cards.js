// ============================================================================
// KARTENDATENBANK
// ============================================================================
// Hier werden alle Karten des Spiels definiert. Um eine NEUE Karte hinzuzufuegen:
//   1. Bild der fertigen Karte (z.B. aus einem Kartengenerator) nach
//      images/cards/<dateiname>.webp legen.
//   2. Unten einen neuen Eintrag in CARD_DEFINITIONS anhaengen (id muss
//      eindeutig sein). Die 6 Stats sollten exakt zu den Zahlen auf der
//      Kartengrafik passen, damit Anzeige und Spiellogik zusammenpassen.
//   3. "ovr" wird automatisch als gerundeter Durchschnitt der 6 Stats berechnet
//      (kann aber ueberschrieben werden, falls die Karte z.B. ein Sonder-Rating hat).
//   4. Seltenheit (rarity) wird automatisch aus dem OVR abgeleitet, siehe
//      RARITY_TIERS weiter unten.
//   5. nationName/league/club werden in der Pack-Opening-Animation angezeigt
//      (Nationalitaet, Liga, Verein werden dort nacheinander enthuellt). Ein
//      neuer Verein oder ein neues Land braucht einen Eintrag in CLUB_LOGOS
//      bzw. NATION_FLAG_IMAGES weiter unten, sonst wird nur ein Emoji-Platzhalter
//      gezeigt.
// ============================================================================

const RARITY_TIERS = [
  { key: "bronze", label: "Bronze", min: 0, max: 69, color: "#8a5a3b" },
  { key: "silver", label: "Silber", min: 70, max: 79, color: "#b9c2c9" },
  { key: "gold", label: "Gold", min: 80, max: 89, color: "#d9b24c" },
  { key: "elite", label: "Elite", min: 90, max: 99, color: "#7b2ff7" },
];

function getRarityForOvr(ovr) {
  return RARITY_TIERS.find((t) => ovr >= t.min && ovr <= t.max) || RARITY_TIERS[0];
}

// Echte Logos/Flaggen fuer die Pack-Reveal-Animation (gemappt ueber die
// vorhandenen club/nationName-Textfelder der Karten, keine neuen Felder noetig).
const CLUB_LOGOS = {
  "SC Paderborn 07": "images/clubs/sc-paderborn-07.png",
  "VfB Stuttgart": "images/clubs/vfb-stuttgart.png",
  "FC Bayern München": "images/clubs/fc-bayern-muenchen.png",
};

const NATION_FLAG_IMAGES = {
  Deutschland: "images/flags/de.png",
  Frankreich: "images/flags/fr.png",
};

function clubLogoFor(club) {
  return CLUB_LOGOS[club] || null;
}

function nationFlagImageFor(nationName) {
  return NATION_FLAG_IMAGES[nationName] || null;
}

// Rohdaten der Karten. "stats" entspricht den 6 Werten auf der Kartengrafik
// (Reihenfolge: TMX, FRK, KHF, KAF, APR, INS).
const CARD_DEFINITIONS = [
  {
    id: "baumann",
    name: "Baumann",
    club: "SC Paderborn 07",
    league: "Vorwerk Liga",
    nationFlag: "\u{1F1E9}\u{1F1EA}", // DE
    nationName: "Deutschland",
    image: "images/cards/baumann.webp",
    stats: { tmx: 95, frk: 89, khf: 90, kaf: 88, apr: 79, ins: 87 },
  },
  {
    id: "althoff",
    name: "Althoff",
    club: "SC Paderborn 07",
    league: "Vorwerk Liga",
    nationFlag: "\u{1F1E9}\u{1F1EA}",
    nationName: "Deutschland",
    image: "images/cards/althoff.webp",
    stats: { tmx: 96, frk: 74, khf: 12, kaf: 89, apr: 93, ins: 87 },
  },
  {
    id: "bunse-kraemer",
    name: "Bunse-Krämer",
    club: "SC Paderborn 07",
    league: "Vorwerk Liga",
    nationFlag: "\u{1F1E9}\u{1F1EA}",
    nationName: "Deutschland",
    image: "images/cards/bunse-kraemer.webp",
    stats: { tmx: 94, frk: 83, khf: 94, kaf: 92, apr: 92, ins: 84 },
  },
  {
    id: "nusime",
    name: "Nusime",
    club: "SC Paderborn 07",
    league: "Vorwerk Liga",
    nationFlag: "\u{1F1E9}\u{1F1EA}",
    nationName: "Deutschland",
    image: "images/cards/nusime.webp",
    stats: { tmx: 97, frk: 98, khf: 96, kaf: 98, apr: 94, ins: 84 },
  },
  {
    id: "castelot",
    name: "Castelot",
    club: "VfB Stuttgart",
    league: "Vorwerk Liga",
    nationFlag: "\u{1F1EB}\u{1F1F7}", // FR
    nationName: "Frankreich",
    image: "images/cards/castelot.webp",
    stats: { tmx: 72, frk: 68, khf: 87, kaf: 85, apr: 71, ins: 56 },
  },
  {
    id: "rohde",
    name: "Rohde",
    club: "SC Paderborn 07",
    league: "Vorwerk Liga",
    nationFlag: "\u{1F1E9}\u{1F1EA}",
    nationName: "Deutschland",
    image: "images/cards/rohde.webp",
    stats: { tmx: 62, frk: 73, khf: 84, kaf: 85, apr: 83, ins: 99 },
  },
  {
    id: "schranner",
    name: "Schranner",
    club: "FC Bayern München",
    league: "Vorwerk Liga",
    nationFlag: "\u{1F1E9}\u{1F1EA}",
    nationName: "Deutschland",
    image: "images/cards/schranner.webp",
    stats: { tmx: 84, frk: 77, khf: 31, kaf: 83, apr: 92, ins: 88 },
  },
  {
    id: "wittbrodt",
    name: "Wittbrodt",
    club: "FC Bayern München",
    league: "Sangria Liga",
    nationFlag: "\u{1F1E9}\u{1F1EA}",
    nationName: "Deutschland",
    image: "images/cards/wittbrodt.webp",
    stats: { tmx: 65, frk: 36, khf: 21, kaf: 17, apr: 70, ins: 12 },
  },
  {
    id: "klenk",
    name: "Klenk",
    club: "VfB Stuttgart",
    league: "Vorwerk Liga",
    nationFlag: "\u{1F1E9}\u{1F1EA}",
    nationName: "Deutschland",
    image: "images/cards/klenk.webp",
    stats: { tmx: 56, frk: 38, khf: 12, kaf: 67, apr: 76, ins: 12 },
  },
  {
    id: "wojcik",
    name: "Wojcik",
    club: "VfB Stuttgart",
    league: "Sangria Liga",
    nationFlag: "\u{1F1E9}\u{1F1EA}",
    nationName: "Deutschland",
    image: "images/cards/wojcik.webp",
    stats: { tmx: 11, frk: 43, khf: 23, kaf: 19, apr: 71, ins: 12 },
  },
  {
    id: "brekle",
    name: "Brekle",
    club: "VfB Stuttgart",
    league: "Sangria Liga",
    nationFlag: "\u{1F1E9}\u{1F1EA}",
    nationName: "Deutschland",
    image: "images/cards/brekle.webp",
    stats: { tmx: 71, frk: 72, khf: 12, kaf: 81, apr: 74, ins: 12 },
  },
  {
    id: "schiele",
    name: "Schiele",
    club: "VfB Stuttgart",
    league: "Sangria Liga",
    nationFlag: "\u{1F1E9}\u{1F1EA}",
    nationName: "Deutschland",
    image: "images/cards/schiele.webp",
    stats: { tmx: 68, frk: 76, khf: 12, kaf: 82, apr: 75, ins: 12 },
  },
  {
    id: "klostereit",
    name: "Klostereit",
    club: "VfB Stuttgart",
    league: "Sangria Liga",
    nationFlag: "\u{1F1E9}\u{1F1EA}",
    nationName: "Deutschland",
    image: "images/cards/klostereit.webp",
    stats: { tmx: 21, frk: 39, khf: 21, kaf: 20, apr: 74, ins: 39 },
  },
  {
    id: "willers",
    name: "Willers",
    club: "VfB Stuttgart",
    league: "Sangria Liga",
    nationFlag: "\u{1F1E9}\u{1F1EA}",
    nationName: "Deutschland",
    image: "images/cards/willers.webp",
    stats: { tmx: 63, frk: 18, khf: 12, kaf: 62, apr: 70, ins: 12 },
  },
  {
    id: "grabowski",
    name: "Grabowski",
    club: "VfB Stuttgart",
    league: "Sangria Liga",
    nationFlag: "\u{1F1E9}\u{1F1EA}",
    nationName: "Deutschland",
    image: "images/cards/grabowski.webp",
    stats: { tmx: 12, frk: 18, khf: 12, kaf: 62, apr: 79, ins: 14 },
  },
  {
    id: "dolic",
    name: "Dolic",
    club: "VfB Stuttgart",
    league: "Sangria Liga",
    nationFlag: "\u{1F1E9}\u{1F1EA}",
    nationName: "Deutschland",
    image: "images/cards/dolic.webp",
    stats: { tmx: 11, frk: 11, khf: 14, kaf: 64, apr: 49, ins: 62 },
  },
  {
    // Eigene id, weil es schon eine Karte mit dem Nachnamen "Brekle" gibt
    // (Lea Brekle, id "brekle") - das hier ist Olli Brekle, eine andere Person.
    id: "brekle-olli",
    name: "Brekle",
    club: "VfB Stuttgart",
    league: "Sangria Liga",
    nationFlag: "\u{1F1E9}\u{1F1EA}",
    nationName: "Deutschland",
    image: "images/cards/brekle-olli.webp",
    stats: { tmx: 73, frk: 76, khf: 12, kaf: 40, apr: 74, ins: 22 },
  },
  {
    id: "sachse-brekle",
    name: "Sachse-Brekle",
    club: "VfB Stuttgart",
    league: "Sangria Liga",
    nationFlag: "\u{1F1E9}\u{1F1EA}",
    nationName: "Deutschland",
    image: "images/cards/sachse-brekle.webp",
    stats: { tmx: 86, frk: 82, khf: 12, kaf: 84, apr: 70, ins: 17 },
  },
];

function buildCard(def) {
  const statValues = Object.values(def.stats);
  const ovr = def.ovr || Math.round(statValues.reduce((a, b) => a + b, 0) / statValues.length);
  const rarity = getRarityForOvr(ovr);
  return { ...def, ovr, rarity: rarity.key };
}

const CARDS = CARD_DEFINITIONS.map(buildCard);
const CARDS_BY_ID = Object.fromEntries(CARDS.map((c) => [c.id, c]));
