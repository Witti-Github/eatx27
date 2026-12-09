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
let matchOpponentLineup = []; // 3 Gegner-Karten fuer dieses Spiel (Liga-Leiter, siehe buildOpponentLineupForMatch)
let lineupSelection = []; // Zwischenauswahl beim Aufstellen (max. 3)
let matchRoundIndex = 0;
let completedRounds = []; // abgeschlossene Rundenobjekte
let currentRound = null; // { cardId, stage, statKey?, opponentCard?, playerValue?, opponentValue?, winnerSide?, decision? }
let matchSummary = null; // { playerWins, cpuWins, matchResult } nach 3 Runden
let abilitySelection = []; // beim Aufstellen (Einzelspieler) angehakte Faehigkeits-Karten-IDs
let activeAbilityContext = EMPTY_ABILITY_CONTEXT; // fuer das laufende Einzelspieler-Match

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
let onlineAbilitySelection = []; // beim Aufstellen (Online) angehakte Faehigkeits-Karten-IDs
let onlineStatus = "idle"; // idle | searching

// Gluecksspiel (Lose + Roulette + Blackjack + Reaktionsspiel) - per Klick auf
// die Muenzenanzeige erreichbar
let gamblingOpen = false;
let gamblingTab = "lottery"; // lottery | roulette | blackjack | reaction
let lastLotteryResult = null;

// Gem-Shop: Gems gegen Muenzen eintauschen (siehe GEM_EXCHANGES in storage.js),
// plus ein Scherz-Echtgeld-Angebot ("Hoff nicht Adrian").
let gemShopOpen = false;
let gemJokeOpen = false;

// Werbung ansehen (+40 Muenzen): "Fertig"-Button bleibt gesperrt, bis das
// Video AD_WAIT_SECONDS lang gelaufen ist - verhindert, dass man die Belohnung
// sofort nach dem Oeffnen abgreift, ohne das Video zu sehen.
const AD_REWARD_COINS = 40;
const AD_WAIT_SECONDS = 135; // 2:15
const AD_VIDEO_ID = "JgEH0tAc5bA";
let adOpen = false;
let adRemainingSeconds = AD_WAIT_SECONDS;
let adTimer = null;

function openAd() {
  adOpen = true;
  adRemainingSeconds = AD_WAIT_SECONDS;
  clearInterval(adTimer);
  adTimer = setInterval(() => {
    adRemainingSeconds -= 1;
    if (adRemainingSeconds <= 0) {
      adRemainingSeconds = 0;
      clearInterval(adTimer);
      adTimer = null;
    }
    // Keine komplette render()-Runde pro Sekunde: die wuerde das iframe neu
    // einsetzen und das Video jedes Mal neu starten (Flackern, laedt nie zu
    // Ende). Stattdessen nur den Button direkt im DOM aktualisieren.
    updateAdButtonInPlace();
  }, 1000);
  render();
}

function updateAdButtonInPlace() {
  const btn = document.querySelector('[data-action="close-ad"]');
  if (!btn) return;
  const ready = adRemainingSeconds <= 0;
  btn.disabled = !ready;
  btn.textContent = ready ? `Fertig (+${AD_REWARD_COINS} \u{1FA99})` : `Noch ${formatAdTime(adRemainingSeconds)}…`;
}

function closeAd() {
  if (adRemainingSeconds > 0) return; // vor Ablauf der Wartezeit nicht schliessbar/einloesbar
  adOpen = false;
  clearInterval(adTimer);
  adTimer = null;
  state.coins += AD_REWARD_COINS;
  state.stats.coinsEarnedTotal += AD_REWARD_COINS;
  saveState(state);
  render();
}

function formatAdTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}
let scratchRevealed = false; // true, sobald das aktuelle Los freigerubbelt/aufgedeckt wurde
let rouletteBetType = "color"; // number | color | parity
let rouletteBetValue = "red";
let rouletteStake = 50;
let lastRouletteResult = null;
let rouletteSpinning = false;
let rouletteWheelRotation = 0;
let rouletteSpinCount = 0;

// Sammlung: welche Karte ist gerade aufgeklappt, um ihre Faehigkeit zu zeigen
let expandedAbilityCardId = null;

// Reaktionsspiel: drei Buttons, einer leuchtet zufaellig auf, richtiger Klick
// bringt REACTION_REWARD Muenzen und startet sofort die naechste Runde.
const REACTION_REWARD = 2;
// Ab REACTION_GEM_THRESHOLD in einem Durchlauf gesammelten Muenzen gibt es
// einmalig 1 Gem obendrauf.
const REACTION_GEM_THRESHOLD = 100;
let reactionRunning = false;
let reactionLit = null; // 0 | 1 | 2 | null
let reactionMessage = "";
let reactionRoundCoins = 0; // in dieser laufenden Session gewonnene Muenzen
let reactionGemAwarded = false; // ob das Gem fuer diesen Durchlauf schon vergeben wurde
let reactionLightTimer = null;
let reactionTimeoutTimer = null;

// Blackjack
let blackjackState = null; // { deck, playerHand, dealerHand, stage, stake, message, payout }
let blackjackStake = 50;

// Konto/Name (Supabase) + Rangliste
let accountGateDone = !!getAccountName();
let accountBusy = false;
let accountError = "";
let leaderboardData = null;
let leaderboardLoading = false;
let leaderboardError = "";

// Karten-Vorschlaege + Platz-1/2/3-Abstimmung (siehe js/suggestions.js)
let suggestionsData = null;
let suggestionsLoading = false;
let suggestionsError = "";
let suggestionNameDraft = "";

