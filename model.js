// Browser port of server/swipe_server.py's recommender: same vocab rule, same fit loop, same predict.
// No server needed: swipes live in localStorage, the card pool is cards.json (tokens stored as ids into vocab.json).
(function (global) {
  const MIN_TOKEN_CARDS = 20;
  const COLD_START = 10;
  const BASELINE_SWIPES = 25;   // legendary rare/mythic creatures only until this many swipes
  const EXPAND_AT = 70;
  const ACTIVE_RARITIES = new Set(["rare", "mythic"]);
  const EXPLOIT_SHARE = 0.4, UNCERTAIN_SHARE = 0.0, UNCERTAIN_TOP = 50;
  const L2 = 1.0, ITERS = 150, LR = 0.5;

  function sigmoid(z) {
    if (z < -30) return 0;
    if (z > 30) return 1;
    return 1 / (1 + Math.exp(-z));
  }

  // cards: [{oid, rarity, tokens, ...}]. Returns {feats, nFeat, vocab}.
  function buildFeatures(cards) {
    const cnt = new Map();
    for (const c of cards) for (const t of c.tokens || []) cnt.set(t, (cnt.get(t) || 0) + 1);
    const kept = [...cnt.keys()].filter(t => cnt.get(t) >= MIN_TOKEN_CARDS).sort();
    const vocab = new Map(kept.map((t, i) => [t, i]));
    const feats = new Map();
    for (const c of cards) {
      feats.set(c.oid, (c.tokens || []).filter(t => vocab.has(t)).map(t => vocab.get(t)));
    }
    return { feats, nFeat: vocab.size, vocab };
  }

  // rows: [{idx: [feature indices], y: 0|1}]. Same update as the server's fit().
  function fit(rows, nFeat) {
    const w = new Float64Array(nFeat);
    let b = 0;
    if (!rows.length) return { w, b };
    const n = rows.length;
    const gw = new Float64Array(nFeat);
    for (let it = 0; it < ITERS; it++) {
      gw.fill(0);
      let gb = 0;
      for (const { idx, y } of rows) {
        let z = b;
        for (const i of idx) z += w[i];
        const err = sigmoid(z) - y;
        gb += err;
        for (const i of idx) gw[i] += err;
      }
      for (let i = 0; i < nFeat; i++) w[i] -= LR * (gw[i] / n + L2 * w[i] / n);
      b -= LR * gb / n;
    }
    return { w, b };
  }

  function predict(model, idx) {
    let z = model.b;
    for (const i of idx) z += model.w[i];
    return sigmoid(z);
  }

  // Pick the next card the same way the server does: cold start, then 30/50/20 exploit/uncertain/random.
  // Baseline phase: only legendary creatures of rare or mythic rarity until BASELINE_SWIPES are rated.
  function isBaselineCard(c) {
    return ACTIVE_RARITIES.has(c.rarity) && /\bLegendary\b/.test(c.type || "") && /\bCreature\b/.test(c.type || "");
  }

  function pickNext(cards, state, model, feats, nFeat) {
    const rated = Object.keys(state).length;
    const expanded = rated >= EXPAND_AT;
    let pool = cards.filter(c => !(c.oid in state) && (expanded || ACTIVE_RARITIES.has(c.rarity)));
    if (rated < BASELINE_SWIPES) {
      const base = cards.filter(c => !(c.oid in state) && isBaselineCard(c));
      if (base.length) pool = base;
    }
    if (!pool.length) return null;
    if (Object.keys(state).length < COLD_START || !model) {
      return { card: pool[Math.floor(Math.random() * pool.length)], mode: "cold start", p: null };
    }
    const scored = pool.map(c => ({ c, p: predict(model, feats.get(c.oid)) }));
    const r = Math.random();
    let pick, mode;
    if (r < EXPLOIT_SHARE) {
      const top = [...scored].sort((a, b) => b.p - a.p).slice(0, 20);
      pick = top[Math.floor(Math.random() * top.length)]; mode = "likely to like";
    } else if (r < EXPLOIT_SHARE + UNCERTAIN_SHARE) {
      const top = [...scored].sort((a, b) => b.p * (1 - b.p) - a.p * (1 - a.p)).slice(0, UNCERTAIN_TOP);
      pick = top[Math.floor(Math.random() * top.length)]; mode = "uncertain";
    } else {
      pick = scored[Math.floor(Math.random() * scored.length)]; mode = "random";
    }
    return { card: pick.c, mode, p: pick.p };
  }

  // Training accuracy on the given swipes, so it can be compared with the server's train_accuracy.
  function trainAccuracy(model, feats, state) {
    const rows = Object.entries(state).filter(([o]) => feats.has(o));
    if (!rows.length) return null;
    let hits = 0;
    for (const [o, liked] of rows) if ((predict(model, feats.get(o)) >= 0.5) === !!liked) hits++;
    return Math.round((hits / rows.length) * 1000) / 1000;
  }

  const SHARDS = 12;
  const tick = () => new Promise(r => setTimeout(r, 0));     // let the page breathe between chunks so it never freezes

  // Load the full card pool: twelve shards (cards-0..11.json) hold each card's tokens as numbers; vocab.json maps them back to strings.
  // Every step is its own short task, so scrolling and taps stay responsive while this runs.
  async function loadDeck() {
    const get = u => fetch(u).then(r => { if (!r.ok) throw new Error(r.status); return r.text(); });
    const [vt, ...texts] = await Promise.all(["vocab.json", ...Array.from({ length: SHARDS }, (_, i) => `cards-${i}.json`)].map(get));
    const vocab = JSON.parse(vt), cards = [];
    for (const t of texts) {
      const part = JSON.parse(t);
      await tick();
      for (let i = 0; i < part.length; i += 1500) {
        for (const c of part.slice(i, i + 1500)) { c.tokens = c.tokens.map(j => vocab[j]); cards.push(c); }
        await tick();
      }
    }
    return cards;
  }

  // buildFeatures in short chunks (same result): count tokens, keep the common ones, then index every card.
  async function buildFeaturesAsync(cards) {
    const cnt = new Map();
    for (let i = 0; i < cards.length; i += 1500) {
      for (const c of cards.slice(i, i + 1500)) for (const t of c.tokens || []) cnt.set(t, (cnt.get(t) || 0) + 1);
      await tick();
    }
    const kept = [...cnt.keys()].filter(t => cnt.get(t) >= MIN_TOKEN_CARDS).sort();
    const vocab = new Map(kept.map((t, i) => [t, i]));
    const feats = new Map();
    for (let i = 0; i < cards.length; i += 1500) {
      for (const c of cards.slice(i, i + 1500)) feats.set(c.oid, (c.tokens || []).filter(t => vocab.has(t)).map(t => vocab.get(t)));
      await tick();
    }
    return { feats, nFeat: vocab.size, vocab };
  }

  global.SwipeModel = { buildFeatures, fit, predict, pickNext, trainAccuracy, loadDeck, buildFeaturesAsync };
})(window);
