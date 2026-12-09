// ============================================================================
// FAEHIGKEITEN (Abilities)
// ============================================================================
// Fuer bestimmte Karten kann man in der Sammlung fuer ABILITY_COST Muenzen
// eine Faehigkeits-Ladung kaufen (storage.js: buyAbility/abilityChargeCount).
// Beim Zusammenstellen einer Aufstellung (Einzelspieler ODER Online) kann man
// eine gekaufte, noch nicht verbrauchte Ladung fuer DIESES EINE Spiel
// aktivieren - das verbraucht die Ladung sofort, der Effekt gilt dann fuer
// das ganze Spiel (siehe buildAbilityContext).
//
// Online-Hinweis: alle Faehigkeiten, die Rundenwerte oder das Rundenergebnis
// beeinflussen (Wittbrodt/Baumann/Klenk/Wojcik/Brekle/Bunse-Kraemer/Nusime),
// werden von BEIDEN Seiten unabhaengig, aber nach denselben Regeln berechnet
// (applyRoundCardAdjustments/applyRoundWinnerOverride) - jede Seite kennt
// dafuer sowohl ihren EIGENEN als auch den (per Presence synchronisierten)
// GEGNERISCHEN Aktivierungs-Kontext, siehe online.js. Castelot greift absichtlich
// NUR im Einzelspieler, da sie die normale "Gewinner entscheidet"-Regel
// bricht und das im Online-Modus eine neue, fehleranfaellige Absprache
// zwischen beiden Seiten noetig machen wuerde.
const CARD_ABILITIES = {
  wojcik: {
    name: "Saufgelage",
    description: "Das ganze Spiel über: jede Runde, in der die Kategorie APR gewählt wird, gewinnst du automatisch.",
  },
  brekle: {
    name: "Thermomixeis",
    description: "Das ganze Spiel über: jede Runde, in der die Kategorie TMX gewählt wird, gewinnst du automatisch.",
  },
  wittbrodt: {
    name: "Fraukologie",
    description: "In Wittbrodts eigener Runde zählen statt seiner eigenen die Werte von Nusime.",
  },
  klenk: {
    name: "Tübinger Einfluss",
    description: "In Klenks eigener Runde hat die Gegenseite automatisch einen KAF-Wert von 0.",
  },
  schiele: {
    name: "Weihnachtswahnsinn",
    description: "Gewinnst du das Spiel mit Schiele in der Aufstellung, bekommst du die dreifachen Münzen.",
  },
  klostereit: {
    name: "Feuerwehr",
    description: "Gewinnst du eine Runde mit einem eigenen Bronze-Joker und behältst ihn, wird er sofort wieder zum Gold-Joker.",
  },
  schranner: {
    name: "Obsession",
    description: "Verlierst du das Spiel mit Schranner in der Aufstellung, bekommst du automatisch einen Silber-Joker geschenkt.",
  },
  castelot: {
    name: "Poolbusiness",
    description: "Du darfst auch tauschen, wenn du eine Runde verlierst - die Gegenseite entscheidet dann nicht mehr. (Nur im Einzelspieler.)",
  },
  rohde: {
    name: "Werkstattwunder",
    description: "In Rohdes eigener Runde bekommst du - egal ob Sieg oder Niederlage - einen Klon der gegnerischen Karte, falls sie eine Bronze-Karte ist.",
  },
  baumann: {
    name: "Heikifizierung",
    description: "Das ganze Spiel über: deine Bronze-Karten übernehmen die Werte einer zufälligen Silberkarte, Silberkarten die einer zufälligen Goldkarte und Goldkarten die einer zufälligen Elitekarte.",
  },
  nusime: {
    name: "Königin",
    description: "Das ganze Spiel über: jede verlorene Runde zählt als Unentschieden statt als Niederlage.",
  },
  "bunse-kraemer": {
    name: "Schattenfürstin",
    description: "Setzt die Gegenseite in Bunse-Krämers eigener Runde einen Joker ein, verliert sie automatisch (der Joker downgradet trotzdem normal).",
  },
  althoff: {
    name: "Weltmeisterschaft",
    description: "Das ganze Spiel über: jeder eigene Sieg in der Kategorie TMX bringt dir einen Gold-Joker ins Deck.",
  },
};

const EMPTY_ABILITY_CONTEXT = { active: [], baumannReplacements: {} };

function abilityDef(cardId) {
  return CARD_ABILITIES[cardId] || null;
}

// Baut den Faehigkeits-Kontext fuer EIN Spiel aus den fuer DIESES Spiel
// angehakten Karten-IDs. Baumanns Ersatzwerte werden hier EINMALIG gewuerfelt
// (nicht spaeter pro Runde) und sind Teil des Kontexts, damit online beide
// Seiten dieselben Werte verwenden statt unabhaengig verschiedene zu wuerfeln.
function buildAbilityContext(lineupCards, activatedCardIds) {
  const active = activatedCardIds.filter((id) => lineupCards.some((c) => c.id === id));
  const context = { active, baumannReplacements: {} };
  if (active.includes("baumann")) {
    const upgradeTo = { bronze: "silver", silver: "gold", gold: "elite" };
    lineupCards.forEach((card) => {
      if (card.isJoker) return;
      const nextRarity = upgradeTo[card.rarity];
      if (!nextRarity) return; // Elite-Karten haben keine hoehere Stufe
      const pool = CARDS.filter((c) => c.rarity === nextRarity);
      if (pool.length === 0) return;
      context.baumannReplacements[card.id] = pool[Math.floor(Math.random() * pool.length)].id;
    });
  }
  return context;
}

