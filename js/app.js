// ============================================================================
// UI / APP CONTROLLER
// ============================================================================

let state = loadState();
let currentScreen = "dashboard";
let lastPackResult = null;

// Pack-Opening-Reveal-Animation
const PACK_REVEAL_ORDER = ["shake", "flag", "league", "club", "card"];
const PACK_STAGE_DELAYS = { shake: 1200, flag: 1300, league: 1300, club: 1500 }; // "card" ist der letzte Schritt, kein Auto-Advance mehr
let packStage = "idle"; // idle | shake | flag | league | club | card
let packDrawResult = null; // { card, isNew }
let packSequenceTimer = null;
let openingPackKey = null; // welche Pack-Stufe aktuell geoeffnet wird

// Quartett-Spiel-Flow (3 Runden pro Spiel)
let matchLineup = []; // 3 gewaehlte Karten-IDs fuer dieses Spiel
let lineupSelection = []; // Zwischenauswahl beim Aufstellen (max. 3)
let matchRoundIndex = 0;
let completedRounds = []; // abgeschlossene Rundenobjekte
let currentRound = null; // { cardId, stage, statKey?, opponentCard?, playerValue?, opponentValue?, winnerSide?, decision? }
let matchSummary = null; // { playerWins, cpuWins, matchResult } nach 3 Runden

// Kategorie-Auswahl-Countdown: wer waehlen darf, hat 10 Sekunden Zeit, sonst
// wird automatisch eine zufaellige Kategorie gewaehlt. Gilt fuer Einzelspieler
// und Online gleichermassen (siehe startStatCountdown-Aufrufe unten bzw. in
// renderOnlineRound/startOnlineRound).
const STAT_PICK_SECONDS = 10;
let statCountdownTimer = null;
let statCountdownRemaining = STAT_PICK_SECONDS;

function startStatCountdown(onTimeout) {
  stopStatCountdown();
  statCountdownRemaining = STAT_PICK_SECONDS;
  statCountdownTimer = setInterval(() => {
    statCountdownRemaining -= 1;
    if (statCountdownRemaining <= 0) {
      stopStatCountdown();
      onTimeout();
    } else {
      render();
    }
  }, 1000);
}

function stopStatCountdown() {
  if (statCountdownTimer) {
    clearInterval(statCountdownTimer);
    statCountdownTimer = null;
  }
}

function randomStatKey() {
  return STAT_KEYS[Math.floor(Math.random() * STAT_KEYS.length)];
}

// Online-PvP-Flow (Supabase Realtime)
let onlineLineupSelection = [];
let onlineStatus = "idle"; // idle | searching

// Konto/Name (Supabase) + Rangliste
let accountGateDone = !!getAccountName();
let accountBusy = false;
let accountError = "";
let leaderboardData = null;
let leaderboardLoading = false;
let leaderboardError = "";

const appEl = document.getElementById("app");

function rarityLabel(key) {
  return RARITY_TIERS.find((t) => t.key === key).label;
}
function rarityColor(key) {
  return RARITY_TIERS.find((t) => t.key === key).color;
}

function fmt(n) {
  return n.toLocaleString("de-DE");
}

function setScreen(screen) {
  currentScreen = screen;
  render();
}

function render() {
  if (!accountGateDone) {
    appEl.innerHTML = renderAccountGate();
    wireEvents();
    return;
  }
  appEl.innerHTML = `
    ${renderTopBar()}
    ${renderNav()}
    <main class="screen">${renderScreen()}</main>
  `;
  wireEvents();
}

function renderTopBar() {
  const name = getAccountName();
  return `
    <header class="topbar">
      <div class="brand">EA TX 27</div>
      <div class="account-name">👤 ${escapeHtml(name)} <button class="link-btn" data-action="switch-account">wechseln</button></div>
      <div class="coins">\u{1FA99} <strong>${fmt(state.coins)}</strong> Münzen</div>
    </header>
  `;
}

function renderAccountGate() {
  return `
    <div class="account-gate">
      <section class="card-panel">
        <h2>Willkommen bei EA TX 27!</h2>
        <p class="muted">Gib deinen Spielernamen ein – er erscheint auf der Rangliste und dein Spielstand wird damit gespeichert. Hast du schon einen Namen (z.B. von einem anderen Gerät), gib ihn einfach erneut ein, um deinen Spielstand zu laden.</p>
        <input type="text" id="account-name-input" class="text-input" placeholder="Dein Name" maxlength="20" />
        ${accountError ? `<p class="warning">${escapeHtml(accountError)}</p>` : ""}
        <button class="btn btn-primary" data-action="claim-account" ${accountBusy ? "disabled" : ""}>
          ${accountBusy ? "Lade…" : "Loslegen"}
        </button>
      </section>
    </div>
  `;
}

function renderNav() {
  const tabs = [
    ["dashboard", "Start"],
    ["packs", "Packs öffnen"],
    ["collection", "Sammlung"],
    ["quartett", "Quartett"],
    ["online", "Online"],
    ["leaderboard", "Rangliste"],
  ];
  return `
    <nav class="tabs">
      ${tabs
        .map(
          ([key, label]) =>
            `<button class="tab ${currentScreen === key ? "active" : ""}" data-nav="${key}">${label}</button>`
        )
        .join("")}
    </nav>
  `;
}

function renderScreen() {
  switch (currentScreen) {
    case "dashboard":
      return renderDashboard();
    case "packs":
      return renderPacks();
    case "collection":
      return renderCollection();
    case "quartett":
      return renderQuartett();
    case "online":
      return renderOnline();
    case "leaderboard":
      return renderLeaderboard();
    default:
      return "";
  }
}

