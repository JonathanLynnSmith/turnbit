const test = require('node:test');
const assert = require('node:assert/strict');

// Up Next marks the songs added from turnbit, which Spotify plays before
// continuing on its own, and forgets each one once it starts playing.
test('Up Next marks the songs you added and sets off what Spotify adds', async () => {
  const { createLibraryController } = await import(
    '../renderer/features/library-controller.mjs'
  );
  const library = createLibraryController({
    getState: () => ({ demo: false }),
    createCache: () => ({ clear() {} }),
  });
  const song = (id) => ({
    kind: 'track',
    track: { id, title: id, artists: ['A'] },
  });
  const shape = (rows) =>
    rows.map((row) =>
      row.action === 'queue-header'
        ? `[${row.label}]`
        : row.label + (row.added ? '*' : ''),
    );

  library.noteQueued('b');
  library.noteQueued('c');
  assert.deepEqual(
    shape(
      library.queueRows([
        song('a'),
        song('b'),
        song('c'),
        song('d'),
        song('b'),
      ]),
    ),
    ['a', 'b*', 'c*', '[From Spotify]', 'd', 'b'],
    "a later repeat of a queued song is Spotify's, not yours",
  );

  library.acceptPlayback({ track: { id: 'b' } });
  assert.deepEqual(
    shape(library.queueRows([song('b'), song('c'), song('d')])),
    ['b', 'c*', '[From Spotify]', 'd'],
    'a queued song that starts playing is no longer marked',
  );

  library.clear();
  assert.deepEqual(shape(library.queueRows([song('c'), song('d')])), [
    'c',
    '[From Spotify]',
    'd',
  ]);
});
