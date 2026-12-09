// ============================================================================
// ONLINE-MODUS (Supabase Realtime) - echtes PvP
// ============================================================================
// Kein Datenbank-Schema noetig: Matchmaking laeuft ueber einen einzigen,
// gemeinsamen Presence-Channel ("lobby-global") - jede und jeder online kann
// gematcht werden, unabhaengig von der eigenen Kartensammlung. Das Spiel
// selbst laeuft ueber Broadcast-Nachrichten auf einem privaten Match-Channel.
// Beide Seiten fuehren exakt dieselbe Logik aus (resolveRoundStat/
// finalizeMatchResult aus quartett.js) und wenden Effekte nur auf ihren
// EIGENEN Speicherstand an - es gibt keinen Server, der Zustand haelt.

// Nutzt die Konto-ID aus account.js (accountId) als stabile Spieler-ID -
// dieselbe Identitaet wie auf der Rangliste.

let lobbyChannel = null;
let matchChannel = null;
let onlineMatch = null; // { matchId, opponentId, myLineup, opponentLineup, roundIndex, completedRounds, currentRound, matchSummary }
let onlineOnUpdate = null;
let proposedTo = null;
let proposeTimer = null;

// ---------------------------------------------------------------------------
// PRAESENZ ("wer ist gerade online" fuer den gruenen Punkt in der Rangliste,
// und "wer wartet gerade in der Online-Warteschlange" fuer den kleinen
// Hinweis oben im Header)
// ---------------------------------------------------------------------------
// Eigener, dauerhafter Presence-Channel - unabhaengig vom Matchmaking-Kanal
// (lobby-global), der nur waehrend der aktiven Online-Suche beigetreten wird.
// Diesem hier tritt man einfach bei, solange man eingeloggt ist, damit die
// Rangliste jederzeit sehen kann, wer gerade die App offen hat. Der Payload
// traegt zusaetzlich ein "searching"-Flag, das waehrend der Online-Suche kurz
// aktualisiert wird (siehe setPresenceSearching) - so sieht JEDE eingeloggte
// Person, wer gerade auf ein Online-Spiel wartet, nicht nur Leute, die selbst
// in der Lobby sind.
let presenceChannel = null;
let onlineAccountIds = new Set();
let onlineSearchingPlayers = new Map(); // accountId -> Anzeigename

function startPresenceHeartbeat() {
  if (presenceChannel) return;
  const channel = supabaseClient.channel("presence-global", {
    config: { presence: { key: accountId } },
  });
  presenceChannel = channel;
  channel
    .on("presence", { event: "sync" }, () => {
      const presenceState = channel.presenceState();
      onlineAccountIds = new Set(Object.keys(presenceState));
      const searching = new Map();
      Object.entries(presenceState).forEach(([id, entries]) => {
        const entry = entries[0];
        if (entry && entry.searching && entry.name) searching.set(id, entry.name);
      });
      onlineSearchingPlayers = searching;
      if (typeof render === "function") render();
    })
    .subscribe((status) => {
      if (status === "SUBSCRIBED") channel.track({ name: getAccountName(), searching: false });
    });
}

// Aktualisiert nur das "searching"-Flag im eigenen Praesenz-Eintrag, ohne den
// Kanal neu zu abonnieren - track() ueberschreibt den bisherigen Payload.
function setPresenceSearching(isSearching) {
  if (!presenceChannel) return;
  presenceChannel.track({ name: getAccountName(), searching: isSearching });
}

function stopPresenceHeartbeat() {
  if (presenceChannel) {
    supabaseClient.removeChannel(presenceChannel);
    presenceChannel = null;
  }
  onlineAccountIds = new Set();
  onlineSearchingPlayers = new Map();
}
let searchRetryInterval = null;

function onlineEmitUpdate() {
  if (onlineOnUpdate) onlineOnUpdate();
}

function onlineCancelSearch() {
  clearTimeout(proposeTimer);
  clearInterval(searchRetryInterval);
  proposedTo = null;
  if (lobbyChannel) {
    supabaseClient.removeChannel(lobbyChannel);
    lobbyChannel = null;
  }
  setPresenceSearching(false);
}

