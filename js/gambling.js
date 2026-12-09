// ============================================================================
// GLÜCKSSPIEL (Lose + Roulette)
// ============================================================================
// Ueber die Muenzenanzeige oben rechts erreichbar. Zwei Spiele:
//  - Lose: fester Preis, Gewinn aus einer festen Wahrscheinlichkeitstabelle
//    mit Erwartungswert EXAKT 10 Muenzen (siehe LOTTERY_PAYOUT_TABLE unten -
//    die Gewichte sind bewusst so gewaehlt, dass hohe Gewinne sehr selten
//    sind und die meisten Lose 0-20 Muenzen bringen).
//  - Roulette: europaeisches Rad (0-36, Einfachzero), Einsatz auf Zahl
//    (36-fach inkl. Einsatz), Farbe oder Gerade/Ungerade (je 2-fach inkl.
//    Einsatz) - genau wie beim echten Roulette.

const LOTTERY_TICKET_COST = 10;
// Gewichte aus 1.000.000, so gewaehlt dass sum(payout*weight)/1.000.000 = 10.
const LOTTERY_PAYOUT_TABLE = [
  { payout: 0, weight: 330054 },
  { payout: 2, weight: 228000 },
  { payout: 5, weight: 190000 },
  { payout: 10, weight: 114000 },
  { payout: 20, weight: 76000 },
  { payout: 50, weight: 38000 },
  { payout: 100, weight: 15200 },
  { payout: 200, weight: 6080 },
  { payout: 400, weight: 2280 },
  { payout: 1000, weight: 386 },
];
const LOTTERY_WEIGHT_TOTAL = LOTTERY_PAYOUT_TABLE.reduce((sum, e) => sum + e.weight, 0);
// Zusaetzlich zum Muenzgewinn gibt es bei jedem Los eine kleine Chance auf 1 Gem.
const LOTTERY_GEM_CHANCE = 0.1;

function canBuyLotteryTicket(state) {
  return state.coins >= LOTTERY_TICKET_COST;
}

function buyLotteryTicket(state) {
  if (!canBuyLotteryTicket(state)) return null;
  state.coins -= LOTTERY_TICKET_COST;
  let roll = Math.random() * LOTTERY_WEIGHT_TOTAL;
  let payout = 0;
  for (const entry of LOTTERY_PAYOUT_TABLE) {
    roll -= entry.weight;
    if (roll <= 0) {
      payout = entry.payout;
      break;
    }
  }
  if (payout > 0) state.coins += payout;
  const gemsWon = Math.random() < LOTTERY_GEM_CHANCE ? 1 : 0;
  if (gemsWon > 0) state.gems = (state.gems || 0) + gemsWon;
  saveState(state);
  return { payout, gemsWon };
}

const ROULETTE_RED_NUMBERS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

// Standard-Reihenfolge der Zahlen auf einem europaeischen Roulette-Rad (NICHT
// 0-36 sortiert) - fuer die Rad-Animation in app.js, damit Segmentfarben und
// Drehwinkel zu einem echten Rad passen.
const ROULETTE_WHEEL_ORDER = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];

function rouletteNumberColor(n) {
  if (n === 0) return "green";
  return ROULETTE_RED_NUMBERS.has(n) ? "red" : "black";
}

// betType: "number" (betValue 0-36, zahlt 36x inkl. Einsatz),
//          "color" (betValue "red"/"black", zahlt 2x inkl. Einsatz),
//          "parity" (betValue "even"/"odd", zahlt 2x inkl. Einsatz, 0 verliert immer)
function canPlayRoulette(state, stake) {
  return Number.isInteger(stake) && stake > 0 && stake <= state.coins;
}

// --------------------------------------------------------------- BLACKJACK
// Klassische Regeln: Dealer zieht bis 17, Blackjack (2 Karten = 21) zahlt
// 3:2, normaler Gewinn zahlt 1:1, Unentschieden gibt den Einsatz zurueck.
const BLACKJACK_SUITS = ["♠", "♥", "♦", "♣"];
const BLACKJACK_RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];