// ---------------------------------------------------------------- DASHBOARD
function renderDashboard() {
  const canClaim = canClaimDailyBonus(state);
  const s = state.stats;
  return `
    <section class="card-panel">
      <h2>Willkommen zurück!</h2>
      <p class="muted">Sammle Karten und spiele 3-Runden-Partien: Gewinnst du mehr Runden als die CPU, gibt es ${MATCH_WIN_REWARD_LOCAL} Münzen (online ${MATCH_WIN_REWARD_ONLINE}). Der Gewinner jeder Runde entscheidet, ob er die Karte des Gegners gegen seine eigene tauscht.</p>
      <button class="btn ${canClaim ? "btn-primary" : "btn-disabled"}" data-action="daily-bonus" ${
    canClaim ? "" : "disabled"
  }>
        ${canClaim ? `Täglichen Bonus abholen (+${DAILY_BONUS_AMOUNT} \u{1FA99})` : "Heutigen Bonus bereits abgeholt"}
      </button>
    </section>
    <section class="stats-grid">
      <div class="stat-box"><div class="stat-value">${s.packsOpened}</div><div class="stat-label">Packs geöffnet</div></div>
      <div class="stat-box"><div class="stat-value">${s.matchesPlayed}</div><div class="stat-label">Spiele</div></div>
      <div class="stat-box"><div class="stat-value">${s.matchWins}-${s.matchDraws}-${s.matchLosses}</div><div class="stat-label">Spiele S-U-N</div></div>
      <div class="stat-box"><div class="stat-value">${s.cardsWon}</div><div class="stat-label">Karten gewonnen</div></div>
      <div class="stat-box"><div class="stat-value">${s.cardsLost}</div><div class="stat-label">Karten verloren</div></div>
      <div class="stat-box"><div class="stat-value">${fmt(s.coinsEarnedTotal)}</div><div class="stat-label">Münzen verdient (gesamt)</div></div>
    </section>
  `;
}

// ------------------------------------------------------------------- PACKS
function renderPacks() {
  if (packStage !== "idle") {
    return `
      <section class="card-panel pack-panel">
        <h2>${packTierByKey(openingPackKey).label}</h2>
        ${renderPackRevealStage()}
      </section>
    `;
  }
  return `
    <section class="pack-tier-grid">
      ${PACK_TIERS.map(renderPackTierCard).join("")}
    </section>
    ${lastPackResult ? renderPackResult() : ""}
  `;
}

function renderPackTierCard(tier) {
  const canAfford = state.coins >= tier.cost;
  const odds = RARITY_TIERS.map((r) => `${rarityLabel(r.key)} ${Math.round(tier.probabilities[r.key] * 100)}%`).join(" · ");
  return `
    <div class="card-panel pack-panel" style="--rarity-color:${rarityColor(tier.key)}">
      <h2>${tier.label}</h2>
      <p class="muted">${PACK_SIZE} Karte pro Pack &middot; Kosten: ${tier.cost} \u{1FA99}</p>
      <p class="muted small">${odds}</p>
      <div class="pack-stage pack-stage-small">
        <div class="pack-stage-icon">\u{1F4E6}</div>
      </div>
      <button class="btn ${canAfford ? "btn-primary" : "btn-disabled"}" data-action="open-pack" data-pack="${tier.key}" ${
    canAfford ? "" : "disabled"
  }>
        ${tier.label} öffnen
      </button>
      ${!canAfford ? '<p class="muted small">Nicht genug Münzen – gewinne Quartett-Spiele oder verkaufe Karten aus der Sammlung.</p>' : ""}
    </div>
  `;
}

// Enthuellt in dieser Reihenfolge: Nation (links) -> Liga (rechts) -> Verein (Mitte) -> Karte.
function renderPackRevealStage() {
  const { card, isJoker } = packDrawResult;
  const showCard = packStage === "card";

  if (isJoker) {
    return `
      <div class="pack-stage ${packStage === "shake" ? "shaking" : ""}" data-action="skip-pack-animation" style="--rarity-color:${rarityColor(
      card.rarity
    )}">
        <div class="pack-stage-icon">\u{1F4E6}</div>
        ${showCard ? renderCardRevealOverlay(card) : '<p class="muted small skip-hint">Zum Überspringen klicken</p>'}
      </div>
    `;
  }

  const stepIndex = PACK_REVEAL_ORDER.indexOf(packStage); // shake=0, flag=1, league=2, club=3, card=4
  const showNation = stepIndex >= 1;
  const showLeague = stepIndex >= 2;
  const showClub = stepIndex >= 3;

  return `
    <div class="pack-stage ${packStage === "shake" ? "shaking" : ""}" data-action="skip-pack-animation" style="--rarity-color:${rarityColor(
    card.rarity
  )}">
      <div class="pack-stage-icon">\u{1F4E6}</div>
      <div class="badge-row">
        <div class="badge-slot">${showNation ? renderRevealBadge({ image: nationFlagImageFor(card.nationName), emoji: card.nationFlag, label: card.nationName }) : ""}</div>
        <div class="badge-slot">${showClub ? renderRevealBadge({ image: clubLogoFor(card.club), emoji: "\u{1F6E1}️", label: card.club }) : ""}</div>
        <div class="badge-slot">${showLeague ? renderRevealBadge({ image: null, emoji: "\u{1F3C6}", label: card.league }) : ""}</div>
      </div>
      ${showCard ? renderCardRevealOverlay(card) : '<p class="muted small skip-hint">Zum Überspringen klicken</p>'}
    </div>
  `;
}

function renderRevealBadge({ image, emoji, label }) {
  const visual = image ? `<img class="badge-image" src="${image}" alt="${escapeHtml(label)}" />` : emoji;
  return `
    <div class="badge">
      <div class="badge-emoji">${visual}</div>
      <div class="badge-label">${escapeHtml(label)}</div>
    </div>
  `;
}