// Sammlung einer fremden Person ansehen (ueber das Augen-Icon in der Rangliste)
let viewingCollectionName = null;
let viewingCollectionState = null;
let viewingCollectionLoading = false;
let viewingCollectionError = "";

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
    ${renderOnlineQueueBanner()}
    ${renderNav()}
    <main class="screen">${renderScreen()}</main>
    ${gamblingOpen ? renderGamblingModal() : ""}
    ${gemShopOpen ? renderGemShopModal() : ""}
    ${gemJokeOpen ? renderGemJokeModal() : ""}
    ${adOpen ? renderAdModal() : ""}
    ${viewingCollectionName ? renderPlayerCollectionModal() : ""}
  `;
  wireEvents();
}

function renderTopBar() {
  const name = getAccountName();
  return `
    <header class="topbar">
      <div class="brand">EA TX 27</div>
      <div class="account-name">👤 ${escapeHtml(name)} <button class="link-btn" data-action="switch-account">wechseln</button> <button class="link-btn link-btn-danger" data-action="delete-account">Konto löschen</button></div>
      <button class="coins coins-clickable" data-action="open-gambling" title="Münzen verzocken">\u{1FA99} <strong>${fmt(state.coins)}</strong> Münzen</button>
      <button class="coins coins-clickable" data-action="open-gem-shop" title="Gem-Shop">💎 <strong>${fmt(state.gems || 0)}</strong></button>
    </header>
  `;
}

// Ganz kleiner Hinweis fuer ALLE eingeloggten Personen (nicht nur die, die
// selbst gerade suchen), wer aktuell in der Online-Warteschlange wartet -
// siehe onlineSearchingPlayers (ueber den presence-global-Kanal in online.js).
function renderOnlineQueueBanner() {
  if (!onlineSearchingPlayers || onlineSearchingPlayers.size === 0) return "";
  const names = Array.from(onlineSearchingPlayers.values());
  return `
    <div class="online-queue-banner">
      ${names.map((n) => `${escapeHtml(n)} wartet auf ein Online-Spiel`).join(" · ")}
    </div>
  `;
}

// ---------------------------------------------------------------- GEM-SHOP
function renderGemShopModal() {
  return `
    <div class="modal-overlay" data-action="close-gem-shop">
      <div class="modal-panel card-panel" data-stop-propagation="true">
        <button class="modal-close" data-action="close-gem-shop">&times;</button>
        <h2>Gem-Shop 💎</h2>
        <p class="muted">Du hast <strong>${fmt(state.gems || 0)}</strong> 💎.</p>
        <p class="muted small">Tausche Gems gegen Münzen:</p>
        <div class="gem-exchange-list">
          ${GEM_EXCHANGES.map(
            (ex) => `
            <button class="btn gem-exchange-btn" data-action="exchange-gems" data-gems="${ex.gems}" data-coins="${ex.coins}" ${state.gems >= ex.gems ? "" : "disabled"}>
              ${ex.gems} 💎 → ${fmt(ex.coins)} \u{1FA99}
            </button>
          `
          ).join("")}
        </div>
        <p class="muted small">Oder kauf dir welche:</p>
        <button class="btn gem-exchange-btn gem-real-money-btn" data-action="buy-gems-real-money">
          10 💎 für 1,99 €
        </button>
        <p class="muted small">Oder schau dir eine Werbung an:</p>
        <button class="btn gem-exchange-btn" data-action="open-ad">
          📺 Werbung ansehen (+${AD_REWARD_COINS} \u{1FA99})
        </button>
      </div>
    </div>
  `;
}

function renderAdModal() {
  const ready = adRemainingSeconds <= 0;
  return `
    <div class="modal-overlay" data-action="${ready ? "close-ad" : ""}">
      <div class="modal-panel card-panel ad-modal-panel" data-stop-propagation="true">
        <h2>Werbung</h2>
        <div class="ad-video-wrap">
          <iframe src="https://www.youtube.com/embed/${AD_VIDEO_ID}?autoplay=1" title="Werbung" allow="autoplay" allowfullscreen></iframe>
        </div>
        <button class="btn btn-primary" data-action="close-ad" ${ready ? "" : "disabled"}>
          ${ready ? `Fertig (+${AD_REWARD_COINS} \u{1FA99})` : `Noch ${formatAdTime(adRemainingSeconds)}…`}
        </button>
      </div>
    </div>
  `;
}

function renderGemJokeModal() {
  return `
    <div class="modal-overlay" data-action="close-gem-joke">
      <div class="modal-panel card-panel" data-stop-propagation="true">
        <button class="modal-close" data-action="close-gem-joke">&times;</button>
        <h2>Hoff nicht Adrian</h2>
        <button class="btn btn-primary" data-action="close-gem-joke">Ok</button>
      </div>
    </div>
  `;
}

function openGemShop() {
  gemShopOpen = true;
  render();
}

function closeGemShop() {
  gemShopOpen = false;
  render();
}

function exchangeGemsAction(gems, coins) {
  const exchange = GEM_EXCHANGES.find((ex) => ex.gems === gems && ex.coins === coins);
  if (!exchange) return;
  exchangeGemsForCoins(state, exchange);
  render();
}

function openGemJoke() {
  gemJokeOpen = true;
  render();
}

function closeGemJoke() {
  gemJokeOpen = false;
  render();
}

// ---------------------------------------------------------------- GAMBLING
function renderGamblingModal() {
  return `
    <div class="modal-overlay" data-action="close-gambling">
      <div class="modal-panel card-panel" data-stop-propagation="true">
        <button class="modal-close" data-action="close-gambling">&times;</button>
        <h2>Münzen verzocken 🎲</h2>
        <p class="muted">Du hast <strong>${fmt(state.coins)}</strong> \u{1FA99}.</p>
        <div class="gambling-tabs">
          <button class="tab ${gamblingTab === "lottery" ? "active" : ""}" data-action="gambling-tab" data-tab="lottery">🎟️ Lose</button>
          <button class="tab ${gamblingTab === "roulette" ? "active" : ""}" data-action="gambling-tab" data-tab="roulette">🎡 Roulette</button>
          <button class="tab ${gamblingTab === "blackjack" ? "active" : ""}" data-action="gambling-tab" data-tab="blackjack">🃏 Blackjack</button>
          <button class="tab ${gamblingTab === "reaction" ? "active" : ""}" data-action="gambling-tab" data-tab="reaction">⚡ Reaktion</button>
        </div>
        ${renderGamblingTabContent()}
      </div>
    </div>
  `;
}

function renderGamblingTabContent() {
  switch (gamblingTab) {
    case "roulette":
      return renderRouletteTab();
    case "blackjack":
      return renderBlackjackTab();
    case "reaction":
      return renderReactionTab();
    default:
      return renderLotteryTab();
  }
}

function renderLotteryTab() {
  return `
    <section class="gambling-section">
      <p class="muted small">Ein Rubbellos kostet ${LOTTERY_TICKET_COST} \u{1FA99} und bringt zwischen 0 und 1000 \u{1FA99} - meistens wenig, ganz selten richtig viel.</p>
      <button class="btn btn-primary" data-action="buy-lottery-ticket" ${state.coins >= LOTTERY_TICKET_COST ? "" : "disabled"}>
        Rubbellos kaufen (${LOTTERY_TICKET_COST} \u{1FA99})
      </button>
      ${lastLotteryResult ? renderScratchCard() : ""}
    </section>
  `;
}

function renderScratchCard() {
  const won = lastLotteryResult.payout >= LOTTERY_TICKET_COST;
  const prize = `
    <div class="scratch-card-prize">
      <p class="muted small">Dein Los:</p>
      <p class="gambling-payout">+${fmt(lastLotteryResult.payout)} \u{1FA99}</p>
      ${lastLotteryResult.gemsWon > 0 ? `<p class="gambling-payout gem-payout">+${lastLotteryResult.gemsWon} 💎</p>` : ""}
    </div>
  `;
  if (scratchRevealed) {
    return `<div class="scratch-card gambling-result ${won ? "result-win" : "result-loss"}">${prize}</div>`;
  }
  return `
    <div class="scratch-card">
      ${prize}
      <canvas id="scratch-canvas" width="280" height="140"></canvas>
    </div>
    <p class="scratch-hint muted small">Rubbel mit Maus oder Finger über das Feld – oder <button class="link-btn" data-action="reveal-lottery">komplett aufdecken</button>.</p>
  `;
}

function renderRouletteTab() {
  return `
    <section class="gambling-section">
      <p class="muted small">Setze auf eine Zahl (0-36, zahlt 36-fach), eine Farbe oder Gerade/Ungerade (zahlt je 2-fach) - wie beim echten Roulette.</p>
      ${renderRouletteWheel()}
      <div class="roulette-bet-row">
        <select class="select-input" data-action="roulette-bet-type" ${rouletteSpinning ? "disabled" : ""}>
          <option value="color" ${rouletteBetType === "color" ? "selected" : ""}>Farbe</option>
          <option value="parity" ${rouletteBetType === "parity" ? "selected" : ""}>Gerade/Ungerade</option>
          <option value="number" ${rouletteBetType === "number" ? "selected" : ""}>Zahl (0-36)</option>
        </select>
        ${renderRouletteBetValuePicker()}
      </div>
      <div class="roulette-bet-row">
        <label class="muted small">Einsatz:</label>
        <input type="number" class="text-input stake-input" min="1" max="${state.coins}" value="${rouletteStake}" data-action="roulette-stake" ${rouletteSpinning ? "disabled" : ""} />
      </div>
      <button class="btn btn-primary" data-action="spin-roulette" ${!rouletteSpinning && rouletteStake > 0 && rouletteStake <= state.coins ? "" : "disabled"}>
        ${rouletteSpinning ? "Die Kugel rollt…" : "Drehen!"}
      </button>
      ${
        lastRouletteResult
          ? `<div class="gambling-result ${lastRouletteResult.won ? "result-win" : "result-loss"}">
              <p class="muted small">Die Kugel fällt auf <strong>${lastRouletteResult.resultNumber}</strong> (${rouletteColorLabel(lastRouletteResult.resultColor)})</p>
              <p class="gambling-payout">${lastRouletteResult.won ? `+${fmt(lastRouletteResult.payout)}` : `-${fmt(lastRouletteResult.stake)}`} \u{1FA99}</p>
            </div>`
          : ""
      }
    </section>
  `;
}

function renderRouletteWheel() {
  const segmentAngle = 360 / ROULETTE_WHEEL_ORDER.length;
  const gradientStops = ROULETTE_WHEEL_ORDER.map((n, i) => {
    const color = rouletteNumberColor(n);
    const hex = color === "red" ? "#c0392b" : color === "black" ? "#1c1c1c" : "#1f8a4c";
    return `${hex} ${i * segmentAngle}deg ${(i + 1) * segmentAngle}deg`;
  }).join(", ");
  return `
    <div class="roulette-wheel-wrap">
      <div class="roulette-pointer">▼</div>
      <div class="roulette-wheel" style="background: conic-gradient(${gradientStops}); transform: rotate(${rouletteWheelRotation}deg);"></div>
    </div>
  `;
}

function rouletteColorLabel(color) {
  return color === "red" ? "Rot" : color === "black" ? "Schwarz" : "Grün";
}

function renderRouletteBetValuePicker() {
  if (rouletteBetType === "color") {
    return `
      <select class="select-input" data-action="roulette-bet-value">
        <option value="red" ${rouletteBetValue === "red" ? "selected" : ""}>Rot</option>
        <option value="black" ${rouletteBetValue === "black" ? "selected" : ""}>Schwarz</option>
      </select>
    `;
  }
  if (rouletteBetType === "parity") {
    return `
      <select class="select-input" data-action="roulette-bet-value">
        <option value="even" ${rouletteBetValue === "even" ? "selected" : ""}>Gerade</option>
        <option value="odd" ${rouletteBetValue === "odd" ? "selected" : ""}>Ungerade</option>
      </select>
    `;
  }
  return `
    <select class="select-input" data-action="roulette-bet-value">
      ${Array.from({ length: 37 }, (_, n) => `<option value="${n}" ${Number(rouletteBetValue) === n ? "selected" : ""}>${n}</option>`).join("")}
    </select>
  `;
}

// --------------------------------------------------------------- BLACKJACK
function renderBlackjackTab() {
  if (!blackjackState) {
    return `
      <section class="gambling-section">
        <p class="muted small">Klassisches Blackjack gegen den Dealer. Blackjack (21 mit 2 Karten) zahlt 3:2, ein normaler Sieg 1:1.</p>
        <div class="roulette-bet-row">
          <label class="muted small">Einsatz:</label>
          <input type="number" class="text-input stake-input" min="1" max="${state.coins}" value="${blackjackStake}" data-action="blackjack-stake" />
        </div>
        <button class="btn btn-primary" data-action="start-blackjack" ${blackjackStake > 0 && blackjackStake <= state.coins ? "" : "disabled"}>
          Spiel starten (${blackjackStake} \u{1FA99})
        </button>
      </section>
    `;
  }
  const bj = blackjackState;
  const playerValue = blackjackHandValue(bj.playerHand);
  const dealerHidden = bj.stage === "player-turn";
  const dealerValue = dealerHidden ? "?" : blackjackHandValue(bj.dealerHand);
  return `
    <section class="gambling-section">
      <div class="blackjack-hands">
        <div>
          <div class="blackjack-hand-label"><strong>Dealer</strong><span class="muted small">${dealerValue}</span></div>
          <div class="blackjack-cards">
            ${bj.dealerHand.map((c, i) => renderBlackjackCard(c, dealerHidden && i === 1)).join("")}
          </div>
        </div>
        <div>
          <div class="blackjack-hand-label"><strong>Du</strong><span class="muted small">${playerValue}</span></div>
          <div class="blackjack-cards">
            ${bj.playerHand.map((c) => renderBlackjackCard(c, false)).join("")}
          </div>
        </div>
      </div>
      ${
        bj.stage === "player-turn"
          ? `
        <div class="blackjack-actions">
          <button class="btn btn-primary" data-action="blackjack-hit">Karte ziehen</button>
          <button class="btn" data-action="blackjack-stand">Stehen bleiben</button>
        </div>
      `
          : `
        <div class="gambling-result ${bj.payout > bj.stake ? "result-win" : bj.payout === bj.stake ? "result-draw" : "result-loss"}">
          <p class="muted small">${escapeHtml(bj.message)}</p>
          <p class="gambling-payout">${bj.payout > 0 ? `+${fmt(bj.payout)}` : `-${fmt(bj.stake)}`} \u{1FA99}</p>
        </div>
        <button class="btn btn-primary" data-action="new-blackjack">Neues Spiel</button>
      `
      }
    </section>
  `;
}

function renderBlackjackCard(card, hidden) {
  if (hidden) return `<div class="blackjack-card card-back"></div>`;
  const isRed = card.suit === "♥" || card.suit === "♦";
  return `<div class="blackjack-card ${isRed ? "red-suit" : ""}">${card.rank}${card.suit}</div>`;
}

// ------------------------------------------------------- REAKTIONSSPIEL
function renderReactionTab() {
  return `
    <section class="gambling-section reaction-game">
      <p class="muted small">Drei Buttons, einer leuchtet zufällig auf – klick ihn so schnell wie möglich an! Pro richtigem Klick gibt es ${REACTION_REWARD} \u{1FA99}.</p>
      <div class="reaction-buttons">
        ${[0, 1, 2]
          .map(
            (i) => `<button class="reaction-btn ${reactionLit === i ? "lit" : ""}" data-action="reaction-click" data-index="${i}"></button>`
          )
          .join("")}
      </div>
      <p class="reaction-score">In dieser Runde gewonnen: <strong>${reactionRoundCoins}</strong> \u{1FA99}</p>
      ${reactionMessage ? `<p class="muted small">${escapeHtml(reactionMessage)}</p>` : ""}
      ${
        reactionRunning
          ? `<button class="btn" data-action="stop-reaction">Spiel beenden</button>`
          : `<button class="btn btn-primary" data-action="start-reaction">Spiel starten</button>`
      }
    </section>
  `;
}

function renderAccountGate() {
  return `
    <div class="account-gate">
      <section class="card-panel">
        <h2>Willkommen bei EA TX 27!</h2>
        <p class="muted">Gib deinen Spielernamen und ein Passwort ein – er erscheint auf der Rangliste und dein Spielstand wird damit gespeichert. Hast du schon einen Namen (z.B. von einem anderen Gerät), gib Name und Passwort erneut ein, um deinen Spielstand zu laden.</p>
        <input type="text" id="account-name-input" class="text-input" placeholder="Dein Name" maxlength="20" />
        <input type="password" id="account-password-input" class="text-input" placeholder="Passwort" maxlength="100" />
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
      <div class="stat-box ${s.currentStreak >= 3 ? "stat-box-streak" : ""}"><div class="stat-value">${s.currentStreak >= 3 ? "🔥 " : ""}${s.currentStreak}</div><div class="stat-label">Aktuelle Siegesserie</div></div>
      <div class="stat-box"><div class="stat-value">${s.cardsWon}</div><div class="stat-label">Karten gewonnen</div></div>
      <div class="stat-box"><div class="stat-value">${s.cardsLost}</div><div class="stat-label">Karten verloren</div></div>
      <div class="stat-box"><div class="stat-value">${fmt(s.coinsEarnedTotal)}</div><div class="stat-label">Münzen verdient (gesamt)</div></div>
    </section>
    ${renderSuggestionsPanel()}
  `;
}

// ------------------------------------------------------ KARTEN-VORSCHLAEGE
function renderSuggestionsPanel() {
  if (suggestionsData === null && !suggestionsLoading && !suggestionsError) {
    loadSuggestions();
  }
  if (suggestionsLoading) {
    return `<section class="card-panel"><h2>Karten-Vorschläge 🗳️</h2><p class="muted">Lade Vorschläge…</p></section>`;
  }
  if (suggestionsError) {
    return `
      <section class="card-panel">
        <h2>Karten-Vorschläge 🗳️</h2>
        <p class="warning">${escapeHtml(suggestionsError)}</p>
        <button class="btn" data-action="reload-suggestions">Erneut versuchen</button>
      </section>
    `;
  }
  return `
    <section class="card-panel">
      <h2>Karten-Vorschläge 🗳️</h2>
      <p class="muted small">Schlag vor, wer noch als Karte dazukommen soll, und wähle deine persönlichen Plätze 1–3 (Platz 1 = 6 Punkte, Platz 2 = 4 Punkte, Platz 3 = 3 Punkte). Zusätzlich kann jeder beliebig oft 👍 geben, jeder Klick zählt 1 Punkt. Daraus ergibt sich die Gesamt-Rangliste.</p>
      <div class="suggestion-add-row">
        <input type="text" class="text-input suggestion-input" data-field="suggestion-name" placeholder="Name vorschlagen…" value="${escapeHtml(suggestionNameDraft)}" />
        <button class="btn btn-primary" data-action="add-suggestion">Vorschlagen</button>
      </div>
      ${
        suggestionsData.length === 0
          ? `<p class="muted small">Noch keine Vorschläge – sei der/die Erste!</p>`
          : `<ul class="suggestion-list">
              ${suggestionsData
                .map((s, i) => {
                  const rankButtons = [1, 2, 3]
                    .map((rank) => {
                      const isMine = s.myRank === rank;
                      const medal = { 1: "🥇", 2: "🥈", 3: "🥉" }[rank];
                      return `<button class="btn suggestion-rank-btn ${isMine ? "active" : ""}" data-action="set-suggestion-rank" data-suggestion="${s.id}" data-rank="${rank}" title="${isMine ? "Stimme entfernen" : `Als Platz ${rank} wählen`}">${medal}</button>`;
                    })
                    .join("");
                  return `
                    <li class="suggestion-row">
                      <span class="suggestion-position">${i + 1}.</span>
                      <span class="suggestion-name">${escapeHtml(s.name)}</span>
                      <button class="icon-btn suggestion-like-btn" data-action="like-suggestion" data-suggestion="${s.id}" data-likes="${s.likes}" title="Daumen hoch (+1 Punkt)">👍 ${s.likes}</button>
                      <span class="muted small suggestion-meta">${s.score} Pkt · ${s.voteCount} Stimme${s.voteCount === 1 ? "" : "n"}</span>
                      <span class="suggestion-rank-buttons">${rankButtons}</span>
                    </li>
                  `;
                })
                .join("")}
            </ul>`
      }
      <button class="btn" data-action="reload-suggestions">Aktualisieren</button>
    </section>
  `;
}

async function loadSuggestions() {
  suggestionsLoading = true;
  suggestionsError = "";
  render();
  try {
    suggestionsData = await fetchSuggestionsWithVotes();
  } catch (e) {
    console.error(e);
    suggestionsError = "Vorschläge konnten nicht geladen werden. Prüfe deine Internetverbindung.";
    suggestionsData = null;
  }
  suggestionsLoading = false;
  render();
}

async function submitSuggestion() {
  const name = suggestionNameDraft;
  suggestionNameDraft = "";
  const result = await addCardSuggestion(name);
  if (!result.ok) {
    suggestionsError = "";
    alert(result.error);
  }
  suggestionsData = null;
  render();
}

async function toggleSuggestionRank(suggestionId, rank) {
  try {
    await setMySuggestionRank(suggestionId, rank);
  } catch (e) {
    console.error(e);
    alert("Stimme konnte nicht gespeichert werden. Prüfe deine Internetverbindung.");
  }
  suggestionsData = null;
  render();
}

async function giveSuggestionLike(suggestionId, currentLikes) {
  try {
    await likeSuggestion(suggestionId, currentLikes);
  } catch (e) {
    console.error(e);
    alert("Daumen hoch konnte nicht gespeichert werden. Prüfe deine Internetverbindung.");
  }
  suggestionsData = null;
  render();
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
// Zeigt den gesamten Katalog (auch noch nicht gesammelte Karten, ausgegraut),
// damit man sieht, was einem noch fehlt.
function renderCollection(viewState) {
  const s = viewState || state;
  const readOnly = !!viewState;
  const allCards = [...CARDS].sort((a, b) => b.ovr - a.ovr);
  const ownedIds = ownedUniqueCardIds(s);
  const total = totalCardCount(s);
  return `
    <section>
      <h2>${readOnly ? "Sammlung" : "Deine Sammlung"} (${total} Karten, ${ownedIds.length}/${allCards.length} verschieden)</h2>
      ${readOnly ? "" : `<p class="muted small">Du musst immer mindestens ${MIN_COLLECTION_SIZE} Karten behalten.</p>`}
      <div class="card-grid">
        ${allCards
          .map((card) => {
            const id = card.id;
            const count = s.ownedCards[id] || 0;
            const owned = count > 0;
            if (!owned) {
              return `
                <div class="collection-item">
                  <div class="card-tile-clickable not-owned">
                    ${renderCardTile(card, {})}
                    <div class="ability-indicator">🔒 Nicht gesammelt</div>
                  </div>
                </div>
              `;
            }
            const hasAbility = !readOnly && !!abilityDef(id);
            const expanded = expandedAbilityCardId === id;
            return `
              <div class="collection-item">
                <div class="card-tile-clickable ${hasAbility ? "has-ability" : ""}" data-action="${hasAbility ? "toggle-ability" : ""}" data-card="${id}">
                  ${renderCardTile(card, { count })}
                  ${hasAbility ? `<div class="ability-indicator">⚡ ${expanded ? "Fähigkeit verbergen" : "Fähigkeit anzeigen"}</div>` : ""}
                </div>
                ${readOnly ? "" : renderSellButtons(id, card, count)}
                ${!readOnly && expanded ? renderAbilityButton(id) : ""}
              </div>
            `;
          })
          .join("")}
      </div>
      ${renderJokerSection(s, readOnly)}
    </section>
  `;
}

function renderJokerSection(viewState, readOnly) {
  const s = viewState || state;
  if (s.jokers.length === 0) return "";
  const sorted = [...s.jokers].sort((a, b) => JOKER_TIER_VALUE[b.tier] - JOKER_TIER_VALUE[a.tier]);
  return `
    <h2>${readOnly ? "" : "Deine "}Joker (${s.jokers.length})</h2>
    <p class="muted small">Joker zählen nicht zur Mindestsammlungsgröße. Jedes ${JOKER_PACK_INTERVAL}. Pack bringt einen.</p>
    <div class="card-grid">
      ${sorted.map((joker) => `<div class="collection-item">${renderCardTile(jokerToCardLike(joker), {})}</div>`).join("")}
    </div>
  `;
}

function toggleAbilityDisplay(cardId) {
  expandedAbilityCardId = expandedAbilityCardId === cardId ? null : cardId;
  render();
}

function renderSellButtons(cardId, card, count) {
  const prices = SELL_BUNDLES[card.rarity];
  const buttons = SELL_BUNDLE_SIZES.filter((qty) => count >= qty)
    .map((qty) => {
      const enabled = canSellBundle(state, cardId, qty);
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

function renderAbilityButton(cardId) {
  const def = abilityDef(cardId);
  if (!def) return "";
  const charges = abilityChargeCount(state, cardId);
  const progress = abilityProgress(state, cardId);
  const pct = Math.round((progress / ABILITY_PROGRESS_MAX) * 100);
  return `
    <div class="ability-box">
      <p class="ability-name">⚡ ${escapeHtml(def.name)}${charges > 0 ? ` <span class="ability-charge">x${charges} bereit</span>` : ""}</p>
      <p class="muted small ability-desc">${escapeHtml(def.description)}</p>
      <div class="ability-progress-bar" title="${progress}/${ABILITY_PROGRESS_MAX}">
        <div class="ability-progress-fill" style="width:${pct}%"></div>
      </div>
      <p class="muted small ability-progress-label">${progress}/${ABILITY_PROGRESS_MAX} bis zur nächsten Ladung</p>
    </div>
  `;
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
  const league = currentLeague(state);
  const leagueProgress = Math.min(state.leagueMatchesPlayed || 0, LEAGUE_MATCHES_PER_TIER);
  const isFinalLeague = state.leagueIndex >= LEAGUES.length - 1;
  return `
    <section class="card-panel">
      <h2>Quartett-Duell</h2>
      <p class="league-badge">🏆 ${league.label}${isFinalLeague ? "" : ` · ${leagueProgress}/${LEAGUE_MATCHES_PER_TIER} Siege bis zum Aufstieg`}</p>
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
      ${renderAbilityActivationPicker(lineupSelection, abilitySelection, "toggle-ability-selection")}
      <button class="btn btn-primary ${lineupSelection.length === 3 ? "" : "btn-disabled"}" data-action="start-match" ${
    lineupSelection.length === 3 ? "" : "disabled"
  }>
        Spiel starten
      </button>
    </section>
  `;
}

// Zeigt fuer jede in der Aufstellung gewaehlte Karte mit noch nicht
// verbrauchter Faehigkeits-Ladung eine Checkbox zum Aktivieren fuer DIESES
// Spiel - gilt gleichermassen fuer Einzelspieler und Online (actionName
// unterscheidet nur das Event).
function renderAbilityActivationPicker(selection, activatedSelection, actionName) {
  const eligible = selection.filter((id) => !isJokerId(id) && abilityDef(id) && abilityChargeCount(state, id) > 0);
  if (eligible.length === 0) return "";
  return `
    <div class="ability-activation-box">
      <h3>Fähigkeiten für dieses Spiel einsetzen</h3>
      ${eligible
        .map((id) => {
          const def = abilityDef(id);
          const checked = activatedSelection.includes(id);
          return `
            <label class="ability-toggle">
              <input type="checkbox" data-action="${actionName}" data-card="${id}" ${checked ? "checked" : ""} />
              <span><strong>${escapeHtml(CARDS_BY_ID[id].name)} – ${escapeHtml(def.name)}</strong> (verbraucht 1 Ladung, ${abilityChargeCount(state, id)} übrig)<br/><span class="muted small">${escapeHtml(def.description)}</span></span>
            </label>
          `;
        })
        .join("")}
    </div>
  `;
}

function renderRoundStatPicker() {
  const card = currentRound.card;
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
  const playerCard = r.card;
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
  const swapBlocked = wouldSwapStrandCollection(state, r);
  const won = r.winnerSide === "player";
  const headline = won ? `Runde ${matchRoundIndex + 1} gewonnen!` : `Runde ${matchRoundIndex + 1} verloren – Poolbusiness!`;
  const explainer = won
    ? "Du hast die Runde gewonnen. Was möchtest du tun?"
    : "Du hast die Runde verloren, aber Poolbusiness lässt dich trotzdem entscheiden. Was möchtest du tun?";
  return `
    <section class="card-panel ${won ? "result-win" : "result-loss"}">
      <h3>${headline} &middot; Kategorie ${STAT_LABELS[r.statKey]}${r.amChooser ? "" : " (vom Gegner gewählt)"}</h3>
      ${renderRoundVs(r)}
      <p class="muted">${explainer}</p>
      ${swapBlocked ? '<p class="warning small">Tausch gesperrt – du brauchst mindestens 3 verschiedene Karten/Joker zum Spielen.</p>' : ""}
      <div class="decision-buttons">
        <button class="btn ${swapBlocked ? "btn-disabled" : "btn-primary"}" data-action="round-decision" data-decision="swap" ${swapBlocked ? "disabled" : ""}>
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
    return `<p class="warning">Tausch! ${cardDisplayLabel(r.givenUpCard || r.card)} ist weg, du bekommst ${receivedCardLabel(r.opponentCard)} dafür.</p>`;
  }
  return r.decidedByPlayer
    ? '<p class="muted">Du hast dich entschieden, keine Karte zu tauschen.</p>'
    : '<p class="muted">Die Gegnerin hat sich entschieden, keine Karte zu tauschen.</p>';
}

