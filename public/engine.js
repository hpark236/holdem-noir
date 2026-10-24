// HOLD'EM NOIR — game engine (isomorphic). Generated from server.js by
// scratchpad/build-engine.js. Runs in Node (server.js requires it) and in the
// browser (window.NoirEngine) for offline play vs bots. Edit server.js + rebuild.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    const nc = require('crypto');
    const rand = {
      int: n => nc.randomInt(n),
      uuid: () => nc.randomUUID(),
      hex: b => nc.randomBytes(b).toString('hex'),
    };
    module.exports = factory(rand, { FAST: !!process.env.FAST });
  } else {
    const c = root.crypto;
    const rand = {
      int: n => {
        if (n <= 0) return 0;
        const max = Math.floor(0x100000000 / n) * n;
        const buf = new Uint32Array(1);
        let x; do { c.getRandomValues(buf); x = buf[0]; } while (x >= max);
        return x % n;
      },
      uuid: () => (c && c.randomUUID ? c.randomUUID()
        : 'id-' + Math.random().toString(16).slice(2) + Date.now().toString(16)),
      hex: b => { const a = new Uint8Array(b); c.getRandomValues(a);
        return Array.from(a).map(x => x.toString(16).padStart(2, '0')).join(''); },
    };
    root.NoirEngine = factory(rand, { FAST: false });
  }
})(typeof self !== 'undefined' ? self : this, function (rand, opts) {
  const FAST = opts.FAST;
  const TURN_MS = FAST ? 400 : 10000;
  const EXTRA_TIME_MS = 5000;
  const INACTIVE_LIMIT = 2;
  const AWAY_KICK_ORBITS = 3;
  const BOT_MS = () => (FAST ? 15 : 900 + Math.random() * 1300);
  const STREET_MS = FAST ? 30 : 1100;
  const RUNOUT_MS = FAST ? 30 : 2200;
  const NEXT_HAND_MS = FAST ? 60 : 4200;
  const SHOWDOWN_MS = FAST ? 120 : 7000;
  const RIT_MS = FAST ? 40 : 6000;

// ---------------------------------------------------------------- cards

const SUITS = 4, RANKS = 13;

function shuffledDeck() {
  const d = [];
  for (let s = 0; s < SUITS; s++) for (let r = 2; r <= 14; r++) d.push({ r, s });
  for (let i = d.length - 1; i > 0; i--) {
    const j = rand.int(i + 1);
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}

// Evaluate exactly 5 cards. Returns comparable array [category, ...tiebreaks].
// 8 SF, 7 quads, 6 boat, 5 flush, 4 straight, 3 trips, 2 two pair, 1 pair, 0 high.
function evaluate5(c) {
  const rs = c.map(x => x.r).sort((a, b) => b - a);
  const flush = c.every(x => x.s === c[0].s);
  const cnt = new Map();
  for (const r of rs) cnt.set(r, (cnt.get(r) || 0) + 1);
  const groups = [...cnt.entries()]
    .map(([r, n]) => ({ r, n }))
    .sort((a, b) => b.n - a.n || b.r - a.r);
  let straightHigh = 0;
  if (groups.length === 5) {
    if (rs[0] - rs[4] === 4) straightHigh = rs[0];
    else if (rs[0] === 14 && rs[1] === 5) straightHigh = 5; // wheel
  }
  if (flush && straightHigh) return [8, straightHigh];
  if (groups[0].n === 4) return [7, groups[0].r, groups[1].r];
  if (groups[0].n === 3 && groups[1].n === 2) return [6, groups[0].r, groups[1].r];
  if (flush) return [5, ...rs];
  if (straightHigh) return [4, straightHigh];
  if (groups[0].n === 3) return [3, groups[0].r, groups[1].r, groups[2].r];
  if (groups[0].n === 2 && groups[1].n === 2)
    return [2, groups[0].r, groups[1].r, groups[2].r];
  if (groups[0].n === 2)
    return [1, groups[0].r, groups[1].r, groups[2].r, groups[3].r];
  return [0, ...rs];
}

function compareEval(a, b) {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    if (d) return d;
  }
  return 0;
}

// Best 5-card hand out of 7 cards (21 combinations).
function best7(cards) {
  let best = null;
  for (let a = 0; a < 3; a++)
    for (let b = a + 1; b < 4; b++)
      for (let c = b + 1; c < 5; c++)
        for (let d = c + 1; d < 6; d++)
          for (let e = d + 1; e < 7; e++) {
            const ev = evaluate5([cards[a], cards[b], cards[c], cards[d], cards[e]]);
            if (!best || compareEval(ev, best) > 0) best = ev;
          }
  return best;
}

const WORD = { 2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five', 6: 'Six', 7: 'Seven', 8: 'Eight', 9: 'Nine', 10: 'Ten', 11: 'Jack', 12: 'Queen', 13: 'King', 14: 'Ace' };
const PLURAL = { 2: 'Twos', 3: 'Threes', 4: 'Fours', 5: 'Fives', 6: 'Sixes', 7: 'Sevens', 8: 'Eights', 9: 'Nines', 10: 'Tens', 11: 'Jacks', 12: 'Queens', 13: 'Kings', 14: 'Aces' };

function handName(ev) {
  switch (ev[0]) {
    case 8: return ev[1] === 14 ? 'Royal Flush' : `Straight Flush, ${WORD[ev[1]]} high`;
    case 7: return `Four of a Kind, ${PLURAL[ev[1]]}`;
    case 6: return `Full House, ${PLURAL[ev[1]]} over ${PLURAL[ev[2]]}`;
    case 5: return `Flush, ${WORD[ev[1]]} high`;
    case 4: return `Straight, ${WORD[ev[1]]} high`;
    case 3: return `Three of a Kind, ${PLURAL[ev[1]]}`;
    case 2: return `Two Pair, ${PLURAL[ev[1]]} and ${PLURAL[ev[2]]}`;
    case 1: return `Pair of ${PLURAL[ev[1]]}`;
    default: return `${WORD[ev[1]]} high`;
  }
}

// ---------------------------------------------------------------- bots

const BOT_NAMES = ['MARLOWE', 'SPADE', 'ARCHER', 'BRIGID', 'VELMA', 'GUTMAN', 'KOVACS', 'LAUREL', 'HAMMETT'];

function preflopStrength(hole) {
  const hi = Math.max(hole[0].r, hole[1].r);
  const lo = Math.min(hole[0].r, hole[1].r);
  if (hi === lo) return 0.55 + ((hi - 2) / 12) * 0.45;
  let s = (hi / 14) * 0.35 + (lo / 14) * 0.15;
  if (hole[0].s === hole[1].s) s += 0.08;
  const gap = hi - lo;
  if (gap === 1) s += 0.06;
  else if (gap === 2) s += 0.02;
  else if (gap > 4) s -= 0.06;
  if (hi === 14) s += 0.08;
  return Math.min(1, Math.max(0.05, s));
}

// Evaluate best hand from 5, 6, or 7 available cards.
function bestOfAvailable(cards) {
  if (cards.length === 7) return best7(cards);
  if (cards.length === 5) return evaluate5(cards);
  // 6 cards: 6 combos
  let best = null;
  for (let skip = 0; skip < cards.length; skip++) {
    const five = cards.filter((_, i) => i !== skip);
    if (five.length !== 5) continue;
    const ev = evaluate5(five);
    if (!best || compareEval(ev, best) > 0) best = ev;
  }
  return best;
}

// ================================================================ bot brain
//
// Three layers:
//   1. READS  - every player's tendencies (VPIP, PFR, aggression, fold rate,
//      shove rate, bluffs shown at showdown), tracked across the session.
//   2. RANGES - a Bayesian weight over all 1326 holdings for each opponent in
//      the hand. Every action they take re-weights it by how likely that action
//      is with each holding, given their tendencies. Equity is then simulated
//      against those weighted ranges, not against random cards.
//   3. PSYCHE - human noise on top of sound play: tilt after bad beats and big
//      losses (steaming or scared), heaters after wins, grudges against whoever
//      stacked them, sunk-cost stubbornness, card-dead impatience, hand-to-hand
//      mood, variable think time and the occasional misplay.
//
// Archetype parameters:
//   bluff     base bluff frequency              valThresh  strength to bet for value
//   size      bet size range (fraction of pot)  raisePref  how often strong hands raise
//   callPad   extra equity demanded to call (negative = calls light)
//   heroCall  chance to look up a player who keeps over-betting
//   barrel    chance to keep firing after a bluff got called
//   trap      chance to slow-play a monster     openMult / pushMult  range widths
//   reads     how far it trusts its reads (0..1) variance  mood swing per hand
//   tiltProne how hard losses hit               tiltKind  'steam' (spews) | 'fear' (nits up)
//   sunk      sunk-cost bias when invested       impatience  loosens up when card dead
//   mistake   base misplay rate                  think     think-time multiplier
const BOT_STYLES = {
  GTO:     { label: 'GTO',              bluff: 0.14, valThresh: 0.60, size: [0.50, 0.80], raisePref: 0.50, callPad: 0.02,  heroCall: 0.18, barrel: 0.55, trap: 0.12, openMult: 1.00, pushMult: 1.00, reads: 1.00, variance: 0.06, tiltProne: 0.25, tiltKind: 'steam', sunk: 0.03, impatience: 0.15, mistake: 0.01, think: 1.0 },
  BLUFFER: { label: 'bluff-heavy',      bluff: 0.32, valThresh: 0.57, size: [0.70, 1.25], raisePref: 0.60, callPad: 0.03,  heroCall: 0.22, barrel: 0.72, trap: 0.05, openMult: 1.25, pushMult: 1.20, reads: 0.80, variance: 0.12, tiltProne: 0.75, tiltKind: 'steam', sunk: 0.08, impatience: 0.55, mistake: 0.03, think: 0.9 },
  ROCK:    { label: 'tight-passive',    bluff: 0.03, valThresh: 0.70, size: [0.45, 0.60], raisePref: 0.30, callPad: 0.09,  heroCall: 0.04, barrel: 0.25, trap: 0.25, openMult: 0.60, pushMult: 0.75, reads: 0.45, variance: 0.04, tiltProne: 0.55, tiltKind: 'fear',  sunk: 0.06, impatience: 0.10, mistake: 0.02, think: 1.3 },
  STATION: { label: 'calling station',  bluff: 0.05, valThresh: 0.76, size: [0.45, 0.70], raisePref: 0.20, callPad: -0.07, heroCall: 0.45, barrel: 0.30, trap: 0.20, openMult: 1.35, pushMult: 0.90, reads: 0.55, variance: 0.09, tiltProne: 0.50, tiltKind: 'steam', sunk: 0.15, impatience: 0.40, mistake: 0.05, think: 0.8 },
  MANIAC:  { label: 'hyper-aggressive', bluff: 0.42, valThresh: 0.52, size: [0.90, 1.60], raisePref: 0.75, callPad: -0.03, heroCall: 0.38, barrel: 0.80, trap: 0.03, openMult: 1.65, pushMult: 1.45, reads: 0.85, variance: 0.16, tiltProne: 0.90, tiltKind: 'steam', sunk: 0.10, impatience: 0.70, mistake: 0.04, think: 0.6 },
};
const STYLE_KEYS = Object.keys(BOT_STYLES);
const pct = x => Math.round(x * 100) + '%';
const clamp01 = x => Math.max(0, Math.min(1, x));

// Preset descriptions surfaced to the host's bot picker.
const STYLE_META = {
  GTO:     { name: 'GTO',     blurb: 'Balanced, disciplined. Bets for value, bluffs sparingly.' },
  BLUFFER: { name: 'BLUFFER', blurb: 'Bluff-heavy. Fires often and represents big hands.' },
  ROCK:    { name: 'ROCK',    blurb: 'Tight-passive. Folds a lot, only bets the nuts.' },
  STATION: { name: 'STATION', blurb: 'Calling station. Hates folding, rarely raises.' },
  MANIAC:  { name: 'MANIAC',  blurb: 'Hyper-aggressive. Huge sizing, relentless pressure.' },
};

// Turn 1–10 slider settings into a concrete decision profile. aggr drives
// raise frequency and bet sizing, bluff the bluff rate, mayhem loosens calling,
// widens variance and makes it tilt-prone, gto pulls it toward balanced play.
function styleFromCustom(c) {
  const N = v => Math.max(0, Math.min(1, ((Number(v) || 1) - 1) / 9));
  const na = N(c.aggr), nb = N(c.bluff), nm = N(c.mayhem), ng = N(c.gto);
  const lo = 0.5 + na * 0.45;
  const s = {
    label: 'custom',
    bluff: 0.02 + nb * 0.45,
    valThresh: Math.max(0.48, Math.min(0.85, 0.74 - na * 0.18 - nm * 0.08)),
    size: [lo, lo + 0.3 + nm * 0.85],
    raisePref: 0.2 + na * 0.6,
    callPad: 0.08 - nm * 0.16 - na * 0.02,
    heroCall: 0.05 + nm * 0.40,
    barrel: 0.25 + nb * 0.45 + na * 0.1,
    trap: Math.max(0.02, 0.22 - na * 0.18),
    openMult: 0.6 + na * 0.7 + nm * 0.35,
    pushMult: 0.75 + na * 0.5 + nm * 0.25,
    reads: 0.5 + ng * 0.5,
    variance: 0.04 + nm * 0.13,
    tiltProne: 0.2 + nm * 0.7,
    tiltKind: na < 0.3 ? 'fear' : 'steam',
    sunk: 0.03 + nm * 0.12,
    impatience: 0.1 + na * 0.4 + nm * 0.2,
    mistake: Math.max(0.005, 0.02 + nm * 0.04 - ng * 0.02),
    think: 1.2 - na * 0.5,
  };
  if (ng > 0) { // blend toward the GTO baseline by the discipline dial
    const g = BOT_STYLES.GTO, k = ng * 0.6;
    for (const key of ['bluff', 'valThresh', 'raisePref', 'callPad', 'heroCall', 'barrel', 'trap', 'openMult', 'pushMult', 'variance', 'tiltProne', 'sunk', 'impatience'])
      s[key] += (g[key] - s[key]) * k;
    s.size = [s.size[0] + (g.size[0] - s.size[0]) * k, s.size[1] + (g.size[1] - s.size[1]) * k];
  }
  return s;
}

// Human-readable playing-style label for a bot (preset or custom).
function botLabel(p) {
  if (p.customStyle) return p.customStyle.label;
  return p.style && BOT_STYLES[p.style] ? BOT_STYLES[p.style].label : null;
}

// ---------------------------------------------------------------- randomness
// Decisions roll on the same CSPRNG as the shuffle, so bluff timing can't be
// read off a predictable seed; Monte-Carlo inner loops use a fast PRNG seeded
// from it.
const rnd = () => rand.int(1 << 30) / (1 << 30);
const noise = amp => (rnd() + rnd() - 1) * amp; // triangular, centred on 0
function fastRng() {
  let a = rand.int(0x7fffffff);
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- combos
const CARDS = [];
for (let s = 0; s < 4; s++) for (let r = 2; r <= 14; r++) CARDS.push({ r, s });
const cardIdx = c => c.s * 13 + (c.r - 2);
const NCOMBO = 1326;
const COMBO_A = new Uint8Array(NCOMBO), COMBO_B = new Uint8Array(NCOMBO);
const COMBO_H = [];
{
  let id = 0;
  for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) {
    COMBO_A[id] = a; COMBO_B[id] = b; COMBO_H.push([CARDS[a], CARDS[b]]); id++;
  }
}
// preflop: strength of every holding and its percentile (share of holdings at
// least as strong), so "top 20%" converts to a cut-off
const PF_SORTED = COMBO_H.map(preflopStrength).sort((x, y) => y - x);
const pfTopPct = s => {
  let lo = 0, hi = PF_SORTED.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (PF_SORTED[mid] >= s) lo = mid + 1; else hi = mid; }
  return lo / PF_SORTED.length;
};
const PF_PCT = Float32Array.from(COMBO_H, h => pfTopPct(preflopStrength(h)));

// Per-street strength of every holding on the current board (and whether it
// is drawing), shared by all range updates and bluff reads this street.
function streetTable(table) {
  const key = table.handNum + ':' + table.board.length;
  if (table.streetCache && table.streetCache.key === key) return table.streetCache;
  const board = table.board;
  const dead = new Uint8Array(52);
  for (const c of board) dead[cardIdx(c)] = 1;
  const str = new Float32Array(NCOMBO), draw = new Uint8Array(NCOMBO), live = new Uint8Array(NCOMBO);
  for (let id = 0; id < NCOMBO; id++) {
    if (dead[COMBO_A[id]] || dead[COMBO_B[id]]) continue;
    live[id] = 1;
    if (board.length >= 3) {
      str[id] = postflopStrengthSafe(COMBO_H[id], board);
      const d = drawInfo(COMBO_H[id], board);
      draw[id] = d.flush || d.oesd ? 2 : d.gut ? 1 : 0;
    } else {
      str[id] = 1 - PF_PCT[id];
    }
  }
  table.streetCache = { key, str, draw, live };
  return table.streetCache;
}

// Draws that make semi-bluffs attractive: four to a flush, open-ended or
// gutshot straight draws that use at least one hole card.
function drawInfo(hole, board) {
  if (board.length < 3 || board.length >= 5) return { flush: false, oesd: false, gut: false };
  const suitN = [0, 0, 0, 0];
  for (const c of board) suitN[c.s]++;
  for (const c of hole) suitN[c.s]++;
  const flush = (suitN[hole[0].s] === 4 || suitN[hole[1].s] === 4);
  let mask = 0, holeMask = 0;
  const bit = r => (r === 14 ? (1 << 14) | (1 << 1) : 1 << r);
  for (const c of board) mask |= bit(c.r);
  for (const c of hole) { mask |= bit(c.r); holeMask |= bit(c.r); }
  let oesd = false, gut = false;
  for (let lo = 1; lo <= 10; lo++) {
    const win = 0b11111 << lo;
    const have = mask & win;
    let n = 0; for (let x = have; x; x &= x - 1) n++;
    if (n !== 4 || !(have & holeMask)) continue;
    const missing = win & ~mask;
    // open-ended unless the open end is blocked by the edge of the deck (A234, JQKA)
    if ((missing === (1 << lo) && lo !== 10) || (missing === (1 << (lo + 4)) && lo !== 1)) oesd = true;
    else gut = true;
  }
  return { flush, oesd, gut: gut && !oesd };
}

// ---------------------------------------------------------------- reads
// Smoothed tendencies with priors of a solid regular, so a few hands don't
// swing the read; `trust` shrinks the observed rate back toward the prior.
function readOf(table, q, trust = 1) {
  const s = table.statOf(q);
  const t = (obs, prior) => prior + (obs - prior) * trust;
  return {
    vpip:      t((s.vpip + 2.5) / (s.dealt + 10), 0.25),
    pfr:       t((s.pfr + 1.8) / (s.dealt + 10), 0.18),
    shoveRate: t((s.shoves + 0.4) / (s.dealt + 8), 0.05),
    bigRate:   t((s.big + 0.9) / (s.dealt + 8), 0.11),
    aggr:      t((s.aggr + 3) / (s.aggr + s.calls + 8), 0.375),
    foldRate:  t((s.folds + 2) / (s.faced + 4), 0.5),
    bluffShown: t((s.bluffsShown + 0.3) / (s.showdowns + 3), 0.1),
    dealt: s.dealt,
  };
}

// Re-weight an actor's range after an action. kind: raise | allin | call |
// check. info: { facingBet, frac (bet as share of the pot), stackBB }.
function updateRange(table, q, kind, info) {
  const R = table.ranges.get(q.id);
  if (!R) return;
  const rd = readOf(table, q);
  const preflop = table.board.length === 0;
  if (preflop) {
    let width, floor, top = 0, topW = 1;
    if (kind === 'raise' || kind === 'allin') {
      width = info.facingBet ? rd.pfr * 0.4 : rd.pfr;
      floor = clamp01(rd.pfr - 0.15) * 0.5 + 0.01;
      if (kind === 'allin') {
        const push = info.stackBB < 15 ? Math.min(0.8, 0.08 + 1.7 / Math.max(1, info.stackBB)) : 0;
        width = Math.max(Math.min(width, 0.06), push, rd.shoveRate * 1.1);
        floor = Math.max(0.01, (rd.shoveRate - 0.05) * 0.9 + rd.bluffShown * 0.1);
      }
    } else if (kind === 'call') {
      width = rd.vpip; floor = 0.02;
      top = info.facingBet ? rd.pfr * 0.3 : rd.pfr * 0.6; topW = 0.35; // would usually have raised these
    } else if (kind === 'check') {
      width = 1; floor = 1; top = rd.pfr * 0.5; topW = 0.4;
    } else return;
    for (let id = 0; id < NCOMBO; id++) {
      const x = PF_PCT[id];
      R[id] *= x <= top ? topW : x <= width ? 1 : Math.max(floor, Math.exp(-(x - width) / 0.06));
    }
    return;
  }
  const { str, draw } = streetTable(table);
  const bluffW = Math.min(0.75, Math.max(0.04, 0.08 + (rd.aggr - 0.375) * 0.8 + rd.bluffShown * 0.4));
  const polar = (info.frac || 0) >= 0.9 || kind === 'allin';
  for (let id = 0; id < NCOMBO; id++) {
    const s = str[id], d = draw[id];
    let w;
    if (kind === 'raise' || kind === 'allin') {
      if (info.facingBet) w = s >= 0.56 ? 1 : d === 2 ? 0.45 : s >= 0.40 ? 0.2 : bluffW * 0.6;
      else w = s >= 0.56 ? 1 : s >= 0.40 ? (polar ? 0.3 : 0.7) : d === 2 ? 0.6 : d === 1 ? 0.35 : bluffW;
    } else if (kind === 'call') {
      w = s >= 0.8 ? 0.5 : s >= 0.34 ? 1 : d ? 0.85 : Math.max(0.06, (1 - rd.foldRate) * 0.35);
    } else if (kind === 'check') {
      w = s >= 0.8 ? 0.35 : s >= 0.56 ? 0.7 : 1;
    } else return;
    R[id] *= w;
  }
}

// Win probability for `hole` against the tracked ranges of `opps` (ties split).
function equityVsRanges(table, hole, opps) {
  const board = table.board;
  const rng = fastRng();
  const known = new Uint8Array(52);
  for (const c of hole) known[cardIdx(c)] = 1;
  for (const c of board) known[cardIdx(c)] = 1;
  const rest = [];
  for (let i = 0; i < 52; i++) if (!known[i]) rest.push(i);
  // cumulative weights per opponent, card-removal applied (our cards + board)
  const cums = opps.map(q => {
    const R = table.ranges.get(q.id);
    const cum = new Float64Array(NCOMBO);
    let tot = 0;
    for (let id = 0; id < NCOMBO; id++) {
      if (!known[COMBO_A[id]] && !known[COMBO_B[id]]) tot += R ? R[id] : 1;
      cum[id] = tot;
    }
    if (tot <= 1e-9) { tot = 0; for (let id = 0; id < NCOMBO; id++) { if (!known[COMBO_A[id]] && !known[COMBO_B[id]]) tot += 1; cum[id] = tot; } }
    return { cum, tot };
  });
  const stamp = new Uint32Array(52);
  const N = opps.length <= 1 ? 260 : opps.length === 2 ? 180 : 120;
  const need = 5 - board.length;
  let win = 0;
  for (let t = 1; t <= N; t++) {
    const hands = [];
    for (const { cum, tot } of cums) {
      let pick = -1;
      for (let tries = 0; tries < 30 && pick < 0; tries++) {
        const u = rng() * tot;
        let lo = 0, hi = NCOMBO - 1;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] > u) hi = mid; else lo = mid + 1; }
        if (stamp[COMBO_A[lo]] === t || stamp[COMBO_B[lo]] === t || known[COMBO_A[lo]] || known[COMBO_B[lo]]) continue;
        pick = lo;
      }
      if (pick < 0) continue;
      stamp[COMBO_A[pick]] = t; stamp[COMBO_B[pick]] = t;
      hands.push(COMBO_H[pick]);
    }
    const bd = board.slice();
    for (let k = 0; k < need;) {
      const i = rest[(rng() * rest.length) | 0];
      if (stamp[i] === t) continue;
      stamp[i] = t; bd.push(CARDS[i]); k++;
    }
    const mine = best7(hole.concat(bd));
    let ties = 1, lost = false;
    for (const h of hands) {
      const cmp = compareEval(best7(h.concat(bd)), mine);
      if (cmp > 0) { lost = true; break; }
      if (cmp === 0) ties++;
    }
    if (!lost) win += 1 / ties;
  }
  return win / N;
}