function renderCardRevealOverlay(card) {
  return `
    <div class="card-reveal-overlay">
      <div class="card-reveal-burst"></div>
      <div class="card-reveal-card">${renderCardTile(card, {})}</div>
      <div class="card-reveal-rarity">${rarityLabel(card.rarity)}</div>
      <button class="btn btn-primary" data-action="finish-pack">Super!</button>
    </div>
  `;
}

function renderPackResult() {
  return `
    <section class="pack-result">
      <h3>Deine letzte Karte</h3>
      <div class="card-grid">
        ${lastPackResult.map((r) => renderCardTile(r.card, { badge: r.isNew ? "NEU!" : "Dublette" })).join("")}
      </div>
    </section>
  `;
}

// -------------------------------------------------------------- COLLECTION
function renderCollection() {
  const ids = ownedUniqueCardIds(state).sort((a, b) => CARDS_BY_ID[b].ovr - CARDS_BY_ID[a].ovr);
  const total = totalCardCount(state);
  if (ids.length === 0 && state.jokers.length === 0) {
    return `<section class="card-panel"><p class="muted">Noch keine Karten. Öffne ein Pack!</p></section>`;
  }
  return `
    <section>
      ${
        ids.length > 0
          ? `
        <h2>Deine Sammlung (${total} Karten, ${ids.length} verschieden)</h2>
        <p class="muted small">Du musst immer mindestens ${MIN_COLLECTION_SIZE} Karten behalten.</p>
        <div class="card-grid">
          ${ids
            .map((id) => {
              const count = state.ownedCards[id];
              const card = CARDS_BY_ID[id];
              return `
                <div class="collection-item">
                  ${renderCardTile(card, { count })}
                  ${renderSellButtons(id, card, count, total)}
                </div>
              `;
            })
            .join("")}
        </div>
      `
          : ""
      }
      ${renderJokerSection()}
    </section>
  `;
}

function renderJokerSection() {
  if (state.jokers.length === 0) return "";
  const sorted = [...state.jokers].sort((a, b) => JOKER_TIER_VALUE[b.tier] - JOKER_TIER_VALUE[a.tier]);
  return `
    <h2>Deine Joker (${state.jokers.length})</h2>
    <p class="muted small">Joker zählen nicht zur Mindestsammlungsgröße. Jedes ${JOKER_PACK_INTERVAL}. Pack bringt einen.</p>
    <div class="card-grid">
      ${sorted.map((joker) => `<div class="collection-item">${renderCardTile(jokerToCardLike(joker), {})}</div>`).join("")}
    </div>
  `;
}

function renderSellButtons(cardId, card, count, total) {
  const prices = SELL_BUNDLES[card.rarity];
  const buttons = SELL_BUNDLE_SIZES.filter((qty) => count >= qty)
    .map((qty) => {
      const enabled = total - qty >= MIN_COLLECTION_SIZE;
      return `
        <button class="btn btn-sell ${enabled ? "" : "btn-disabled"}" data-action="sell" data-card="${cardId}" data-qty="${qty}" ${
        enabled ? "" : "disabled"
      }>
          ${qty}x verkaufen (+${prices[qty]} \u{1FA99})
        </button>
      `;
    })
    .join("");
  return buttons ? `<div class="sell-buttons">${buttons}</div>` : "";
}

// ---------------------------------------------------------------- QUARTETT
function renderQuartett() {
  if (matchSummary) return renderMatchSummary();
  if (matchLineup.length < 3) return renderLineupPicker();
  if (currentRound.stage === "select-stat") return renderRoundStatPicker();
  if (currentRound.stage === "player-decision") return renderRoundDecision();
  return renderRoundResult();
}

function renderLineupPicker() {
  const items = lineupCandidateItems(state);
  if (items.length < 3) {
    return `
      <section class="card-panel">
        <h2>Quartett-Duell</h2>
        <p class="muted">Du brauchst mindestens 3 verschiedene Karten (oder Joker) für eine Aufstellung. Öffne noch ein paar Packs!</p>
      </section>
    `;
  }
  return `
    <section class="card-panel">
      <h2>Quartett-Duell</h2>
      <p class="muted">Stelle deine 3er-Aufstellung zusammen (${lineupSelection.length}/3 gewählt). Die Reihenfolge der Auswahl ist die Reihenfolge der Runden.</p>
      <div class="card-grid">
        ${items
          .map((item) => {
            const pos = lineupSelection.indexOf(item.id);
            const selected = pos !== -1;
            return `
              <div class="lineup-pick ${selected ? "selected" : ""}" data-action="toggle-lineup-card" data-card="${item.id}">
                ${renderCardTile(item, { count: item.isJoker ? undefined : state.ownedCards[item.id] })}
                ${selected ? `<div class="lineup-pos">Runde ${pos + 1}</div>` : ""}
              </div>
            `;
          })
          .join("")}
      </div>
      <button class="btn btn-primary ${lineupSelection.length === 3 ? "" : "btn-disabled"}" data-action="start-match" ${
    lineupSelection.length === 3 ? "" : "disabled"
  }>
        Spiel starten
      </button>
    </section>
  `;
}

