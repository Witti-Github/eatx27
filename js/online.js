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
}

function onlineLeaveMatch() {
  stopStatCountdown();
  if (matchChannel) {
    supabaseClient.removeChannel(matchChannel);
    matchChannel = null;
  }
  onlineMatch = null;
}

function onlineSearchForMatch(lineupCardIds, onUpdate) {
  onlineOnUpdate = onUpdate;
  onlineCancelSearch();
  onlineLeaveMatch();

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
        payload: { to: payload.from, from: accountId, matchId: payload.matchId },
      });
      beginMatch(payload.matchId, payload.from, lineupCardIds);
    })
    .on("broadcast", { event: "accept" }, ({ payload }) => {
      if (payload.to !== accountId || onlineMatch) return;
      beginMatch(payload.matchId, payload.from, lineupCardIds);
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
  channel.send({ type: "broadcast", event: "invite", payload: { to: targetId, from: accountId, matchId } });
  proposeTimer = setTimeout(() => {
    proposedTo = null; // keine Antwort -> beim naechsten Versuch neu vorschlagen
  }, 4000);
}

function beginMatch(matchId, opponentId, myLineup) {
  clearTimeout(proposeTimer);
  clearInterval(searchRetryInterval);
  proposedTo = null;
  if (lobbyChannel) {
    supabaseClient.removeChannel(lobbyChannel);
    lobbyChannel = null;
  }

  // Wer die "kleinere" ID hat, bestimmt (als Host) EINMALIG den Waehler-Plan
  // fuer alle 3 Runden und verschickt ihn zusammen mit der Aufstellung - beide
  // Seiten lesen danach denselben Plan, statt ihn unabhaengig zu berechnen.
  // Das schliesst jede Drift zwischen den Seiten aus (siehe hashStringToInt-
  // Kommentar weiter unten, der dieses Verfahren ersetzt hat).
  const amHost = accountId < opponentId;
  onlineMatch = {
    matchId,
    opponentId,
    myLineup,
    opponentLineup: null,
    chooserSchedule: amHost ? [Math.random() < 0.5, Math.random() < 0.5, Math.random() < 0.5] : null,
    lineupAcked: false,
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

  const channel = supabaseClient.channel(`match-${matchId}`);
  matchChannel = channel;

  channel
    .on("broadcast", { event: "lineup" }, ({ payload }) => {
      if (payload.from === accountId || !onlineMatch) return;
      onlineMatch.opponentLineup = payload.cards;
      if (payload.chooserSchedule && !onlineMatch.chooserSchedule) {
        onlineMatch.chooserSchedule = payload.chooserSchedule;
      }
      channel.send({ type: "broadcast", event: "lineup-ack", payload: { from: accountId } });
      maybeStartOnlineRounds();
    })
    .on("broadcast", { event: "lineup-ack" }, ({ payload }) => {
      if (payload.from === accountId || !onlineMatch) return;
      onlineMatch.lineupAcked = true;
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
        sendLineupUntilAcked(channel, myLineup);
      }
    });
}

// Beide Seiten subscriben leicht zeitversetzt (Invite/Accept-Handshake dauert
// unterschiedlich lang) - Broadcasts gehen an niemanden verloren, der noch
// nicht abonniert hat. Deshalb die eigene Aufstellung wiederholt senden, bis
// die Gegnerseite explizit bestaetigt hat, dass sie angekommen ist
// ("lineup-ack"). Wichtig: "ich habe die Aufstellung der Gegenseite erhalten"
// ist KEIN Beweis dafuer, dass die Gegenseite meine erhalten hat - das sind
// zwei unabhaengige Uebertragungen. Ohne den expliziten Ack konnte eine Seite
// ihr Senden vorzeitig einstellen, waehrend die andere Seite nie etwas erhielt
// und ewig wartete. Es werden die AUFGELOESTEN kartenaehnlichen Objekte
// verschickt (nicht nur IDs), weil ein Joker-Eintrag nur im jeweils eigenen
// lokalen Speicherstand existiert - die Gegenseite kann ihn sonst gar nicht
// nachschlagen.
function sendLineupUntilAcked(channel, myLineup) {
  const matchId = onlineMatch.matchId;
  const cards = myLineup.map((id) => resolveLineupCard(state, id));
  const chooserSchedule = onlineMatch.chooserSchedule;
  const resend = () => {
    if (!onlineMatch || onlineMatch.matchId !== matchId || onlineMatch.lineupAcked) return;
    channel.send({ type: "broadcast", event: "lineup", payload: { from: accountId, cards, chooserSchedule } });
    setTimeout(resend, 600);
  };
  resend();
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
  const opponentCard = onlineMatch.opponentLineup[onlineMatch.roundIndex]; // bereits aufgeloestes Objekt, siehe sendLineupUntilAcked
  const amChooser = isMyTurnToChoose(onlineMatch.roundIndex);
  onlineMatch.currentRound = { cardId, opponentCard, amChooser, stage: amChooser ? "select-stat" : "waiting-stat" };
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
  const myCard = resolveLineupCard(state, r.cardId);
  const opponentCard = r.opponentCard;
  const resolved = resolveRoundStat(myCard, opponentCard, statKey);
  Object.assign(r, resolved);

  if (r.winnerSide === "player") {
    state.stats.roundsWon += 1;
    r.stage = "my-decision";
  } else if (r.winnerSide === "cpu") {
    state.stats.roundsLost += 1;
    r.stage = "opponent-decision";
  } else {
    state.stats.roundsDrawn += 1;
    r.stage = "result";
  }
  saveState(state);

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
// Speicherstand aus, Netto-Kartenzahl bleibt dadurch auf beiden Seiten gleich.
// Ausnahme: ein Joker wechselt NIE den Besitzer - spielt man selbst einen,
// sinkt er nur eine Stufe ab (keine Gegenkarte); spielt die Gegenseite einen,
// bekommt man dafuer nichts (ihr Joker sinkt bei ihr lokal ab).
function applyOnlineDecisionLocally(decision) {
  const r = onlineMatch.currentRound;
  r.decision = decision;
  if (decision === "swap") {
    if (isJokerId(r.cardId)) {
      downgradeJoker(state, r.cardId);
    } else {
      removeOneCard(state, r.cardId);
      if (!r.opponentCard.isJoker) {
        addCardToCollection(state, r.opponentCard.id);
      }
    }
    if (r.winnerSide === "player") state.stats.cardsWon += 1;
    else state.stats.cardsLost += 1;
    saveState(state);
  }
  r.stage = "result";
  onlineEmitUpdate();
}

function advanceOnlineRound() {
  onlineMatch.completedRounds.push(onlineMatch.currentRound);
  onlineMatch.roundIndex += 1;
  onlineMatch.currentRound = null;
  if (onlineMatch.roundIndex >= 3) {
    onlineMatch.matchSummary = finalizeMatchResult(state, onlineMatch.completedRounds, MATCH_WIN_REWARD_ONLINE);
  } else {
    startOnlineRound();
  }
  onlineEmitUpdate();
}