// Wendet alle Faehigkeiten an, die die STATWERTE der eigenen oder
// gegnerischen Runden-Karte veraendern - bevor die Kategorie verglichen wird.
function applyRoundCardAdjustments(myCard, myContext, opponentCard, opponentContext) {
  let adjMyCard = myCard;
  let adjOpponentCard = opponentCard;

  // Wittbrodt (Fraukologie)
  if (myCard && !myCard.isJoker && myCard.id === "wittbrodt" && myContext.active.includes("wittbrodt")) {
    adjMyCard = { ...adjMyCard, stats: { ...CARDS_BY_ID["nusime"].stats } };
  }
  if (opponentCard && !opponentCard.isJoker && opponentCard.id === "wittbrodt" && opponentContext.active.includes("wittbrodt")) {
    adjOpponentCard = { ...adjOpponentCard, stats: { ...CARDS_BY_ID["nusime"].stats } };
  }

  // Baumann (Heikifizierung)
  if (myCard && !myCard.isJoker && myContext.active.includes("baumann") && myContext.baumannReplacements[myCard.id]) {
    adjMyCard = { ...adjMyCard, stats: { ...CARDS_BY_ID[myContext.baumannReplacements[myCard.id]].stats } };
  }
  if (opponentCard && !opponentCard.isJoker && opponentContext.active.includes("baumann") && opponentContext.baumannReplacements[opponentCard.id]) {
    adjOpponentCard = { ...adjOpponentCard, stats: { ...CARDS_BY_ID[opponentContext.baumannReplacements[opponentCard.id]].stats } };
  }

  // Klenk (Tübinger Einfluss) - betrifft die GEGENSEITE von Klenk, nicht Klenk selbst.
  if (opponentCard && !opponentCard.isJoker && opponentCard.id === "klenk" && opponentContext.active.includes("klenk")) {
    adjMyCard = { ...adjMyCard, stats: { ...adjMyCard.stats, kaf: 0 } };
  }
  if (myCard && !myCard.isJoker && myCard.id === "klenk" && myContext.active.includes("klenk")) {
    adjOpponentCard = { ...adjOpponentCard, stats: { ...adjOpponentCard.stats, kaf: 0 } };
  }

  return { myCard: adjMyCard, opponentCard: adjOpponentCard };
}

// Wendet Faehigkeiten an, die direkt das Rundenergebnis ueberschreiben -
// NACHDEM die (ggf. bereits angepassten) Werte verglichen wurden.
function applyRoundWinnerOverride(statKey, naturalWinnerSide, myCard, myContext, opponentCard, opponentContext) {
  let winnerSide = naturalWinnerSide;

  if (myContext.active.includes("wojcik") && statKey === "apr") winnerSide = "player";
  else if (opponentContext.active.includes("wojcik") && statKey === "apr") winnerSide = "cpu";
  else if (myContext.active.includes("brekle") && statKey === "tmx") winnerSide = "player";
  else if (opponentContext.active.includes("brekle") && statKey === "tmx") winnerSide = "cpu";

  if (myCard && myCard.id === "bunse-kraemer" && myContext.active.includes("bunse-kraemer") && opponentCard && opponentCard.isJoker) {
    winnerSide = "player";
  }
  if (opponentCard && opponentCard.id === "bunse-kraemer" && opponentContext.active.includes("bunse-kraemer") && myCard && myCard.isJoker) {
    winnerSide = "cpu";
  }

  if (winnerSide === "cpu" && myContext.active.includes("nusime")) winnerSide = "draw";
  if (winnerSide === "player" && opponentContext.active.includes("nusime")) winnerSide = "draw";

  return winnerSide;
}

// Rein lokale Nebeneffekte, die unabhaengig von einer Tausch-Entscheidung
// direkt nach Feststehen des Rundenergebnisses ausgeloest werden (brauchen
// online keine Synchronisation, da sie nur die eigene Sammlung veraendern).
function applyRoundAbilitySideEffects(state, round, myContext) {
  let changed = false;
  if (round.card && !round.card.isJoker && round.card.id === "rohde" && myContext.active.includes("rohde")) {
    if (round.opponentCard && !round.opponentCard.isJoker && round.opponentCard.rarity === "bronze") {
      addCardToCollection(state, round.opponentCard.id);
      changed = true;
    }
  }
  if (round.winnerSide === "player" && round.statKey === "tmx" && myContext.active.includes("althoff")) {
    state.jokers.push(createJokerInstance(STAT_KEYS[Math.floor(Math.random() * STAT_KEYS.length)], "gold"));
    changed = true;
  }
  if (changed) saveState(state);
}

// Klostereit (Feuerwehr): eigener Bronze-Joker, gewonnen UND behalten -> Gold.
function applyDecisionAbilitySideEffects(state, round, myContext) {
  if (round.winnerSide === "player" && round.decision === "keep" && isJokerId(round.cardId) && myContext.active.includes("klostereit")) {
    const joker = findJokerById(state, round.cardId);
    if (joker && joker.tier === "bronze") {
      joker.tier = "gold";
      saveState(state);
    }
  }
}

// Schiele (Weihnachtswahnsinn): Gesamtsieg -> dreifache Muenzen.
function abilityAdjustedWinReward(baseReward, myContext) {
  return myContext.active.includes("schiele") ? baseReward * 3 : baseReward;
}

// Schranner (Obsession): Gesamtniederlage -> geschenkter Silber-Joker.
function applyMatchAbilitySideEffects(state, matchResult, myContext) {
  if (matchResult === "loss" && myContext.active.includes("schranner")) {
    state.jokers.push(createJokerInstance(STAT_KEYS[Math.floor(Math.random() * STAT_KEYS.length)], "silver"));
    saveState(state);
  }
}
