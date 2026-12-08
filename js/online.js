// ============================================================================
// ONLINE-MODUS (Supabase Realtime) - echtes PvP nach Liga-Rang
// ============================================================================
// Kein Datenbank-Schema noetig: Matchmaking laeuft ueber einen Presence-Channel
// pro Liga ("lobby-league-N"), das Spiel selbst ueber Broadcast-Nachrichten auf
// einem privaten Match-Channel. Beide Seiten fuehren exakt dieselbe Logik aus
// (resolveRoundStat/finalizeMatchResult aus quartett.js) und wenden Effekte nur
// auf ihren EIGENEN Speicherstand an - es gibt keinen Server, der Zustand haelt.

const ONLINE_ID_KEY = "eatx26_online_player_id";

function getOnlinePlayerId() {
  let id = localStorage.getItem(ONLINE_ID_KEY);
  if (!id) {
    id = crypto.randomUUID ? crypto.randomUUID() : `p_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    localStorage.setItem(ONLINE_ID_KEY, id);
  }
  return id;
}

const onlinePlayerId = getOnlinePlayerId();
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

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
  if (matchChannel) {
    supabaseClient.removeChannel(matchChannel);
    matchChannel = null;
  }
  onlineMatch = null;
}

function onlineSearchForMatch(leagueIndex, lineupCardIds, onUpdate) {
  onlineOnUpdate = onUpdate;
  onlineCancelSearch();
  onlineLeaveMatch();

  const channel = supabaseClient.channel(`lobby-league-${leagueIndex}`, {
    config: { presence: { key: onlinePlayerId } },
  });
  lobbyChannel = channel;

  channel
    .on("presence", { event: "sync" }, () => tryProposeMatch(channel, lineupCardIds))
    .on("broadcast", { event: "invite" }, ({ payload }) => {
      if (payload.to !== onlinePlayerId || onlineMatch) return;
      channel.send({
        type: "broadcast",
        event: "accept",
        payload: { to: payload.from, from: onlinePlayerId, matchId: payload.matchId },
      });
      beginMatch(payload.matchId, payload.from, lineupCardIds);
    })
    .on("broadcast", { event: "accept" }, ({ payload }) => {
      if (payload.to !== onlinePlayerId || onlineMatch) return;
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
  const otherIds = Object.keys(presenceState).filter((id) => id !== onlinePlayerId);
  if (otherIds.length === 0) return;
  const allIds = [onlinePlayerId, ...otherIds].sort();
  if (allIds[0] !== onlinePlayerId) return; // nur die/der mit der "kleinsten" ID schlaegt vor
  const targetId = otherIds.sort()[0];
  const matchId = `${onlinePlayerId}_${targetId}_${Date.now()}`;
  proposedTo = targetId;
  channel.send({ type: "broadcast", event: "invite", payload: { to: targetId, from: onlinePlayerId, matchId } });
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

  onlineMatch = {
    matchId,
    opponentId,
    myLineup,
    opponentLineup: null,
    roundIndex: 0,
    completedRounds: [],
    currentRound: null,
    matchSummary: null,
  };
  onlineEmitUpdate();

  const channel = supabaseClient.channel(`match-${matchId}`);
  matchChannel = channel;

  channel
    .on("broadcast", { event: "lineup" }, ({ payload }) => {
      if (payload.from === onlinePlayerId || !onlineMatch) return;
      onlineMatch.opponentLineup = payload.cardIds;
      maybeStartOnlineRounds();
    })
    .on("broadcast", { event: "statPick" }, ({ payload }) => {
      if (!onlineMatch || payload.from === onlinePlayerId || payload.round !== onlineMatch.roundIndex) return;
      resolveIncomingStatPick(payload.statKey);
    })
    .on("broadcast", { event: "decision" }, ({ payload }) => {
      if (!onlineMatch || payload.from === onlinePlayerId || payload.round !== onlineMatch.roundIndex) return;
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
// die Gegnerseite ihre eigene zurueckgeschickt hat (= sie hat unsere erhalten).
function sendLineupUntilAcked(channel, myLineup) {
  const matchId = onlineMatch.matchId;
  const resend = () => {
    if (!onlineMatch || onlineMatch.matchId !== matchId || onlineMatch.opponentLineup) return;
    channel.send({ type: "broadcast", event: "lineup", payload: { from: onlinePlayerId, cardIds: myLineup } });
    setTimeout(resend, 600);
  };
  resend();
}

function maybeStartOnlineRounds() {
  if (!onlineMatch || !onlineMatch.opponentLineup || onlineMatch.currentRound) return;
  startOnlineRound();
}

function isMyTurnToChoose(roundIndex) {
  const iAmLower = onlinePlayerId < onlineMatch.opponentId;
  return roundIndex % 2 === 0 === iAmLower;
}

function startOnlineRound() {
  const cardId = onlineMatch.myLineup[onlineMatch.roundIndex];
  const opponentCardId = onlineMatch.opponentLineup[onlineMatch.roundIndex];
  const amChooser = isMyTurnToChoose(onlineMatch.roundIndex);
  onlineMatch.currentRound = { cardId, opponentCardId, amChooser, stage: amChooser ? "select-stat" : "waiting-stat" };
  onlineEmitUpdate();
}

function submitOnlineStatPick(statKey) {
  const r = onlineMatch && onlineMatch.currentRound;
  if (!r || !r.amChooser || r.statKey) return;
  matchChannel.send({
    type: "broadcast",
    event: "statPick",
    payload: { from: onlinePlayerId, round: onlineMatch.roundIndex, statKey },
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
  const myCard = CARDS_BY_ID[r.cardId];
  const opponentCard = CARDS_BY_ID[r.opponentCardId];
  const resolved = resolveRoundStat(myCard, opponentCard, statKey);
  Object.assign(r, resolved);

  if (r.winnerSide === "player") {
    state.coins += ROUND_WIN_REWARD;
    state.stats.coinsEarnedTotal += ROUND_WIN_REWARD;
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
  onlineEmitUpdate();
}

function submitOnlineDecision(decision) {
  const r = onlineMatch && onlineMatch.currentRound;
  if (!r || r.stage !== "my-decision") return;
  matchChannel.send({
    type: "broadcast",
    event: "decision",
    payload: { from: onlinePlayerId, round: onlineMatch.roundIndex, decision },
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
function applyOnlineDecisionLocally(decision) {
  const r = onlineMatch.currentRound;
  r.decision = decision;
  if (decision === "swap") {
    removeOneCard(state, r.cardId);
    addCardToCollection(state, r.opponentCardId);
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
    onlineMatch.matchSummary = finalizeMatchResult(state, onlineMatch.completedRounds);
  } else {
    startOnlineRound();
  }
  onlineEmitUpdate();
}