function renderStreakCallout(s) {
  if (s.streakReward) {
    return `<p class="streak-callout">🔥 ${s.streakReward.streak}er Siegesserie! Belohnung: ${JOKER_TIER_LABEL[s.streakReward.tier]}-Joker 🃏</p>`;
  }
  if (s.currentStreak >= 3) {
    return `<p class="streak-callout">🔥 Siegesserie: ${s.currentStreak}</p>`;
  }
  return "";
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
      ${renderStreakCallout(s)}
      ${s.leaguePromotion ? `<p class="streak-callout">🏆 Aufstieg in die ${s.leaguePromotion.label}!</p>` : ""}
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
      ${renderAbilityActivationPicker(onlineLineupSelection, onlineAbilitySelection, "toggle-online-ability-selection")}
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
        ${renderCardTile(r.card, {})}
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
    const card = r.card;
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
    const swapBlocked = wouldSwapStrandCollection(state, r);
    const won = r.winnerSide === "player";
    const headline = won ? `Runde ${roundIndex + 1} gewonnen!` : `Runde ${roundIndex + 1} verloren – Poolbusiness!`;
    const explainer = won
      ? "Du hast die Runde gewonnen. Was möchtest du tun?"
      : "Du hast die Runde verloren, aber Poolbusiness lässt dich trotzdem entscheiden. Was möchtest du tun?";
    return `
      <section class="card-panel ${won ? "result-win" : "result-loss"}">
        <p class="muted small">Gegen ${opponentLabel}</p>
        <h3>${headline} &middot; Kategorie ${STAT_LABELS[r.statKey]}${r.amChooser ? "" : " (vom Gegner gewählt)"}</h3>
        ${renderOnlineVs(r)}
        <p class="muted">${explainer}</p>
        ${swapBlocked ? '<p class="warning small">Tausch gesperrt – du brauchst mindestens 3 verschiedene Karten/Joker zum Spielen.</p>' : ""}
        <div class="decision-buttons">
          <button class="btn ${swapBlocked ? "btn-disabled" : "btn-primary"}" data-action="online-decision" data-decision="swap" ${swapBlocked ? "disabled" : ""}>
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
    const won = r.winnerSide === "player";
    const headline = won ? `Runde ${roundIndex + 1} gewonnen – Poolbusiness!` : `Runde ${roundIndex + 1} verloren`;
    const explainer = won
      ? `${opponentLabel} hat Poolbusiness aktiv und entscheidet trotz Niederlage, ob getauscht wird…`
      : "Der Gegner entscheidet, ob getauscht wird…";
    return `
      <section class="card-panel ${won ? "result-win" : "result-loss"}">
        <p class="muted small">Gegen ${opponentLabel}</p>
        <h3>${headline} &middot; Kategorie ${STAT_LABELS[r.statKey]}${r.amChooser ? "" : " (vom Gegner gewählt)"}</h3>
        ${renderOnlineVs(r)}
        <p class="muted">${explainer}</p>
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
    return `<p class="warning">Tausch! ${cardDisplayLabel(r.givenUpCard || r.card)} ist weg, du bekommst ${receivedCardLabel(r.opponentCard)} dafür.</p>`;
  }
  return r.decidedByPlayer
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
      ${renderStreakCallout(s)}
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
        <thead><tr><th>#</th><th>Name</th><th>Liga</th><th>S-U-N</th><th></th></tr></thead>
        <tbody>
          ${leaderboardData
            .map((row, i) => {
              const s = row.stats || {};
              const isMe = row.name === myName;
              const league = LEAGUES[Math.min(row.league_index || 0, LEAGUES.length - 1)];
              const isOnline = onlineAccountIds.has(row.id);
              return `
                <tr class="${isMe ? "me" : ""}">
                  <td>${i + 1}</td>
                  <td>${isOnline ? `<span class="online-dot" title="Gerade online"></span>` : ""}${escapeHtml(row.name)}${(s.currentStreak || 0) >= 3 ? ` <span class="streak-flame">🔥${s.currentStreak}</span>` : ""}</td>
                  <td>${league.label}</td>
                  <td>${s.matchWins || 0}-${s.matchDraws || 0}-${s.matchLosses || 0}</td>
                  <td><button class="icon-btn" data-action="view-collection" data-name="${escapeHtml(row.name)}" title="Sammlung ansehen">👁️</button></td>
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

// ------------------------------------------------------ FREMDE SAMMLUNG ANSEHEN
function renderPlayerCollectionModal() {
  return `
    <div class="modal-overlay" data-action="close-player-collection">
      <div class="modal-panel card-panel collection-modal-panel" data-stop-propagation="true">
        <button class="modal-close" data-action="close-player-collection">&times;</button>
        <h2>Sammlung von ${escapeHtml(viewingCollectionName)}</h2>
        ${
          viewingCollectionLoading
            ? `<p class="muted">Lade…</p>`
            : viewingCollectionError
              ? `<p class="warning">${escapeHtml(viewingCollectionError)}</p>`
              : viewingCollectionState
                ? renderCollection(viewingCollectionState)
                : `<p class="muted">Kein Spielstand gefunden.</p>`
        }
      </div>
    </div>
  `;
}

async function openPlayerCollection(name) {
  viewingCollectionName = name;
  viewingCollectionState = null;
  viewingCollectionLoading = true;
  viewingCollectionError = "";
  render();
  try {
    viewingCollectionState = await fetchPlayerState(name);
  } catch (e) {
    console.error(e);
    viewingCollectionError = "Sammlung konnte nicht geladen werden.";
  }
  viewingCollectionLoading = false;
  render();
}

function closePlayerCollection() {
  viewingCollectionName = null;
  viewingCollectionState = null;
  viewingCollectionError = "";
  render();
}

// -------------------------------------------------------------- CARD TILE
function renderCardTile(card, { badge, count } = {}) {
  const color = rarityColor(card.rarity);
  const visual = card.isJoker
    ? `<div class="joker-tile-visual">🃏<div class="joker-tile-category">${STAT_LABELS[card.category]}</div><div class="joker-tile-value">${card.ovr}</div></div>`
    : `<img src="${card.image}" alt="${card.name}" />`;
  return `
    <div class="card-tile card-tile-${card.rarity}" style="--rarity-color:${color}">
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
  const card = resolveLineupCard(state, cardId);
  const amChooser = Math.random() < 0.5;
  if (amChooser) {
    return { cardId, card, stage: "select-stat", amChooser };
  }
  return resolveCpuChosenRound(cardId, card, amChooser);
}

function resolveCpuChosenRound(cardId, card, amChooser) {
  const opponentCard = matchOpponentLineup[matchRoundIndex];
  const statKey = decideCpuStatPick(opponentCard);
  const resolved = resolveRoundStat(card, opponentCard, statKey, activeAbilityContext);
  const round = { cardId, card, opponentCard, amChooser, statKey, ...resolved };
  registerAbilityCardUsage(state, cardId, round.winnerSide === "player", false);

  if (round.winnerSide === "player") {
    round.stage = "player-decision";
    round.decidedByPlayer = true;
  } else if (round.winnerSide === "cpu") {
    finishLostRound(round, card, opponentCard);
  } else {
    round.decision = null;
    applyRoundEffects(state, round, activeAbilityContext);
    round.stage = "result";
  }
  return round;
}

function toggleLineupCard(cardId) {
  const pos = lineupSelection.indexOf(cardId);
  if (pos !== -1) {
    lineupSelection.splice(pos, 1);
    abilitySelection = abilitySelection.filter((id) => lineupSelection.includes(id));
  } else if (lineupSelection.length < 3) {
    lineupSelection.push(cardId);
  }
  render();
}

function toggleAbilitySelection(cardId) {
  const pos = abilitySelection.indexOf(cardId);
  if (pos !== -1) abilitySelection.splice(pos, 1);
  else abilitySelection.push(cardId);
  render();
}

function startMatch() {
  if (lineupSelection.length !== 3) return;
  matchLineup = [...lineupSelection];
  matchOpponentLineup = buildOpponentLineupForMatch(state);
  const lineupCards = matchLineup.map((id) => resolveLineupCard(state, id));
  activeAbilityContext = buildAbilityContext(lineupCards, abilitySelection);
  activeAbilityContext.active.forEach((id) => consumeAbilityCharge(state, id));
  downgradeJokersInLineup(state, matchLineup);
  saveState(state);
  lineupSelection = [];
  abilitySelection = [];
  matchRoundIndex = 0;
  completedRounds = [];
  matchSummary = null;
  currentRound = freshRoundState(matchLineup[0]);
  if (currentRound.stage === "select-stat") startStatCountdown(() => selectRoundStat(randomStatKey()));
  render();
}

// Castelot (Poolbusiness, nur Einzelspieler): statt automatisch per CPU zu
// entscheiden, bekommt die Person selbst die Tausch/Behalten-Entscheidung,
// obwohl sie die Runde verloren hat.
function finishLostRound(round, playerCard, opponentCard) {
  // Brekle-Olli (Intervention) und Dolic (Helikopter): erzwingen einen
  // automatischen Tausch, VOR jeder Entscheidung (auch vor Castelot) - siehe
  // abilities.js. Olli bekommt dabei nicht die gespielte Gegnerkarte, sondern
  // die staerkste aus der gesamten Gegner-Aufstellung.
  const stolenCard = brekleOlliLoserOverride(round.winnerSide, playerCard, activeAbilityContext, matchOpponentLineup);
  if (stolenCard) round.opponentCard = stolenCard;
  if (stolenCard || dolicForcesAutoSwap(round.winnerSide, playerCard, activeAbilityContext, opponentCard, EMPTY_ABILITY_CONTEXT)) {
    round.decidedByPlayer = false;
    // Sicherheitsnetz gegen Festspielen gilt auch fuer erzwungene Tauschs.
    round.decision = wouldSwapStrandCollection(state, round) ? "keep" : "swap";
    applyRoundEffects(state, round, activeAbilityContext);
    round.stage = "result";
    return round;
  }
  if (activeAbilityContext.active.includes("castelot") && !activeAbilityContext.castelotUsed) {
    activeAbilityContext.castelotUsed = true;
    round.stage = "player-decision";
    round.decidedByPlayer = true;
    return round;
  }
  round.decidedByPlayer = false;
  round.decision = decideCpuSwap(playerCard, opponentCard, state, round);
  applyRoundEffects(state, round, activeAbilityContext);
  round.stage = "result";
  return round;
}

function selectRoundStat(statKey) {
  stopStatCountdown();
  const playerCard = currentRound.card;
  const opponentCard = matchOpponentLineup[matchRoundIndex];
  const resolved = resolveRoundStat(playerCard, opponentCard, statKey, activeAbilityContext);
  currentRound = { ...currentRound, opponentCard, ...resolved };
  registerAbilityCardUsage(state, currentRound.cardId, currentRound.winnerSide === "player", false);

  if (currentRound.winnerSide === "player") {
    currentRound.stage = "player-decision";
    currentRound.decidedByPlayer = true;
  } else if (currentRound.winnerSide === "cpu") {
    finishLostRound(currentRound, playerCard, opponentCard);
  } else {
    currentRound.decision = null;
    applyRoundEffects(state, currentRound, activeAbilityContext);
    currentRound.stage = "result";
  }
  render();
}

function chooseRoundDecision(decision) {
  if (decision === "swap" && wouldSwapStrandCollection(state, currentRound)) decision = "keep";
  currentRound.decision = decision;
  applyRoundEffects(state, currentRound, activeAbilityContext);
  currentRound.stage = "result";
  render();
}

function advanceRound() {
  completedRounds.push(currentRound);
  matchRoundIndex += 1;
  if (matchRoundIndex >= 3) {
    const reward = abilityAdjustedWinReward(MATCH_WIN_REWARD_LOCAL, activeAbilityContext);
    matchSummary = finalizeMatchResult(state, completedRounds, reward);
    applyMatchAbilitySideEffects(state, matchSummary.matchResult, activeAbilityContext);
    matchSummary.leaguePromotion = advanceLeagueProgress(state, matchSummary.matchResult);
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
  activeAbilityContext = EMPTY_ABILITY_CONTEXT;
  render();
}

// --------------------------------------------------------- ONLINE-STEUERUNG
function toggleOnlineLineupCard(cardId) {
  const pos = onlineLineupSelection.indexOf(cardId);
  if (pos !== -1) {
    onlineLineupSelection.splice(pos, 1);
    onlineAbilitySelection = onlineAbilitySelection.filter((id) => onlineLineupSelection.includes(id));
  } else if (onlineLineupSelection.length < 3) {
    onlineLineupSelection.push(cardId);
  }
  render();
}

function toggleOnlineAbilitySelection(cardId) {
  const pos = onlineAbilitySelection.indexOf(cardId);
  if (pos !== -1) onlineAbilitySelection.splice(pos, 1);
  else onlineAbilitySelection.push(cardId);
  render();
}

function startOnlineSearch() {
  if (onlineLineupSelection.length !== 3) return;
  const lineupCards = onlineLineupSelection.map((id) => resolveLineupCard(state, id));
  const abilityContext = buildAbilityContext(lineupCards, onlineAbilitySelection);
  abilityContext.active.forEach((id) => consumeAbilityCharge(state, id));
  saveState(state);
  onlineStatus = "searching";
  onlineSearchForMatch([...onlineLineupSelection], abilityContext, render);
  onlineAbilitySelection = [];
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
  onlineAbilitySelection = [];
  onlineStatus = "idle";
  render();
}

// --------------------------------------------------------- GAMBLING-STEUERUNG
function openGambling() {
  gamblingOpen = true;
  lastLotteryResult = null;
  lastRouletteResult = null;
  render();
}

function closeGambling() {
  gamblingOpen = false;
  if (reactionRunning) endReactionGame("");
  render();
}

function switchGamblingTab(tab) {
  if (reactionRunning && tab !== "reaction") endReactionGame("");
  gamblingTab = tab;
  render();
}

function buyLotteryTicketAction() {
  const result = buyLotteryTicket(state);
  if (result) {
    lastLotteryResult = result;
    scratchRevealed = false;
  }
  render();
}

function revealLotteryTicket() {
  scratchRevealed = true;
  render();
}

// Rubbellos-Mechanik: ein Canvas liegt ueber dem (schon feststehenden) Gewinn
// und wird per destination-out-Compositing "weggerubbelt". Ab ~55%
// weggerubbelter Flaeche deckt es automatisch komplett auf. Wird nur einmal
// pro Canvas-Element verdrahtet (dataset.wired) - render() ersetzt das
// komplette DOM nur bei Kauf/Aufdecken, nicht waehrend des Rubbelns selbst.
let scratchCleanup = null;
function initScratchCanvasIfNeeded() {
  const canvas = document.getElementById("scratch-canvas");
  if (!canvas) {
    if (scratchCleanup) {
      scratchCleanup();
      scratchCleanup = null;
    }
    return;
  }
  if (canvas.dataset.wired) return;
  canvas.dataset.wired = "1";

  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#9a9a9a";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#d8d8d8";
  ctx.font = "bold 16px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("🎟️ Hier rubbeln!", canvas.width / 2, canvas.height / 2);

  let scratching = false;
  function posFromEvent(ev) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (ev.clientX - rect.left) * (canvas.width / rect.width),
      y: (ev.clientY - rect.top) * (canvas.height / rect.height),
    };
  }
  function scratchAt(x, y) {
    ctx.globalCompositeOperation = "destination-out";
    ctx.beginPath();
    ctx.arc(x, y, 18, 0, Math.PI * 2);
    ctx.fill();
  }
  function checkRevealProgress() {
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let sampled = 0;
    let cleared = 0;
    for (let i = 3; i < data.length; i += 4 * 10) {
      sampled += 1;
      if (data[i] < 10) cleared += 1;
    }
    if (sampled > 0 && cleared / sampled > 0.55) revealLotteryTicket();
  }
  function onPointerDown(ev) {
    scratching = true;
    const { x, y } = posFromEvent(ev);
    scratchAt(x, y);
    checkRevealProgress();
  }
  function onPointerMove(ev) {
    if (!scratching) return;
    const { x, y } = posFromEvent(ev);
    scratchAt(x, y);
    checkRevealProgress();
  }
  function onPointerUp() {
    scratching = false;
  }
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  document.addEventListener("pointerup", onPointerUp);
  scratchCleanup = () => {
    document.removeEventListener("pointerup", onPointerUp);
  };
}

function setRouletteBetType(type) {
  rouletteBetType = type;
  rouletteBetValue = type === "color" ? "red" : type === "parity" ? "even" : "0";
  render();
}

function setRouletteBetValue(value) {
  rouletteBetValue = rouletteBetType === "number" ? Number(value) : value;
}

function setRouletteStake(value) {
  const n = parseInt(value, 10);
  rouletteStake = Number.isNaN(n) ? 0 : n;
}

// Ergebnis steht sofort fest (Muenzen werden sofort verbucht), wird aber erst
// nach der Dreh-Animation angezeigt. rouletteWheelRotation waechst
// monoton (nie rueckwaerts), damit die CSS-Transition immer vorwaerts dreht
// statt beim naechsten Dreh zurueckzuschnappen.
function spinRouletteAction() {
  if (rouletteSpinning) return;
  const result = playRoulette(state, rouletteBetType, rouletteBetValue, rouletteStake);
  if (!result) return;
  const segmentAngle = 360 / ROULETTE_WHEEL_ORDER.length;
  const idx = ROULETTE_WHEEL_ORDER.indexOf(result.resultNumber);
  const targetWithinTurn = ((-(idx * segmentAngle + segmentAngle / 2) % 360) + 360) % 360;
  const currentWithinTurn = ((rouletteWheelRotation % 360) + 360) % 360;
  const delta = ((targetWithinTurn - currentWithinTurn) % 360 + 360) % 360;
  const extraFullSpins = 5;
  rouletteWheelRotation += extraFullSpins * 360 + delta;
  rouletteSpinCount += 1;
  rouletteSpinning = true;
  lastRouletteResult = null;
  render();
  setTimeout(() => {
    rouletteSpinning = false;
    lastRouletteResult = result;
    render();
  }, 3200);
}

// --------------------------------------------------------------- BLACKJACK
function setBlackjackStake(value) {
  const n = parseInt(value, 10);
  blackjackStake = Number.isNaN(n) ? 0 : n;
}

function startBlackjackAction() {
  const bj = startBlackjack(state, blackjackStake);
  if (bj) blackjackState = bj;
  render();
}

function blackjackHitAction() {
  if (!blackjackState) return;
  blackjackHit(state, blackjackState);
  render();
}

function blackjackStandAction() {
  if (!blackjackState) return;
  blackjackStand(state, blackjackState);
  render();
}

function newBlackjackAction() {
  blackjackState = null;
  render();
}

// ------------------------------------------------------- REAKTIONSSPIEL
function startReactionGame() {
  reactionRunning = true;
  reactionRoundCoins = 0;
  reactionGemAwarded = false;
  reactionMessage = "Gleich geht's los…";
  scheduleReactionLight();
  render();
}

function stopReactionGame() {
  endReactionGame("Spiel beendet.");
  render();
}

function clearReactionTimers() {
  if (reactionLightTimer) {
    clearTimeout(reactionLightTimer);
    reactionLightTimer = null;
  }
  if (reactionTimeoutTimer) {
    clearTimeout(reactionTimeoutTimer);
    reactionTimeoutTimer = null;
  }
}

function endReactionGame(message) {
  clearReactionTimers();
  reactionRunning = false;
  reactionLit = null;
  reactionMessage = message;
}

function scheduleReactionLight() {
  clearReactionTimers();
  reactionLit = null;
  const delay = 600 + Math.random() * 1600;
  reactionLightTimer = setTimeout(() => {
    if (!reactionRunning) return;
    reactionLit = Math.floor(Math.random() * 3);
    reactionMessage = "Jetzt!";
    render();
    reactionTimeoutTimer = setTimeout(() => {
      if (!reactionRunning) return;
      endReactionGame("Zu langsam! Spiel beendet.");
      render();
    }, 1500);
  }, delay);
}

function reactionButtonClick(index) {
  if (!reactionRunning) return;
  if (reactionLit === null) {
    endReactionGame("Zu früh geklickt! Spiel beendet.");
    render();
    return;
  }
  if (index !== reactionLit) {
    endReactionGame("Falscher Button! Spiel beendet.");
    render();
    return;
  }
  clearReactionTimers();
  state.coins += REACTION_REWARD;
  reactionRoundCoins += REACTION_REWARD;
  let gemMessage = "";
  if (!reactionGemAwarded && reactionRoundCoins >= REACTION_GEM_THRESHOLD) {
    reactionGemAwarded = true;
    state.gems = (state.gems || 0) + 1;
    gemMessage = " +1 💎!";
  }
  saveState(state);
  reactionMessage = `+${REACTION_REWARD} \u{1FA99}!${gemMessage}`;
  reactionLit = null;
  scheduleReactionLight();
  render();
}

// ---------------------------------------------------------------- KONTO
async function claimAccount() {
  const input = document.getElementById("account-name-input");
  const pwInput = document.getElementById("account-password-input");
  const name = (input.value || "").trim();
  const password = pwInput.value || "";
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
  if (!password) {
    accountError = "Bitte ein Passwort eingeben.";
    render();
    return;
  }
  accountBusy = true;
  accountError = "";
  render();
  try {
    const result = await claimAccountName(name, password);
    if (result.wrongPassword) {
      accountError = "Falsches Passwort für diesen Namen.";
      accountBusy = false;
      render();
      return;
    }
    if (result.isExisting && result.state) {
      state = result.state;
    } else {
      // Neuer, noch nicht vergebener Name -> frischer Spielstand statt des
      // evtl. noch vom vorherigen Konto im Speicher liegenden Fortschritts.
      state = createDefaultState();
    }
    saveState(state);
    accountGateDone = true;
    startPresenceHeartbeat();
  } catch (e) {
    console.error(e);
    accountError = "Verbindung fehlgeschlagen. Prüfe deine Internetverbindung und versuch's nochmal.";
  }
  accountBusy = false;
  render();
}

async function deleteOwnAccount() {
  if (!confirm("Konto wirklich unwiderruflich löschen? Alle Münzen, Karten und dein Fortschritt gehen dabei verloren.")) return;
  try {
    await deleteAccountFromCloud();
  } catch (e) {
    console.error("Konto konnte nicht gelöscht werden:", e);
    alert("Konto konnte nicht gelöscht werden - prüfe deine Internetverbindung und versuch's nochmal.");
    return;
  }
  localStorage.removeItem(SAVE_KEY);
  resetLocalAccountIdentity();
  accountGateDone = false;
  accountError = "";
  stopPresenceHeartbeat();
  render();
}

function switchAccount() {
  resetLocalAccountIdentity();
  accountGateDone = false;
  accountError = "";
  stopPresenceHeartbeat();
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

  appEl.querySelectorAll('[data-action="toggle-ability"]').forEach((el) => {
    el.addEventListener("click", () => toggleAbilityDisplay(el.dataset.card));
  });


  appEl.querySelectorAll('[data-action="toggle-lineup-card"]').forEach((el) => {
    el.addEventListener("click", () => toggleLineupCard(el.dataset.card));
  });

  appEl.querySelectorAll('[data-action="toggle-ability-selection"]').forEach((el) => {
    el.addEventListener("change", () => toggleAbilitySelection(el.dataset.card));
  });

  appEl.querySelectorAll('[data-action="toggle-online-ability-selection"]').forEach((el) => {
    el.addEventListener("change", () => toggleOnlineAbilitySelection(el.dataset.card));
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

  const accountPasswordInput = appEl.querySelector("#account-password-input");
  if (accountPasswordInput) {
    accountPasswordInput.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") claimAccount();
    });
  }

  const switchAccountBtn = appEl.querySelector('[data-action="switch-account"]');
  if (switchAccountBtn) {
    switchAccountBtn.addEventListener("click", switchAccount);
  }

  const deleteAccountBtn = appEl.querySelector('[data-action="delete-account"]');
  if (deleteAccountBtn) {
    deleteAccountBtn.addEventListener("click", deleteOwnAccount);
  }

  const openGamblingBtn = appEl.querySelector('[data-action="open-gambling"]');
  if (openGamblingBtn) openGamblingBtn.addEventListener("click", openGambling);

  appEl.querySelectorAll('[data-action="close-gambling"]').forEach((el) => {
    el.addEventListener("click", closeGambling);
  });

  const openGemShopBtn = appEl.querySelector('[data-action="open-gem-shop"]');
  if (openGemShopBtn) openGemShopBtn.addEventListener("click", openGemShop);

  appEl.querySelectorAll('[data-action="close-gem-shop"]').forEach((el) => {
    el.addEventListener("click", closeGemShop);
  });

  appEl.querySelectorAll('[data-action="exchange-gems"]').forEach((el) => {
    el.addEventListener("click", () => exchangeGemsAction(parseInt(el.dataset.gems, 10), parseInt(el.dataset.coins, 10)));
  });

  const buyGemsRealMoneyBtn = appEl.querySelector('[data-action="buy-gems-real-money"]');
  if (buyGemsRealMoneyBtn) buyGemsRealMoneyBtn.addEventListener("click", openGemJoke);

  appEl.querySelectorAll('[data-action="close-gem-joke"]').forEach((el) => {
    el.addEventListener("click", closeGemJoke);
  });

  const openAdBtn = appEl.querySelector('[data-action="open-ad"]');
  if (openAdBtn) openAdBtn.addEventListener("click", openAd);

  appEl.querySelectorAll('[data-action="close-ad"]').forEach((el) => {
    el.addEventListener("click", closeAd);
  });

  const suggestionInput = appEl.querySelector('[data-field="suggestion-name"]');
  if (suggestionInput) {
    suggestionInput.addEventListener("input", (ev) => {
      suggestionNameDraft = ev.target.value;
    });
    suggestionInput.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") submitSuggestion();
    });
  }
  const addSuggestionBtn = appEl.querySelector('[data-action="add-suggestion"]');
  if (addSuggestionBtn) addSuggestionBtn.addEventListener("click", submitSuggestion);

  appEl.querySelectorAll('[data-action="set-suggestion-rank"]').forEach((el) => {
    el.addEventListener("click", () => toggleSuggestionRank(Number(el.dataset.suggestion), Number(el.dataset.rank)));
  });

  appEl.querySelectorAll('[data-action="like-suggestion"]').forEach((el) => {
    el.addEventListener("click", () => giveSuggestionLike(Number(el.dataset.suggestion), Number(el.dataset.likes)));
  });

  const reloadSuggestionsBtn = appEl.querySelector('[data-action="reload-suggestions"]');
  if (reloadSuggestionsBtn) {
    reloadSuggestionsBtn.addEventListener("click", () => {
      suggestionsData = null;
      suggestionsError = "";
      render();
    });
  }
  appEl.querySelectorAll('[data-stop-propagation="true"]').forEach((el) => {
    el.addEventListener("click", (ev) => ev.stopPropagation());
  });

  appEl.querySelectorAll('[data-action="gambling-tab"]').forEach((el) => {
    el.addEventListener("click", () => switchGamblingTab(el.dataset.tab));
  });

  const buyTicketBtn = appEl.querySelector('[data-action="buy-lottery-ticket"]');
  if (buyTicketBtn) buyTicketBtn.addEventListener("click", buyLotteryTicketAction);

  const revealTicketBtn = appEl.querySelector('[data-action="reveal-lottery"]');
  if (revealTicketBtn) revealTicketBtn.addEventListener("click", revealLotteryTicket);

  initScratchCanvasIfNeeded();

  const betTypeSelect = appEl.querySelector('[data-action="roulette-bet-type"]');
  if (betTypeSelect) betTypeSelect.addEventListener("change", (ev) => setRouletteBetType(ev.target.value));

  const betValueSelect = appEl.querySelector('[data-action="roulette-bet-value"]');
  if (betValueSelect) betValueSelect.addEventListener("change", (ev) => setRouletteBetValue(ev.target.value));

  const stakeInput = appEl.querySelector('[data-action="roulette-stake"]');
  if (stakeInput) stakeInput.addEventListener("input", (ev) => setRouletteStake(ev.target.value));

  const spinBtn = appEl.querySelector('[data-action="spin-roulette"]');
  if (spinBtn) spinBtn.addEventListener("click", spinRouletteAction);

  const bjStakeInput = appEl.querySelector('[data-action="blackjack-stake"]');
  if (bjStakeInput) bjStakeInput.addEventListener("input", (ev) => setBlackjackStake(ev.target.value));

  const startBjBtn = appEl.querySelector('[data-action="start-blackjack"]');
  if (startBjBtn) startBjBtn.addEventListener("click", startBlackjackAction);

  const hitBtn = appEl.querySelector('[data-action="blackjack-hit"]');
  if (hitBtn) hitBtn.addEventListener("click", blackjackHitAction);

  const standBtn = appEl.querySelector('[data-action="blackjack-stand"]');
  if (standBtn) standBtn.addEventListener("click", blackjackStandAction);

  const newBjBtn = appEl.querySelector('[data-action="new-blackjack"]');
  if (newBjBtn) newBjBtn.addEventListener("click", newBlackjackAction);

  const startReactionBtn = appEl.querySelector('[data-action="start-reaction"]');
  if (startReactionBtn) startReactionBtn.addEventListener("click", startReactionGame);

  const stopReactionBtn = appEl.querySelector('[data-action="stop-reaction"]');
  if (stopReactionBtn) stopReactionBtn.addEventListener("click", stopReactionGame);

  appEl.querySelectorAll('[data-action="reaction-click"]').forEach((el) => {
    el.addEventListener("click", () => reactionButtonClick(parseInt(el.dataset.index, 10)));
  });

  const reloadLeaderboardBtn = appEl.querySelector('[data-action="reload-leaderboard"]');
  if (reloadLeaderboardBtn) {
    reloadLeaderboardBtn.addEventListener("click", () => {
      leaderboardData = null;
      leaderboardError = "";
      render();
    });
  }

  appEl.querySelectorAll('[data-action="view-collection"]').forEach((el) => {
    el.addEventListener("click", () => openPlayerCollection(el.dataset.name));
  });

  appEl.querySelectorAll('[data-action="close-player-collection"]').forEach((el) => {
    el.addEventListener("click", closePlayerCollection);
  });
}

render();

// Beim Start: falls schon ein Konto existiert, neuesten Cloud-Spielstand
// holen (falls zwischenzeitlich von einem anderen Geraet gespeichert wurde) -
// ueber den gespeicherten Passwort-Hash, ohne erneute Eingabe. Die Datenbank
// ist die eigentliche Quelle der Wahrheit - existiert der Account dort nicht
// mehr (z.B. geloescht) oder stimmt der Passwort-Hash nicht mehr (z.B. an
// einem anderen Geraet geaendert), gilt er als nicht mehr claimed: zurueck
// zum Namens-Gate statt den alten lokalen Stand weiter anzuzeigen.
if (accountGateDone) {
  startPresenceHeartbeat();
  reauthWithStoredCredential(getAccountName())
    .then((result) => {
      if (result.state) {
        state = result.state;
        saveState(state);
      } else {
        resetLocalAccountIdentity();
        accountGateDone = false;
        state = createDefaultState();
        stopPresenceHeartbeat();
      }
      render();
    })
    .catch((e) => console.error("Cloud-Abgleich beim Start fehlgeschlagen:", e));
}
