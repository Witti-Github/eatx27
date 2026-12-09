// ============================================================================
// KARTEN-VORSCHLAEGE: jeder kann einen Namen vorschlagen, der als neue Karte
// aufgenommen werden soll, und seine persoenlichen Top 3 waehlen (Platz
// 1/2/3). Aus allen abgegebenen Stimmen ergibt sich eine Gesamt-Rangliste
// (Platz 1 = 6 Punkte, Platz 2 = 4 Punkte, Platz 3 = 3 Punkte). Zusaetzlich
// kann jeder beliebig oft einen Daumen-hoch geben, jeder Klick zaehlt 1
// Punkt (kein Platz-Limit, nicht an eine Person gebunden). Liegt geteilt in
// Supabase (Tabellen card_suggestions / card_suggestion_votes), damit alle
// Spieler dieselbe Umfrage sehen.
const SUGGESTION_RANK_POINTS = { 1: 6, 2: 4, 3: 3 };

async function fetchSuggestionsWithVotes() {
  const [{ data: suggestions, error: sErr }, { data: votes, error: vErr }] = await Promise.all([
    supabaseClient.from("card_suggestions").select("*"),
    supabaseClient.from("card_suggestion_votes").select("*"),
  ]);
  if (sErr) throw sErr;
  if (vErr) throw vErr;

  const voterName = getAccountName();
  return (suggestions || [])
    .map((s) => {
      const votesForThis = (votes || []).filter((v) => v.suggestion_id === s.id);
      const rankScore = votesForThis.reduce((sum, v) => sum + (SUGGESTION_RANK_POINTS[v.rank] || 0), 0);
      const likes = s.likes || 0;
      const myVote = votesForThis.find((v) => v.voter_name === voterName);
      return { ...s, likes, score: rankScore + likes, voteCount: votesForThis.length, myRank: myVote ? myVote.rank : null };
    })
    .sort((a, b) => b.score - a.score || new Date(a.created_at) - new Date(b.created_at));
}

async function addCardSuggestion(name) {
  const trimmed = (name || "").trim();
  if (!trimmed) return { ok: false, error: "Bitte einen Namen eingeben." };
  const voterName = getAccountName();
  const { error } = await supabaseClient.from("card_suggestions").insert({ name: trimmed, suggested_by: voterName });
  if (error) {
    if (error.code === "23505") return { ok: false, error: "Dieser Name wurde schon vorgeschlagen." };
    return { ok: false, error: "Vorschlag konnte nicht gespeichert werden." };
  }
  return { ok: true };
}

// Setzt/entfernt meine Stimme fuer Platz `rank` auf `suggestionId`. Ein
// Platz kann immer nur an einem Vorschlag haengen und ein Vorschlag immer nur
// einen meiner Plaetze belegen - deshalb werden meine Stimmen komplett neu
// geschrieben statt nur eine Zeile zu aendern.
async function setMySuggestionRank(suggestionId, rank) {
  const voterName = getAccountName();
  if (!voterName) return;
  const { data: mine, error: readErr } = await supabaseClient.from("card_suggestion_votes").select("*").eq("voter_name", voterName);
  if (readErr) throw readErr;

  const already = (mine || []).find((v) => v.suggestion_id === suggestionId && v.rank === rank);
  let nextVotes = (mine || [])
    .filter((v) => v.rank !== rank && v.suggestion_id !== suggestionId)
    .map((v) => ({ voter_name: v.voter_name, suggestion_id: v.suggestion_id, rank: v.rank }));
  if (!already) nextVotes.push({ voter_name: voterName, suggestion_id: suggestionId, rank });

  const { error: delErr } = await supabaseClient.from("card_suggestion_votes").delete().eq("voter_name", voterName);
  if (delErr) throw delErr;
  if (nextVotes.length) {
    const { error: insErr } = await supabaseClient.from("card_suggestion_votes").insert(nextVotes);
    if (insErr) throw insErr;
  }
}

// Daumen-hoch: beliebig oft klickbar, nicht an eine Person gebunden, jeder
// Klick zaehlt genau 1 Punkt. currentLikes kommt aus dem schon geladenen
// suggestionsData, damit kein zusaetzlicher Lese-Request noetig ist.
async function likeSuggestion(suggestionId, currentLikes) {
  const { error } = await supabaseClient.from("card_suggestions").update({ likes: (currentLikes || 0) + 1 }).eq("id", suggestionId);
  if (error) throw error;
}