function onlineLeaveMatch() {
  stopStatCountdown();
  if (matchChannel) {
    supabaseClient.removeChannel(matchChannel);
    matchChannel = null;
  }
  onlineMatch = null;
}

function onlineSearchForMatch(lineupCardIds, abilityContext, onUpdate) {
  onlineOnUpdate = onUpdate;
  onlineCancelSearch();
  onlineLeaveMatch();
  setPresenceSearching(true);

  const channel = supabaseClient.channel("lobby-global", {
    config: { presence: { key: accountId } },
  });
  lobbyChannel = channel;

  channel
    .on("presence", { event: "sync" }, () => tryProposeMatch(channel, lineupCardIds))
    .on("broadcast", { event: "invite" }, ({ payload }) => {
      if (payload.to !== accountId || onlineMatch) return;
      channel.send({
        type: "broadcast",
        event: "accept",
        payload: { to: payload.from, from: accountId, matchId: payload.matchId, fromName: getAccountName() },
      });
      beginMatch(payload.matchId, payload.from, lineupCardIds, abilityContext, payload.fromName);
    })
    .on("broadcast", { event: "accept" }, ({ payload }) => {
      if (payload.to !== accountId || onlineMatch) return;
      beginMatch(payload.matchId, payload.from, lineupCardIds, abilityContext, payload.fromName);
    })
    .subscribe((status) => {
      if (status === "SUBSCRIBED") {
        channel.track({ ts: Date.now() });
        searchRetryInterval = setInterval(() => tryProposeMatch(channel, lineupCardIds), 2000);
      }
    });
}

function tryProposeMatch(channel, lineupCardIds) {
  if (onlineMatch || proposedTo) return;
  const presenceState = channel.presenceState();
  const otherIds = Object.keys(presenceState).filter((id) => id !== accountId);
  if (otherIds.length === 0) return;
  const allIds = [accountId, ...otherIds].sort();
  if (allIds[0] !== accountId) return; // nur die/der mit der "kleinsten" ID schlaegt vor
  const targetId = otherIds.sort()[0];
  const matchId = `${accountId}_${targetId}_${Date.now()}`;
  proposedTo = targetId;
  channel.send({
    type: "broadcast",
    event: "invite",
    payload: { to: targetId, from: accountId, matchId, fromName: getAccountName() },
  });
  proposeTimer = setTimeout(() => {
    proposedTo = null; // keine Antwort -> beim naechsten Versuch neu vorschlagen
  }, 4000);
}

