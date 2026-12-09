// ============================================================================
// JOKER
// ============================================================================
// Jede der 6 Kategorien (TMX/FRK/KHF/KAF/APR/INS) hat einen eigenen Joker.
// Ein Joker hat in SEINER Kategorie eine feste Wertung je nach Stufe (Elite
// 100, Gold 90, Silber 80, Bronze 70) und in allen anderen Kategorien 0. Jeder
// aus einem Pack gezogene Joker ist IMMER ein Elite-Joker (100er Wertung).
// Wird ein Joker in einer Runde eingesetzt und die Runde fuehrt zu einem
// Tausch, wechselt er tatsaechlich den Besitz - genau wie eine normale Karte -
// sinkt dabei aber eine Stufe ab (bis Bronze, dann bleibt er auf Bronze), bevor
// er bei der Gegenseite landet (siehe applySwapToOwnState). Joker zaehlen in
// der Sammlung einzeln, aber NICHT zur Mindestsammlungsgroesse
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

// Zieht einen frischen Joker: zufaellige Kategorie, immer Stufe Elite.
function drawRandomJoker() {
  const category = STAT_KEYS[Math.floor(Math.random() * STAT_KEYS.length)];
  return createJokerInstance(category, "elite");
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
    name: `Joker · ${STAT_LABELS[joker.category]} ${JOKER_TIER_VALUE[joker.tier]}`,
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

// Sobald ein Joker in einer Aufstellung "benutzt" wird (das Spiel startet),
// sinkt er sofort eine Stufe ab - unabhaengig davon, ob die Runde spaeter
// gewonnen/verloren oder getauscht/behalten wird. Wird er danach durch einen
// Tausch an die Gegenseite abgegeben, landet er dort bereits in dieser
// abgesunkenen Stufe (siehe applySwapToOwnState - dort wird NICHT nochmal
// abgestuft).
function downgradeJokersInLineup(state, lineupIds) {
  lineupIds.forEach((id) => {
    if (!isJokerId(id)) return;
    const joker = findJokerById(state, id);
    if (joker) joker.tier = JOKER_TIER_DOWNGRADE[joker.tier];
  });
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

// Fuehrt EINEN Tausch auf dem eigenen Speicherstand aus: die eigene
// Runden-Karte (round.cardId) hergeben, die Runden-Karte der Gegenseite
// (round.opponentCard) dafuer erhalten - gilt gleichermassen fuer normale
// Karten und Joker. Ein Joker wechselt dabei tatsaechlich den Besitz; die
// Abstufung ist zu diesem Zeitpunkt aber schon passiert (siehe
// downgradeJokersInLineup, direkt bei Spielbeginn) - hier wird NICHT nochmal
// abgestuft, der Joker kommt genau in der Stufe an, die round.opponentCard
// schon traegt.
function applySwapToOwnState(state, round) {
  if (isJokerId(round.cardId)) {
    removeJokerById(state, round.cardId);
  } else {
    removeOneCard(state, round.cardId);
  }
  if (round.opponentCard.isJoker) {
    state.jokers.push(createJokerInstance(round.opponentCard.category, round.opponentCard.tier));
  } else {
    addCardToCollection(state, round.opponentCard.id);
  }
}

// Verhindert, dass ein Tausch die eigene Sammlung unter die fuer eine
// Aufstellung noetigen 3 verschiedenen Items (Karten + Joker) druecken
// wuerde - sonst koennte man sich durch Pech beim Tauschen "festspielen"
// (z.B. nur noch 2 verschiedene Bronze-Karten besitzen und nie wieder eine
// Partie starten koennen, weil dafuer 3 VERSCHIEDENE Items noetig sind).
// Simuliert den Tausch auf einer Kopie von ownedCards/jokers statt auf dem
// echten Speicherstand.
function wouldSwapStrandCollection(state, round) {
  const simulated = { ownedCards: { ...state.ownedCards }, jokers: state.jokers.map((j) => ({ ...j })) };
  applySwapToOwnState(simulated, round);
  return lineupCandidateItems(simulated).length < 3;
}

// Anzeige-Hilfen: beschreiben eine Runden-Karte als Text, egal ob normale
// Katalogkarte oder Joker. Ein Joker traegt zu diesem Zeitpunkt schon seine
// abgesunkene Stufe (siehe downgradeJokersInLineup bei Spielbeginn), deshalb
// zeigen beide Varianten einfach card.tier direkt an.
function cardDisplayLabel(card) {
  if (!card) return "?";
  return card.isJoker ? `${JOKER_TIER_LABEL[card.tier]}-Joker (${STAT_LABELS[card.category]})` : card.name;
}

function receivedCardLabel(card) {
  if (!card) return "?";
  if (!card.isJoker) return card.name;
  return `${JOKER_TIER_LABEL[card.tier]}-Joker (${STAT_LABELS[card.category]})`;
}