function renderRoundStatPicker() {
  const card = resolveLineupCard(state, currentRound.cardId);
  return `
    <section class="card-panel">
      <h2>Quartett-Duell</h2>
      <p class="muted">Runde ${matchRoundIndex + 1} von 3</p>
      <div class="duel-selected-card">
        ${renderCardTile(card, {})}
        <div><p class="muted">Deine Karte: <strong>${card.name}</strong></p></div>
      </div>
      <h3>Kategorie wählen</h3>
      <p class="muted small">Die Gegnerkarte ist noch verdeckt – wähle die Kategorie, in der deine Karte am stärksten ist!</p>
      <p class="countdown">Noch ${statCountdownRemaining} Sekunden, sonst wird zufällig gewählt</p>
      <div class="stat-grid">
        ${STAT_KEYS.map(
          (key) => `
          <button class="btn stat-btn" data-action="select-round-stat" data-stat="${key}">
            <div class="stat-key-label">${STAT_LABELS[key]}</div>
            <div class="stat-key-value">${card.stats[key]}</div>
          </button>
        `
        ).join("")}
      </div>
    </section>
  `;
}

function renderRoundVs(r) {
  const playerCard = resolveLineupCard(state, r.cardId);
  return `
    <div class="duel-vs">
      <div class="duel-side">
        ${renderCardTile(playerCard, {})}
        <div class="duel-value">${r.playerValue}</div>
      </div>
      <div class="duel-vs-label">VS</div>
      <div class="duel-side">
        ${renderCardTile(r.opponentCard, {})}
        <div class="duel-value">${r.opponentValue}</div>
      </div>
    </div>
  `;
}

function renderRoundDecision() {
  const r = currentRound;
  return `
    <section class="card-panel result-win">
      <h3>Runde ${matchRoundIndex + 1} gewonnen! &middot; Kategorie ${STAT_LABELS[r.statKey]}${r.amChooser ? "" : " (vom Gegner gewählt)"}</h3>
      ${renderRoundVs(r)}
      <p class="muted">Du hast die Runde gewonnen. Was möchtest du tun?</p>
      <div class="decision-buttons">
        <button class="btn btn-primary" data-action="round-decision" data-decision="swap">
          Gegner-Karte übernehmen (Tausch)
        </button>
        <button class="btn" data-action="round-decision" data-decision="keep">
          Eigene Karte behalten
        </button>
      </div>
    </section>
  `;
}

function renderRoundResult() {
  const r = currentRound;
  const resultLabel = r.winnerSide === "player" ? "Runde gewonnen!" : r.winnerSide === "cpu" ? "Runde verloren" : "Unentschieden";
  const resultClass = r.winnerSide === "player" ? "result-win" : r.winnerSide === "cpu" ? "result-loss" : "result-draw";
  const isLastRound = matchRoundIndex === 2;
  return `
    <section class="card-panel match-result ${resultClass}">
      <h3>${resultLabel} &middot; Kategorie ${STAT_LABELS[r.statKey]}${r.amChooser ? "" : " (vom Gegner gewählt)"}</h3>
      ${renderRoundVs(r)}
      ${renderSwapOutcomeText(r)}
      <button class="btn btn-primary" data-action="advance-round">${isLastRound ? "Spiel auswerten" : "Nächste Runde"}</button>
    </section>
  `;
}

function renderSwapOutcomeText(r) {
  if (r.winnerSide === "draw") return '<p class="muted">Niemand gewinnt diese Runde – beide behalten ihre Karte.</p>';
  if (r.decision === "swap") {
    const myCard = resolveLineupCard(state, r.cardId);
    if (myCard.isJoker) {
      return `<p class="warning">Dein Joker (${STAT_LABELS[myCard.category]}) wurde eingesetzt und ist jetzt ${JOKER_TIER_LABEL[myCard.tier]} – er bleibt aber in deiner Sammlung.</p>`;
    }
    if (r.opponentCard.isJoker) {
      return `<p class="warning">${myCard.name} ist weg – ein Joker wechselt nie den Besitzer, du bekommst also nichts dafür.</p>`;
    }
    return `<p class="warning">Tausch! ${myCard.name} ist weg, du bekommst ${r.opponentCard.name} dafür.</p>`;
  }
  return r.winnerSide === "player"
    ? '<p class="muted">Du hast dich entschieden, keine Karte zu tauschen.</p>'
    : '<p class="muted">Die Gegnerin hat sich entschieden, keine Karte zu tauschen.</p>';
}

function renderMatchSummary() {
  const s = matchSummary;
  const resultLabel = s.matchResult === "win" ? "Spiel gewonnen!" : s.matchResult === "draw" ? "Unentschieden" : "Spiel verloren";
  const resultClass = s.matchResult === "win" ? "result-win" : s.matchResult === "draw" ? "result-draw" : "result-loss";
  return `
    <section class="card-panel match-result ${resultClass}">
      <h2>${resultLabel}</h2>
      <p class="score-line">${s.playerWins} : ${s.cpuWins} Runden</p>
      ${s.matchResult === "win" ? `<p class="reward">+${s.winReward} \u{1FA99}</p>` : ""}
      <button class="btn btn-primary" data-action="new-match">Neues Spiel</button>
    </section>
  `;
}

// ------------------------------------------------------------------- ONLINE
function renderOnline() {
  if (!onlineMatch) {
    if (onlineStatus === "searching") return renderOnlineSearching();
    return renderOnlineLineupPicker();
  }
  const opponentLabel = onlineMatch.opponentName || "Gegner";
  if (onlineMatch.matchSummary) return renderOnlineSummary();
  if (!onlineMatch.opponentLineup) return renderOnlineWaiting(`Verbinde mit ${opponentLabel}…`);
  if (onlineMatch.currentRound) return renderOnlineRound();
  return renderOnlineWaiting(`Verbinde mit ${opponentLabel}…`);
}

