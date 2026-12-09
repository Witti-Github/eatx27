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
// beeinflussen (Wittbrodt/Baumann/Klenk/Wojcik/Brekle/Bunse-Kraemer/Nusime/
// Willers/Sachse-Brekle/Grabowski), werden von BEIDEN Seiten unabhaengig,
// aber nach denselben Regeln berechnet (applyRoundCardAdjustments/
// applyRoundWinnerOverride) - jede Seite kennt dafuer sowohl ihren EIGENEN
// als auch den (per Presence synchronisierten) GEGNERISCHEN Aktivierungs-
// Kontext, siehe online.js. Castelot (Decision-Maker-Tausch bei Niederlage)
// und Dolic (erzwungener Tausch bei Niederlage) funktionieren ebenfalls
// online, ueber denselben synchronisierten Kontext (siehe
// onlineDecisionMakerIsMe/dolicForcesAutoSwap). Brekle-Olli (Intervention,
// "staerkste Karte der Gegner-Aufstellung stehlen") funktioniert online
// ueber dieselbe Mechanik (siehe brekleOlliLoserOverride/
// brekleOlliWinnerOverrideCardId in online.js), aber nur bezogen auf die
// jeweils bekannte 3er-Aufstellung, nicht die gesamte Sammlung der Gegenseite.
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
    description: "Der Fraukologe weiß wie Fraukes ticken; in seiner Runde kann er schnell zur Thermomixqueen Brigitte Nusime werden.",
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
    description: "Ganz nach dem Motto \"Uns wurde heute einer ausgegeben. Es wahr schön.\" bekommst du in Rohdes eigener Runde, wenn du verlierst, immer einen Klon der gegnerischen Karte.",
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
    description: "Elkes dunkle Schattenaura raubt jegliche Freude. setzt die Gegenseite einen Joker ein, verliert sie die Runde (und der Joker downgradet dennoch).",
  },
  althoff: {
    name: "Weltmeisterschaft",
    description: "Bei der WM gibt Sabine noch mehr Gas; jeder Sieg in der Kategorie TMX bringt dir einen Gold-Joker ins Deck.",
  },
  grabowski: {
    name: "Brötchen verkaufen",
    description: "Sophie verkauft Brötchen und braucht dafür keine Kleidung; spielt der Gegner in der Sangria-Liga, hat sie automatisch gewonnen.",
  },
  dolic: {
    name: "Helikopter",
    description: "Wenn Kevin die Propeller startet, muss man sich in Acht nehmen; wenn der Gegner gegen Kevin gewinnt, werden die Karten automatisch getauscht.",
  },
  willers: {
    name: "Männer schlagen",
    description: "Wenn Aida Männer schlägt, dann trinken diese keinen Aperol mehr; der Aperol-Wert des Gegners wird automatisch für das ganze Spiel auf 0 gesetzt.",
  },
  "brekle-olli": {
    name: "Intervention",
    description: "Wenn Olli vor der Tür steht, heißt das nichts Gutes; verliert er eine Runde, bekommt er im Tausch gegen sich die Karte des Gegners mit der besten Gesamtwertung - die Polizei schaut weg.",
  },
  "sachse-brekle": {
    name: "Schokoladenmangel",
    description: "Wenn der Hunger auf Schokolade groß ist, wird Kerstin sauer; Kaffee und Aperol helfen da nicht und werden für das ganze Spiel auf 50 gesetzt.",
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
  // castelotUsed: Poolbusiness darf pro Spiel nur einmal den Tausch/Behalten-
  // Entscheid bei einer Niederlage an sich reissen, nicht jede Runde erneut.
  const context = { active, baumannReplacements: {}, castelotUsed: false };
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

  // Willers (Männer schlagen) und Sachse-Brekle (Schokoladenmangel) gelten
  // - anders als die meisten anderen Faehigkeiten - fuers GANZE SPIEL, nicht
  // nur die eigene Runde: solange die Faehigkeit aktiviert ist, gilt der
  // Effekt in JEDER Runde, unabhaengig davon, welche Karte gerade gespielt wird.
  if (myContext.active.includes("willers")) {
    adjOpponentCard = { ...adjOpponentCard, stats: { ...adjOpponentCard.stats, apr: 0 } };
  }
  if (opponentContext.active.includes("willers")) {
    adjMyCard = { ...adjMyCard, stats: { ...adjMyCard.stats, apr: 0 } };
  }
  if (myContext.active.includes("sachse-brekle")) {
    adjOpponentCard = { ...adjOpponentCard, stats: { ...adjOpponentCard.stats, kaf: 50, apr: 50 } };
  }
  if (opponentContext.active.includes("sachse-brekle")) {
    adjMyCard = { ...adjMyCard, stats: { ...adjMyCard.stats, kaf: 50, apr: 50 } };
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
  else if (
    myCard &&
    !myCard.isJoker &&
    myCard.id === "grabowski" &&
    myContext.active.includes("grabowski") &&
    opponentCard &&
    !opponentCard.isJoker &&
    opponentCard.league === "Sangria Liga"
  )
    winnerSide = "player";
  else if (
    opponentCard &&
    !opponentCard.isJoker &&
    opponentCard.id === "grabowski" &&
    opponentContext.active.includes("grabowski") &&
    myCard &&
    !myCard.isJoker &&
    myCard.league === "Sangria Liga"
  )
    winnerSide = "cpu";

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
    if (round.winnerSide === "cpu" && round.opponentCard && !round.opponentCard.isJoker) {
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
  if (winnerSide === "cpu") {
    const iOverride = myContext.active.includes("castelot") && !myContext.castelotUsed;
    if (iOverride) myContext.castelotUsed = true;
    return iOverride;
  }
  return false; // draw - keine Entscheidung noetig
}

// Dolic (Helikopter): verliert KEVIN DOLIC selbst eine Runde, gibt es gar
// keine Tausch/Behalten-Entscheidung mehr - es wird automatisch getauscht.
// Symmetrisch wie onlineDecisionMakerIsMe: jede Seite prueft das aus ihrer
// eigenen Sicht (verliere ICH mit meinem Dolic, oder verliert der GEGNER mit
// seinem Dolic), beide Seiten kommen aber zum selben realen Ergebnis.
function dolicForcesAutoSwap(winnerSide, myCard, myContext, opponentCard, opponentContext) {
  if (winnerSide === "cpu") {
    return !!(myCard && !myCard.isJoker && myCard.id === "dolic" && myContext.active.includes("dolic"));
  }
  if (winnerSide === "player") {
    return !!(opponentCard && !opponentCard.isJoker && opponentCard.id === "dolic" && opponentContext.active.includes("dolic"));
  }
  return false; // draw - kein Tausch moeglich
}

// Brekle-Olli (Intervention): verliert er eine Runde, bekommt die eigene
// Seite nicht die in dieser Runde gespielte Gegnerkarte, sondern die
// insgesamt staerkste Karte aus der GESAMTEN Gegner-AUFSTELLUNG (alle 3
// Runden-Karten, nicht nur die dieser Runde) - es gibt keine groessere
// "Sammlung" der Gegenseite, aus der waehlbar waere (CPU besitzt ohnehin
// keine eigene Sammlung, online kennt man nur die 3er-Aufstellung).
function bestCardFromLineup(lineup) {
  if (!lineup || lineup.length === 0) return null;
  return lineup.reduce((best, c) => (c && (!best || c.ovr > best.ovr) ? c : best), null);
}

// Verlierende Seite: wird ausgeloest, wenn die EIGENE gespielte Karte Olli
// ist und seine Faehigkeit aktiv ist. Liefert die zu stehlende Karte (oder
// null, falls nicht zutreffend).
function brekleOlliLoserOverride(winnerSide, myCard, myContext, opponentLineup) {
  if (winnerSide !== "cpu") return null;
  if (!myCard || myCard.isJoker || myCard.id !== "brekle-olli" || !myContext.active.includes("brekle-olli")) return null;
  return bestCardFromLineup(opponentLineup);
}

// Symmetrisches Gegenstueck fuer die GEWINNENDE Seite (nur online relevant -
// im Einzelspieler hat die CPU keine eigene Faehigkeit/Aufstellung, die das
// ausloesen koennte): verliert die GEGENSEITE mit ihrem Brekle-Olli, gibt
// man nicht die selbst gespielte Rundenkarte her, sondern die staerkste
// Karte aus der EIGENEN Aufstellung - exakt die Karte, die die Gegenseite
// als "gestohlen" erhaelt. Liefert die ID der herzugebenden eigenen Karte
// (oder null).
function brekleOlliWinnerOverrideCardId(winnerSide, opponentCard, opponentContext, myLineupIds, myLineupCards) {
  if (winnerSide !== "player") return null;
  if (!opponentCard || opponentCard.isJoker || opponentCard.id !== "brekle-olli" || !opponentContext.active.includes("brekle-olli")) return null;
  const best = bestCardFromLineup(myLineupCards);
  if (!best) return null;
  const idx = myLineupCards.indexOf(best);
  return idx === -1 ? null : myLineupIds[idx];
}
