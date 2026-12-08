// ============================================================================
// PACK OPENING
// ============================================================================
// Erst wird per fester Wahrscheinlichkeit (PACK_RARITY_PROBABILITIES) eine
// Seltenheitsstufe gezogen (Bronze 74%, Silber 15%, Gold 8%, Elite 3%), dann
// gleichverteilt eine Karte dieser Stufe. Bleibt bei neuen Karten automatisch
// fair, egal wie viele es pro Stufe gibt.

function pickRarityForPack() {
  let roll = Math.random();
  for (const tier of RARITY_TIERS) {
    const prob = PACK_RARITY_PROBABILITIES[tier.key];
    if (roll < prob) return tier.key;
    roll -= prob;
  }
  return RARITY_TIERS[0].key;
}

function drawRandomCard() {
  const rarity = pickRarityForPack();
  const pool = CARDS.filter((c) => c.rarity === rarity);
  const candidates = pool.length > 0 ? pool : CARDS;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

function openPack(state) {
  if (state.coins < PACK_COST) {
    throw new Error("Nicht genug Muenzen fuer ein Pack.");
  }
  state.coins -= PACK_COST;
  const pulled = [];
  for (let i = 0; i < PACK_SIZE; i++) {
    const card = drawRandomCard();
    const wasOwned = (state.ownedCards[card.id] || 0) > 0;
    addCardToCollection(state, card.id);
    pulled.push({ card, isNew: !wasOwned });
  }
  state.stats.packsOpened += 1;
  saveState(state);
  return pulled;
}