function beginMatch(matchId, opponentId, myLineup, abilityContext, opponentName) {
  clearTimeout(proposeTimer);
  clearInterval(searchRetryInterval);
  proposedTo = null;
  if (lobbyChannel) {
    supabaseClient.removeChannel(lobbyChannel);
    lobbyChannel = null;
  }
  setPresenceSearching(false);

  // Wer die "kleinere" ID hat, bestimmt (als Host) EINMALIG den Waehler-Plan
  // fuer alle 3 Runden und verschickt ihn zusammen mit der Aufstellung - beide
  // Seiten lesen danach denselben Plan, statt ihn unabhaengig zu berechnen.
  // Das schliesst jede Drift zwischen den Seiten aus (siehe hashStringToInt-
  // Kommentar weiter unten, der dieses Verfahren ersetzt hat).
  const amHost = accountId < opponentId;
  onlineMatch = {
    matchId,
    opponentId,
    opponentName: opponentName || null,
    myLineup,
    activeAbilityContext: abilityContext || EMPTY_ABILITY_CONTEXT,
    opponentAbilityContext: EMPTY_ABILITY_CONTEXT,
    opponentLineup: null,
    chooserSchedule: amHost ? [Math.random() < 0.5, Math.random() < 0.5, Math.random() < 0.5] : null,
    roundIndex: 0,
    completedRounds: [],
    currentRound: null,
    matchSummary: null,
    // statPick/decision-Broadcasts, die VOR Erreichen der jeweiligen Runde
    // ankommen (Gegenseite ist schneller durchs UI geklickt), wuerden sonst
    // vom round-Abgleich der Listener verworfen und nie wiederholt - das
    // haengt die wartende Seite dauerhaft bei "Gegner wählt die Kategorie"
    // fest. Deshalb hier zwischenspeichern und beim Erreichen der Runde
    // nachtraeglich anwenden (siehe startOnlineRound/resolveStatForOnlineRound).
    pendingStatPicks: {},
    pendingDecisions: {},
  };
  onlineEmitUpdate();

  // Aufstellung wird ueber PRESENCE ausgetauscht statt ueber Broadcast: eine
  // Broadcast-Nachricht, die ankommt bevor die Gegenseite ihren Channel fertig
  // abonniert hat, geht spurlos verloren (kein Replay) - genau das fuehrte zu
  // dauerhaft haengendem "Verbinde mit Gegner…" auf einer Seite. Presence loest
  // das zuverlaessig: Supabase synct bei JEDEM Beitritt automatisch den
  // vollstaendigen aktuellen Zustand aller Teilnehmenden nach, unabhaengig
  // davon, wer zuerst da war.
  const channel = supabaseClient.channel(`match-${matchId}`, {
    config: { presence: { key: accountId } },
  });
  matchChannel = channel;

  channel
    .on("presence", { event: "sync" }, () => {
      if (!onlineMatch || onlineMatch.opponentLineup) return;
      const presenceState = channel.presenceState();
      const entries = presenceState[opponentId];
      if (!entries || !entries[0]) return;
      onlineMatch.opponentLineup = entries[0].cards;
      if (entries[0].chooserSchedule && !onlineMatch.chooserSchedule) {
        onlineMatch.chooserSchedule = entries[0].chooserSchedule;
      }
      onlineMatch.opponentAbilityContext = entries[0].abilityContext || EMPTY_ABILITY_CONTEXT;
      maybeStartOnlineRounds();
    })
    .on("broadcast", { event: "statPick" }, ({ payload }) => {
      if (!onlineMatch || payload.from === accountId) return;
      if (payload.round !== onlineMatch.roundIndex) {
        onlineMatch.pendingStatPicks[payload.round] = payload.statKey;
        return;
      }
      resolveIncomingStatPick(payload.statKey);
    })
    .on("broadcast", { event: "decision" }, ({ payload }) => {
      if (!onlineMatch || payload.from === accountId) return;
      if (payload.round !== onlineMatch.roundIndex) {
        onlineMatch.pendingDecisions[payload.round] = payload.decision;
        return;
      }
      applyIncomingDecision(payload.decision);
    })
    .subscribe((status) => {
      if (status === "SUBSCRIBED" && onlineMatch) {
        // Joker in der Aufstellung sinken jetzt (einmalig) eine Stufe ab -
        // die Gegenseite bekommt hier schon die abgesunkene Stufe zu sehen,
        // siehe downgradeJokersInLineup in jokers.js.
        downgradeJokersInLineup(state, myLineup);
        saveState(state);
        const cards = myLineup.map((id) => resolveLineupCard(state, id));
        channel.track({ cards, chooserSchedule: onlineMatch.chooserSchedule, abilityContext: onlineMatch.activeAbilityContext });
      }
    });
}

function maybeStartOnlineRounds() {
  if (!onlineMatch || !onlineMatch.opponentLineup || onlineMatch.currentRound) return;
  startOnlineRound();
}

// Wer waehlen darf, steht im einmal vom Host verschickten chooserSchedule
// (siehe beginMatch) - true bedeutet "der Host waehlt diese Runde".
function isMyTurnToChoose(roundIndex) {
  const amHost = accountId < onlineMatch.opponentId;
  const hostChooses = onlineMatch.chooserSchedule[roundIndex];
  return amHost ? hostChooses : !hostChooses;
}

