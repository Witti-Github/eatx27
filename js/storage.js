// ============================================================================
// SPEICHERSTAND (localStorage)
// ============================================================================

const SAVE_KEY = "eatx27_save_v3";
const STARTING_COINS = 300;
const DAILY_BONUS_AMOUNT = 250;
const PACK_SIZE = 1; // ein Pack enthaelt immer genau eine Karte (grosse Reveal-Animation)
const MATCH_WIN_REWARD_LOCAL = 45;
const MATCH_WIN_REWARD_ONLINE = 75;
const MIN_COLLECTION_SIZE = 3; // Sammlung darf nie unter 3 verschiedene spielbare Items fallen

// Faehigkeiten werden nicht mehr gekauft, sondern pro Karte ueber einen
// Ladebalken gesammelt: jede Benutzung in einer Aufstellung fuellt ihn ein
// Stueck, ein Sieg mit der Karte zusaetzlich. Bei ABILITY_PROGRESS_MAX ist er
// voll und wird automatisch in eine einsatzbereite Ladung umgewandelt.
const ABILITY_PROGRESS_MAX = 10;
const ABILITY_PROGRESS_USAGE = { local: 1, online: 2 };
const ABILITY_PROGRESS_WIN_BONUS = { local: 2, online: 3 };

// Gems: seltene Zweitwaehrung, gegen Muenzen eintauschbar (siehe GEM_EXCHANGES).
// Quellen: 1 Gem pro gewonnener Online-Runde, zufaellig bei Rubbellosen, und
// 1 Gem im Reaktions-Minigame, sobald in einem Durchlauf 100 Muenzen
// gesammelt wurden (siehe gambling.js).
const GEM_EXCHANGES = [
  { gems: 2, coins: 100 },
  { gems: 5, coins: 300 },
  { gems: 10, coins: 750 },
];

// Vier Pack-Stufen, je teurer desto bessere Ziehungswahrscheinlichkeiten
// (muessen pro Pack in Summe 1 ergeben).
const PACK_TIERS = [
  { key: "bronze", label: "Bronzepack", cost: 100, probabilities: { elite: 0.03, gold: 0.08, silver: 0.15, bronze: 0.74 } },
  { key: "silver", label: "Silberpack", cost: 200, probabilities: { elite: 0.03, gold: 0.08, silver: 0.25, bronze: 0.64 } },
  { key: "gold", label: "Goldpack", cost: 300, probabilities: { elite: 0.03, gold: 0.16, silver: 0.25, bronze: 0.56 } },
  { key: "elite", label: "Elitepack", cost: 400, probabilities: { elite: 0.05, gold: 0.2, silver: 0.3, bronze: 0.45 } },
];

function packTierByKey(key) {
  return PACK_TIERS.find((p) => p.key === key) || PACK_TIERS[0];
}

// Verkaufspreise: mehr gleiche Karten auf einmal verkaufen bringt ueberproportional mehr.
const SELL_BUNDLES = {
  bronze: { 1: 16, 3: 60, 5: 120, 10: 280 },
  silver: { 1: 50, 3: 200, 5: 350, 10: 800 },
  gold: { 1: 180, 3: 600, 5: 1100, 10: 2400 },
  elite: { 1: 600, 3: 2000, 5: 4000, 10: 10000 },
};
const SELL_BUNDLE_SIZES = [1, 3, 5, 10];

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function createDefaultState() {
  return {
    coins: STARTING_COINS,
    gems: 0,
    ownedCards: {}, // Sammlung startet komplett leer
    jokers: [], // Joker-Instanzen ({ id, category, tier }) - zaehlen nicht zur Mindestsammlungsgroesse
    leagueIndex: 0, // Fortschritt auf der Einzelspieler-Liga-Leiter (siehe LEAGUES in quartett.js)
    leagueMatchesPlayed: 0, // Spiele in der aktuellen Liga-Stufe, bis zum Aufstieg in die naechste
    lastDailyBonusDate: null,
    abilityCharges: {}, // { cardId: Anzahl verfuegbarer, noch nicht verbrauchter Faehigkeits-Ladungen }
    abilityProgress: {}, // { cardId: 0-10, Ladebalken bis zur naechsten Ladung }
    stats: {
      packsOpened: 0,
      matchesPlayed: 0,
      matchWins: 0,
      matchDraws: 0,
      matchLosses: 0,
      roundsWon: 0,
      roundsLost: 0,
      roundsDrawn: 0,
      cardsWon: 0,
      cardsLost: 0,
      coinsEarnedTotal: STARTING_COINS,
      currentStreak: 0,
      bestStreak: 0,
    },
  };
}

function loadState() {
  const raw = localStorage.getItem(SAVE_KEY);
  if (!raw) {
    const fresh = createDefaultState();
    saveState(fresh);
    return fresh;
  }
  try {
    const parsed = JSON.parse(raw);
    parsed.ownedCards = parsed.ownedCards || {};
    parsed.gems = parsed.gems || 0;
    parsed.jokers = parsed.jokers || [];
    parsed.leagueIndex = parsed.leagueIndex || 0;
    parsed.leagueMatchesPlayed = parsed.leagueMatchesPlayed || 0;
    parsed.abilityCharges = parsed.abilityCharges || {};
    parsed.abilityProgress = parsed.abilityProgress || {};
    parsed.stats = { ...createDefaultState().stats, ...(parsed.stats || {}) };
    return parsed;
  } catch (e) {
    console.error("Speicherstand konnte nicht gelesen werden, setze zurueck.", e);
    const fresh = createDefaultState();
    saveState(fresh);
    return fresh;
  }
}

