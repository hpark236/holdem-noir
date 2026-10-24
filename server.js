// HOLD'EM NOIR — networking layer. The game engine (cards, Table, bots, equity,
// the message protocol) lives in public/engine.js so it can also run in the
// browser for offline play. This file wires it to HTTP + WebSockets.

const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const engine = require('./public/engine.js');

const PORT = process.env.PORT || 3000;
const FAST = !!process.env.FAST; // test mode: tiny disconnect delays

// ---------------------------------------------------------------- http

const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/learn': ['learn.html', 'text/html; charset=utf-8'],
  '/learn.html': ['learn.html', 'text/html; charset=utf-8'],
  '/engine.js': ['engine.js', 'text/javascript; charset=utf-8'],
};

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  // audio assets: /sounds/[pack/]<name>.mp3 (no traversal: plain names, no dots in the pack)
  const snd = url.match(/^\/sounds\/((?:[a-z0-9_-]+\/)?[a-z0-9_-]+\.mp3)$/);
  if (snd) {
    fs.readFile(path.join(__dirname, 'public', 'sounds', snd[1]), (err, data) => {
      if (err) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'public, max-age=86400' });
      res.end(data);
    });
    return;
  }
  const hit = STATIC[url];
  if (hit) {
    fs.readFile(path.join(__dirname, 'public', hit[0]), (err, data) => {
      if (err) { res.writeHead(500); return res.end('error'); }
      res.writeHead(200, { 'Content-Type': hit[1] });
      res.end(data);
    });
  } else {
    res.writeHead(404); res.end('not found');
  }
});

// ---------------------------------------------------------------- ws

const wss = new WebSocketServer({ server });

wss.on('connection', ws => {
  const session = { ws, table: null, player: null };
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    engine.handleMessage(session, m);
  });

  ws.on('close', () => {
    const { table, player } = session;
    if (table && player) {
      player.disconnected = true;
      table.addLog(`${player.name} disconnected.`);
      // if it's their turn, act for them quickly
      if (table.actorSeat === player.seat) {
        table.clearTimer();
        table.timer = setTimeout(() => table.autoAct(player), FAST ? 50 : 2500);
      }
      table.broadcast();
      table.scheduleCleanup();
    }
  });
});

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 30000);
heartbeat.unref(); // don't hold the process open when required as a module (tests)
wss.on('close', () => clearInterval(heartbeat));

if (require.main === module) {
  server.listen(PORT, () => console.log(`HOLD'EM NOIR on http://localhost:${PORT}`));
}

// re-export the engine (evaluate5, best7, Table, …) so the test suite keeps working
module.exports = engine;
