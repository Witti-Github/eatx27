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
const ACCOUNT_PW_KEY = "eatx27_account_pw_hash";

function getAccountId() {
  let id = localStorage.getItem(ACCOUNT_ID_KEY);
  if (!id) {
    id = crypto.randomUUID ? crypto.randomUUID() : `p_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    localStorage.setItem(ACCOUNT_ID_KEY, id);
  }
  return id;
}

let accountId = getAccountId();
let accountPasswordHash = localStorage.getItem(ACCOUNT_PW_KEY) || null;

function getAccountName() {
  return localStorage.getItem(ACCOUNT_NAME_KEY);
}

function setAccountIdentity(id, name) {
  accountId = id;
  localStorage.setItem(ACCOUNT_ID_KEY, id);
  localStorage.setItem(ACCOUNT_NAME_KEY, name);
}

function setAccountCredential(hash) {
  accountPasswordHash = hash;
  localStorage.setItem(ACCOUNT_PW_KEY, hash);
}

// Beim expliziten Kontowechsel eine frische lokale ID vorbereiten, damit ein
// NEUER Name ein neues Profil anlegt statt das vorherige umzubenennen. Wird
// der alte Name erneut eingegeben, findet claimAccountName() ihn trotzdem
// ueber die Namenssuche und laedt wieder das richtige Profil (nach erneuter
// Passwort-Eingabe am Namens-Gate).
function resetLocalAccountIdentity() {
  accountId = crypto.randomUUID ? crypto.randomUUID() : `p_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  localStorage.setItem(ACCOUNT_ID_KEY, accountId);
  localStorage.removeItem(ACCOUNT_NAME_KEY);
  localStorage.removeItem(ACCOUNT_PW_KEY);
  accountPasswordHash = null;
}

// Einfacher, mit dem (kleingeschriebenen) Namen gesalzener SHA-256-Hash -
// das Passwort selbst wird nie gespeichert oder uebertragen, nur dieser Hash
// (lokal in localStorage sowie in der Datenbank-Spalte password_hash).
async function hashCredential(name, password) {
  const data = new TextEncoder().encode(`${name.toLowerCase()}:${password}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Joker und Faehigkeits-Ladungen werden mit in die "stats"-Spalte gepackt
// (statt in eigenen Datenbank-Spalten), damit dafuer keine Schema-Aenderung
// noetig ist.
function stateToPlayerRow(state, name) {
  return {
    id: accountId,
    name,
    password_hash: accountPasswordHash,
    coins: state.coins,
    league_index: state.leagueIndex,
    owned_cards: state.ownedCards,
    stats: { ...state.stats, jokers: state.jokers, abilityCharges: state.abilityCharges, abilityProgress: state.abilityProgress, leagueMatchesPlayed: state.leagueMatchesPlayed, gems: state.gems },
    last_daily_bonus_date: state.lastDailyBonusDate,
    updated_at: new Date().toISOString(),
  };
}

function playerRowToState(row) {
  const { jokers, abilityCharges, abilityProgress, leagueMatchesPlayed, gems, ...rowStats } = row.stats || {};
  return {
    coins: row.coins,
    gems: gems || 0,
    ownedCards: row.owned_cards || {},
    jokers: jokers || [],
    abilityCharges: abilityCharges || {},
    abilityProgress: abilityProgress || {},
    leagueIndex: row.league_index || 0,
    leagueMatchesPlayed: leagueMatchesPlayed || 0,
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
// anderen Geraet). Gibt es eins, muss das Passwort uebereinstimmen, dann wird
// dessen Spielstand geladen. Gibt es den Namen noch nicht, wird er fuer das
// aktuelle (lokale) Konto reserviert und das Passwort dafuer gesetzt.
async function claimAccountName(name, password) {
  const { data, error } = await supabaseClient.from("players").select("*").eq("name", name).maybeSingle();
  if (error) throw error;
  const hash = await hashCredential(name, password);
  if (data) {
    if (data.password_hash && data.password_hash !== hash) {
      return { wrongPassword: true };
    }
    setAccountIdentity(data.id, name);
    setAccountCredential(hash);
    return { state: playerRowToState(data), isExisting: true };
  }
  setAccountIdentity(accountId, name);
  setAccountCredential(hash);
  return { state: null, isExisting: false };
}

// Stiller Cloud-Abgleich beim Start (gleiches Geraet, schon eingeloggt) -
// nutzt den lokal gespeicherten Passwort-HASH statt einer erneuten Eingabe.
// Stimmt er nicht mit dem Datenbank-Hash ueberein (z.B. Passwort an anderem
// Geraet geaendert) oder existiert der Account nicht mehr, zurueck zum Gate.
async function reauthWithStoredCredential(name) {
  const { data, error } = await supabaseClient.from("players").select("*").eq("name", name).maybeSingle();
  if (error) throw error;
  if (!data) return { state: null };
  if (data.password_hash && data.password_hash !== accountPasswordHash) {
    return { state: null, invalidCredential: true };
  }
  return { state: playerRowToState(data) };
}

// Loescht das eigene Konto unwiderruflich aus der Datenbank (Cloud-Zeile) -
// ruft NICHT resetLocalAccountIdentity auf, das macht die aufrufende Stelle
// explizit, nachdem auch der lokale Speicherstand entfernt wurde.
async function deleteAccountFromCloud() {
  const { error } = await supabaseClient.from("players").delete().eq("id", accountId);
  if (error) throw error;
}

// Fuer das Augen-Icon in der Rangliste: Spielstand einer ANDEREN Person laden
// (read-only, nur zum Anzeigen ihrer Sammlung), ohne die eigene Identitaet
// oder den eigenen Speicherstand zu beruehren.
async function fetchPlayerState(name) {
  const { data, error } = await supabaseClient.from("players").select("*").eq("name", name).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return playerRowToState(data);
}

// Es gibt keine Ligen mehr - Rangfolge ergibt sich direkt aus den Siegen.
async function fetchLeaderboard() {
  const { data, error } = await supabaseClient.from("players").select("id, name, stats, league_index").limit(200);
  if (error) throw error;
  return (data || []).sort((a, b) => (b.stats?.matchWins || 0) - (a.stats?.matchWins || 0)).slice(0, 50);
}
