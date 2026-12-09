// ============================================================================
// KARTEN-VORSCHLAEGE: jeder kann einen Namen vorschlagen, der als neue Karte
// aufgenommen werden soll, und seine persoenlichen Top 3 waehlen (Platz
// 1/2/3). Aus allen abgegebenen Stimmen ergibt sich eine Gesamt-Rangliste
// (Platz 1 = 3 Punkte, Platz 2 = 2 Punkte, Platz 3 = 1 Punkt). Liegt geteilt
// in Supabase (Tabellen card_suggestions / card_suggestion_votes), damit alle
// Spieler dieselbe Umfrage sehen.
const SUGGESTION_RANK_POINTS = { 1: 3, 2: 2, 3: 1 };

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
      const score = votesForThis.reduce((sum, v) => sum + (SUGGESTION_RANK_POINTS[v.rank] || 0), 0);
      const myVote = votesForThis.find((v) => v.voter_name === voterName);
      return { ...s, score, voteCount: votesForThis.length, myRank: myVote ? myVote.rank : null };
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