function renderOnlineLineupPicker() {
  const items = lineupCandidateItems(state);
  if (items.length < 3) {
    return `
      <section class="card-panel">
        <h2>Online-Modus</h2>
        <p class="muted">Du brauchst mindestens 3 verschiedene Karten (oder Joker) für eine Aufstellung. Öffne noch ein paar Packs!</p>
      </section>
    `;
  }
  return `
    <section class="card-panel">
      <h2>Online-Modus</h2>
      <p class="muted">Spiele live gegen einen echten Gegner. Stelle deine 3er-Aufstellung zusammen (${onlineLineupSelection.length}/3 gewählt).</p>
      <div class="card-grid">
        ${items
          .map((item) => {
            const pos = onlineLineupSelection.indexOf(item.id);
            const selected = pos !== -1;
            return `
              <div class="lineup-pick ${selected ? "selected" : ""}" data-action="toggle-online-lineup-card" data-card="${item.id}">
                ${renderCardTile(item, { count: item.isJoker ? undefined : state.ownedCards[item.id] })}
                ${selected ? `<div class="lineup-pos">Runde ${pos + 1}</div>` : ""}
              </div>
            `;
          })
          .join("")}
      </div>
      <button class="btn btn-primary ${onlineLineupSelection.length === 3 ? "" : "btn-disabled"}" data-action="start-online-search" ${
    onlineLineupSelection.length === 3 ? "" : "disabled"
  }>
        Gegner suchen
      </button>
    </section>
  `;
}

function renderOnlineSearching() {
  return `
    <section class="card-panel">
      <h2>Suche Gegner…</h2>
      <p class="muted">Du wirst automatisch mit einer Spielerin oder einem Spieler verbunden, sobald jemand online ist.</p>
      <button class="btn" data-action="cancel-online-search">Abbrechen</button>
    </section>
  `;
}

function renderOnlineWaiting(message) {
  return `
    <section class="card-panel">
      <h2>Online-Spiel</h2>
      <p class="muted">${message}</p>
      <button class="btn" data-action="cancel-online-match">Abbrechen</button>
    </section>
  `;
}

function renderOnlineVs(r) {
  return `
    <div class="duel-vs">
      <div class="duel-side">
        ${renderCardTile(resolveLineupCard(state, r.cardId), {})}
        <div class="duel-value">${r.playerValue}</div>
      </div>
      <div class="duel-vs-label">VS</div>
      <div class="duel-side">
        ${renderCardTile(r.opponentCard, {})}
        <div class="duel-value">${r.opponentValue}</div>
      </div>
    </div>
  `;
}

function renderOnlineRound() {
  const r = onlineMatch.currentRound;
  const roundIndex = onlineMatch.roundIndex;
  const opponentLabel = onlineMatch.opponentName || "Gegner";

  if (r.stage === "select-stat" || r.stage === "waiting-stat") {
    const card = resolveLineupCard(state, r.cardId);
    return `
      <section class="card-panel">
        <h2>Online-Spiel gegen ${opponentLabel}</h2>
        <p class="muted">Runde ${roundIndex + 1} von 3</p>
        <div class="duel-selected-card">
          ${renderCardTile(card, {})}
          <div><p class="muted">Deine Karte: <strong>${card.name}</strong></p></div>
        </div>
        ${
          r.stage === "select-stat"
            ? `
          <h3>Kategorie wählen</h3>
          <p class="muted small">Die Gegnerkarte ist noch verdeckt – wähle die Kategorie, in der deine Karte am stärksten ist!</p>
          <p class="countdown">Noch ${statCountdownRemaining} Sekunden, sonst wird zufällig gewählt</p>
          <div class="stat-grid">
            ${STAT_KEYS.map(
              (key) => `
              <button class="btn stat-btn" data-action="select-online-stat" data-stat="${key}">
                <div class="stat-key-label">${STAT_LABELS[key]}</div>
                <div class="stat-key-value">${card.stats[key]}</div>
              </button>
            `
            ).join("")}
          </div>
        `
            : `<p class="muted">Der Gegner wählt die Kategorie…</p>`
        }
      </section>
    `;
  }

  if (r.stage === "my-decision") {
    return `
      <section class="card-panel result-win">
        <p class="muted small">Gegen ${opponentLabel}</p>
        <h3>Runde ${roundIndex + 1} gewonnen! &middot; Kategorie ${STAT_LABELS[r.statKey]}${r.amChooser ? "" : " (vom Gegner gewählt)"}</h3>
        ${renderOnlineVs(r)}
        <p class="muted">Du hast die Runde gewonnen. Was möchtest du tun?</p>
        <div class="decision-buttons">
          <button class="btn btn-primary" data-action="online-decision" data-decision="swap">
            Gegner-Karte übernehmen (Tausch)
          </button>
          <button class="btn" data-action="online-decision" data-decision="keep">
            Eigene Karte behalten
          </button>
        </div>
      </section>
    `;
  }

  if (r.stage === "opponent-decision") {
    return `
      <section class="card-panel result-loss">
        <p class="muted small">Gegen ${opponentLabel}</p>
        <h3>Runde ${roundIndex + 1} verloren &middot; Kategorie ${STAT_LABELS[r.statKey]}${r.amChooser ? "" : " (vom Gegner gewählt)"}</h3>
        ${renderOnlineVs(r)}
        <p class="muted">Der Gegner entscheidet, ob getauscht wird…</p>
      </section>
    `;
  }

  // stage === "result"
  const resultLabel = r.winnerSide === "player" ? "Runde gewonnen!" : r.winnerSide === "cpu" ? "Runde verloren" : "Unentschieden";
  const resultClass = r.winnerSide === "player" ? "result-win" : r.winnerSide === "cpu" ? "result-loss" : "result-draw";
  const isLastRound = roundIndex === 2;
  return `
    <section class="card-panel match-result ${resultClass}">
      <p class="muted small">Gegen ${opponentLabel}</p>
      <h3>${resultLabel} &middot; Kategorie ${STAT_LABELS[r.statKey]}${r.amChooser ? "" : " (vom Gegner gewählt)"}</h3>
      ${renderOnlineVs(r)}
      ${renderOnlineSwapOutcomeText(r)}
      <button class="btn btn-primary" data-action="advance-online-round">${isLastRound ? "Spiel auswerten" : "Nächste Runde"}</button>
    </section>
  `;
}

