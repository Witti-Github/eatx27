// ============================================================================
// JOKER
// ============================================================================
// Jede der 6 Kategorien (TMX/FRK/KHF/KAF/APR/INS) hat einen eigenen Joker.
// Ein Joker hat in SEINER Kategorie eine feste Wertung je nach Stufe (Elite
// 100, Gold 90, Silber 80, Bronze 70) und in allen anderen Kategorien 0.
// Wird ein Joker in einer Runde eingesetzt und die Runde fuehrt zu einem
// Tausch, geht der Joker NICHT wirklich verloren - er sinkt statt dessen
// automatisch eine Stufe ab (bis Bronze, dann bleibt er auf Bronze). Joker
// zaehlen in der Sammlung einzeln, aber NICHT zur Mindestsammlungsgroesse
// (MIN_COLLECTION_SIZE) - diese betrachtet ohnehin nur state.ownedCards.

const JOKER_TIER_VALUE = { elite: 100, gold: 90, silver: 80, bronze: 70 };
const JOKER_TIER_DOWNGRADE = { elite: "gold", gold: "silver", silver: "bronze", bronze: "bronze" };
const JOKER_TIER_LABEL = { elite: "Elite", gold: "Gold", silver: "Silber", bronze: "Bronze" };
const JOKER_PACK_INTERVAL = 10; // jedes 10. Pack bringt einen Joker statt einer Katalogkarte

function createJokerInstance(category, tier) {
  return {
    id: `joker_${Date.now()}_${Math.random().toString(36).slice(2)}`,
    category,
    tier,
  };
}

// Zieht einen frischen Joker: zufaellige Kategorie, Stufe nach denselben
// Gewichten wie das geoeffnete Pack.
function drawRandomJoker(packTier) {
  const category = STAT_KEYS[Math.floor(Math.random() * STAT_KEYS.length)];
  const tier = pickRarityForPack(packTier);
  return createJokerInstance(category, tier);
}

function jokerStats(joker) {
  const stats = {};
  STAT_KEYS.forEach((key) => {
    stats[key] = key === joker.category ? JOKER_TIER_VALUE[joker.tier] : 0;
  });
  return stats;
}

// Stellt einen Joker als "kartenaehnliches" Objekt dar, damit er ueberall
// dort funktioniert, wo normalerweise eine Katalogkarte erwartet wird
// (resolveRoundStat, decideCpuSwap/decideCpuStatPick, renderCardTile, ...).
function jokerToCardLike(joker) {
  return {
    id: joker.id,
    isJoker: true,
    category: joker.category,
    tier: joker.tier,
    name: `Joker · ${STAT_LABELS[joker.category]}`,
    rarity: joker.tier,
    ovr: JOKER_TIER_VALUE[joker.tier],
    stats: jokerStats(joker),
  };
}

function findJokerById(state, jokerId) {
  return state.jokers.find((j) => j.id === jokerId) || null;
}

function removeJokerById(state, jokerId) {
  state.jokers = state.jokers.filter((j) => j.id !== jokerId);
}

// Tausch mit einem Joker: er wird nicht wirklich weggegeben, sondern sinkt
// eine Stufe ab (Bronze bleibt Bronze).
function downgradeJoker(state, jokerId) {
  const joker = findJokerById(state, jokerId);
  if (!joker) return;
  joker.tier = JOKER_TIER_DOWNGRADE[joker.tier];
}

function isJokerId(id) {
  return typeof id === "string" && id.startsWith("joker_");
}

// Liefert ein kartenaehnliches Objekt fuer eine Sammlungs-ID, egal ob es sich
// um eine normale Katalogkarte oder einen Joker handelt.
function resolveLineupCard(state, id) {
  if (isJokerId(id)) {
    const joker = findJokerById(state, id);
    return joker ? jokerToCardLike(joker) : null;
  }
  return CARDS_BY_ID[id] || null;
}

// Alle fuer eine Aufstellung waehlbaren Items: eigene Katalogkarten + Joker,
// zusammen sortiert nach Staerke (OVR).
function lineupCandidateItems(state) {
  const cardItems = ownedUniqueCardIds(state).map((id) => CARDS_BY_ID[id]);
  const jokerItems = state.jokers.map(jokerToCardLike);
  return [...cardItems, ...jokerItems].sort((a, b) => b.ovr - a.ovr);
}
