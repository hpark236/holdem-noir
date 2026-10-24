// End-to-end game simulation: spawns the server in FAST mode, joins two human
// ws clients plus four bots, plays ~25 hands with randomized human actions,
// and asserts chip conservation within every hand plus overall liveness.
const { spawn } = require('child_process');
const path = require('path');
const WebSocket = require('ws');

const PORT = 3199;
const TARGET_HANDS = 25;
const url = `ws://localhost:${PORT}`;

const server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
  env: { ...process.env, PORT, FAST: '1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverErr = '';
server.stderr.on('data', d => { serverErr += d; });

let failed = 0;
const fail = msg => { failed++; console.error('FAIL ' + msg); };

// per-hand chip conservation: sum(chips) + pot must be constant inside a hand
const handTotals = new Map();
let handsSeen = 0, showdowns = 0, sidePots = 0, uncontested = 0, allIns = 0;

// busted players now leave the table automatically (bots included), so keep the
// two human clients funded — as a real player would rebuy — to exercise a full run
const toppedUp = new Set();
function topUp(m, send, who) {
  if (!m.seats || m.youSeat < 0) return;
  const me = m.seats[m.youSeat];
  if (me && me.chips < 150) {
    const k = who + ':' + m.handNum;
    if (!toppedUp.has(k)) { toppedUp.add(k); send({ t: 'addChips', amount: 1000 }); }
  }
}

function watchState(s) {
  if (!['preflop', 'flop', 'turn', 'river', 'showdown', 'payout'].includes(s.phase)) return;
  // only players dealt into this hand: others may join or add chips mid-hand
  const seats = s.seats.filter(p => p && p.inHand);
  const total = seats.reduce((a, p) => a + p.chips, 0) + s.pot;
  const key = s.handNum;
  // showdown/payout states are post-distribution: pot has been paid but the
  // committed total is still reported; skip conservation there and check the
  // paid result instead
  if (s.phase === 'showdown' || s.phase === 'payout') {
    if (s.result) {
      showdowns += s.phase === 'showdown' ? 1 : 0;
      uncontested += s.phase === 'payout' ? 1 : 0;
      if (s.result.pots.length > 1) sidePots++;
      const paid = s.result.pots.reduce((a, p) => a + p.winners.reduce((x, w) => x + w.share, 0), 0);
      const potSum = s.result.pots.reduce((a, p) => a + p.amount, 0);
      if (paid !== potSum) fail(`hand ${key}: paid ${paid} != pot sum ${potSum}`);
    }
    return;
  }
  if (seats.some(p => p.allIn)) allIns++;
  if (!handTotals.has(key)) { handTotals.set(key, total); handsSeen = Math.max(handsSeen, key); }
  else if (handTotals.get(key) !== total) {
    fail(`hand ${key}: chip total drifted ${handTotals.get(key)} -> ${total} (phase ${s.phase})`);
    handTotals.set(key, total);
  }
}

function makeClient(name, onMsg) {
  const ws = new WebSocket(url);
  const queue = [];
  let open = false;
  ws.on('open', () => { open = true; for (const o of queue) ws.send(JSON.stringify(o)); queue.length = 0; });
  const send = o => { if (open) ws.send(JSON.stringify(o)); else queue.push(o); };
  ws.on('message', raw => {
    const m = JSON.parse(raw);
    onMsg(m, send);
  });
  ws.on('error', e => fail(`${name} ws error: ${e.message}`));
  return { ws, send };
}

function randomHumanAction(m, send) {
  const a = m.actions;
  const r = Math.random();
  setTimeout(() => {
    if (a.canCheck) {
      if (r < 0.55 || !a.canRaise) send({ t: 'action', action: 'check' });
      else if (r < 0.85) send({ t: 'action', action: 'raise', amount: a.minTo });
      else send({ t: 'action', action: 'allin' });
    } else {
      if (r < 0.45) send({ t: 'action', action: 'call' });
      else if (r < 0.65 && a.canRaise) send({ t: 'action', action: 'raise', amount: a.minTo + Math.floor(Math.random() * 40) });
      else if (r < 0.72) send({ t: 'action', action: 'allin' });
      else send({ t: 'action', action: 'fold' });
    }
  }, 5);
}

let code = null;
let done = false;

function finish(reason) {
  if (done) return;
  done = true;
  server.kill();
  console.log(`\n${reason}`);
  console.log(`hands played: ${handsSeen}, showdown results: ${showdowns}, folded-out pots: ${uncontested}, side-pot hands: ${sidePots}, states with all-ins: ${allIns}`);
  if (serverErr.trim()) { console.error('server stderr:\n' + serverErr); failed++; }
  if (handsSeen < TARGET_HANDS) fail(`only ${handsSeen} hands played`);
  if (showdowns === 0) fail('no showdown ever reached');
  if (failed) { console.error(`${failed} game test failure(s)`); process.exit(1); }
  console.log('game.test.js: all game tests passed');
  process.exit(0);
}

setTimeout(() => finish('TIMEOUT after 60s'), 60000);

setTimeout(() => {
  // host client
  makeClient('HOST', (m, send) => {
    if (m.t === 'joined') {
      code = m.code;
      for (let i = 0; i < 4; i++) send({ t: 'addBot' });
      send({ t: 'startGame' });
      // second human joins once code is known
      makeClient('DRIFTER', (m2, send2) => {
        if (m2.t === 'state') {
          watchState(m2);
          topUp(m2, send2, 'DRIFTER');
          if (m2.actions) randomHumanAction(m2, send2);
        }
      }).send({ t: 'join', code, name: 'DRIFTER' });
      // occasionally add chips mid-game to exercise pendingAdd
      setTimeout(() => send({ t: 'addChips', amount: 500 }), 4000);
    }
    if (m.t === 'state') {
      watchState(m);
      topUp(m, send, 'HOST');
      if (m.actions) randomHumanAction(m, send);
      if (m.handNum >= TARGET_HANDS && (m.phase === 'showdown' || m.phase === 'payout')) {
        finish(`reached ${m.handNum} hands`);
      }
    }
    if (m.t === 'error') console.log('server said:', m.msg);
  }).send({ t: 'create', name: 'HOST', sb: 5, bb: 10, stack: 300 });
}, 700);
