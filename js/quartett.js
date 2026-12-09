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

// Gegner-Staerke im Einzelspieler-Modus: feste Liga-Leiter statt von der
// eigenen Kartenstaerke abhaengig. Jede Stufe dauert LEAGUE_MATCHES_PER_TIER
// GEWONNENE Spiele (Niederlagen/Unentschieden zaehlen nicht, siehe
// advanceLeagueProgress), danach geht es automatisch zur naechsten Liga; die Eliteliga ist die
// letzte Stufe und bleibt dauerhaft bestehen. Jede Liga hat mehrere moegliche
// Gegner-Aufstellungen (3 Karten, eine pro Runde), gewichtet nach Haeufigkeit.
const LEAGUE_MATCHES_PER_TIER = 10;
const LEAGUES = [
  {
    key: "bronze",
    label: "Bronzeliga",
    compositions: [
      { weight: 80, rarities: ["bronze", "bronze", "bronze"] },
      { weight: 20, rarities: ["bronze", "bronze", "silver"] },
    ],
  },
  {
    key: "silver",
    label: "Silberliga",
    compositions: [
      { weight: 75, rarities: ["bronze", "bronze", "silver"] },
      { weight: 25, rarities: ["bronze", "silver", "silver"] },
    ],
  },
  {
    key: "gold",
    label: "Goldliga",
    compositions: [
      { weight: 75, rarities: ["bronze", "silver", "silver"] },
      { weight: 25, rarities: ["silver", "silver", "silver"] },
    ],
  },
  {
    key: "platin",
    label: "Platinliga",
    compositions: [
      { weight: 80, rarities: ["silver", "silver", "silver"] },
      { weight: 20, rarities: ["silver", "silver", "gold"] },
    ],
  },
  {
    key: "diamant",
    label: "Diamantliga",
    compositions: [
      { weight: 75, rarities: ["silver", "silver", "gold"] },
      { weight: 25, rarities: ["silver", "gold", "gold"] },
    ],
  },
  {
    key: "elite",
    label: "Eliteliga",
    compositions: [
      { weight: 55, rarities: ["gold", "gold", "silver"] },
      { weight: 35, rarities: ["gold", "gold", "gold"] },
      { weight: 10, rarities: ["gold", "gold", "elite"] },
    ],
  },
];

function currentLeague(state) {
  const idx = Math.min(state.leagueIndex || 0, LEAGUES.length - 1);
  return LEAGUES[idx];
}

function pickWeighted(options) {
  const total = options.reduce((sum, o) => sum + o.weight, 0);
  let roll = Math.random() * total;
  for (const o of options) {
    roll -= o.weight;
    if (roll <= 0) return o;
  }
  return options[options.length - 1];
}

function randomCardOfRarity(rarity) {
  const pool = CARDS.filter((c) => c.rarity === rarity);
  const candidates = pool.length > 0 ? pool : CARDS;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

// Baut EINMALIG pro Spiel die 3-Karten-Gegner-Aufstellung (eine Karte pro
// Runde, in Reihenfolge) nach der Zusammensetzung der aktuellen Liga.
function buildOpponentLineupForMatch(state) {
  const composition = pickWeighted(currentLeague(state).compositions);
  return composition.rarities.map((rarity) => randomCardOfRarity(rarity));
}

// Nach jedem Einzelspieler-Spiel (unabhaengig vom Ergebnis): Liga-Fortschritt
// zaehlen und ggf. in die naechste Liga aufsteigen. Gibt die neue Liga zurueck,
// falls gerade aufgestiegen wurde, sonst null.
function advanceLeagueProgress(state, matchResult) {
  // Nur Siege zaehlen zum Aufstieg - Niederlagen und Unentschieden aendern
  // den Fortschritt nicht.
  if (matchResult !== "win") return null;
  state.leagueMatchesPlayed = (state.leagueMatchesPlayed || 0) + 1;
  let promotedTo = null;
  if (state.leagueMatchesPlayed >= LEAGUE_MATCHES_PER_TIER && state.leagueIndex < LEAGUES.length - 1) {
    state.leagueIndex += 1;
    state.leagueMatchesPlayed = 0;
    promotedTo = LEAGUES[state.leagueIndex];
  }
  saveState(state);
  return promotedTo;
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
