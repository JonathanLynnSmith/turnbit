const http = require('node:http');
const commands = new Set([
  'pin',
  'queue-mode',
  'like',
  'shuffle',
  'repeat',
  'touch',
  'select',
  'center-click',
  'center-down',
  'center-up',
  'menu-down',
  'menu-up',
  'next-down',
  'next-up',
  'previous-down',
  'previous-up',
  'toggle',
  'next',
  'previous',
  'volume-up',
  'volume-down',
  'seek-forward',
  'seek-back',
  'menu',
  'back',
]);
function validateEvent(event) {
  if (!event || typeof event !== 'object') return null;
  if (event.type === 'heartbeat') return { type: 'heartbeat' };
  if (event.type === 'command' && commands.has(event.command))
    return { type: 'command', command: event.command };
  if (
    event.type === 'dial' &&
    Number.isInteger(event.delta) &&
    event.delta !== 0 &&
    Math.abs(event.delta) <= 20
  )
    return { type: 'dial', delta: event.delta, held: event.held === true };
  return null;
}
// authorize(token) says whether a request from a web page carries the installed
// plugin's token (src/desktop/ulanzi-plugin.js); onRejected hears about one that
// does not. Requests without an Origin header come from local programs, not web
// pages: browsers send Origin on every POST, so a website cannot leave it out.
function createBridge(
  onEvent,
  port = 4765,
  { authorize = () => false, onRejected = () => {} } = {},
) {
  let lastSeen = 0,
    lastEvent = null,
    eventCount = 0;
  const server = http.createServer((req, res) => {
    // Qt/Ulanzi serializes local WebView origins as file://; Chromium may use null.
    // Only those local-page origins are let through, and only with the token,
    // because any website can also send `null` (from a sandboxed frame).
    const origin = req.headers.origin;
    const fromPage = origin !== undefined;
    if (fromPage && origin !== 'null' && origin !== 'file://') {
      res.writeHead(403);
      return res.end();
    }
    if (fromPage) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, X-Turnbit-Token',
    );
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '600');
    // A preflight carries no token; the request that follows must.
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }
    if (fromPage && !authorize(req.headers['x-turnbit-token'])) {
      onRejected();
      res.writeHead(403);
      return res.end();
    }
    if (req.method === 'GET' && req.url === '/device/state') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(
        JSON.stringify({ ok: true, ...server.status(), name: 'turnbit' }),
      );
    }
    if (req.method !== 'POST' || req.url !== '/device/event') {
      res.writeHead(404);
      return res.end();
    }
    if (!req.headers['content-type']?.startsWith('application/json')) {
      res.writeHead(415);
      return res.end();
    }
    let body = '';
    let oversized = false;
    req.on('data', (chunk) => {
      if (oversized) return;
      body += chunk;
      if (Buffer.byteLength(body) > 4096) {
        oversized = true;
        res.writeHead(413);
        res.end();
      }
    });
    req.on('end', () => {
      if (oversized) return;
      let event;
      try {
        event = validateEvent(JSON.parse(body));
      } catch {}
      if (!event) {
        res.writeHead(400);
        return res.end();
      }
      lastSeen = Date.now();
      if (event.type !== 'heartbeat') {
        lastEvent = { ...event, receivedAt: lastSeen };
        eventCount++;
      }
      onEvent(event);
      res.writeHead(204);
      res.end();
    });
  });
  server.requestTimeout = 5000;
  server.listen(port, '127.0.0.1');
  server.status = () => ({
    pluginOnline: Date.now() - lastSeen < 15000,
    lastSeen,
    lastEvent,
    eventCount,
  });
  return server;
}
module.exports = { createBridge, validateEvent };