function saveState(state) {
  localStorage.setItem(SAVE_KEY, JSON.stringify(state));
}

function resetState() {
  localStorage.removeItem(SAVE_KEY);
  return loadState();
}

function ownedUniqueCardIds(state) {
  return Object.keys(state.ownedCards).filter((id) => state.ownedCards[id] > 0);
}

function totalCardCount(state) {
  return Object.values(state.ownedCards).reduce((sum, n) => sum + n, 0);
}

function canClaimDailyBonus(state) {
  return state.lastDailyBonusDate !== todayStr();
}

function claimDailyBonus(state) {
  if (!canClaimDailyBonus(state)) return 0;
  state.lastDailyBonusDate = todayStr();
  state.coins += DAILY_BONUS_AMOUNT;
  state.stats.coinsEarnedTotal += DAILY_BONUS_AMOUNT;
  saveState(state);
  return DAILY_BONUS_AMOUNT;
}

function addCardToCollection(state, cardId) {
  state.ownedCards[cardId] = (state.ownedCards[cardId] || 0) + 1;
}

// Entfernt genau eine Kopie (z.B. bei einem Karten-Tausch).
function removeOneCard(state, cardId) {
  const owned = state.ownedCards[cardId] || 0;
  if (owned <= 0) return;
  if (owned <= 1) {
    delete state.ownedCards[cardId];
  } else {
    state.ownedCards[cardId] = owned - 1;
  }
}

// Verkauft werden darf nur, wenn danach noch mindestens 3 VERSCHIEDENE
// spielbare Items (Karten + Joker) uebrig bleiben - nicht nur 3 Karten
// insgesamt. Sonst koennte ein Verkauf eine ganze Kartenart komplett
// wegraeumen und die Sammlung unter das Minimum fuer eine Aufstellung
// druecken, obwohl die Gesamtanzahl noch ausreichend aussah. Simuliert den
// Verkauf auf einer Kopie von ownedCards, genau wie wouldSwapStrandCollection
// in jokers.js das fuer Tausche macht.
function canSellBundle(state, cardId, qty) {
  const owned = state.ownedCards[cardId] || 0;
  if (owned < qty) return false;
  const remaining = owned - qty;
  // Von jeder Karte, die man besitzt, muss immer mindestens ein Exemplar
  // bleiben - verkaufen geht also nur, wenn man mindestens 2 davon hat.
  if (remaining < 1) return false;
  const simulated = { ownedCards: { ...state.ownedCards, [cardId]: remaining }, jokers: state.jokers };
  return lineupCandidateItems(simulated).length >= MIN_COLLECTION_SIZE;
}

function abilityChargeCount(state, cardId) {
  return state.abilityCharges[cardId] || 0;
}

function abilityProgress(state, cardId) {
  return state.abilityProgress[cardId] || 0;
}

// Erhoeht den Ladebalken einer Karte um amount und wandelt ihn bei Erreichen
// von ABILITY_PROGRESS_MAX automatisch in eine Ladung um (Rest bleibt stehen,
// falls amount den Balken mehrfach fuellen wuerde).
function addAbilityProgress(state, cardId, amount) {
  if (!CARD_ABILITIES[cardId] || amount <= 0) return;
  let progress = abilityProgress(state, cardId) + amount;
  while (progress >= ABILITY_PROGRESS_MAX) {
    progress -= ABILITY_PROGRESS_MAX;
    state.abilityCharges[cardId] = abilityChargeCount(state, cardId) + 1;
  }
  state.abilityProgress[cardId] = progress;
}

// Wird nach jeder Aufstellungs-Runde mit dieser Karte aufgerufen (Einzel-
// spieler wie Online), gleich ob gewonnen, verloren oder unentschieden -
// die Benutzung allein zaehlt schon, ein Sieg gibt zusaetzlich Bonus.
function registerAbilityCardUsage(state, cardId, won, isOnline) {
  if (!CARD_ABILITIES[cardId]) return;
  const mode = isOnline ? "online" : "local";
  let amount = ABILITY_PROGRESS_USAGE[mode];
  if (won) amount += ABILITY_PROGRESS_WIN_BONUS[mode];
  addAbilityProgress(state, cardId, amount);
  saveState(state);
}

function consumeAbilityCharge(state, cardId) {
  const remaining = abilityChargeCount(state, cardId);
  if (remaining <= 0) return false;
  if (remaining <= 1) delete state.abilityCharges[cardId];
  else state.abilityCharges[cardId] = remaining - 1;
  return true;
}

function canExchangeGems(state, exchange) {
  return state.gems >= exchange.gems;
}

function exchangeGemsForCoins(state, exchange) {
  if (!canExchangeGems(state, exchange)) return false;
  state.gems -= exchange.gems;
  state.coins += exchange.coins;
  state.stats.coinsEarnedTotal += exchange.coins;
  saveState(state);
  return true;
}

function sellCardBundle(state, cardId, qty) {
  if (!canSellBundle(state, cardId, qty)) return 0;
  const card = CARDS_BY_ID[cardId];
  const price = SELL_BUNDLES[card.rarity][qty];
  state.ownedCards[cardId] -= qty;
  if (state.ownedCards[cardId] <= 0) delete state.ownedCards[cardId];
  state.coins += price;
  state.stats.coinsEarnedTotal += price;
  saveState(state);
  return price;
}
