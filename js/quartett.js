// ============================================================================
// QUARTETT-DUELL
// ============================================================================
// Ein Spiel besteht immer aus 3 Runden, in jeder Runde setzt du eine deiner
// Karten ein (eine feste 3er-Aufstellung, vorher gewaehlt). Jede Runde wird
// zufaellig entschieden, wer die Kategorie waehlen darf - mal du, mal die
// Gegenseite (im Einzelspieler die CPU). Die Gegnerkarte ist eine echte
// Katalogkarte; im Einzelspieler-Modus ist sie umso staerker/seltener, je
// besser die eigene Kartensammlung im Schnitt ist ("bessere Karten = schwerere
// Gegner"). Der Gewinner einer Runde entscheidet: Tausch (beide Karten
// wechseln den Besitzer) oder Behalten (nichts passiert). Gewinnst du das
// ganze Spiel (mehr Runden als der Gegner), gibt es einmalig Muenzen.

const STAT_KEYS = ["tmx", "frk", "khf", "kaf", "apr", "ins"];
const STAT_LABELS = { tmx: "TMX", frk: "FRK", khf: "KHF", kaf: "KAF", apr: "APR", ins: "INS" };

// Gegner-Staerke im Einzelspieler-Modus: gestaffelt nach dem durchschnittlichen
// OVR der eigenen Sammlung (0-99). Wer bessere Karten besitzt, bekommt also
// automatisch haertere Gegner vorgesetzt.
const OPPONENT_STRENGTH_TIERS = [
  { maxAvgOvr: 40, rarityWeight: { bronze: 70, silver: 25, gold: 5, elite: 0 } },
  { maxAvgOvr: 50, rarityWeight: { bronze: 50, silver: 35, gold: 13, elite: 2 } },
  { maxAvgOvr: 60, rarityWeight: { bronze: 30, silver: 40, gold: 22, elite: 8 } },
  { maxAvgOvr: 70, rarityWeight: { bronze: 15, silver: 35, gold: 35, elite: 15 } },
  { maxAvgOvr: 80, rarityWeight: { bronze: 5, silver: 20, gold: 45, elite: 30 } },
  { maxAvgOvr: Infinity, rarityWeight: { bronze: 0, silver: 5, gold: 35, elite: 60 } },
];

function averageOwnedOvr(state) {
  const ids = ownedUniqueCardIds(state);
  if (ids.length === 0) return 0;
  const sum = ids.reduce((total, id) => total + CARDS_BY_ID[id].ovr, 0);
  return sum / ids.length;
}

function opponentStrengthTier(state) {
  const avgOvr = averageOwnedOvr(state);
  return OPPONENT_STRENGTH_TIERS.find((t) => avgOvr <= t.maxAvgOvr) || OPPONENT_STRENGTH_TIERS[0];
}

function pickRarityForTier(tier) {
  const entries = Object.entries(tier.rarityWeight);
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  let roll = Math.random() * total;
  for (const [key, w] of entries) {
    roll -= w;
    if (roll <= 0) return key;
  }
  return entries[entries.length - 1][0];
}