// Share of an opponent's tracked range that is weak (would struggle to
// continue against a bet): an estimate of fold equity from the range itself.
function weakShare(table, q) {
  const R = table.ranges.get(q.id);
  if (!R || table.board.length < 3) return 0.5;
  const { str, draw, live } = streetTable(table);
  let weak = 0, tot = 0;
  for (let id = 0; id < NCOMBO; id++) {
    if (!live[id]) continue;
    tot += R[id];
    if (str[id] < 0.40 && draw[id] < 2) weak += R[id];
  }
  return tot > 0 ? weak / tot : 0.5;
}

// ---------------------------------------------------------------- psyche
// Called when a hand is paid out. Tilt comes from losing big pots, bad beats
// (all in as the favourite and lost) and losing streaks; wins cool it and
// build a heater. A player who stacks a bot earns a grudge.
function settlePsyche(table) {
  const bb = table.bb;
  const winners = new Set();
  if (table.result) for (const pot of table.result.pots) for (const w of pot.winners) winners.add(w.seat);
  const bigWinner = table.result && table.result.pots[0] && table.result.pots[0].winners[0];
  for (const p of table.playersIn()) {
    if (!p.isBot || !p.inHand) continue;
    const st = p.customStyle || BOT_STYLES[p.style] || BOT_STYLES.GTO;
    const ps = p.psyche || (p.psyche = { tilt: 0, heat: 0, lossStreak: 0, foldStreak: 0, grudge: null });
    ps.tilt *= 0.86; ps.heat *= 0.88;
    if (ps.grudge && table.handNum - ps.grudge.hand > 25) ps.grudge = null;
    const start = p.handStartChips || 0;
    const delta = p.chips - start;
    const lostShare = start > 0 ? -delta / start : 0;
    const eqAtAllIn = table.allInEquity ? table.allInEquity[p.seat] : null;
    if (delta < 0 && !p.folded) {
      ps.lossStreak++;
      let hit = Math.min(0.5, lostShare * 0.9) + Math.min(0.2, -delta / bb / 150);
      if (eqAtAllIn != null && eqAtAllIn >= 0.65) { hit += 0.45; ps.lastBeat = table.handNum; } // bad beat
      if (ps.lossStreak >= 3) hit += 0.08;
      ps.tilt = clamp01(ps.tilt + hit * st.tiltProne);
      ps.heat = Math.max(0, ps.heat - 0.2);
      if (lostShare > 0.2 && bigWinner && bigWinner.seat !== p.seat) {
        const w = table.seats[bigWinner.seat];
        if (w) ps.grudge = { id: w.id, name: w.name, hand: table.handNum, k: clamp01(lostShare + (eqAtAllIn >= 0.65 ? 0.3 : 0)) };
      }
    } else if (winners.has(p.seat) && delta > 0) {
      ps.lossStreak = 0;
      ps.tilt = Math.max(0, ps.tilt - Math.min(0.35, delta / bb / 60));
      ps.heat = clamp01(ps.heat + Math.min(0.3, delta / bb / 80));
    }
  }
}

