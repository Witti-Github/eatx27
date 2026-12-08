// ============================================================================
// PACK OPENING
// ============================================================================
// Erst wird per fester Wahrscheinlichkeit (siehe PACK_TIERS in storage.js)
// eine Seltenheitsstufe gezogen, dann gleichverteilt eine Karte dieser Stufe.
// Bleibt bei neuen Karten automatisch fair, egal wie viele es pro Stufe gibt.

function pickRarityForPack(packTier) {
  let roll = Math.random();
  for (const tier of RARITY_TIERS) {
    const prob = packTier.probabilities[tier.key];
    if (roll < prob) return tier.key;
    roll -= prob;
  }
  return RARITY_TIERS[0].key;
}

// Solange man noch keine MIN_COLLECTION_SIZE verschiedenen Karten besitzt,
// duerfen Packs keine Dubletten ziehen - sonst koennte man z.B. mit den drei
// Start-Packs (das Startgeld reicht fuer genau drei) durch Pech mit nur 1-2
// verschiedenen Karten dastehen und waere direkt blockiert (Quartett-Aufstellung
// UND Verkaufen brauchen beide mindestens drei verschiedene Karten).
function drawRandomCard(state, packTier) {
  const rarity = pickRarityForPack(packTier);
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

// Jedes JOKER_PACK_INTERVAL-te Pack (10., 20., ...) bringt statt einer
// Katalogkarte einen Joker.
function openPack(state, packKey) {
  const packTier = packTierByKey(packKey);
  if (state.coins < packTier.cost) {
    throw new Error("Nicht genug Muenzen fuer dieses Pack.");
  }
  state.coins -= packTier.cost;
  const packNumber = state.stats.packsOpened + 1;
  const pulled = [];

  if (packNumber % JOKER_PACK_INTERVAL === 0) {
    const joker = drawRandomJoker(packTier);
    state.jokers.push(joker);
    pulled.push({ card: jokerToCardLike(joker), isNew: true, isJoker: true });
  } else {
    for (let i = 0; i < PACK_SIZE; i++) {
      const card = drawRandomCard(state, packTier);
      const wasOwned = (state.ownedCards[card.id] || 0) > 0;
      addCardToCollection(state, card.id);
      pulled.push({ card, isNew: !wasOwned, isJoker: false });
    }
  }

  state.stats.packsOpened += 1;
  saveState(state);
  return pulled;
}