function renderOnlineSwapOutcomeText(r) {
  if (r.winnerSide === "draw") return '<p class="muted">Niemand gewinnt diese Runde – beide behalten ihre Karte.</p>';
  if (r.decision === "swap") {
    const myCard = resolveLineupCard(state, r.cardId);
    if (myCard.isJoker) {
      return `<p class="warning">Dein Joker (${STAT_LABELS[myCard.category]}) wurde eingesetzt und ist jetzt ${JOKER_TIER_LABEL[myCard.tier]} – er bleibt aber in deiner Sammlung.</p>`;
    }
    if (r.opponentCard.isJoker) {
      return `<p class="warning">${myCard.name} ist weg – ein Joker wechselt nie den Besitzer, du bekommst also nichts dafür.</p>`;
    }
    return `<p class="warning">Tausch! ${myCard.name} ist weg, du bekommst ${r.opponentCard.name} dafür.</p>`;
  }
  return r.winnerSide === "player"
    ? '<p class="muted">Du hast dich entschieden, keine Karte zu tauschen.</p>'
    : '<p class="muted">Der Gegner hat sich entschieden, keine Karte zu tauschen.</p>';
}

function renderOnlineSummary() {
  const s = onlineMatch.matchSummary;
  const resultLabel = s.matchResult === "win" ? "Spiel gewonnen!" : s.matchResult === "draw" ? "Unentschieden" : "Spiel verloren";
  const resultClass = s.matchResult === "win" ? "result-win" : s.matchResult === "draw" ? "result-draw" : "result-loss";
  return `
    <section class="card-panel match-result ${resultClass}">
      <p class="muted small">Gegen ${onlineMatch.opponentName || "Gegner"}</p>
      <h2>${resultLabel}</h2>
      <p class="score-line">${s.playerWins} : ${s.cpuWins} Runden</p>
      ${s.matchResult === "win" ? `<p class="reward">+${s.winReward} \u{1FA99}</p>` : ""}
      <button class="btn btn-primary" data-action="new-online-match">Neues Online-Spiel</button>
    </section>
  `;
}

// --------------------------------------------------------------- RANGLISTE
function renderLeaderboard() {
  if (leaderboardData === null && !leaderboardLoading && !leaderboardError) {
    loadLeaderboard();
  }
  if (leaderboardLoading) {
    return `<section class="card-panel"><p class="muted">Lade Rangliste…</p></section>`;
  }
  if (leaderboardError) {
    return `
      <section class="card-panel">
        <p class="warning">${escapeHtml(leaderboardError)}</p>
        <button class="btn" data-action="reload-leaderboard">Erneut versuchen</button>
      </section>
    `;
  }
  const myName = getAccountName();
  return `
    <section class="card-panel">
      <h2>Rangliste</h2>
      <table class="leaderboard-table">
        <thead><tr><th>#</th><th>Name</th><th>S-U-N</th></tr></thead>
        <tbody>
          ${leaderboardData
            .map((row, i) => {
              const s = row.stats || {};
              const isMe = row.name === myName;
              return `
                <tr class="${isMe ? "me" : ""}">
                  <td>${i + 1}</td>
                  <td>${escapeHtml(row.name)}</td>
                  <td>${s.matchWins || 0}-${s.matchDraws || 0}-${s.matchLosses || 0}</td>
                </tr>
              `;
            })
            .join("")}
        </tbody>
      </table>
      <button class="btn" data-action="reload-leaderboard">Aktualisieren</button>
    </section>
  `;
}

async function loadLeaderboard() {
  leaderboardLoading = true;
  leaderboardError = "";
  render();
  try {
    leaderboardData = await fetchLeaderboard();
  } catch (e) {
    console.error(e);
    leaderboardError = "Rangliste konnte nicht geladen werden. Prüfe deine Internetverbindung.";
    leaderboardData = null;
  }
  leaderboardLoading = false;
  render();
}

// -------------------------------------------------------------- CARD TILE
function renderCardTile(card, { badge, count } = {}) {
  const color = rarityColor(card.rarity);
  const visual = card.isJoker
    ? `<div class="joker-tile-visual">🃏<div class="joker-tile-category">${STAT_LABELS[card.category]}</div></div>`
    : `<img src="${card.image}" alt="${card.name}" />`;
  return `
    <div class="card-tile" style="--rarity-color:${color}">
      ${visual}
      ${badge ? `<div class="tile-badge">${badge}</div>` : ""}
      ${count ? `<div class="tile-count">x${count}</div>` : ""}
      <div class="tile-rarity">${rarityLabel(card.rarity)}</div>
    </div>
  `;
}

// --------------------------------------------------- PACK-REVEAL-SEQUENZ
function startPackOpening(packKey) {
  let pulled;
  try {
    pulled = openPack(state, packKey);
  } catch (e) {
    alert(e.message);
    return;
  }
  openingPackKey = packKey;
  packDrawResult = pulled[0];
  lastPackResult = pulled;
  packStage = "shake";
  render();
  queuePackAdvance();
}

function queuePackAdvance() {
  clearTimeout(packSequenceTimer);
  const delay = PACK_STAGE_DELAYS[packStage];
  if (delay === undefined) return; // "card" ist der letzte Schritt
  packSequenceTimer = setTimeout(() => {
    const nextIndex = PACK_REVEAL_ORDER.indexOf(packStage) + 1;
    packStage = PACK_REVEAL_ORDER[nextIndex];
    render();
    queuePackAdvance();
  }, delay);
}