// The style actually played this decision: the archetype bent by the bot's
// current emotional state.
function effectiveStyle(st, ps) {
  const e = Object.assign({}, st);
  const t = ps.tilt;
  if (t > 0.05) {
    if (st.tiltKind === 'fear') { // scared money: tighter, passive, bluffs dry up
      e.openMult *= 1 - t * 0.35; e.callPad += t * 0.06; e.bluff *= 1 - t * 0.6; e.raisePref *= 1 - t * 0.3;
    } else { // steaming: looser, spewier, reads go out the window
      e.openMult *= 1 + t * 0.7; e.callPad -= t * 0.08; e.bluff = Math.min(0.7, e.bluff * (1 + t * 1.3));
      e.barrel = Math.min(0.95, e.barrel + t * 0.2); e.heroCall = Math.min(0.9, e.heroCall + t * 0.3);
      e.size = [e.size[0] * (1 + t * 0.3), e.size[1] * (1 + t * 0.45)]; e.pushMult *= 1 + t * 0.4;
    }
    e.reads *= 1 - t * 0.5; e.mistake = e.mistake * (1 + t * 3); e.variance += t * 0.08;
  }
  if (ps.heat > 0.05) { e.bluff *= 1 + ps.heat * 0.5; e.openMult *= 1 + ps.heat * 0.2; }
  if (ps.foldStreak > 6) e.openMult *= 1 + Math.min(0.6, (ps.foldStreak - 6) * 0.06) * st.impatience;
  return e;
}

// ---------------------------------------------------------------- bluffing
// A bluff only wins when they fold, so the frequency starts from fold equity
// (read from their fold rate AND how weak their tracked range is) relative to
// the break-even the bet size needs, then scales with story (initiative),
// position, scare cards, blockers, draws, opponent count and stack depth,
// and is rolled against the RNG so the same spot doesn't bluff every time.
// A bot that already bluffed this hand remembers and decides whether to barrel.
function bluffPlan(table, p, st, c, frac) {
  const { opps, hs, mood, behind, stackBB, M } = c;
  const board = table.board;
  if (!opps.length) return { go: false };
  const river = board.length === 5;
  const draw = drawInfo(p.hole, board);

  let foldEq = 1;
  for (const q of opps) {
    const rd = readOf(table, q, st.reads);
    const f = board.length >= 3 ? 0.5 * rd.foldRate + 0.5 * weakShare(table, q) : rd.foldRate;
    foldEq *= f;
  }
  const breakEven = frac / (1 + frac);

  let handK;
  if (draw.flush || draw.oesd) handK = 1.6;
  else if (draw.gut) handK = 1.2;
  else if (hs < 0.40) handK = 1;
  else if (hs < 0.60) handK = river ? 0.2 : 0.6; // showdown value: rather check
  else return { go: false };

  let boardK = 1;
  const notes = [];
  if (board.length) {
    const hi = Math.max(...board.map(x => x.r));
    const suitN = [0, 0, 0, 0];
    for (const x of board) suitN[x.s]++;
    const flushSuit = suitN.findIndex(n => n >= 3);
    if (hi >= 13) { boardK *= 1.2; notes.push('high-card board'); }
    if (new Set(board.map(x => x.r)).size < board.length) boardK *= 1.1;
    if (board.length >= 4) {
      const last = board[board.length - 1];
      if (last.r >= 13 || (flushSuit >= 0 && last.s === flushSuit && suitN[flushSuit] === 3)) { boardK *= 1.25; notes.push('scare card'); }
    }
    if (flushSuit >= 0 && p.hole.some(h => h.s === flushSuit && h.r >= 13)) { boardK *= 1.25; notes.push('holds the flush blocker'); }
    if (hi === 14 && p.hole.some(h => h.r === 14)) { boardK *= 1.15; notes.push('ace blocker'); }
  }
  const storyK = table.prevAggressorSeat === p.seat ? 1.6 : board.length ? 0.8 : 1;
  if (storyK > 1) notes.push('has the initiative');
  const posK = behind === 0 ? 1.35 : behind === 1 ? 1.1 : 0.85;
  if (behind === 0) notes.push('in position');
  const wayK = 1 / (1 + 0.7 * (opps.length - 1));
  const stackK = stackBB < 15 ? 0.6 : stackBB > 60 ? 1.1 : 1;
  const pressureK = table.tourney && M < 10 ? 1.15 : 1;
  const evK = Math.max(0.2, Math.min(2.2, foldEq / Math.max(0.1, breakEven)));

  if (p.bluffHand === table.handNum && p.bluffStreet !== table.phase) {
    const freq = Math.min(0.9, st.barrel * Math.sqrt(evK) * (handK >= 1.2 ? 1.15 : 1) * boardK / Math.sqrt(opps.length));
    const roll = rnd();
    return { go: roll < freq, barrel: true, freq, roll, foldEq, breakEven, notes };
  }
  const freq = Math.min(0.85, Math.max(0, st.bluff * 2 * evK * 0.5 * handK * boardK * storyK * posK * wayK * stackK * pressureK * (1 + mood * 2)));
  const roll = rnd();
  return { go: roll < freq, freq, roll, foldEq, breakEven, semi: handK > 1, notes };
}

// ---------------------------------------------------------------- decide
function botDecide(table, p) {
  const base = p.customStyle || BOT_STYLES[p.style] || BOT_STYLES.GTO;
  const ps = p.psyche || (p.psyche = { tilt: 0, heat: 0, lossStreak: 0, foldStreak: 0, grudge: null });
  const st = effectiveStyle(base, ps);
  const tag = base.label + (ps.tilt > 0.5 ? (base.tiltKind === 'fear' ? ', shaken' : ', on tilt') : ps.heat > 0.5 ? ', running hot' : '');
  const bb = table.bb;
  const board = table.board;
  const preflop = board.length === 0;
  const toCall = Math.max(0, table.currentBet - p.bet);
  const callAmt = Math.min(toCall, p.chips);
  const pot = table.potTotal();
  const opps = table.unfolded().filter(q => q !== p);
  const liveOpps = opps.filter(q => !q.allIn);
  // raising is pointless once everyone else is already all in
  const canRaise = !table.cantRaise.has(p.seat) && p.bet + p.chips > table.currentBet && liveOpps.length > 0;
  // effective stack: the most this hand can still cost us
  const maxOpp = Math.max(0, ...opps.map(q => q.chips + q.bet));
  const eff = Math.max(0, Math.min(p.chips, maxOpp - p.bet));
  const stackBB = p.chips / bb;
  const dealtN = table.playersIn().filter(q => q.inHand).length;
  const M = p.chips / Math.max(1, table.sb + bb + (table.ante || 0) * dealtN);
  const tourney = !!table.tourney;
  const committedShare = p.committed / Math.max(1, p.committed + p.chips);

  if (p.moodHand !== table.handNum) { p.moodHand = table.handNum; p.mood = noise(st.variance); }
  const mood = p.mood;

  // players still to act after us on this street
  const behind = preflop
    ? [...table.toAct].filter(s => s !== p.seat && table.seats[s] && !table.seats[s].allIn).length
    : liveOpps.filter(q => seatDist(table.button, q.seat) > seatDist(table.button, p.seat)).length;
  const aggressor = table.seats[table.aggressorSeat];
  const facingAgg = aggressor && aggressor !== p && !aggressor.folded && toCall > 0 ? aggressor : null;
  const grudge = ps.grudge && facingAgg && ps.grudge.id === facingAgg.id ? ps.grudge : null;

  // equity vs the tracked ranges of everyone who is really in the pot (lazy:
  // opens and pushes decide off preflop percentiles alone)
  let eqMemo = null;
  const simOpps = () => opps.filter(q => !preflop || q === facingAgg || /^(CALL|RAISE|BET|ALL-IN)/.test(q.lastAction || ''));
  const equity = () => {
    if (eqMemo) return eqMemo;
    let o = simOpps();
    if (!o.length) o = opps.slice(0, 1);
    eqMemo = { eq: equityVsRanges(table, p.hole, o), n: Math.max(1, o.length) };
    return eqMemo;
  };
  const pf = preflopStrength(p.hole);
  const pfPct = pfTopPct(pf);
  let hs = pf;
  const strengthOf = () => { const e = equity(); hs = e.n > 1 ? Math.pow(e.eq, 1 / e.n) : e.eq; return hs; };

  // ---- action builders (stack-aware)
  const step = bb < 10 ? 1 : bb < 100 ? 5 : bb < 1000 ? 10 : 50;
  const nice = x => Math.max(step, Math.round(x / step) * step);
  let difficulty = 0.3;
  const out = (action, why, amount) => ({ action, amount, strength: hs, why, difficulty });
  const shove = why => {
    // covering everyone: raise exactly to the biggest stack instead of splashing extra
    if (p.bet + p.chips > maxOpp && maxOpp > table.currentBet) return out('raise', why, maxOpp);
    return out('allin', why);
  };
  const raiseTo = (to, why) => {
    to = Math.max(table.currentBet + table.minRaise, nice(to));
    const put = to - p.bet;
    const left = p.chips - put;
    // a raise that commits most of what's left (or leaves crumbs behind the
    // pot) just goes all in: short stacks don't raise-fold
    if (put >= eff * 0.45 || left < (pot + put * 2) * 0.35 || to >= maxOpp)
      return shove(why + '; that commits the stack, so all in');
    return out('raise', why, to);
  };
  const sizeFrac = () => st.size[0] + rnd() * (st.size[1] - st.size[0]);
  // bigger on wet boards (charge the draws), smaller on dry ones
  const wetK = () => {
    if (board.length < 3 || board.length === 5) return 1;
    const suitN = [0, 0, 0, 0]; for (const x of board) suitN[x.s]++;
    const rs = [...new Set(board.map(x => x.r))].sort((a, b) => a - b);
    let conn = 0; for (let i = 1; i < rs.length; i++) if (rs[i] - rs[i - 1] <= 2) conn++;
    return Math.max(...suitN) >= 2 || conn >= 2 ? 1.15 : 0.85;
  };

  // ================= 1. short stack preflop: push or fold, no bleeding
  const pushZone = preflop && (stackBB <= (tourney ? 13 : 10) || (tourney && M <= 6));
  if (pushZone) {
    const desperate = stackBB < 4 || M <= 3 ? 0.08 : 0;
    if (table.currentBet <= bb) {
      let width = Math.min(1, (0.08 + 1.7 / Math.max(1, stackBB)) * st.pushMult * (behind <= 2 ? 1.25 : 1) * (1 + mood));
      if (desperate) width = Math.min(1, width + 0.2);
      difficulty = 1 - Math.min(1, Math.abs(pfPct - width) / 0.15);
      if (pfPct <= width && canRaise)
        return shove(`push: ${stackBB.toFixed(1)}bb left, a top-${pct(pfPct)} hand sits inside the ${pct(width)} shove range (${tag})`);
      if (toCall === 0) return out('check', `check: short stack, free look with a top-${pct(pfPct)} hand`);
      return out('fold', `fold: ${stackBB.toFixed(1)}bb left, won't bleed chips limping a top-${pct(pfPct)} hand`);
    }
    const { eq } = equity(); strengthOf();
    const risk = Math.min(p.chips, maxOpp - p.bet);
    const need = risk / (pot + risk + Math.max(0, risk - toCall));
    const margin = st.callPad * 0.5 - desperate + noise(0.03);
    difficulty = 1 - Math.min(1, Math.abs(eq - need - margin) / 0.12);
    if (eq >= need + margin) {
      const w = `short-stack stand: ${pct(eq)} equity vs their range beats the ${pct(need)} needed`;
      return canRaise ? shove(w + ', re-shove') : out('call', w);
    }
    return out('fold', `fold: short stack, ${pct(eq)} equity can't take on a ${pct(need)} price`);
  }

  // ================= 2. unopened preflop: open, limp, steal or fold
  if (preflop && table.currentBet <= bb) {
    const limpers = opps.filter(q => /^CALL/.test(q.lastAction || '')).length;
    let width = (behind >= 6 ? 0.12 : behind >= 4 ? 0.16 : behind >= 2 ? 0.24 : 0.40) * st.openMult * (1 + mood);
    if (limpers) width *= 0.85;
    if (tourney && M < 15) width *= 1.15;
    width = Math.min(0.9, Math.max(0.03, width));
    difficulty = 1 - Math.min(1, Math.abs(pfPct - width) / 0.1);
    const openTo = () => bb * (stackBB > 40 ? 2.5 : stackBB > 20 ? 2.25 : 2) * (st.size[1] > 1.2 && rnd() < 0.4 ? 1.3 : 1) + limpers * bb;
    if (toCall === 0) { // big blind with the option
      if (canRaise && pfPct <= width * 0.45 && rnd() < 0.45 + st.raisePref * 0.5)
        return raiseTo(bb * 3.5 + limpers * bb, `raise the option: top-${pct(pfPct)} hand, punishing ${limpers} limper${limpers === 1 ? '' : 's'}`);
      return out('check', `check the option: top-${pct(pfPct)} hand, free flop`);
    }
    if (pfPct <= width) {
      if (canRaise && (pfPct <= 0.08 || rnd() < 0.35 + st.raisePref * 0.9))
        return raiseTo(openTo(), `open: top-${pct(pfPct)} hand is inside the ${pct(width)} range for ${behind} left to act (${tag})`);
      return out('call', `limp: top-${pct(pfPct)} hand, ${tag} likes cheap flops`);
    }
    if (canRaise && behind <= 2 && rnd() < st.bluff * 0.7 * (1 + mood * 2) * (tourney && M < 12 ? 1.4 : 1))
      return raiseTo(openTo(), `steal: only ${behind} left to act, a top-${pct(pfPct)} hand raised as a bluff (${tag})`);
    if (toCall <= bb / 2 && pfPct <= width * 1.8 && rnd() < 0.5)
      return out('call', `complete: half a blind to see a flop with a top-${pct(pfPct)} hand`);
    return out('fold', `fold: top-${pct(pfPct)} hand is outside the ${pct(width)} opening range${ps.foldStreak > 6 ? `, card dead ${ps.foldStreak} hands` : ''}`);
  }

  strengthOf();
  const { eq } = equity();

  // ================= 3. facing a bet
  if (toCall > 0) {
    const need = callAmt / (pot + callAmt);
    const allInCall = callAmt >= p.chips;
    const bigSpot = callAmt >= p.chips * 0.3 || (facingAgg && facingAgg.allIn);
    const notes = [];
    let margin = st.callPad + noise(0.035) - mood * 0.4;
    if (bigSpot) {
      // stacking off risks the whole stack; in a tournament that's your life,
      // worse still when someone shorter could bust first
      let premium = tourney ? 0.04 : 0.02;
      if (tourney) {
        const left = table.playersIn().filter(q => q.chips + q.committed > 0 && !q.eliminated).length;
        const shorter = table.playersIn().some(q => q !== p && !q.eliminated && q.chips + q.committed > 0 && q.chips + q.committed < p.chips + p.committed);
        if (left <= 4 && shorter) premium += 0.03;
      }
      margin += premium * Math.min(1, callAmt / Math.max(1, p.chips) * 1.5);
    }
    // sunk cost: humans hate folding once they've put chips in; the rational
    // part is already in the pot odds, this is the stubborn extra
    if (committedShare > 0.15) { margin -= committedShare * st.sunk * 2; if (committedShare * st.sunk > 0.02) notes.push('already invested'); }
    if (stackBB < 15) margin -= 0.03;
    if (grudge) { margin -= 0.05 * grudge.k; notes.push(`grudge vs ${grudge.name}`); }
    const rd = facingAgg ? readOf(table, facingAgg, st.reads) : null;
    const spam = rd ? (facingAgg.allIn ? rd.shoveRate : rd.bigRate) : 0;
    if (rd && spam > (facingAgg.allIn ? 0.12 : 0.2)) notes.push(`${facingAgg.name} over-bets ${pct(spam)} of hands`);
    const noteStr = notes.length ? '; ' + notes.join(', ') : '';
    difficulty = 1 - Math.min(1, Math.abs(eq - need - margin) / 0.12);

    // value raise / re-shove (check-raise when out of position)
    if (canRaise && hs >= Math.max(st.valThresh + 0.08, 0.66) && eq > need + 0.12 && rnd() < st.raisePref * (1 - st.trap * 0.5)) {
      const to = table.currentBet + (pot + toCall) * (0.65 + rnd() * 0.35) * (st.size[1] > 1.2 ? 1.2 : 1) * wetK();
      const kind = !preflop && behind > 0 && table.aggressorSeat !== p.seat && p.lastAction === 'CHECK' ? 'check-raise' : 'raise';
      return raiseTo(to, `${kind} for value: ${pct(eq)} equity vs their range, far ahead of the ${pct(need)} price${noteStr}`);
    }
    // short-ish preflop stacks don't flat raises: 3-bet shove or fold
    if (preflop && stackBB <= 25 && !allInCall && callAmt >= bb * 2) {
      if (eq >= need + margin + 0.03 && canRaise)
        return shove(`re-shove: ${stackBB.toFixed(0)}bb is too short to flat, ${pct(eq)} equity vs their range${noteStr}`);
      if (eq < need + margin)
        return out('fold', `fold: ${stackBB.toFixed(0)}bb stack won't flat and bleed, ${pct(eq)} equity vs ${pct(need)} needed`);
    }
    if (eq >= need + margin) {
      if (canRaise && !allInCall && p.chips - callAmt < (pot + callAmt) * 0.25 && eq > need + 0.05)
        return shove(`shove: calling leaves only ${p.chips - callAmt} behind, ${pct(eq)} equity is good enough to get it in`);
      return out('call', `${allInCall ? 'call the all in' : 'call'}: ${pct(eq)} equity vs their range beats the ${pct(need)} price (margin ${pct(margin)}, ${tag})${noteStr}`);
    }
    if (facingAgg && (spam > 0.22 || grudge) && eq >= need - 0.07 && rnd() < Math.min(0.9, st.heroCall + (grudge ? 0.25 * grudge.k : 0)))
      return out('call', `hero call: ${pct(eq)} equity is close enough to ${pct(need)} to look ${facingAgg.name} up${noteStr}`);
    const draw = drawInfo(p.hole, board);
    if ((draw.flush || draw.oesd) && !allInCall && callAmt <= eff * 0.12 && eq >= need - 0.07)
      return out('call', `call the draw: ${draw.flush ? 'flush' : 'straight'} draw, implied odds with ${Math.round(eff / bb)}bb still behind`);
    if (canRaise && !allInCall && callAmt <= pot * 0.6 && eff > bb * 20) {
      const plan = bluffPlan(table, p, st, { opps, hs, mood, behind, stackBB, M }, 1);
      if (plan.go && rnd() < 0.45) {
        p.bluffHand = table.handNum; p.bluffStreet = table.phase;
        const to = table.currentBet * 2.6 + pot * 0.25;
        return raiseTo(to, `${plan.semi ? 'semi-bluff' : 'bluff'}-raise: fold equity ${pct(plan.foldEq)} vs ${pct(plan.breakEven)} break-even, rolled under a ${pct(plan.freq * 0.45)} chance${plan.notes.length ? ', ' + plan.notes.join(', ') : ''}`);
      }
    }
    return out('fold', `fold: ${pct(eq)} equity vs their range can't pay the ${pct(need)} price (margin ${pct(margin)}, ${tag})${noteStr}`);
  }

  // ================= 4. no bet to face: value bet, trap, bluff or check
  const spr = eff / Math.max(1, pot);
  if (canRaise && hs >= st.valThresh + noise(0.04)) {
    difficulty = 0.4;
    if (board.length < 5 && hs < 0.95 && rnd() < st.trap)
      return out('check', `slow-play: ${pct(eq)} equity, trapping (${tag} traps ${pct(st.trap)})`);
    if (rnd() < 0.45 + st.raisePref * 0.5) {
      if (spr < 1.3 && hs >= 0.6) return shove(`shove for value: only ${spr.toFixed(1)}x the pot behind, ${pct(eq)} equity`);
      // polarize: the nuts sometimes overbets, thin value bets small
      const frac = sizeFrac() * wetK() * (hs > 0.9 && rnd() < 0.3 ? 1.5 : hs < st.valThresh + 0.08 ? 0.75 : 1);
      return raiseTo(table.currentBet + Math.max(bb, pot * frac), `value bet ${pct(frac)} pot: ${pct(eq)} equity clears the ${tag} betting threshold`);
    }
  }
  if (canRaise) {
    // bluffs use the same size distribution as value bets so they can't be told apart
    const frac = sizeFrac() * wetK() * (board.length === 5 && st.size[1] > 1.2 && rnd() < 0.35 ? 1.4 : 1);
    const plan = bluffPlan(table, p, st, { opps, hs, mood, behind, stackBB, M }, frac);
    difficulty = plan.freq ? 0.5 : 0.2;
    if (plan.go) {
      p.bluffHand = table.handNum; p.bluffStreet = table.phase;
      const kind = plan.barrel ? 'barrel' : plan.semi ? 'semi-bluff' : 'bluff';
      return raiseTo(table.currentBet + Math.max(bb, pot * frac),
        `${kind} ${pct(frac)} pot: ${pct(eq)} equity, fold equity ${pct(plan.foldEq)} vs ${pct(plan.breakEven)} break-even, rolled under a ${pct(plan.freq)} chance${plan.notes.length ? ' (' + plan.notes.join(', ') + ')' : ''}`);
    }
    if (p.bluffHand === table.handNum && plan.barrel) p.bluffHand = -1; // gave up the bluff
  }
  return out('check', `check: ${pct(eq)} equity, ${hs < 0.6 ? 'nothing worth betting' : 'pot control'}`);
}

