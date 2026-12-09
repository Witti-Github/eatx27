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
  saveState(state);
  return { payout };
}

const ROULETTE_RED_NUMBERS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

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