function skipPackAnimation() {
  if (packStage === "idle" || packStage === "card") return;
  clearTimeout(packSequenceTimer);
  packStage = "card";
  render();
}

function finishPackOpening() {
  packStage = "idle";
  packDrawResult = null;
  openingPackKey = null;
  render();
}

// --------------------------------------------------- QUARTETT-SPIEL-ABLAUF
// Wer die Kategorie waehlen darf, wird JEDE Runde neu zufaellig entschieden -
// mal du, mal die CPU.
function freshRoundState(cardId) {
  const amChooser = Math.random() < 0.5;
  if (amChooser) {
    return { cardId, stage: "select-stat", amChooser };
  }
  return resolveCpuChosenRound(cardId, amChooser);
}

function resolveCpuChosenRound(cardId, amChooser) {
  const playerCard = resolveLineupCard(state, cardId);
  const opponentCard = drawOpponentCard(state);
  const statKey = decideCpuStatPick(opponentCard);
  const resolved = resolveRoundStat(playerCard, opponentCard, statKey);
  const round = { cardId, opponentCard, amChooser, statKey, ...resolved };

  if (round.winnerSide === "player") {
    round.stage = "player-decision";
  } else {
    round.decision = round.winnerSide === "cpu" ? decideCpuSwap(playerCard, opponentCard) : null;
    applyRoundEffects(state, round);
    round.stage = "result";
  }
  return round;
}

function toggleLineupCard(cardId) {
  const pos = lineupSelection.indexOf(cardId);
  if (pos !== -1) {
    lineupSelection.splice(pos, 1);
  } else if (lineupSelection.length < 3) {
    lineupSelection.push(cardId);
  }
  render();
}

function startMatch() {
  if (lineupSelection.length !== 3) return;
  matchLineup = [...lineupSelection];
  lineupSelection = [];
  matchRoundIndex = 0;
  completedRounds = [];
  matchSummary = null;
  currentRound = freshRoundState(matchLineup[0]);
  if (currentRound.stage === "select-stat") startStatCountdown(() => selectRoundStat(randomStatKey()));
  render();
}

function selectRoundStat(statKey) {
  stopStatCountdown();
  const playerCard = resolveLineupCard(state, currentRound.cardId);
  const opponentCard = drawOpponentCard(state);
  const resolved = resolveRoundStat(playerCard, opponentCard, statKey);
  currentRound = { ...currentRound, opponentCard, ...resolved };

  if (currentRound.winnerSide === "player") {
    currentRound.stage = "player-decision";
  } else {
    currentRound.decision = currentRound.winnerSide === "cpu" ? decideCpuSwap(playerCard, opponentCard) : null;
    applyRoundEffects(state, currentRound);
    currentRound.stage = "result";
  }
  render();
}

function chooseRoundDecision(decision) {
  currentRound.decision = decision;
  applyRoundEffects(state, currentRound);
  currentRound.stage = "result";
  render();
}

function advanceRound() {
  completedRounds.push(currentRound);
  matchRoundIndex += 1;
  if (matchRoundIndex >= 3) {
    matchSummary = finalizeMatchResult(state, completedRounds, MATCH_WIN_REWARD_LOCAL);
    currentRound = null;
  } else {
    currentRound = freshRoundState(matchLineup[matchRoundIndex]);
    if (currentRound.stage === "select-stat") startStatCountdown(() => selectRoundStat(randomStatKey()));
  }
  render();
}

function startNewMatch() {
  stopStatCountdown();
  matchSummary = null;
  matchLineup = [];
  completedRounds = [];
  matchRoundIndex = 0;
  render();
}

// --------------------------------------------------------- ONLINE-STEUERUNG
function toggleOnlineLineupCard(cardId) {
  const pos = onlineLineupSelection.indexOf(cardId);
  if (pos !== -1) {
    onlineLineupSelection.splice(pos, 1);
  } else if (onlineLineupSelection.length < 3) {
    onlineLineupSelection.push(cardId);
  }
  render();
}

function startOnlineSearch() {
  if (onlineLineupSelection.length !== 3) return;
  onlineStatus = "searching";
  onlineSearchForMatch([...onlineLineupSelection], render);
  render();
}

function cancelOnlineSearch() {
  onlineCancelSearch();
  onlineStatus = "idle";
  render();
}

function cancelOnlineMatch() {
  onlineLeaveMatch();
  onlineStatus = "idle";
  render();
}

function startNewOnlineMatch() {
  onlineLeaveMatch();
  onlineLineupSelection = [];
  onlineStatus = "idle";
  render();
}

// ---------------------------------------------------------------- KONTO
async function claimAccount() {
  const input = document.getElementById("account-name-input");
  const name = (input.value || "").trim();
  if (!name) {
    accountError = "Bitte einen Namen eingeben.";
    render();
    return;
  }
  if (name.length > 20) {
    accountError = "Name darf höchstens 20 Zeichen haben.";
    render();
    return;
  }
  accountBusy = true;
  accountError = "";
  render();
  try {
    const result = await claimAccountName(name);
    if (result.isExisting && result.state) {
      state = result.state;
    } else {
      // Neuer, noch nicht vergebener Name -> frischer Spielstand statt des
      // evtl. noch vom vorherigen Konto im Speicher liegenden Fortschritts.
      state = createDefaultState();
    }
    saveState(state);
    accountGateDone = true;
  } catch (e) {
    console.error(e);
    accountError = "Verbindung fehlgeschlagen. Prüfe deine Internetverbindung und versuch's nochmal.";
  }
  accountBusy = false;
  render();
}