// The human layer on the final decision: occasional misplays (more when
// tilted) and think time that tracks how hard the decision was.
function botThink(table, p) {
  let d = botDecide(table, p);
  const base = p.customStyle || BOT_STYLES[p.style] || BOT_STYLES.GTO;
  const ps = p.psyche;
  const toCall = table.currentBet - p.bet;
  const pot = table.potTotal();
  const slip = base.mistake * (1 + (ps ? ps.tilt * 3 : 0));
  if (rnd() < slip) {
    if (d.action === 'fold' && toCall > 0 && toCall <= pot * 0.35 && toCall < p.chips * 0.2)
      d = { ...d, action: 'call', why: d.why + ' ... then talks itself into a loose call anyway' };
    else if (d.action === 'check' && table.board.length >= 3 && !table.cantRaise.has(p.seat) && p.chips > table.bb * 10)
      d = { ...d, action: 'raise', amount: table.currentBet + Math.max(table.bb, Math.round(pot * 0.5)), why: d.why + ' ... then fires a random stab anyway' };
    else if (d.action === 'call' && toCall < p.chips * 0.25 && rnd() < 0.5)
      d = { ...d, action: 'fold', why: d.why + ' ... but loses its nerve and folds' };
  }
  if (ps) ps.foldStreak = d.action === 'fold' && table.board.length === 0 ? ps.foldStreak + 1
    : table.board.length === 0 && d.action !== 'check' ? 0 : ps.foldStreak;
  const big = Math.min(1, pot / Math.max(1, p.chips + p.committed));
  const snap = d.difficulty < 0.15 && rnd() < 0.6;
  d.thinkMs = snap ? 350 + rnd() * 400
    : (600 + d.difficulty * 2600 + big * 1500 + noise(400)) * base.think * (ps && ps.tilt > 0.5 ? 0.7 : 1);
  return d;
}

function postflopStrengthSafe(hole, board) {
  const cards = hole.concat(board);
  const ev = bestOfAvailable(cards);
  const cat = ev[0];
  let s = [0.12, 0.34, 0.56, 0.68, 0.8, 0.85, 0.93, 0.97, 1][cat];
  const holeRanks = new Set(hole.map(c => c.r));
  if (cat >= 1 && cat <= 3 && !holeRanks.has(ev[1])) s -= 0.18;
  if (cat === 1 && holeRanks.has(ev[1])) {
    const boardHigh = Math.max(...board.map(c => c.r));
    s += ev[1] >= boardHigh ? 0.06 : -0.06;
  }
  if (board.length < 5) {
    const suitCount = new Map();
    for (const c of cards) suitCount.set(c.s, (suitCount.get(c.s) || 0) + 1);
    if ([...suitCount.values()].some(n => n === 4)) s = Math.max(s, 0.5);
  }
  return Math.min(1, Math.max(0.05, s));
}

// ---------------------------------------------------------------- table

const tables = new Map();
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function makeCode() {
  let code;
  do {
    code = '';
    for (let i = 0; i < 5; i++) code += CODE_ALPHABET[rand.int(CODE_ALPHABET.length)];
  } while (tables.has(code));
  return code;
}

class Table {
  constructor(opts = {}) {
    this.code = makeCode();
    this.sb = clampInt(opts.sb, 1, 100000, 5);
    this.bb = clampInt(opts.bb, this.sb, 200000, Math.max(10, this.sb * 2));
    this.defaultStack = clampInt(opts.stack, this.bb * 10, 10000000, 1000);
    this.seats = Array(10).fill(null);
    this.hostId = null;
    this.phase = 'idle'; // idle | preflop | flop | turn | river | showdown | payout
    this.running = false;
    this.button = -1;
    this.deck = [];
    this.board = [];
    this.burned = 0;          // cards burned this hand (before flop/turn/river)
    this.currentBet = 0;
    this.minRaise = this.bb;
    this.actorSeat = -1;
    this.toAct = new Set();
    this.cantRaise = new Set();
    this.deadline = 0;
    this.handNum = 0;
    this.log = [];
    this.result = null;
    this.timer = null;
    this.destroyTimer = null;
    this.history = [];        // action-by-action record of the current hand
    this.lastBreakdown = null; // host-facing analysis of the last finished hand
    this.archive = [];         // finished hands (holes + reasoning) for time travel
    this.botStyleIdx = 0;
    this.learning = false;     // host-toggled: players see pot odds / equity / advice
    this.runoutLive = false;   // all-in runout in progress (hands face-up)
    this.runoutEquity = null;  // { seat: winProb } during a runout
    this.board2 = null;        // second board when running it twice
    this.runTwice = false;     // this hand is being run twice
    this.rit = null;           // { votes, deadline } during a run-it-twice vote
    this.frozen = false;       // host paused: the hand is suspended mid-action
    this.pendingTimer = null;  // suspended timer { cb, ms } to re-arm on resume
    this.eqCache = new Map();  // per-street hero equity cache (learning mode)
    this.stats = new Map();    // player id -> tendencies the bots read (VPIP, PFR, ...)
    this.ranges = new Map();   // player id -> Float32Array range weights, this hand
    this.aggressorSeat = -1;   // last bettor/raiser this street
    this.prevAggressorSeat = -1; // ... and on the previous street (initiative)
    this.allInEquity = null;   // win chances when the money went in (bad-beat tilt)
    this.ante = 0;
    // tournament: blinds climb every `every` hands, no rebuys, last one standing wins
    this.tourney = opts.tourney ? {
      every: clampInt(opts.tourney.every, 2, 50, 8),
      baseSb: this.sb, baseBb: this.bb,
      level: 0, started: false, firstHand: 0, entrants: 0,
      results: [], winner: null, levelUpHand: 0,
    } : null;
  }

