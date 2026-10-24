// Tournament + bot brain: bots-only tournament (one railbird human sitting
// away) must level up the blinds, conserve chips, eliminate players with
// distinct places and finish with a single winner. Also checks bots stop
// folding to a player who shoves every hand.
process.env.FAST = '1';
const E = require('../public/engine.js');
let failed = 0;
const fail = m => { failed++; console.error('FAIL ' + m); };

function tourney() {
  return new Promise(resolve => {
    const t = new E.Table({ sb: 5, bb: 10, stack: 500, tourney: { every: 4 } });
    E.tables.set(t.code, t);
    const host = E.makePlayer('RAIL'); host.chips = 500; t.seatPlayer(host); t.hostId = host.id;
    host.away = true;
    for (const k of E.STYLE_KEYS) { const b = E.makePlayer(k, true); b.style = k; b.chips = 500; t.seatPlayer(b); }
    const total = 3000;
    let maxLevel = 0;
    const iv = setInterval(() => {
      host.awayOrbits = 0;
      if (['preflop', 'flop', 'turn', 'river'].includes(t.phase)) {
        const sum = t.playersIn().reduce((a, p) => a + p.chips + p.committed, 0);
        if (sum !== total) fail(`chips drifted to ${sum} (hand ${t.handNum})`);
      }
      maxLevel = Math.max(maxLevel, t.tourney.level);
      if (t.tourney.winner || t.handNum > 800) {
        clearInterval(iv); t.clearTimer();
        const places = t.tourney.results.map(r => r.place).sort((a, b) => a - b);
        if (!t.tourney.winner) fail('no winner after 800 hands');
        if (places.join() !== '1,2,3,4,5,6') fail('places ' + places.join());
        if (maxLevel < 1) fail('blinds never went up');
        if (t.bb <= 10) fail('big blind did not grow');
        console.log(`tournament: ${t.handNum} hands, level ${maxLevel + 1}, blinds ${t.sb}/${t.bb} ante ${t.ante}, winner ${t.tourney.winner && t.tourney.winner.name}`);
        resolve();
      }
    }, 2);
    t.running = true;
    t.maybeStart();
  });
}

function spammer() {
  return new Promise(resolve => {
    const t = new E.Table({ sb: 5, bb: 10, stack: 1000 });
    E.tables.set(t.code, t);
    const h = E.makePlayer('SHOVER'); h.chips = 1000; t.seatPlayer(h); t.hostId = h.id;
    for (const k of E.STYLE_KEYS) { const b = E.makePlayer(k, true); b.style = k; b.chips = 1000; t.seatPlayer(b); }
    let invested = 1000, lateFaced = 0, lateCalls = 0;
    const orig = t.setActor.bind(t);
    t.setActor = seat => {
      const p = t.seats[seat];
      if (p && !p.isBot) { t.clearTimer(); t.actorSeat = seat; return t.applyAction(p, 'allin'); }
      if (p && p.isBot && t.handNum > 60 && h.allIn && !h.folded && h.inHand && t.currentBet > p.bet) {
        lateFaced++;
        const d = E.botThink(t, p);
        if (d.action !== 'fold') lateCalls++;
        t.clearTimer(); t.actorSeat = seat;
        return t.applyAction(p, d.action, d.amount, d);
      }
      return orig(seat);
    };
    const iv = setInterval(() => {
      if (h.chips <= 0 && !h.pendingAdd) { h.pendingAdd = 1000; invested += 1000; }
      for (const p of t.playersIn()) if (p.isBot && p.chips < 300 && !p.pendingAdd) p.pendingAdd = 1000;
      if (t.handNum >= 140) {
        clearInterval(iv); t.clearTimer();
        const net = h.chips + h.pendingAdd - invested;
        const rate = lateCalls / Math.max(1, lateFaced);
        console.log(`spam shover: net ${net} over ${t.handNum} hands, bots continue vs shove ${Math.round(rate * 100)}% after adapting`);
        if (net >= 0) fail('shoving every hand was profitable against the bots');
        if (rate < 0.35) fail('bots still fold too often to a constant shover');
        resolve();
      }
    }, 2);
    t.running = true;
    t.maybeStart();
  });
}

(async () => {
  await tourney();
  await spammer();
  if (failed) { console.error(`${failed} tourney/bot test failure(s)`); process.exit(1); }
  console.log('tourney.test.js: all tournament and bot tests passed');
  process.exit(0);
})();
