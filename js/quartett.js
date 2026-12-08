// ============================================================================
// QUARTETT-DUELL (Liga-System)
// ============================================================================
// Ein Spiel besteht immer aus 3 Runden, in jeder Runde setzt du eine deiner
// Karten ein (eine feste 3er-Aufstellung, vorher gewaehlt) und waehlst eine
// Kategorie. Die Gegnerkarte ist eine echte Katalogkarte, die gewichtet nach
// deiner aktuellen Liga gezogen wird (hoehere Liga = staerkere/seltenere
// Gegner). Der Gewinner einer Runde entscheidet: Tausch (beide Karten wechseln
// den Besitzer) oder Behalten (nichts passiert). Gewinnst du das Spiel (mehr
// Runden als der Gegner), steigst du eine Liga auf.

const STAT_KEYS = ["tmx", "frk", "khf", "kaf", "apr", "ins"];
const STAT_LABELS = { tmx: "TMX", frk: "FRK", khf: "KHF", kaf: "KAF", apr: "APR", ins: "INS" };

const LEAGUE_TIERS = [
  { name: "Kreisliga C", rarityWeight: { bronze: 70, silver: 25, gold: 5, elite: 0 } },
  { name: "Kreisliga A", rarityWeight: { bronze: 50, silver: 35, gold: 13, elite: 2 } },
  { name: "Bezirksliga", rarityWeight: { bronze: 30, silver: 40, gold: 22, elite: 8 } },
  { name: "Landesliga", rarityWeight: { bronze: 15, silver: 35, gold: 35, elite: 15 } },
  { name: "Verbandsliga", rarityWeight: { bronze: 5, silver: 20, gold: 45, elite: 30 } },
  { name: "Champions-Liga", rarityWeight: { bronze: 0, silver: 5, gold: 35, elite: 60 } },
];

function currentLeague(state) {
  return LEAGUE_TIERS[Math.min(state.leagueIndex, LEAGUE_TIERS.length - 1)];
}

function pickRarityForLeague(league) {
  const entries = Object.entries(league.rarityWeight);
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  let roll = Math.random() * total;
  for (const [key, w] of entries) {
    roll -= w;
    if (roll <= 0) return key;
  }
  return entries[entries.length - 1][0];
}

// Zieht eine echte Katalogkarte als Gegner, gewichtet nach aktueller Liga.
function drawOpponentCard(state) {
  const league = currentLeague(state);
  const rarity = pickRarityForLeague(league);
  const pool = CARDS.filter((c) => c.rarity === rarity);
  const candidates = pool.length > 0 ? pool : CARDS;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

function resolveRoundStat(playerCard, opponentCard, statKey) {
  const playerValue = playerCard.stats[statKey];
  const opponentValue = opponentCard.stats[statKey];
  let winnerSide;
  if (playerValue > opponentValue) winnerSide = "player";
  else if (playerValue < opponentValue) winnerSide = "cpu";
  else winnerSide = "draw";
  return { statKey, playerValue, opponentValue, winnerSide };
}

// Die CPU ist gierig: sie tauscht nur, wenn deine Karte staerker ist als ihre eigene.
function decideCpuSwap(playerCard, opponentCard) {
  return playerCard.ovr > opponentCard.ovr ? "swap" : "keep";
}

// Wendet das Ergebnis EINER Runde auf Muenzen/Sammlung/Statistik an.
function applyRoundEffects(state, round) {
  if (round.winnerSide === "player") {
    state.coins += ROUND_WIN_REWARD;
    state.stats.coinsEarnedTotal += ROUND_WIN_REWARD;
    state.stats.roundsWon += 1;
  } else if (round.winnerSide === "cpu") {
    state.stats.roundsLost += 1;
  } else {
    state.stats.roundsDrawn += 1;
  }

  if (round.decision === "swap") {
    removeOneCard(state, round.cardId);
    addCardToCollection(state, round.opponentCard.id);
    if (round.winnerSide === "player") state.stats.cardsWon += 1;
    else state.stats.cardsLost += 1;
  }
  saveState(state);
}

// Wertet ein komplettes Spiel (3 Runden) aus: Liga-Aufstieg bei Sieg.
function finalizeMatchResult(state, rounds) {
  const playerWins = rounds.filter((r) => r.winnerSide === "player").length;
  const cpuWins = rounds.filter((r) => r.winnerSide === "cpu").length;
  let matchResult;
  if (playerWins > cpuWins) matchResult = "win";
  else if (playerWins < cpuWins) matchResult = "loss";
  else matchResult = "draw";

  let rankedUp = false;
  if (matchResult === "win" && state.leagueIndex < LEAGUE_TIERS.length - 1) {
    state.leagueIndex += 1;
    rankedUp = true;
  }

  state.stats.matchesPlayed += 1;
  if (matchResult === "win") state.stats.matchWins += 1;
  else if (matchResult === "draw") state.stats.matchDraws += 1;
  else state.stats.matchLosses += 1;
  saveState(state);

  return { playerWins, cpuWins, matchResult, rankedUp };
}