  statOf(p) {
    let s = this.stats.get(p.id);
    if (!s) this.stats.set(p.id, s = {
      dealt: 0, vpip: 0, pfr: 0, shoves: 0, big: 0, aggr: 0, calls: 0,
      faced: 0, folds: 0, showdowns: 0, bluffsShown: 0, hand: -1, vpipHand: -1, pfrHand: -1, shoveHand: -1, bigHand: -1,
    });
    return s;
  }

  // record an action into the actor's tendencies and narrow their range.
  // Called before the action mutates the table.
  noteAction(p, action, amount, toCall, potBefore) {
    const s = this.statOf(p);
    const preflop = this.board.length === 0;
    let to = 0, shove = false;
    if (action === 'raise') {
      const maxTo = p.bet + p.chips;
      to = clampInt(amount, Math.min(this.currentBet + this.minRaise, maxTo), maxTo, maxTo);
      shove = to >= maxTo;
      if (to <= this.currentBet) return; // applyAction re-enters as a call and records that
    }
    if (toCall > 0) { s.faced++; if (action === 'fold') s.folds++; }
    const hand = this.handNum;
    if (preflop && (action === 'call' || action === 'raise') && s.vpipHand !== hand) { s.vpipHand = hand; s.vpip++; }
    if (preflop && action === 'raise' && s.pfrHand !== hand) { s.pfrHand = hand; s.pfr++; }
    if (!preflop && action === 'raise') s.aggr++;
    if (!preflop && action === 'call') s.calls++;
    if (action === 'raise') {
      const big = shove || (preflop ? to >= Math.max(this.bb * 6, this.currentBet * 3) : (to - this.currentBet) >= potBefore * 0.75);
      if (shove && s.shoveHand !== hand) { s.shoveHand = hand; s.shoves++; }
      if (big && s.bigHand !== hand) { s.bigHand = hand; s.big++; }
    }
    if (action === 'fold') { this.ranges.delete(p.id); return; }
    try {
      updateRange(this, p, action === 'raise' ? (shove ? 'allin' : 'raise') : action, {
        facingBet: toCall > 0,
        frac: action === 'raise' ? (to - this.currentBet) / Math.max(1, potBefore) : 0,
        stackBB: (p.chips + p.bet) / this.bb,
      });
    } catch (e) { console.error('range update error', e); }
  }

  // blind level for tournament level index i (0-based)
  tourneyLevel(i) {
    const T = this.tourney;
    const MULT = [1, 1.5, 2, 3, 4, 6, 8, 10, 15, 20, 30, 40, 50, 60, 80, 100, 150, 200, 300, 400, 500, 600, 800, 1000];
    const m = i < MULT.length ? MULT[i] : MULT[MULT.length - 1] * Math.pow(1.3, i - MULT.length + 1);
    const nice = x => { const step = x < 20 ? 1 : x < 100 ? 5 : x < 1000 ? 25 : x < 10000 ? 100 : 500; return Math.max(1, Math.round(x / step) * step); };
    const bb = nice(T.baseBb * m);
    let sb = nice(T.baseSb * m);
    if (sb >= bb) sb = Math.max(1, Math.floor(bb / 2));
    const ante = i >= 3 ? Math.max(1, nice(bb / 10)) : 0;
    return { sb, bb, ante };
  }

  // players still alive in the tournament (chips behind or in the pot)
  tourneyAlive() {
    return this.playersIn().filter(p => !p.eliminated && (p.chips > 0 || (p.inHand && p.committed > 0 && this.phase !== 'idle')));
  }

  // ---- helpers

