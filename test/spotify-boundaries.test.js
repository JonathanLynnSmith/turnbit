const test = require("node:test");
const assert = require("node:assert/strict");
const { SpotifyAuth } = require("../src/integrations/spotify/auth");
const { SpotifyHttp } = require("../src/integrations/spotify/http");

test("HTTP policy works against an auth contract and refreshes an unauthorized request once", async () => {
  let token = "expired",
    invalidations = 0;
  const requests = [];
  const http = new SpotifyHttp({
    auth: {
      refreshToken: "refresh",
      ensureToken: async () => token,
      invalidateAccessToken: () => {
        invalidations++;
        token = "fresh";
      },
    },
    fetch: async (_, options) => {
      requests.push(options.headers.Authorization);
      return requests.length === 1
        ? new Response("{}", { status: 401 })
        : new Response('{"devices":[]}');
    },
  });
  assert.deepEqual(await http.api("/me/player/devices"), { devices: [] });
  assert.deepEqual(requests, ["Bearer expired", "Bearer fresh"]);
  assert.equal(invalidations, 1);
});

test("auth owns refresh deduplication and rotated token persistence independently of playback", async () => {
  let calls = 0,
    saves = 0;
  const auth = new SpotifyAuth({
    session: { clientId: "client", refreshToken: "old" },
    request: async (_, options) => {
      calls++;
      assert.equal(options.body.get("refresh_token"), "old");
      return {
        access_token: "access",
        refresh_token: "rotated",
        expires_in: 3600,
      };
    },
    persist: () => {
      saves++;
    },
    onInvalidSession: () => assert.fail("valid refresh should retain session"),
  });
  assert.deepEqual(
    await Promise.all([auth.ensureToken(), auth.ensureToken()]),
    ["access", "access"],
  );
  assert.equal(calls, 1);
  assert.equal(saves, 1);
  assert.equal(auth.refreshToken, "rotated");
  auth.clear();
  await assert.rejects(auth.ensureToken(), /Connect Spotify/);
});

test("invalid refresh delegates session invalidation to the application", async () => {
  let invalidated = false;
  const auth = new SpotifyAuth({
    session: { refreshToken: "expired" },
    request: async () => {
      throw Object.assign(new Error("revoked"), { status: 400 });
    },
    onInvalidSession: () => {
      invalidated = true;
      auth.clear();
    },
  });
  await assert.rejects(auth.ensureToken(), /revoked/);
  assert.equal(invalidated, true);
  assert.equal(auth.status().connected, false);
});

test('a second unauthorized response is surfaced rather than retried indefinitely', async () => {
  let calls = 0;
  const http = new SpotifyHttp({
    auth: {
      refreshToken: 'refresh',
      ensureToken: async () => 'access',
      invalidateAccessToken: () => {}
    },
    fetch: async () => { calls++; return new Response('{}', { status: 401 }); }
  });
  await assert.rejects(http.api('/me/player'), error => error.status === 401);
  assert.equal(calls, 2);
});

test('failures say what kind they are, so a lasting one can stay on screen', async () => {
  const { SpotifyHttp } = require('../src/integrations/spotify/http');
  const auth = { ensureToken: async () => 'token', refreshToken: 'refresh', invalidateAccessToken() {} };
  const kind = async (fetch) => {
    try {
      await new SpotifyHttp({ auth, fetch, wait: async () => {} }).api('/me/player/pause', { method: 'PUT' });
    } catch (error) {
      return error;
    }
  };
  const status = (code, headers) => async () => new Response('{}', { status: code, headers });
  assert.equal((await kind(status(404))).code, 'no-device');
  assert.equal((await kind(status(403))).code, 'denied');
  assert.equal((await kind(status(503))).code, 'spotify-down');
  const limited = await kind(status(429, { 'retry-after': '60' }));
  assert.equal(limited.code, 'rate-limited');
  assert.ok(limited.until > Date.now(), 'a rate limit says when it ends');
  const offline = await kind(async () => {
    throw new TypeError('fetch failed');
  });
  assert.equal(offline.code, 'offline');
  assert.equal(offline.message, "Can't reach Spotify. Check your internet connection.");
});

test('the playback service passes the kind of failure to its listeners', async () => {
  const { createPlaybackService } = require('../src/app/playback-service');
  const service = createPlaybackService({
    capabilities: {},
    subscribe: () => () => {},
    read: async () => {
      throw Object.assign(new Error('No device'), { code: 'no-device' });
    },
    command: async () => {},
  });
  const events = [];
  service.subscribe((event) => events.push(event));
  service.setConnected(true);
  await service.refresh().catch(() => {});
  service.dispose();
  assert.deepEqual(events.at(-1), { type: 'error', message: 'No device', code: 'no-device' });
});

test('a denied library page explains itself in the message, and pages ask for 50 items', async () => {
  const { createSpotifyLibraryProvider } = require('../src/integrations/spotify/library-provider');
  const denied = createSpotifyLibraryProvider({
    library: async () => {
      throw Object.assign(new Error('Spotify denied access.'), { status: 403 });
    },
  });
  await assert.rejects(
    denied.page({ kind: 'playlist', id: 'a'.repeat(22), offset: 0 }),
    /Spotify denied browsing\. Reconnect for library permissions/,
  );
  const failing = createSpotifyLibraryProvider({
    library: async () => {
      throw new Error('Spotify is having trouble right now.');
    },
  });
  await assert.rejects(failing.page({ kind: 'songs', offset: 0 }), /having trouble/);
  const full = createSpotifyLibraryProvider({
    library: async () => ({ items: [], total: 120, next: 'more', limit: 50 }),
  });
  assert.equal((await full.page({ kind: 'songs', offset: 50 })).nextOffset, 100);
});

test('Up Next lists the current item, then the queue, without paging', async () => {
  const { createSpotifyLibraryProvider } = require('../src/integrations/spotify/library-provider');
  const song = (n) => ({ uri: `spotify:track:${String(n).repeat(22)}`, name: `Song ${n}` });
  const provider = createSpotifyLibraryProvider({
    library: async (kind) => {
      assert.equal(kind, 'queue');
      return { currently_playing: song(1), queue: [song(2), song(3)] };
    },
  });
  const page = await provider.page({ kind: 'queue', offset: 0 });
  assert.deepEqual(page.items.map((item) => item.track.title), ['Song 1', 'Song 2', 'Song 3']);
  assert.equal(page.nextOffset, null);
  const idle = createSpotifyLibraryProvider({ library: async () => ({ currently_playing: null, queue: [] }) });
  assert.deepEqual((await idle.page({ kind: 'queue', offset: 0 })).items, []);
});

test('adding to the queue sends only a Spotify song or episode', async () => {
  const { SpotifyClient } = require('../src/spotify');
  const client = new SpotifyClient(() => {}, { session: {} });
  const calls = [];
  client.api = async (url, options) => calls.push([url, options?.method]);
  const uri = 'spotify:track:' + 'a'.repeat(22);
  assert.equal(await client.command('queue', { uri }), undefined);
  assert.deepEqual(calls, [[`/me/player/queue?uri=${encodeURIComponent(uri)}`, 'POST']]);
  await assert.rejects(client.command('queue', { uri: 'spotify:local:x' }), /Only Spotify songs/);
  assert.equal(calls.length, 1);
});