function switchAccount() {
  resetLocalAccountIdentity();
  accountGateDone = false;
  accountError = "";
  render();
}

// ------------------------------------------------------------------ EVENTS
function wireEvents() {
  appEl.querySelectorAll("[data-nav]").forEach((el) => {
    el.addEventListener("click", () => setScreen(el.dataset.nav));
  });

  const dailyBtn = appEl.querySelector('[data-action="daily-bonus"]');
  if (dailyBtn) {
    dailyBtn.addEventListener("click", () => {
      const amount = claimDailyBonus(state);
      if (amount > 0) alert(`+${amount} Münzen erhalten!`);
      render();
    });
  }

  appEl.querySelectorAll('[data-action="open-pack"]').forEach((btn) => {
    btn.addEventListener("click", () => startPackOpening(btn.dataset.pack));
  });

  const skipEl = appEl.querySelector('[data-action="skip-pack-animation"]');
  if (skipEl) {
    skipEl.addEventListener("click", skipPackAnimation);
  }

  const finishBtn = appEl.querySelector('[data-action="finish-pack"]');
  if (finishBtn) {
    finishBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      finishPackOpening();
    });
  }

  appEl.querySelectorAll('[data-action="sell"]').forEach((el) => {
    el.addEventListener("click", () => {
      sellCardBundle(state, el.dataset.card, parseInt(el.dataset.qty, 10));
      render();
    });
  });

  appEl.querySelectorAll('[data-action="toggle-lineup-card"]').forEach((el) => {
    el.addEventListener("click", () => toggleLineupCard(el.dataset.card));
  });

  const startMatchBtn = appEl.querySelector('[data-action="start-match"]');
  if (startMatchBtn) {
    startMatchBtn.addEventListener("click", startMatch);
  }

  appEl.querySelectorAll('[data-action="select-round-stat"]').forEach((el) => {
    el.addEventListener("click", () => selectRoundStat(el.dataset.stat));
  });

  appEl.querySelectorAll('[data-action="round-decision"]').forEach((el) => {
    el.addEventListener("click", () => chooseRoundDecision(el.dataset.decision));
  });

  const advanceBtn = appEl.querySelector('[data-action="advance-round"]');
  if (advanceBtn) {
    advanceBtn.addEventListener("click", advanceRound);
  }

  const newMatchBtn = appEl.querySelector('[data-action="new-match"]');
  if (newMatchBtn) {
    newMatchBtn.addEventListener("click", startNewMatch);
  }

  appEl.querySelectorAll('[data-action="toggle-online-lineup-card"]').forEach((el) => {
    el.addEventListener("click", () => toggleOnlineLineupCard(el.dataset.card));
  });

  const startOnlineBtn = appEl.querySelector('[data-action="start-online-search"]');
  if (startOnlineBtn) {
    startOnlineBtn.addEventListener("click", startOnlineSearch);
  }

  const cancelSearchBtn = appEl.querySelector('[data-action="cancel-online-search"]');
  if (cancelSearchBtn) {
    cancelSearchBtn.addEventListener("click", cancelOnlineSearch);
  }

  const cancelMatchBtn = appEl.querySelector('[data-action="cancel-online-match"]');
  if (cancelMatchBtn) {
    cancelMatchBtn.addEventListener("click", cancelOnlineMatch);
  }

  appEl.querySelectorAll('[data-action="select-online-stat"]').forEach((el) => {
    el.addEventListener("click", () => submitOnlineStatPick(el.dataset.stat));
  });

  appEl.querySelectorAll('[data-action="online-decision"]').forEach((el) => {
    el.addEventListener("click", () => submitOnlineDecision(el.dataset.decision));
  });

  const advanceOnlineBtn = appEl.querySelector('[data-action="advance-online-round"]');
  if (advanceOnlineBtn) {
    advanceOnlineBtn.addEventListener("click", advanceOnlineRound);
  }

  const newOnlineMatchBtn = appEl.querySelector('[data-action="new-online-match"]');
  if (newOnlineMatchBtn) {
    newOnlineMatchBtn.addEventListener("click", startNewOnlineMatch);
  }

  const claimAccountBtn = appEl.querySelector('[data-action="claim-account"]');
  if (claimAccountBtn) {
    claimAccountBtn.addEventListener("click", claimAccount);
  }

  const accountNameInput = appEl.querySelector("#account-name-input");
  if (accountNameInput) {
    accountNameInput.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") claimAccount();
    });
  }

  const switchAccountBtn = appEl.querySelector('[data-action="switch-account"]');
  if (switchAccountBtn) {
    switchAccountBtn.addEventListener("click", switchAccount);
  }

  const reloadLeaderboardBtn = appEl.querySelector('[data-action="reload-leaderboard"]');
  if (reloadLeaderboardBtn) {
    reloadLeaderboardBtn.addEventListener("click", () => {
      leaderboardData = null;
      leaderboardError = "";
      render();
    });
  }
}

render();

// Beim Start: falls schon ein Konto existiert, neuesten Cloud-Spielstand
// holen (falls zwischenzeitlich von einem anderen Geraet gespeichert wurde).
// Die Datenbank ist die eigentliche Quelle der Wahrheit - existiert der
// Account dort nicht mehr (z.B. geloescht), gilt er als nicht mehr claimed:
// zurueck zum Namens-Gate statt den alten lokalen Stand weiter anzuzeigen.
if (accountGateDone) {
  claimAccountName(getAccountName())
    .then((result) => {
      if (result.state) {
        state = result.state;
        saveState(state);
      } else {
        resetLocalAccountIdentity();
        accountGateDone = false;
        state = createDefaultState();
      }
      render();
    })
    .catch((e) => console.error("Cloud-Abgleich beim Start fehlgeschlagen:", e));
}