  playersIn() { return this.seats.filter(Boolean); }
  potTotal() { return this.playersIn().reduce((s, p) => s + p.committed, 0); }
  unfolded() { return this.playersIn().filter(p => p.inHand && !p.folded); }
  addLog(msg) {
    this.log.push(msg);
    if (this.log.length > 60) this.log.shift();
  }
  clearTimer() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    this.timerCb = null; this.timerAt = 0;
    this.pendingTimer = null;
  }

  // every game timer goes through here so a freeze can suspend it with its
  // remaining time and a resume can re-arm it exactly where it left off
  armTimer(cb, ms) {
    this.clearTimer();
    if (this.frozen) { this.pendingTimer = { cb, ms }; return; }
    this.timerCb = cb; this.timerAt = Date.now() + ms;
    this.timer = setTimeout(() => { this.timer = null; this.timerCb = null; cb(); }, ms);
  }

  freeze() {
    if (this.frozen) return;
    this.frozen = true;
    if (this.timer) {
      this.pendingTimer = { cb: this.timerCb, ms: Math.max(0, this.timerAt - Date.now()) };
      clearTimeout(this.timer); this.timer = null; this.timerCb = null;
    }
    this.frozenDeadlineLeft = this.deadline ? Math.max(0, this.deadline - Date.now()) : 0;
    this.deadline = 0;
    if (this.rit) { this.ritLeft = Math.max(0, this.rit.deadline - Date.now()); }
  }

  resume() {
    if (!this.frozen) return;
    this.frozen = false;
    if (this.frozenDeadlineLeft) { this.deadline = Date.now() + this.frozenDeadlineLeft; this.frozenDeadlineLeft = 0; }
    if (this.rit && this.ritLeft != null) { this.rit.deadline = Date.now() + this.ritLeft; this.ritLeft = null; }
    const t = this.pendingTimer;
    this.pendingTimer = null;
    if (t) this.armTimer(t.cb, t.ms);
  }

  // per-action table snapshot recorded into the hand history so time travel
  // can replay the hand state-by-state on the real table UI
  snapshot() {
    return {
      pot: this.potTotal(),
      boardLen: this.board.length,
      seats: this.playersIn().filter(p => p.inHand).map(p => ({
        seat: p.seat, chips: p.chips, bet: p.bet,
        folded: !!p.folded, allIn: !!p.allIn, last: p.lastAction || '',
      })),
    };
  }

  // no live human left contesting the hand → bots play the round out quickly
  botsOnly() {
    return !this.unfolded().some(p => !p.isBot);
  }
  speed(ms, factor = 0.22) {
    if (FAST || !this.botsOnly()) return ms;
    return Math.round(ms * factor);
  }

  nextSeat(from, pred) {
    for (let i = 1; i <= 10; i++) {
      const s = (from + i) % 10;
      const p = this.seats[s];
      if (p && pred(p)) return s;
    }
    return -1;
  }

  seatPlayer(player) {
    const s = this.seats.findIndex(x => x === null);
    if (s === -1) return -1;
    player.seat = s;
    this.seats[s] = player;
    return s;
  }

  // ---- lifecycle

  maybeStart() {
    if (!this.running || this.phase !== 'idle') return;
    // remove players who have sat out (away) longer than the orbit limit,
    // telling them why before their seat (and their broadcasts) disappear
    for (const p of this.playersIn().slice()) {
      if (p.away && (p.awayOrbits || 0) >= AWAY_KICK_ORBITS) {
        if (!p.isBot && p.ws && p.ws.readyState === 1) {
          try { p.ws.send(JSON.stringify({ t: 'kicked', reason: `Removed after sitting out ${AWAY_KICK_ORBITS} orbits.` })); } catch {}
        }
        this.removePlayer(p, `sat out ${AWAY_KICK_ORBITS} orbits — removed`);
      }
    }
    const humansOnline = this.playersIn().some(p => !p.isBot && !p.disconnected);
    if (!humansOnline) { this.addLog('Paused. No players connected.'); this.broadcast(); return; }
    // apply pending chip adds between hands; anyone (bot or human) who busted
    // leaves the table automatically (in a tournament: eliminated with a place)
    const T = this.tourney && this.tourney.started ? this.tourney : null;
    const busted = [];
    for (const p of this.playersIn()) {
      if (p.pendingAdd) {
        p.chips += p.pendingAdd;
        this.addLog(`${p.name} added ${p.pendingAdd} chips.`);
        p.pendingAdd = 0;
      }
      if (p.removeAfterHand) { this.seats[p.seat] = null; continue; }
      if (T && p.chips <= 0) { if (!p.eliminated) busted.push(p); continue; }
      if (p.chips <= 0) {
        this.addLog(`${p.name} busts and leaves the table.`);
        if (!p.isBot && p.ws && p.ws.readyState === 1) {
          try { p.ws.send(JSON.stringify({ t: 'kicked', reason: 'You’re out of chips.' })); } catch {}
        }
        this.seats[p.seat] = null;
      }
    }
    if (T) {
      if (busted.length) this.eliminate(busted);
      if (T.winner) return;
    }
    const eligible = this.playersIn().filter(p => p.chips > 0 && (p.isBot || !p.disconnected));
    // away players hold their seat and post blinds, but need two players
    // actually willing to play a hand before one is dealt
    const active = eligible.filter(p => !p.away);
    if (active.length < 2) { this.broadcast(); return; }
    this.startHand(eligible);
  }

  // tournament bust-outs: players who bust on the same hand are placed by the
  // stack they started it with. Bots leave; humans stay seated to rail.
  eliminate(busted) {
    const T = this.tourney;
    busted.sort((a, b) => (a.handStartChips || 0) - (b.handStartChips || 0));
    const alive = this.playersIn().filter(p => p.chips > 0 && !p.eliminated);
    busted.forEach((p, i) => {
      const place = alive.length + busted.length - i;
      p.eliminated = place;
      p.inHand = false; p.away = false;
      T.results.push({ name: p.name, place, isBot: p.isBot });
      this.addLog(`${p.name} is out in ${ordinal(place)} place.`);
      if (p.isBot) this.seats[p.seat] = null;
    });
    if (alive.length === 1) {
      const w = alive[0];
      T.winner = { name: w.name, seat: w.seat, chips: w.chips };
      T.results.push({ name: w.name, place: 1, isBot: w.isBot });
      this.running = false;
      this.addLog(`${w.name} wins the tournament!`);
      this.broadcast();
    }
  }

  // advance the blind level when the hand count says so
  tourneyTick(eligible) {
    const T = this.tourney;
    if (!T.started) {
      T.started = true; T.entrants = eligible.length; T.firstHand = this.handNum;
      const L = this.tourneyLevel(0);
      this.sb = L.sb; this.bb = L.bb; this.ante = L.ante;
      this.addLog(`Tournament begins: ${T.entrants} players, blinds up every ${T.every} hands.`);
      return;
    }
    const lvl = Math.floor((this.handNum - T.firstHand) / T.every);
    if (lvl > T.level) {
      T.level = lvl;
      const L = this.tourneyLevel(lvl);
      this.sb = L.sb; this.bb = L.bb; this.ante = L.ante;
      T.levelUpHand = this.handNum;
      this.addLog(`Blinds up. Level ${lvl + 1}: ${L.sb}/${L.bb}${L.ante ? ' ante ' + L.ante : ''}.`);
    }
  }

  startHand(eligible) {
    this.handNum++;
    if (this.tourney) this.tourneyTick(eligible);
    this.aggressorSeat = -1; this.prevAggressorSeat = -1;
    this.allInEquity = null;
    this.ranges.clear();
    this.deck = shuffledDeck();
    this.board = [];
    this.burned = 0;
    this.result = null;
    this.wouldBoard = null;
    this.cantRaise.clear();
    this.runoutLive = false;
    this.runoutEquity = null;
    this.board2 = null;
    this.runTwice = false;
    this.rit = null;
    this.eqCache.clear();
    for (const p of this.playersIn()) {
      p.bet = 0; p.committed = 0; p.folded = false; p.allIn = false;
      p.hole = []; p.lastAction = ''; p.showCards = false;
      p.inHand = eligible.includes(p);
      p.usedExtraTime = false;
      p.premove = null;
      p.handStartChips = p.chips;
      if (p.inHand && !p.away) {
        this.statOf(p).dealt++;
        this.ranges.set(p.id, new Float32Array(NCOMBO).fill(1));
      }
    }
    this.button = this.nextSeat(this.button, p => p.inHand);
    // count an orbit each time the button laps back onto an away player's seat
    for (const p of this.playersIn())
      if (p.away && p.inHand && this.button === p.seat) p.awayOrbits = (p.awayOrbits || 0) + 1;
    let sbSeat, bbSeat;
    if (eligible.length === 2) {
      sbSeat = this.button;
      bbSeat = this.nextSeat(this.button, p => p.inHand);
    } else {
      sbSeat = this.nextSeat(this.button, p => p.inHand);
      bbSeat = this.nextSeat(sbSeat, p => p.inHand);
    }
    // antes go straight into the pot (committed, not part of the street bet)
    let anteNote = '';
    if (this.ante > 0) {
      for (const p of this.playersIn()) {
        if (!p.inHand) continue;
        const pay = Math.min(this.ante, p.chips);
        p.chips -= pay; p.committed += pay;
        if (p.chips === 0) p.allIn = true;
      }
      anteNote = `antes ${this.ante}, `;
    }
    const sbPaid = Math.min(this.sb, this.seats[sbSeat].chips);
    const bbPaid = Math.min(this.bb, this.seats[bbSeat].chips);
    this.postBlind(this.seats[sbSeat], this.sb, 'small blind');
    this.postBlind(this.seats[bbSeat], this.bb, 'big blind');
    this.history = [{ note: `${anteNote}${this.seats[sbSeat].name} posts SB ${sbPaid}, ${this.seats[bbSeat].name} posts BB ${bbPaid}` }];
    // deal to players actually in the hand; away players post their blind then
    // fold immediately (they keep the seat but sit the hand out)
    for (const p of this.playersIn()) {
      if (!p.inHand) continue;
      if (p.away) { p.folded = true; if (!p.lastAction) p.lastAction = 'AWAY'; }
      else p.hole = [this.deck.pop(), this.deck.pop()];
    }
    this.phase = 'preflop';
    this.currentBet = this.bb;
    this.minRaise = this.bb;
    this.toAct = new Set(this.playersIn().filter(p => p.inHand && !p.allIn && !p.folded).map(p => p.seat));
    this.history[0].snap = this.snapshot(); // replay step 0: blinds posted, cards dealt
    this.addLog(`— Hand #${this.handNum} · blinds ${this.sb}/${this.bb}${this.ante ? ' ante ' + this.ante : ''} —`);
    this.setActor(this.nextToAct(bbSeat));
  }

  postBlind(p, amt, label) {
    const pay = Math.min(amt, p.chips);
    p.chips -= pay; p.bet += pay; p.committed += pay;
    if (p.chips === 0) p.allIn = true;
    p.lastAction = label === 'small blind' ? `SB ${pay}` : `BB ${pay}`;
  }

  nextToAct(fromSeat) {
    for (let i = 1; i <= 10; i++) {
      const s = (fromSeat + i) % 10;
      if (this.toAct.has(s)) return s;
    }
    return -1;
  }

  setActor(seat) {
    this.clearTimer();
    if (seat === -1) return this.endStreet();
    this.actorSeat = seat;
    const p = this.seats[seat];
    if (!p) return this.endStreet();
    if (p.isBot) {
      this.deadline = 0;
      let d;
      try { d = botThink(this, p); } catch (e) { console.error('bot error', e); d = null; }
      const ms = FAST ? BOT_MS() : Math.max(300, Math.min(5200, d && d.thinkMs ? d.thinkMs : BOT_MS()));
      this.armTimer(() => this.botAct(p, d), this.speed(ms));
    } else if (p.premove === 'checkfold') {
      // armed check/fold fires like a quick player: check when free, fold to a bet
      this.deadline = 0;
      this.armTimer(() => {
        if (this.seats[this.actorSeat] !== p || p.premove !== 'checkfold') return;
        p.premove = null;
        const act = this.currentBet - p.bet <= 0 ? 'check' : 'fold';
        this.applyAction(p, act, undefined, { why: 'pre-set check/fold' });
      }, FAST ? 20 : 600);
    } else if (p.disconnected) {
      this.deadline = Date.now() + 2500;
      this.armTimer(() => this.autoAct(p), 2500);
    } else {
      this.deadline = Date.now() + TURN_MS;
      this.armTimer(() => this.autoAct(p), TURN_MS);
    }
    this.broadcast();
  }

  botAct(p, decided) {
    if (this.seats[this.actorSeat] !== p) return;
    try {
      const d = decided || botThink(this, p);
      this.applyAction(p, d.action, d.amount, { strength: d.strength, why: d.why });
    } catch (e) {
      console.error('bot error', e);
      this.applyAction(p, this.currentBet - p.bet <= 0 ? 'check' : 'fold');
    }
  }

  autoAct(p) {
    if (this.seats[this.actorSeat] !== p) return;
    const action = this.currentBet - p.bet <= 0 ? 'check' : 'fold';
    this.addLog(`${p.name} timed out.`);
    // two hands running without acting defaults a live player to away
    if (!p.isBot && !p.disconnected && !p.away && p.lastTimeoutHand !== this.handNum) {
      p.lastTimeoutHand = this.handNum;
      p.inactiveHands = (p.inactiveHands || 0) + 1;
      if (p.inactiveHands >= INACTIVE_LIMIT) {
        p.away = true; p.awayOrbits = 0;
        this.addLog(`${p.name} is away — inactive ${INACTIVE_LIMIT} hands.`);
      }
    }
    this.applyAction(p, action, undefined, { why: 'timed out, action taken automatically' });
  }

  // ---- actions. amount = total bet the player wants to be at ("raise to").

  applyAction(p, action, amount, meta = {}) {
    if (this.frozen) return;
    if (!['preflop', 'flop', 'turn', 'river'].includes(this.phase)) return;
    if (p.seat !== this.actorSeat || p.folded || p.allIn) return;
    this.clearTimer();
    const toCall = this.currentBet - p.bet;
    const potBefore = this.potTotal();
    const record = () => this.history.push({
      street: this.phase, name: p.name, seat: p.seat, style: p.isBot ? botLabel(p) : null,
      action: p.lastAction, potBefore, toCall: Math.max(0, toCall),
      potOdds: toCall > 0 ? toCall / (potBefore + toCall) : 0,
      strength: meta.strength, why: meta.why || null,
      snap: this.snapshot(),
    });

    if (action === 'allin') {
      action = p.bet + p.chips > this.currentBet ? 'raise' : 'call';
      amount = p.bet + p.chips;
    }
    if (action === 'raise' && this.cantRaise.has(p.seat)) action = 'call';
    if (action === 'check' && toCall > 0) action = 'fold';
    if (action === 'call' && toCall <= 0) action = 'check';
    this.noteAction(p, action, amount, toCall, potBefore);

    if (action === 'fold') {
      p.folded = true;
      p.lastAction = 'FOLD';
      this.toAct.delete(p.seat);
      this.addLog(`${p.name} folds.`);
      record();
    } else if (action === 'check') {
      p.lastAction = 'CHECK';
      this.toAct.delete(p.seat);
      this.addLog(`${p.name} checks.`);
      record();
    } else if (action === 'call') {
      const pay = Math.min(toCall, p.chips);
      p.chips -= pay; p.bet += pay; p.committed += pay;
      if (p.chips === 0) p.allIn = true;
      p.lastAction = p.allIn ? `ALL-IN ${p.bet}` : `CALL ${pay}`;
      this.toAct.delete(p.seat);
      this.addLog(`${p.name} calls ${pay}${p.allIn ? ' and is all in' : ''}.`);
      record();
    } else if (action === 'raise') {
      const maxTo = p.bet + p.chips;
      const minTo = Math.min(this.currentBet + this.minRaise, maxTo);
      let to = clampInt(amount, minTo, maxTo, minTo);
      if (to <= this.currentBet) { // can't even min-call as a raise → treat as call
        return this.applyAction(p, 'call', undefined, meta);
      }
      const pay = to - p.bet;
      p.chips -= pay; p.bet = to; p.committed += pay;
      if (p.chips === 0) p.allIn = true;
      const raiseSize = to - this.currentBet;
      const isBet = this.currentBet === 0;
      const wasFull = raiseSize >= this.minRaise;
      const prevToAct = new Set(this.toAct);
      this.toAct.delete(p.seat);
      if (wasFull) {
        this.minRaise = raiseSize;
        this.cantRaise.clear();
        for (const q of this.playersIn())
          if (q.inHand && !q.folded && !q.allIn && q !== p) this.toAct.add(q.seat);
      } else {
        // short all-in: others must call the extra but betting is NOT reopened
        for (const q of this.playersIn()) {
          if (q.inHand && !q.folded && !q.allIn && q !== p && q.bet < to) {
            if (!prevToAct.has(q.seat)) this.cantRaise.add(q.seat);
            this.toAct.add(q.seat);
          }
        }
      }
      this.currentBet = to;
      this.aggressorSeat = p.seat;
      p.lastAction = p.allIn ? `ALL-IN ${to}` : (isBet ? `BET ${to}` : `RAISE ${to}`);
      this.addLog(`${p.name} ${isBet ? 'bets' : 'raises to'} ${to}${p.allIn ? ' (all in)' : ''}.`);
      record();
    } else {
      return;
    }
    this.afterAction();
  }

  afterAction() {
    const live = this.unfolded();
    if (live.length === 1) return this.awardUncontested(live[0]);
    if (this.toAct.size === 0) return this.endStreet();
    this.setActor(this.nextToAct(this.actorSeat));
  }

  awardUncontested(winner) {
    const pot = this.potTotal();
    winner.chips += pot;
    this.addLog(`${winner.name} wins ${pot}. Everyone folded.`);
    this.result = { pots: [{ amount: pot, winners: [{ seat: winner.seat, name: winner.name, share: pot, hand: '' }] }] };
    // the runout that never came: what the board would have been, so players
    // can peek at the cards they folded before seeing
    if (this.board.length < 5) {
      const would = this.board.slice();
      const rest = this.deck.slice();
      while (would.length < 5) would.push(rest.pop());
      this.wouldBoard = would;
    }
    this.phase = 'payout';
    this.actorSeat = -1;
    this.deadline = 0;
    try { settlePsyche(this); } catch (e) { console.error('psyche error', e); }
    this.buildBreakdown(null);
    this.broadcast();
    this.armTimer(() => { this.phase = 'idle'; this.maybeStart(); }, this.speed(NEXT_HAND_MS, 0.5));
  }

  buildBreakdown(revealed) {
    try {
      this.lastBreakdown = {
        handNum: this.handNum, sb: this.sb, bb: this.bb,
        button: this.seats[this.button] ? this.seats[this.button].name : '',
        board: this.board.slice(),
        history: this.history.slice(),
        result: this.result,
        revealed: revealed,
        equities: revealed && revealed.length >= 2 && this.board.length === 5
          ? computeEquities(revealed, this.board) : null,
      };
    } catch (e) { console.error('breakdown error', e); }
    // time travel: keep the full hand — every dealt hole card and each bot's
    // recorded reasoning — so a paused table can replay past rounds
    try {
      this.archive.push({
        handNum: this.handNum, sb: this.sb, bb: this.bb,
        button: this.seats[this.button] ? this.seats[this.button].name : '',
        buttonSeat: this.button,
        board: this.board.slice(),
        board2: this.board2 ? this.board2.slice() : null,
        wouldBoard: this.wouldBoard ? this.wouldBoard.slice() : null,
        history: this.history.slice(),
        result: this.result,
        players: this.playersIn()
          .filter(p => p.inHand && p.hole && p.hole.length === 2)
          .map(p => ({
            name: p.name, seat: p.seat, isBot: p.isBot,
            style: p.isBot ? botLabel(p) : null,
            hole: p.hole.slice(), folded: !!p.folded, chips: p.chips,
          })),
      });
      if (this.archive.length > 50) this.archive.shift();
    } catch (e) { console.error('archive error', e); }
  }

  updateRunoutEquity() {
    const entries = this.unfolded().map(p => ({ seat: p.seat, hole: p.hole }));
    const e1 = equityForHands(entries, this.board);
    if (this.runTwice && this.board2) {
      const e2 = equityForHands(entries, this.board2);
      const out = {}; // combined win chance = average across the two boards
      for (const e of entries) out[e.seat] = (((e1 && e1[e.seat]) || 0) + ((e2 && e2[e.seat]) || 0)) / 2;
      this.runoutEquity = out;
    } else {
      this.runoutEquity = e1;
    }
  }

  // run-it-twice is offered only when the board isn't complete and at least one
  // contesting player is a human who can vote on it
  canOfferRIT() {
    const unf = this.unfolded();
    return unf.length >= 2 && unf.some(p => !p.isBot && !p.disconnected);
  }

  startRitVote() {
    const unf = this.unfolded();
    this.rit = { votes: {}, deadline: Date.now() + RIT_MS };
    for (const p of unf) if (p.isBot) this.rit.votes[p.seat] = 'yes'; // bots always agree
    this.deadline = 0;
    this.addLog('All in — run it twice? Players vote.');
    this.broadcast();
    this.clearTimer();
    this.armTimer(() => this.resolveRit(), RIT_MS);
  }

  resolveRit() {
    if (!this.rit) return;
    const humans = this.unfolded().filter(p => !p.isBot && !p.disconnected);
    let twice = false;
    if (humans.length) { // strict majority of unfolded humans must want it
      const yes = humans.filter(p => this.rit.votes[p.seat] === 'yes').length;
      twice = yes * 2 > humans.length;
    }
    this.rit = null;
    this.runTwice = twice;
    if (twice) { this.board2 = this.board.slice(); this.addLog('Running it twice.'); }
    else this.addLog('Running once.');
    this.updateRunoutEquity();
    this.clearTimer();
    this.broadcast();
    this.armTimer(() => this.endStreet(), RUNOUT_MS);
  }

  endStreet() {
    this.clearTimer();
    for (const p of this.playersIn()) { p.bet = 0; if (!p.folded && p.inHand) p.lastAction = ''; }
    this.currentBet = 0;
    this.minRaise = this.bb;
    this.cantRaise.clear();
    this.actorSeat = -1;
    this.prevAggressorSeat = this.aggressorSeat; this.aggressorSeat = -1;
    const runout = this.unfolded().length >= 2
      && this.unfolded().filter(p => !p.allIn).length <= 1;
    // first beat of an all-in runout: flip the hands face-up and show win
    // probabilities on the CURRENT board before any further card is dealt
    if (runout && !this.runoutLive) {
      this.runoutLive = true;
      for (const p of this.unfolded()) p.showCards = true;
      this.updateRunoutEquity();
      this.allInEquity = this.runoutEquity ? { ...this.runoutEquity } : null;
      // cards remain and a human can decide → offer to run it twice
      if (this.board.length < 5 && this.canOfferRIT()) return this.startRitVote();
      this.broadcast();
      this.armTimer(() => this.endStreet(), this.speed(RUNOUT_MS));
      return;
    }
    if (this.phase === 'river') return this.showdown();
    // deal next street: burn one card, then deal it — onto both boards when
    // running it twice
    this.deck.pop(); this.burned++;
    const n = this.phase === 'preflop' ? 3 : 1;
    for (let k = 0; k < n; k++) this.board.push(this.deck.pop());
    if (this.runTwice) { if (!this.board2) this.board2 = []; for (let k = 0; k < n; k++) this.board2.push(this.deck.pop()); }
    this.phase = this.phase === 'preflop' ? 'flop' : this.phase === 'flop' ? 'turn' : 'river';
    this.history.push({ deal: this.phase, board: this.board.slice(), snap: this.snapshot() });
    const canAct = this.unfolded().filter(p => !p.allIn);
    if (canAct.length <= 1) {
      // all-in runout: recompute equities as each street lands
      this.updateRunoutEquity();
      this.broadcast();
      this.armTimer(() => this.endStreet(), this.speed(RUNOUT_MS));
      return;
    }
    this.toAct = new Set(canAct.map(p => p.seat));
    this.broadcast();
    this.setActor(this.nextToAct(this.button));
  }

  showdown() {
    const players = this.playersIn().filter(p => p.inHand);
    const live = this.unfolded();
    for (const p of live) p.showCards = true;
    // one board normally, two when it was run twice; each board is evaluated
    // separately and worth an equal share of every pot
    const boards = (this.runTwice && this.board2 && this.board2.length === 5)
      ? [this.board, this.board2] : [this.board];
    const evalsFor = boards.map(bd => {
      const m = new Map();
      for (const p of live) m.set(p.seat, best7(p.hole.concat(bd)));
      return m;
    });

    // side pots from committed amounts (folded money stays in pots)
    const levels = [...new Set(players.map(p => p.committed).filter(x => x > 0))].sort((a, b) => a - b);
    const pots = [];
    let prev = 0;
    for (const L of levels) {
      const amount = players.reduce((s, p) => s + Math.max(0, Math.min(p.committed, L) - prev), 0);
      const eligible = live.filter(p => p.committed >= L);
      prev = L;
      if (amount <= 0) continue;
      if (pots.length && sameSeats(pots[pots.length - 1].eligible, eligible)) {
        pots[pots.length - 1].amount += amount; // merge layers with identical contenders
      } else {
        pots.push({ amount, eligible });
      }
    }

    const resultPots = [];
    for (const pot of pots) {
      // split each pot equally across the boards, odd chips to the earlier board
      const per = boards.map((_, i) => Math.floor(pot.amount / boards.length) + (i < pot.amount % boards.length ? 1 : 0));
      const bySeat = new Map(); // merge a seat's winnings across boards for display
      boards.forEach((bd, bi) => {
        const evals = evalsFor[bi];
        let bestEv = null, winners = [];
        for (const p of pot.eligible) {
          const ev = evals.get(p.seat);
          const cmp = bestEv ? compareEval(ev, bestEv) : 1;
          if (cmp > 0) { bestEv = ev; winners = [p]; }
          else if (cmp === 0) winners.push(p);
        }
        // order winners clockwise from left of button for the odd chip
        winners.sort((a, b) => seatDist(this.button, a.seat) - seatDist(this.button, b.seat));
        const base = Math.floor(per[bi] / winners.length);
        let odd = per[bi] - base * winners.length;
        for (const w of winners) {
          const share = base + (odd > 0 ? 1 : 0);
          if (odd > 0) odd--;
          w.chips += share;
          const cur = bySeat.get(w.seat) || { seat: w.seat, name: w.name, share: 0, hand: handName(evals.get(w.seat)) };
          cur.share += share;
          cur.hand = handName(evals.get(w.seat));
          bySeat.set(w.seat, cur);
        }
        if (boards.length > 1)
          this.addLog(`Board ${bi + 1} (${per[bi]}) → ${winners.map(w => w.name).join(', ')} — ${handName(bestEv)}.`);
      });
      const entry = { amount: pot.amount, winners: [...bySeat.values()] };
      resultPots.push(entry);
      if (boards.length === 1) {
        const names = entry.winners.map(w => `${w.name} (${w.share})`).join(', ');
        this.addLog(`Pot ${pot.amount} → ${names} — ${entry.winners[0] ? entry.winners[0].hand : ''}.`);
      }
    }

    this.result = { pots: resultPots, runTwice: boards.length > 1 };
    // showdown reads: everyone at the table sees who turned up with a bluff
    try {
      const riverAggr = new Set(this.history.filter(e => e.street === 'river' && /^(BET|RAISE|ALL-IN)/.test(e.action || '')).map(e => e.seat));
      for (const p of live) {
        const s = this.statOf(p);
        s.showdowns++;
        if (riverAggr.has(p.seat) && postflopStrengthSafe(p.hole, this.board) < 0.40) s.bluffsShown++;
      }
      settlePsyche(this);
    } catch (e) { console.error('psyche error', e); }
    this.phase = 'showdown';
    this.deadline = 0;
    this.buildBreakdown(live.map(p => ({ name: p.name, hole: p.hole, hand: handName(evalsFor[0].get(p.seat)) })));
    this.broadcast();
    this.armTimer(() => { this.phase = 'idle'; this.maybeStart(); }, this.speed(SHOWDOWN_MS, 0.4));
  }

  // ---- membership

  removePlayer(p, reason) {
    if (!this.seats[p.seat] || this.seats[p.seat].id !== p.id) return;
    const wasActor = this.actorSeat === p.seat;
    const inLiveHand = p.inHand && !p.folded && ['preflop', 'flop', 'turn', 'river'].includes(this.phase);
    this.addLog(`${p.name} ${reason}.`);
    if (this.hostId === p.id) {
      const nextHuman = this.playersIn().find(q => !q.isBot && q !== p);
      this.hostId = nextHuman ? nextHuman.id : null;
      if (nextHuman) this.addLog(`${nextHuman.name} is now the host.`);
    }
    if (inLiveHand) {
      // fold them but keep the seat until the hand ends so their committed
      // chips stay in the pot; maybeStart() sweeps the seat afterwards
      p.folded = true;
      p.lastAction = 'FOLD';
      p.disconnected = true;
      p.removeAfterHand = true;
      p.ws = null;
      this.toAct.delete(p.seat);
      if (wasActor) { this.clearTimer(); this.afterAction(); }
      else {
        const live = this.unfolded();
        if (live.length === 1) { this.awardUncontested(live[0]); return; }
      }
    } else {
      this.seats[p.seat] = null;
    }
    this.broadcast();
    this.scheduleCleanup();
  }

  scheduleCleanup() {
    const humans = this.playersIn().filter(p => !p.isBot && !p.disconnected);
    if (this.destroyTimer) { clearTimeout(this.destroyTimer); this.destroyTimer = null; }
    if (humans.length === 0) {
      this.destroyTimer = setTimeout(() => {
        const stillNone = !this.playersIn().some(p => !p.isBot && !p.disconnected);
        if (stillNone) { this.clearTimer(); tables.delete(this.code); }
      }, FAST ? 2000 : 5 * 60 * 1000);
    }
  }

  // ---- state serialization

  stateFor(viewer) {
    const showdown = this.phase === 'showdown';
    const acting = ['preflop', 'flop', 'turn', 'river'].includes(this.phase);
    const seats = this.seats.map((p, i) => {
      if (!p) return null;
      const visible = p === viewer || p.showCards;
      return {
        seat: i, name: p.name, chips: p.chips, bet: p.bet,
        folded: !!p.folded, allIn: !!p.allIn, isBot: p.isBot, away: !!p.away,
        disconnected: !!p.disconnected, inHand: !!p.inHand,
        isDealer: acting || showdown || this.phase === 'payout' ? i === this.button : false,
        isTurn: i === this.actorSeat,
        isYou: p === viewer,
        lastAction: p.lastAction || '',
        style: p.isBot ? botLabel(p) : null,
        mood: p.isBot && p.psyche ? (p.psyche.tilt > 0.5 ? (((p.customStyle || BOT_STYLES[p.style] || {}).tiltKind === 'fear') ? 'shaken' : 'tilted') : p.psyche.heat > 0.5 ? 'hot' : null) : null,
        out: p.eliminated || 0,
        cards: p.hole && p.hole.length ? (visible ? p.hole : 'hidden') : null,
      };
    });
    const state = {
      t: 'state',
      code: this.code, sb: this.sb, bb: this.bb, ante: this.ante || 0, phase: this.phase,
      handNum: this.handNum, board: this.board, burned: this.burned, pot: this.potTotal(),
      seats, deadline: this.deadline, actorSeat: this.actorSeat,
      running: this.running, frozen: this.frozen,
      isHost: viewer && viewer.id === this.hostId,
      youSeat: viewer ? viewer.seat : -1,
      log: this.log.slice(-14),
      result: this.result,
      learning: this.learning,
      premove: viewer ? (viewer.premove || null) : null,
    };
    if (this.tourney) {
      const T = this.tourney;
      const intoLevel = T.started ? (this.handNum - T.firstHand) % T.every : 0;
      state.tourney = {
        every: T.every, started: T.started, level: T.level + 1,
        handsLeft: T.started ? T.every - intoLevel - 1 : T.every,
        next: this.tourneyLevel(T.level + 1),
        entrants: T.entrants || this.playersIn().length,
        left: T.started ? this.tourneyAlive().length : this.playersIn().length,
        results: T.results.slice().sort((a, b) => a.place - b.place),
        winner: T.winner, levelUpHand: T.levelUpHand,
        yourPlace: viewer && viewer.eliminated ? viewer.eliminated : 0,
      };
    }
    // peek: the community cards that would have come after an early fold,
    // plus the hand this viewer's hole cards would have made on that runout
    if (this.wouldBoard && this.phase === 'payout') {
      state.wouldBoard = this.wouldBoard;
      if (viewer && viewer.hole && viewer.hole.length === 2)
        state.wouldHand = handName(bestOfAvailable(viewer.hole.concat(this.wouldBoard)));
    }
    // all-in runout: everyone sees live win probabilities as cards land
    if (this.runoutEquity && this.phase !== 'idle' && this.phase !== 'payout') {
      state.equity = this.runoutEquity;
    }
    // second board when running it twice
    if (this.board2 && this.phase !== 'idle') state.board2 = this.board2;
    // run-it-twice vote in progress
    if (this.rit) {
      const humans = this.unfolded().filter(p => !p.isBot && !p.disconnected);
      state.rit = {
        deadline: this.rit.deadline,
        youVote: !!(viewer && !viewer.isBot && viewer.inHand && !viewer.folded && !this.rit.votes[viewer.seat]),
        voted: viewer ? (this.rit.votes[viewer.seat] || null) : null,
        yes: humans.filter(p => this.rit.votes[p.seat] === 'yes').length,
        total: humans.length,
      };
    }
    // live strength readout: your own cards + board only, from the flop on
    if (viewer && viewer.inHand && !viewer.folded && viewer.hole.length === 2 && this.board.length >= 3) {
      state.yourHand = handName(bestOfAvailable(viewer.hole.concat(this.board)));
    }
    // learning mode: private pot-odds / equity payload for each human in the hand
    if (this.learning && viewer && !viewer.isBot && viewer.inHand && !viewer.folded
        && viewer.hole.length === 2 && acting) {
      const nOpp = this.unfolded().length - 1;
      if (nOpp >= 1) {
        const key = `${this.handNum}:${this.board.length}:${viewer.seat}:${nOpp}`;
        let eq = this.eqCache.get(key);
        if (eq == null) {
          eq = heroEquityVsRandom(viewer.hole, this.board, nOpp);
          this.eqCache.set(key, eq);
        }
        const toCall = Math.max(0, Math.min(this.currentBet - viewer.bet, viewer.chips));
        const pot = this.potTotal();
        state.learn = {
          equity: eq, nOpp, toCall, pot,
          potOdds: toCall > 0 ? toCall / (pot + toCall) : 0,
          yourBet: viewer.bet, chips: viewer.chips,
          street: this.phase, bb: this.bb,
        };
      }
    }
    if (viewer && viewer.id === this.hostId && this.lastBreakdown) {
      state.breakdown = this.lastBreakdown;
    }
    if (viewer && viewer.id === this.hostId) state.archived = this.archive.length;
    if (viewer && viewer.seat === this.actorSeat && acting && !viewer.isBot) {
      const toCall = Math.min(this.currentBet - viewer.bet, viewer.chips);
      const maxTo = viewer.bet + viewer.chips;
      state.actions = {
        toCall,
        canCheck: this.currentBet - viewer.bet <= 0,
        canRaise: !this.cantRaise.has(viewer.seat) && maxTo > this.currentBet,
        minTo: Math.min(this.currentBet + this.minRaise, maxTo),
        maxTo,
        pot: this.potTotal(),
        canAddTime: !viewer.usedExtraTime,
      };
    }
    return state;
  }

  broadcast() {
    for (const p of this.playersIn()) {
      if (!p.isBot && p.ws && p.ws.readyState === 1) {
        p.ws.send(JSON.stringify(this.stateFor(p)));
      }
    }
  }
}