function createBlackjackDeck() {
  const deck = [];
  for (const suit of BLACKJACK_SUITS) {
    for (const rank of BLACKJACK_RANKS) deck.push({ rank, suit });
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function blackjackCardValue(card) {
  if (card.rank === "A") return 11;
  if (card.rank === "J" || card.rank === "Q" || card.rank === "K") return 10;
  return parseInt(card.rank, 10);
}

function blackjackHandValue(hand) {
  let total = hand.reduce((sum, c) => sum + blackjackCardValue(c), 0);
  let aces = hand.filter((c) => c.rank === "A").length;
  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }
  return total;
}

function isBlackjackHand(hand) {
  return hand.length === 2 && blackjackHandValue(hand) === 21;
}

function canPlayBlackjack(state, stake) {
  return Number.isInteger(stake) && stake > 0 && stake <= state.coins;
}

function startBlackjack(state, stake) {
  if (!canPlayBlackjack(state, stake)) return null;
  state.coins -= stake;
  saveState(state);
  const deck = createBlackjackDeck();
  const bj = {
    deck,
    playerHand: [deck.pop(), deck.pop()],
    dealerHand: [deck.pop(), deck.pop()],
    stake,
    stage: "player-turn",
    payout: 0,
    message: "",
  };
  if (isBlackjackHand(bj.playerHand) || isBlackjackHand(bj.dealerHand)) finishBlackjack(state, bj);
  return bj;
}

function blackjackDealerPlay(bj) {
  while (blackjackHandValue(bj.dealerHand) < 17) {
    bj.dealerHand.push(bj.deck.pop());
  }
}

function finishBlackjack(state, bj) {
  const playerValue = blackjackHandValue(bj.playerHand);
  const playerBJ = isBlackjackHand(bj.playerHand);
  const dealerBJ = isBlackjackHand(bj.dealerHand);
  if (playerValue > 21) {
    bj.payout = 0;
    bj.message = "Überkauft – verloren.";
  } else {
    if (!(playerBJ || dealerBJ)) blackjackDealerPlay(bj);
    const dealerValue = blackjackHandValue(bj.dealerHand);
    if (playerBJ && dealerBJ) {
      bj.payout = bj.stake;
      bj.message = "Beide haben Blackjack – unentschieden.";
    } else if (playerBJ) {
      bj.payout = Math.floor(bj.stake * 2.5);
      bj.message = "Blackjack! Auszahlung 3:2.";
    } else if (dealerBJ) {
      bj.payout = 0;
      bj.message = "Dealer hat Blackjack – verloren.";
    } else if (dealerValue > 21) {
      bj.payout = bj.stake * 2;
      bj.message = "Dealer überkauft – gewonnen!";
    } else if (playerValue > dealerValue) {
      bj.payout = bj.stake * 2;
      bj.message = "Gewonnen!";
    } else if (playerValue < dealerValue) {
      bj.payout = 0;
      bj.message = "Verloren.";
    } else {
      bj.payout = bj.stake;
      bj.message = "Unentschieden – Einsatz zurück.";
    }
  }
  if (bj.payout > 0) {
    state.coins += bj.payout;
    saveState(state);
  }
  bj.stage = "done";
}

function blackjackHit(state, bj) {
  if (bj.stage !== "player-turn") return bj;
  bj.playerHand.push(bj.deck.pop());
  if (blackjackHandValue(bj.playerHand) > 21) finishBlackjack(state, bj);
  return bj;
}

function blackjackStand(state, bj) {
  if (bj.stage !== "player-turn") return bj;
  finishBlackjack(state, bj);
  return bj;
}

function playRoulette(state, betType, betValue, stake) {
  if (!canPlayRoulette(state, stake)) return null;
  state.coins -= stake;
  const resultNumber = Math.floor(Math.random() * 37);
  const resultColor = rouletteNumberColor(resultNumber);
  let won = false;
  let multiplier = 0;
  if (betType === "number") {
    won = betValue === resultNumber;
    multiplier = 36;
  } else if (betType === "color") {
    won = resultColor === betValue;
    multiplier = 2;
  } else if (betType === "parity") {
    won = resultNumber !== 0 && (resultNumber % 2 === 0 ? "even" : "odd") === betValue;
    multiplier = 2;
  }
  const payout = won ? stake * multiplier : 0;
  if (payout > 0) state.coins += payout;
  saveState(state);
  return { resultNumber, resultColor, won, payout, stake };
}