// Zieht eine echte Katalogkarte als Gegner, gewichtet nach eigener Sammelstaerke.
function drawOpponentCard(state) {
  const tier = opponentStrengthTier(state);
  const rarity = pickRarityForTier(tier);
  const pool = CARDS.filter((c) => c.rarity === rarity);
  const candidates = pool.length > 0 ? pool : CARDS;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

// Die CPU waehlt die Kategorie, in der ihre eigene Karte am staerksten ist.
function decideCpuStatPick(card) {
  return STAT_KEYS.reduce((best, key) => (card.stats[key] > card.stats[best] ? key : best), STAT_KEYS[0]);
}

function resolveRoundStat(playerCard, opponentCard, statKey, myContext = EMPTY_ABILITY_CONTEXT, opponentContext = EMPTY_ABILITY_CONTEXT) {
  const adjusted = applyRoundCardAdjustments(playerCard, myContext, opponentCard, opponentContext);
  const playerValue = adjusted.myCard.stats[statKey];
  const opponentValue = adjusted.opponentCard.stats[statKey];
  let naturalWinnerSide;
  if (playerValue > opponentValue) naturalWinnerSide = "player";
  else if (playerValue < opponentValue) naturalWinnerSide = "cpu";
  else naturalWinnerSide = "draw";
  const winnerSide = applyRoundWinnerOverride(statKey, naturalWinnerSide, playerCard, myContext, opponentCard, opponentContext);
  return { statKey, playerValue, opponentValue, winnerSide };
}

// Die CPU ist gierig: sie tauscht nur, wenn deine Karte staerker ist als ihre
// eigene - ausser der Tausch wuerde die eigene Sammlung unter 3 verschiedene
// Items druecken (siehe wouldSwapStrandCollection in jokers.js), dann bleibt
// die eigene Karte in jedem Fall erhalten.
function decideCpuSwap(playerCard, opponentCard, state, round) {
  if (wouldSwapStrandCollection(state, round)) return "keep";
  return playerCard.ovr > opponentCard.ovr ? "swap" : "keep";
}

// Wendet das Ergebnis EINER Runde auf Sammlung/Statistik an. Muenzen gibt es
// nicht pro Runde, sondern nur einmalig bei einem Gesamtsieg (siehe
// finalizeMatchResult).
function applyRoundEffects(state, round, myContext = EMPTY_ABILITY_CONTEXT) {
  if (round.winnerSide === "player") {
    state.stats.roundsWon += 1;
  } else if (round.winnerSide === "cpu") {
    state.stats.roundsLost += 1;
  } else {
    state.stats.roundsDrawn += 1;
  }

  if (round.decision === "swap") {
    applySwapToOwnState(state, round);
    if (round.winnerSide === "player") state.stats.cardsWon += 1;
    else state.stats.cardsLost += 1;
  }
  saveState(state);
  applyRoundAbilitySideEffects(state, round, myContext);
  applyDecisionAbilitySideEffects(state, round, myContext);
}

// Winstreak-Meilensteine: bei genau diesen Serienlaengen (in Folge
// gewonnene Spiele) gibt es einmalig einen Joker der angegebenen Stufe
// geschenkt - "usw." wird hier als Verdopplung ab 20 fortgesetzt.
const STREAK_MILESTONE_TIER = { 5: "bronze", 10: "silver", 20: "gold", 40: "elite", 80: "elite", 160: "elite" };

// Wertet ein komplettes Spiel (3 Runden) aus: Muenzen nur bei Gesamtsieg.
// winReward wird vom Aufrufer uebergeben, da Einzelspieler- und Online-Siege
// unterschiedlich viele Muenzen bringen (siehe MATCH_WIN_REWARD_LOCAL/_ONLINE).
function finalizeMatchResult(state, rounds, winReward) {
  const playerWins = rounds.filter((r) => r.winnerSide === "player").length;
  const cpuWins = rounds.filter((r) => r.winnerSide === "cpu").length;
  let matchResult;
  if (playerWins > cpuWins) matchResult = "win";
  else if (playerWins < cpuWins) matchResult = "loss";
  else matchResult = "draw";

  state.stats.matchesPlayed += 1;
  let streakReward = null;
  if (matchResult === "win") {
    state.stats.matchWins += 1;
    state.coins += winReward;
    state.stats.coinsEarnedTotal += winReward;
    state.stats.currentStreak = (state.stats.currentStreak || 0) + 1;
    state.stats.bestStreak = Math.max(state.stats.bestStreak || 0, state.stats.currentStreak);
    const tier = STREAK_MILESTONE_TIER[state.stats.currentStreak];
    if (tier) {
      state.jokers.push(createJokerInstance(STAT_KEYS[Math.floor(Math.random() * STAT_KEYS.length)], tier));
      streakReward = { streak: state.stats.currentStreak, tier };
    }
  } else {
    if (matchResult === "draw") state.stats.matchDraws += 1;
    else state.stats.matchLosses += 1;
    state.stats.currentStreak = 0;
  }
  saveState(state);

  return { playerWins, cpuWins, matchResult, winReward, currentStreak: state.stats.currentStreak, streakReward };
}