// Winners among revealed hands for a given board: indices, ties included.
function winnersOnBoard(revealed, board) {
  let best = null, idxs = [];
  revealed.forEach((e, idx) => {
    const ev = best7(e.hole.concat(board));
    const cmp = best ? compareEval(ev, best) : 1;
    if (cmp > 0) { best = ev; idxs = [idx]; }
    else if (cmp === 0) idxs.push(idx);
  });
  return idxs;
}

// Monte-Carlo equity per street for the hands revealed at showdown.
// Returns { name: { preflop, flop, turn, river } } as win probabilities (ties split).
function computeEquities(revealed, fullBoard) {
  const out = {};
  for (const e of revealed) out[e.name] = {};
  for (const [label, n] of [['preflop', 0], ['flop', 3], ['turn', 4]]) {
    const prefix = fullBoard.slice(0, n);
    // unknown cards at this street: everything except revealed holes + board so far
    const known = revealed.flatMap(e => e.hole).concat(prefix);
    const pool = [];
    for (let s = 0; s < 4; s++) for (let r = 2; r <= 14; r++) {
      if (!known.some(u => u.r === r && u.s === s)) pool.push({ r, s });
    }
    const need = 5 - n;
    const N = 150;
    const wins = revealed.map(() => 0);
    for (let i = 0; i < N; i++) {
      for (let k = 0; k < need; k++) { // partial Fisher-Yates
        const j = k + rand.int(pool.length - k);
        [pool[k], pool[j]] = [pool[j], pool[k]];
      }
      const idxs = winnersOnBoard(revealed, prefix.concat(pool.slice(0, need)));
      for (const idx of idxs) wins[idx] += 1 / idxs.length;
    }
    revealed.forEach((e, idx) => { out[e.name][label] = wins[idx] / N; });
  }
  const riverIdxs = winnersOnBoard(revealed, fullBoard);
  revealed.forEach((e, idx) => {
    out[e.name].river = riverIdxs.includes(idx) ? 1 / riverIdxs.length : 0;
  });
  return out;
}