function startOnlineRound() {
  const cardId = onlineMatch.myLineup[onlineMatch.roundIndex];
  const card = resolveLineupCard(state, cardId);
  const opponentCard = onlineMatch.opponentLineup[onlineMatch.roundIndex]; // bereits aufgeloestes Objekt, siehe Presence-Sync in beginMatch
  const amChooser = isMyTurnToChoose(onlineMatch.roundIndex);
  onlineMatch.currentRound = { cardId, card, opponentCard, amChooser, stage: amChooser ? "select-stat" : "waiting-stat" };
  if (amChooser) {
    startStatCountdown(() => submitOnlineStatPick(randomStatKey()));
  } else if (onlineMatch.roundIndex in onlineMatch.pendingStatPicks) {
    const statKey = onlineMatch.pendingStatPicks[onlineMatch.roundIndex];
    delete onlineMatch.pendingStatPicks[onlineMatch.roundIndex];
    resolveStatForOnlineRound(statKey);
    return;
  }
  onlineEmitUpdate();
}

function submitOnlineStatPick(statKey) {
  const r = onlineMatch && onlineMatch.currentRound;
  if (!r || !r.amChooser || r.statKey) return;
  stopStatCountdown();
  matchChannel.send({
    type: "broadcast",
    event: "statPick",
    payload: { from: accountId, round: onlineMatch.roundIndex, statKey },
  });
  resolveStatForOnlineRound(statKey);
}

function resolveIncomingStatPick(statKey) {
  const r = onlineMatch.currentRound;
  if (!r || r.amChooser || r.statKey) return;
  resolveStatForOnlineRound(statKey);
}

// "player" = ich, "cpu" = Gegner (Namen aus resolveRoundStat wiederverwendet).
function resolveStatForOnlineRound(statKey) {
  const r = onlineMatch.currentRound;
  const myCard = r.card;
  const opponentCard = r.opponentCard;
  const resolved = resolveRoundStat(myCard, opponentCard, statKey, onlineMatch.activeAbilityContext, onlineMatch.opponentAbilityContext);
  Object.assign(r, resolved);

  if (r.winnerSide === "player") {
    state.stats.roundsWon += 1;
    state.gems = (state.gems || 0) + 1; // 1 Gem pro gewonnener Online-Runde
  } else if (r.winnerSide === "cpu") {
    state.stats.roundsLost += 1;
  } else {
    state.stats.roundsDrawn += 1;
  }
  registerAbilityCardUsage(state, r.cardId, r.winnerSide === "player", true);

  // Dolic (Helikopter) und Brekle-Olli (Intervention) erzwingen einen Tausch
  // OHNE normale Tausch/Behalten-Entscheidung - beide Seiten berechnen das
  // unabhaengig, aber symmetrisch aus ihrer eigenen Sicht (siehe
  // abilities.js), deshalb braucht es dafuer KEINEN eigenen Broadcast.
  let forcedDecision = null;
  if (r.winnerSide !== "draw") {
    const stolenCard = brekleOlliLoserOverride(r.winnerSide, myCard, onlineMatch.activeAbilityContext, onlineMatch.opponentLineup);
    if (stolenCard) r.opponentCard = stolenCard;

    const myLineupCards = onlineMatch.myLineup.map((id) => resolveLineupCard(state, id));
    const stolenFromMeId = brekleOlliWinnerOverrideCardId(
      r.winnerSide,
      opponentCard,
      onlineMatch.opponentAbilityContext,
      onlineMatch.myLineup,
      myLineupCards
    );
    if (stolenFromMeId) {
      // NUR cardId (fuer applySwapToOwnState's Entfernung) wird ersetzt -
      // r.card (die tatsaechlich gespielte Karte) bleibt unveraendert, damit
      // andere Faehigkeits-Checks (z.B. Rohde/Althoff/Klenk), die die Identitaet
      // der gespielten Rundenkarte pruefen, weiterhin korrekt funktionieren.
      // Fuer die Anzeige ("X ist weg") gibt es dafuer givenUpCard.
      r.cardId = stolenFromMeId;
      r.givenUpCard = resolveLineupCard(state, stolenFromMeId);
    }

    const dolicForced = dolicForcesAutoSwap(r.winnerSide, myCard, onlineMatch.activeAbilityContext, opponentCard, onlineMatch.opponentAbilityContext);
    if (stolenCard || stolenFromMeId || dolicForced) {
      // Sicherheitsnetz gegen Festspielen gilt auch fuer erzwungene Tauschs.
      forcedDecision = wouldSwapStrandCollection(state, r) ? "keep" : "swap";
    }
  }

  if (r.winnerSide === "draw") {
    r.stage = "result";
  } else if (forcedDecision) {
    r.decidedByPlayer = r.winnerSide === "player";
  } else {
    // Normalerweise entscheidet die Gewinnerseite - Castelot (Poolbusiness)
    // kann das umkehren, siehe onlineDecisionMakerIsMe in abilities.js.
    const iDecide = onlineDecisionMakerIsMe(r.winnerSide, onlineMatch.activeAbilityContext, onlineMatch.opponentAbilityContext);
    r.decidedByPlayer = iDecide;
    r.stage = iDecide ? "my-decision" : "opponent-decision";
  }
  saveState(state);
  applyRoundAbilitySideEffects(state, r, onlineMatch.activeAbilityContext);

  if (forcedDecision) {
    applyOnlineDecisionLocally(forcedDecision);
    return;
  }

  if (r.stage === "opponent-decision" && onlineMatch.roundIndex in onlineMatch.pendingDecisions) {
    const decision = onlineMatch.pendingDecisions[onlineMatch.roundIndex];
    delete onlineMatch.pendingDecisions[onlineMatch.roundIndex];
    applyOnlineDecisionLocally(decision);
    return;
  }
  onlineEmitUpdate();
}

