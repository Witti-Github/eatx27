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
// GEGNERISCHEN Aktivierungs-Kontext, siehe online.js. Castelot (Decision-Maker-
// Tausch bei Niederlage) funktioniert ebenfalls online, ueber denselben
// synchronisierten Kontext (siehe onlineDecisionMakerIsMe in online.js).
const CARD_ABILITIES = {
  wojcik: {
    name: "Saufgelage",
    description: "Wenn Adrian lostrinkt, gibt es kein Halten mehr; du gewinnst automatisch die Kategorie APR, wenn sie gewählt wird.",
  },
  brekle: {
    name: "Thermomixeis",
    description: "Wenn Lea schon kocht, dann aber wohl Thermomixeis; jede Runde, in der die Kategorie TMX gewählt wird, gewinnst du automatisch.",
  },
  wittbrodt: {
    name: "Fraukologie",
    description: "Der Fraukologie weiß wie Fraukes ticken; in seiner Runde kann er schnell zur Thermomixqueen Brigitte Nusime werden.",
  },
  klenk: {
    name: "Tübinger Einfluss",
    description: "Jule macht ihre Gegner zu echten Tübingern, statt Kaffee wird Club Mate getrunken; die Gegenseite hat automatisch einen KAF-Wert von 0.",
  },
  schiele: {
    name: "Weihnachtswahnsinn",
    description: "Janina ist verrückt nach Weihnachten; gewinnst du das Spiel mit Schiele in der Aufstellung, gibts als Weihnachtsgeschenk dreifach Münzen.",
  },
  klostereit: {
    name: "Feuerwehr",
    description: "Wenn die Feuerwehr da ist, braucht man sich keine Sorgen machen. Gewinnst du eine Runde mit einem eigenen Bronzejoker und behältst diesen, wird er sofort wieder zum Gold Joker.",
  },
  schranner: {
    name: "Obsession",
    description: "Martina gibt nie auf. Verlierst du das Spiel mit Schranner in der Aufstellung, bekommst du automatisch einen Silber-Joker geschenkt.",
  },
  castelot: {
    name: "Poolbusiness",
    description: "Benedite macht gute Geschäfte; auch wenn du verlierst, darfst du tauschen, nicht der Gegner.",
  },
  rohde: {
    name: "Werkstattwunder",
    description: "Ganz nach dem Motto \"Uns wurde heute einer ausgegeben. Es wahr schön.\" bekommst du in Rohdes eigener Runde egal ob Sieg oder Niederlage einen Klon der gegnerischen Karte, sofern sie eine Bronze Karte ist.",
  },
  baumann: {
    name: "Heikifizierung",
    description: "Ob vom Fraukling zur Frauke, oder von der Frauke zur Heike; Kebamix verzaubert Bronze- in Silber, Silber- in Gold und Gold- in Elitekarten.",
  },
  nusime: {
    name: "Königin",
    description: "Brigitte gibt einen königlichen Befehl, Ihre Niederlage wird als wohlverdientes Unentschieden gewertet.",
  },
  "bunse-kraemer": {
    name: "Schattenfürstin",
    description: "Elkes dunkle Schattenaura raubt jegliche Freude. setzt die Gegenseite einen Joker ein, verliert sie die Runde (und der Joke downgradet dennoch).",
  },
  althoff: {
    name: "Weltmeisterschaft",
    description: "Bei der WM gibt Sabine noch mehr Gas; jeder Sie in der Kategorie TMX bringt dir einen Gold-Joker ins Deck.",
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

// Castelot (Poolbusiness) online: normalerweise entscheidet die Gewinnerseite
// ueber Tausch/Behalten - ausser die VERLIERENDE Seite hat Castelot aktiv,
// dann entscheidet sie trotz Niederlage selbst. Nur die Faehigkeit der
// verlierenden Seite zaehlt (die der Gewinnerseite aendert nichts, da sie
// ohnehin schon entscheidet). Symmetrisch: beide Seiten berechnen dies aus
// ihrer eigenen Sicht (winnerSide relativ zu sich selbst), kommen aber immer
// zum selben realen Ergebnis, da myContext/opponentContext auf beiden Seiten
// jeweils vertauscht sind.
function onlineDecisionMakerIsMe(winnerSide, myContext, opponentContext) {
  if (winnerSide === "player") return !opponentContext.active.includes("castelot");
  if (winnerSide === "cpu") return myContext.active.includes("castelot");
  return false; // draw - keine Entscheidung noetig
}