// Win probability per seat for KNOWN hands on a partial board (ties split).
// Exact on a full board, Monte-Carlo otherwise. Used for all-in runouts.
function equityForHands(entries, board) {
  if (entries.length < 2) return null;
  const known = entries.flatMap(e => e.hole).concat(board);
  const pool = [];
  for (let s = 0; s < 4; s++) for (let r = 2; r <= 14; r++)
    if (!known.some(u => u.r === r && u.s === s)) pool.push({ r, s });
  const need = 5 - board.length;
  const wins = entries.map(() => 0);
  if (need <= 0) {
    const idxs = winnersOnBoard(entries, board);
    for (const i of idxs) wins[i] = 1 / idxs.length;
  } else {
    const N = 300;
    for (let t = 0; t < N; t++) {
      for (let k = 0; k < need; k++) {
        const j = k + rand.int(pool.length - k);
        [pool[k], pool[j]] = [pool[j], pool[k]];
      }
      const idxs = winnersOnBoard(entries, board.concat(pool.slice(0, need)));
      for (const i of idxs) wins[i] += 1 / idxs.length;
    }
    for (let i = 0; i < wins.length; i++) wins[i] /= N;
  }
  return Object.fromEntries(entries.map((e, i) => [e.seat, wins[i]]));
}

// Hero's win probability vs nOpp UNKNOWN (random) hands on the current board.
// The learning-mode equity readout. Ties split.
function heroEquityVsRandom(hole, board, nOpp) {
  nOpp = Math.max(1, Math.min(8, nOpp));
  const known = hole.concat(board);
  const basePool = [];
  for (let s = 0; s < 4; s++) for (let r = 2; r <= 14; r++)
    if (!known.some(u => u.r === r && u.s === s)) basePool.push({ r, s });
  const needBoard = 5 - board.length;
  const draw = nOpp * 2 + needBoard;
  const N = 200;
  let win = 0;
  const pool = basePool.slice();
  for (let t = 0; t < N; t++) {
    for (let k = 0; k < draw; k++) {
      const j = k + rand.int(pool.length - k);
      [pool[k], pool[j]] = [pool[j], pool[k]];
    }
    const fullBoard = board.concat(pool.slice(nOpp * 2, nOpp * 2 + needBoard));
    const entries = [{ hole }];
    for (let o = 0; o < nOpp; o++) entries.push({ hole: [pool[o * 2], pool[o * 2 + 1]] });
    const idxs = winnersOnBoard(entries, fullBoard);
    if (idxs.includes(0)) win += 1 / idxs.length;
  }
  return win / N;
}

function sameSeats(a, b) {
  if (a.length !== b.length) return false;
  const s = new Set(a.map(p => p.seat));
  return b.every(p => s.has(p.seat));
}
function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
function seatDist(button, seat) { return ((seat - button - 1) + 10) % 10; }
function clampInt(v, min, max, fallback) {
  v = Math.floor(Number(v));
  if (!Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, v));
}

// ---------------------------------------------------------------- players

let nextBotId = 1;

function makePlayer(name, isBot = false) {
  return {
    id: rand.uuid(),
    token: rand.hex(16),
    name, seat: -1, chips: 0, hole: [], bet: 0, committed: 0,
    folded: false, allIn: false, inHand: false, showCards: false,
    isBot, disconnected: false, ws: null, lastAction: '',
    pendingAdd: 0, removeAfterHand: false,
    style: null, customStyle: null,
    away: false, awayOrbits: 0, inactiveHands: 0, lastTimeoutHand: -1, usedExtraTime: false,
    premove: null,
  };
}

function cleanName(raw) {
  const n = String(raw || '').replace(/[^\x20-\x7E]/g, '').trim().slice(0, 14).toUpperCase();
  return n || 'PLAYER';
}


// Process one client message against a session { ws, table, player }. Shared by
// the WebSocket server and the browser's offline LocalServer.
function handleMessage(session, m) {
  let table = session.table, player = session.player;
  const ws = session.ws;
  const send = obj => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); };
  const err = msg => send({ t: 'error', msg });
  try {
    if (m.t === 'create') {
      const t = new Table({ sb: m.sb, bb: m.bb, stack: m.stack, tourney: m.tourney ? { every: m.tourney.every } : null });
      tables.set(t.code, t);
      player = makePlayer(cleanName(m.name));
      player.chips = t.defaultStack;
      player.ws = ws;
      t.seatPlayer(player);
      t.hostId = player.id;
      t.addLog(player.name + ' opened the table.');
      table = t;
      send({ t: 'joined', code: t.code, playerId: player.id, token: player.token });
      t.broadcast();
    } else if (m.t === 'join') {
      const t = tables.get(String(m.code || '').toUpperCase().trim());
      if (!t) return err('No table with that code.');
      if (!t.seats.includes(null)) return err('Table is full.');
      if (t.tourney && t.tourney.started) return err('That tournament is already under way.');
      player = makePlayer(cleanName(m.name));
      player.chips = t.defaultStack;
      player.ws = ws;
      t.seatPlayer(player);
      t.addLog(player.name + ' sat down with ' + player.chips + '.');
      table = t;
      send({ t: 'joined', code: t.code, playerId: player.id, token: player.token });
      t.broadcast();
      t.maybeStart();
    } else if (m.t === 'rejoin') {
      const t = tables.get(String(m.code || '').toUpperCase());
      const p = t && t.playersIn().find(q => q.id === m.playerId && q.token === m.token);
      if (!p) return err('Session expired.');
      if (p.ws && p.ws !== ws && p.ws.readyState === 1) p.ws.close();
      p.ws = ws; p.disconnected = false;
      table = t; player = p;
      t.addLog(p.name + ' reconnected.');
      send({ t: 'joined', code: t.code, playerId: p.id, token: p.token });
      if (t.destroyTimer) { clearTimeout(t.destroyTimer); t.destroyTimer = null; }
      t.broadcast();
      t.maybeStart();
    } else if (!table || !player) {
      return err('Join a table first.');
    } else if (m.t === 'action') {
      if (player.seat !== table.actorSeat) return;
      const a = String(m.action);
      if (!['fold', 'check', 'call', 'raise', 'allin'].includes(a)) return;
      player.inactiveHands = 0;
      table.applyAction(player, a, m.amount);
    } else if (m.t === 'setAway') {
      const away = !!m.away;
      if (player.away === away) return;
      player.away = away;
      if (away) {
        player.awayOrbits = 0;
        table.addLog(player.name + ' is away.');
        if (player.inHand && !player.folded && ['preflop', 'flop', 'turn', 'river'].includes(table.phase)) {
          player.folded = true; player.lastAction = 'AWAY';
          const wasActor = table.actorSeat === player.seat;
          table.toAct.delete(player.seat);
          if (wasActor) { table.clearTimer(); table.afterAction(); }
          else { const live = table.unfolded(); if (live.length === 1) table.awardUncontested(live[0]); }
        }
        table.broadcast();
      } else {
        player.awayOrbits = 0; player.inactiveHands = 0;
        table.addLog(player.name + ' is back — in for the next hand.');
        table.broadcast();
        table.maybeStart();
      }
    } else if (m.t === 'premove') {
      // arm or clear a check/fold pre-move for when the action reaches you
      if (!player.inHand || player.folded || player.allIn) return;
      if (!['preflop', 'flop', 'turn', 'river'].includes(table.phase)) return;
      const arm = m.mode === 'checkfold';
      if (arm && player.seat === table.actorSeat) {
        // action is already on you: act now instead of arming
        player.premove = null;
        const act = table.currentBet - player.bet <= 0 ? 'check' : 'fold';
        table.applyAction(player, act, undefined, { why: 'pre-set check/fold' });
      } else {
        player.premove = arm ? 'checkfold' : null;
        table.broadcast();
      }
    } else if (m.t === 'addTime') {
      if (table.frozen) return;
      if (player.seat !== table.actorSeat) return;
      if (player.usedExtraTime || !table.deadline) return;
      if (!['preflop', 'flop', 'turn', 'river'].includes(table.phase)) return;
      player.usedExtraTime = true;
      table.deadline += EXTRA_TIME_MS;
      table.clearTimer();
      table.armTimer(() => table.autoAct(player), Math.max(0, table.deadline - Date.now()));
      table.addLog(player.name + ' added ' + (EXTRA_TIME_MS / 1000) + 's.');
      table.broadcast();
    } else if (m.t === 'ritVote') {
      if (table.frozen) return;
      if (!table.rit) return;
      if (!player.inHand || player.folded) return;
      if (table.rit.votes[player.seat]) return;
      table.rit.votes[player.seat] = m.yes ? 'yes' : 'no';
      table.addLog(player.name + ' votes to run it ' + (m.yes ? 'twice' : 'once') + '.');
      const humans = table.unfolded().filter(p => !p.isBot && !p.disconnected);
      if (humans.every(p => table.rit.votes[p.seat])) table.resolveRit();
      else table.broadcast();
    } else if (m.t === 'addChips') {
      if (table.tourney) return err('No rebuys in a tournament.');
      const amt = clampInt(m.amount, 1, 1000000, 0);
      if (!amt) return err('Bad amount.');
      // anyone dealt into the live hand (folded or not) waits until it ends,
      // so per-hand chip conservation holds for every seat in the hand
      const live = player.inHand && table.phase !== 'idle' && table.phase !== 'payout' && table.phase !== 'showdown';
      if (live) {
        player.pendingAdd += amt;
        table.addLog(player.name + ' will add ' + amt + ' after this hand.');
      } else {
        player.chips += amt;
        table.addLog(player.name + ' added ' + amt + ' chips.');
      }
      table.broadcast();
    } else if (m.t === 'addBot') {
      if (player.id !== table.hostId) return err('Host only.');
      if (!table.seats.includes(null)) return err('Table is full.');
      if (table.tourney && table.tourney.started) return err('Can’t add players once the tournament starts.');
      const used = new Set(table.playersIn().map(p => p.name));
      let name = m.name ? cleanName(m.name) : '';
      if (!name || used.has(name)) name = BOT_NAMES.find(n => !used.has(n)) || ('BOT ' + (nextBotId++));
      const bot = makePlayer(name, true);
      bot.chips = table.defaultStack;
      if (m.custom) {
        bot.style = 'CUSTOM';
        bot.customStyle = styleFromCustom(m.custom);
      } else if (m.style && BOT_STYLES[m.style]) {
        bot.style = m.style;
      } else {
        bot.style = STYLE_KEYS[table.botStyleIdx++ % STYLE_KEYS.length];
      }
      table.seatPlayer(bot);
      table.addLog(name + ' sat down with ' + bot.chips + '. (bot · ' + botLabel(bot) + ')');
      table.broadcast();
      table.maybeStart();
    } else if (m.t === 'removeBot') {
      if (player.id !== table.hostId) return err('Host only.');
      const bots = table.playersIn().filter(p => p.isBot);
      const bot = (typeof m.seat === 'number' && table.seats[m.seat] && table.seats[m.seat].isBot)
        ? table.seats[m.seat] : bots.pop();
      if (!bot) return;
      if (bot.inHand && ['preflop', 'flop', 'turn', 'river'].includes(table.phase)) {
        bot.removeAfterHand = true;
        table.addLog(bot.name + ' leaves after this hand.');
        table.broadcast();
      } else {
        table.removePlayer(bot, 'left the table');
      }
    } else if (m.t === 'setLearning') {
      if (player.id !== table.hostId) return err('Host only.');
      table.learning = !!m.on;
      table.addLog(table.learning
        ? 'Learning mode on — pot odds, equity and coaching visible to every player.'
        : 'Learning mode off.');
      table.broadcast();
    } else if (m.t === 'startGame') {
      if (player.id !== table.hostId) return err('Host only.');
      table.running = true;
      table.addLog(table.frozen ? 'Game resumed.' : 'Game on.');
      table.resume();
      table.broadcast();
      table.maybeStart();
    } else if (m.t === 'getArchive') {
      if (player.id !== table.hostId) return err('Host only.');
      send({ t: 'archive', hands: table.archive });
    } else if (m.t === 'pauseGame') {
      if (player.id !== table.hostId) return err('Host only.');
      table.running = false;
      const midHand = ['preflop', 'flop', 'turn', 'river', 'showdown', 'payout'].includes(table.phase);
      table.freeze();
      table.addLog(midHand ? 'Game paused — frozen mid-hand.' : 'Game paused.');
      table.broadcast();
    } else if (m.t === 'leave') {
      table.removePlayer(player, 'left the table');
      table = null; player = null;
      send({ t: 'left' });
    }
  } catch (e) {
    console.error('handler error', e);
    err('Server error.');
  } finally {
    session.table = table; session.player = player;
  }
}


  return {
    evaluate5, best7, compareEval, handName, Table, shuffledDeck,
    equityForHands, heroEquityVsRandom, makePlayer, cleanName,
    BOT_STYLES, STYLE_KEYS, styleFromCustom, botLabel, tables, handleMessage,
    botDecide, botThink, equityVsRanges, drawInfo, preflopStrength,
  };
});
