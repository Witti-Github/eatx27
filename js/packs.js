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

// Solange man noch keine MIN_COLLECTION_SIZE verschiedenen Karten besitzt,
// duerfen Packs keine Dubletten ziehen - sonst koennte man z.B. mit den drei
// Start-Packs (das Startgeld reicht fuer genau drei) durch Pech mit nur 1-2
// verschiedenen Karten dastehen und waere direkt blockiert (Liga-Aufstellung
// UND Verkaufen brauchen beide mindestens drei verschiedene Karten).
function drawRandomCard(state) {
  const rarity = pickRarityForPack();
  const pool = CARDS.filter((c) => c.rarity === rarity);
  const basePool = pool.length > 0 ? pool : CARDS;

  if (ownedUniqueCardIds(state).length < MIN_COLLECTION_SIZE) {
    const unseenInTier = basePool.filter((c) => !(state.ownedCards[c.id] > 0));
    if (unseenInTier.length > 0) {
      return unseenInTier[Math.floor(Math.random() * unseenInTier.length)];
    }
    // Diese Seltenheitsstufe hat keine neue Karte mehr uebrig (z.B. Elite mit
    // nur 2 Karten) - lieber eine neue Karte aus einer ANDEREN Stufe geben als
    // jetzt schon eine Dublette zu riskieren.
    const unseenAnywhere = CARDS.filter((c) => !(state.ownedCards[c.id] > 0));
    if (unseenAnywhere.length > 0) {
      return unseenAnywhere[Math.floor(Math.random() * unseenAnywhere.length)];
    }
  }

  return basePool[Math.floor(Math.random() * basePool.length)];
}

function openPack(state) {
  if (state.coins < PACK_COST) {
    throw new Error("Nicht genug Muenzen fuer ein Pack.");
  }
  state.coins -= PACK_COST;
  const pulled = [];
  for (let i = 0; i < PACK_SIZE; i++) {
    const card = drawRandomCard(state);
    const wasOwned = (state.ownedCards[card.id] || 0) > 0;
    addCardToCollection(state, card.id);
    pulled.push({ card, isNew: !wasOwned });
  }
  state.stats.packsOpened += 1;
  saveState(state);
  return pulled;
}