function submitOnlineDecision(decision) {
  const r = onlineMatch && onlineMatch.currentRound;
  if (!r || r.stage !== "my-decision") return;
  // Sicherheitsnetz: eine eigene Tausch-Entscheidung darf die eigene Sammlung
  // nie unter 3 verschiedene Items druecken (siehe wouldSwapStrandCollection).
  // Da "keep" symmetrisch auf beiden Seiten nichts veraendert, bleibt das
  // Spiel dabei konsistent.
  if (decision === "swap" && wouldSwapStrandCollection(state, r)) decision = "keep";
  matchChannel.send({
    type: "broadcast",
    event: "decision",
    payload: { from: accountId, round: onlineMatch.roundIndex, decision },
  });
  applyOnlineDecisionLocally(decision);
}

function applyIncomingDecision(decision) {
  const r = onlineMatch.currentRound;
  if (!r || r.stage !== "opponent-decision") return;
  applyOnlineDecisionLocally(decision);
}

// Tausch ist immer 1-zu-1: beide Seiten geben ihre Runden-Karte weg und
// bekommen die des anderen - jede Seite fuehrt das nur auf ihrem eigenen
// Speicherstand aus (applySwapToOwnState aus jokers.js), Netto-Kartenzahl
// bleibt dadurch auf beiden Seiten gleich. Gilt auch fuer Joker: sie wechseln
// jetzt tatsaechlich den Besitz (abgestuft), statt nur lokal abzusinken.
function applyOnlineDecisionLocally(decision) {
  const r = onlineMatch.currentRound;
  r.decision = decision;
  if (decision === "swap") {
    applySwapToOwnState(state, r);
    if (r.winnerSide === "player") state.stats.cardsWon += 1;
    else state.stats.cardsLost += 1;
    saveState(state);
  }
  applyDecisionAbilitySideEffects(state, r, onlineMatch.activeAbilityContext);
  r.stage = "result";
  onlineEmitUpdate();
}

function advanceOnlineRound() {
  onlineMatch.completedRounds.push(onlineMatch.currentRound);
  onlineMatch.roundIndex += 1;
  onlineMatch.currentRound = null;
  if (onlineMatch.roundIndex >= 3) {
    const reward = abilityAdjustedWinReward(MATCH_WIN_REWARD_ONLINE, onlineMatch.activeAbilityContext);
    onlineMatch.matchSummary = finalizeMatchResult(state, onlineMatch.completedRounds, reward);
    applyMatchAbilitySideEffects(state, onlineMatch.matchSummary.matchResult, onlineMatch.activeAbilityContext);
  } else {
    startOnlineRound();
  }
  onlineEmitUpdate();
}
