// ============================================================================
// KONTO-SYSTEM (Supabase) - Name, Cloud-Speicherstand, Rangliste
// ============================================================================
// Kein Passwort-Login: jede Person waehlt einen eindeutigen Namen. Gibt man
// einen bereits vergebenen Namen erneut ein (z.B. auf einem anderen Geraet),
// wird der zugehoerige Cloud-Spielstand geladen - "Konto" heisst hier also
// "Name + zugehoerige Zeile in der Supabase-Tabelle players", nicht ein
// echtes authentifiziertes Login.

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const ACCOUNT_ID_KEY = "eatx27_account_id";
const ACCOUNT_NAME_KEY = "eatx27_account_name";

function getAccountId() {
  let id = localStorage.getItem(ACCOUNT_ID_KEY);
  if (!id) {
    id = crypto.randomUUID ? crypto.randomUUID() : `p_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    localStorage.setItem(ACCOUNT_ID_KEY, id);
  }
  return id;
}

let accountId = getAccountId();

function getAccountName() {
  return localStorage.getItem(ACCOUNT_NAME_KEY);
}

function setAccountIdentity(id, name) {
  accountId = id;
  localStorage.setItem(ACCOUNT_ID_KEY, id);
  localStorage.setItem(ACCOUNT_NAME_KEY, name);
}

// Beim expliziten Kontowechsel eine frische lokale ID vorbereiten, damit ein
// NEUER Name ein neues Profil anlegt statt das vorherige umzubenennen. Wird
// der alte Name erneut eingegeben, findet claimAccountName() ihn trotzdem
// ueber die Namenssuche und laedt wieder das richtige Profil.
function resetLocalAccountIdentity() {
  accountId = crypto.randomUUID ? crypto.randomUUID() : `p_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  localStorage.setItem(ACCOUNT_ID_KEY, accountId);
  localStorage.removeItem(ACCOUNT_NAME_KEY);
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Joker werden mit in die "stats"-Spalte gepackt (statt einer eigenen
// Datenbank-Spalte), damit dafuer keine Schema-Aenderung noetig ist.
function stateToPlayerRow(state, name) {
  return {
    id: accountId,
    name,
    coins: state.coins,
    league_index: state.leagueIndex,
    owned_cards: state.ownedCards,
    stats: { ...state.stats, jokers: state.jokers },
    last_daily_bonus_date: state.lastDailyBonusDate,
    updated_at: new Date().toISOString(),
  };
}

function playerRowToState(row) {
  const { jokers, ...rowStats } = row.stats || {};
  return {
    coins: row.coins,
    ownedCards: row.owned_cards || {},
    jokers: jokers || [],
    leagueIndex: row.league_index || 0,
    lastDailyBonusDate: row.last_daily_bonus_date,
    stats: { ...createDefaultState().stats, ...rowStats },
  };
}

async function pushStateToCloud(state) {
  const name = getAccountName();
  if (!name) return;
  const { error } = await supabaseClient.from("players").upsert(stateToPlayerRow(state, name));
  if (error) console.error("Cloud-Sync fehlgeschlagen:", error);
}

// Verzoegert & buendelt Cloud-Schreibzugriffe, damit nicht bei jeder
// einzelnen Zustandsaenderung sofort ein Request losgeschickt wird.
let cloudSyncTimer = null;
function queueCloudSync(state) {
  if (!getAccountName()) return;
  clearTimeout(cloudSyncTimer);
  cloudSyncTimer = setTimeout(() => pushStateToCloud(state), 500);
}

// Nach storage.js eingebunden: haengt den Cloud-Sync an jeden lokalen Speichervorgang an,
// ohne alle Aufrufstellen in packs.js/quartett.js/online.js aendern zu muessen.
// (Als Zuweisung statt "function saveState(...)", weil Funktionsdeklarationen im
// selben Skript gehoben werden - "const x = saveState" wuerde sonst schon die
// eigene, noch gar nicht fertige Wrapper-Funktion erfassen -> Endlosrekursion.)
const _localSaveState = saveState;
saveState = function (state) {
  _localSaveState(state);
  queueCloudSync(state);
};

// Sucht nach einem existierenden Profil mit diesem Namen (z.B. von einem
// anderen Geraet). Gibt es eins, wird dessen Spielstand geladen. Sonst wird
// der Name fuer das aktuelle (lokale) Konto reserviert.
async function claimAccountName(name) {
  const { data, error } = await supabaseClient.from("players").select("*").eq("name", name).maybeSingle();
  if (error) throw error;
  if (data) {
    setAccountIdentity(data.id, name);
    return { state: playerRowToState(data), isExisting: true };
  }
  setAccountIdentity(accountId, name);
  return { state: null, isExisting: false };
}

// Es gibt keine Ligen mehr - Rangfolge ergibt sich direkt aus den Siegen.
async function fetchLeaderboard() {
  const { data, error } = await supabaseClient.from("players").select("name, stats").limit(200);
  if (error) throw error;
  return (data || []).sort((a, b) => (b.stats?.matchWins || 0) - (a.stats?.matchWins || 0)).slice(0, 50);
}
