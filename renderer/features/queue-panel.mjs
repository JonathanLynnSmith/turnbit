// Queue Mode's side panel: the real queue (playing now, the songs you added, then
// what Spotify carries on with). A song you add flies from its row into its place
// here. Spotify plays added songs before its own, so a new one lands at the end
// of yours without waiting for Spotify to answer.
export function createQueuePanel({ $, api, getState, library }) {
  const panel = $('#queuePanel'),
    list = $('#queuePanelList'),
    live = $('#queuePanelLive');
  let rows = [],
    open = false,
    request = 0;
  const reducedMotion = () =>
    matchMedia('(prefers-reduced-motion: reduce)').matches;

  function item(row, i, fromSpotify, n) {
    const li = document.createElement('li');
    if (row.action === 'queue-header') {
      li.className = 'queue-divider';
      li.textContent = row.label;
      return li;
    }
    li.className = 'queue-song';
    li.toggleAttribute('data-current', i === 0);
    if (i === 0) li.setAttribute('aria-current', 'true');
    li.toggleAttribute('data-added', !!row.added);
    li.toggleAttribute('data-spotify', fromSpotify);
    if (i > 0) li.dataset.n = n;
    const title = document.createElement('span'),
      artist = document.createElement('small');
    title.textContent = row.label;
    artist.textContent = row.detail || '';
    li.append(title, artist);
    // Long names are cut off; the tooltip has them whole.
    li.title = [row.label, row.detail].filter(Boolean).join(' — ');
    return li;
  }
  function draw() {
    let fromSpotify = false,
      n = 0;
    list.replaceChildren(
      ...rows.map((row, i) => {
        if (row.action === 'queue-header') fromSpotify = true;
        else if (i > 0) n++;
        return item(row, i, fromSpotify && row.action !== 'queue-header', n);
      }),
    );
    if (!rows.length) {
      const empty = document.createElement('li');
      empty.className = 'queue-empty';
      empty.textContent = 'Nothing queued';
      list.append(empty);
    }
  }
  async function refresh() {
    const ask = ++request,
      { demo } = getState();
    try {
      const data = demo
        ? library.demoLibrary('queue')
        : await api.library.page({ kind: 'queue', offset: 0 });
      if (ask === request) rows = library.queueRows(data.items || []);
    } catch {
      if (ask === request) rows = [];
    }
    if (ask === request) draw();
  }
  function setOpen(on) {
    // Closing makes the panel inert, which would drop keyboard focus on the floor; hand it back to the menu.
    if (!on && panel.contains(document.activeElement))
      $('#radial [aria-selected="true"]')?.focus();
    open = on;
    panel.dataset.open = String(on);
    panel.inert = !on;
    if (on) refresh();
  }
  // from: where the song's title sits in the menu, for the flight.
  function add(track, label, from) {
    // A refresh still on its way would redraw over the new row.
    request++;
    const lastAdded = rows.findLastIndex((row) => row.added),
      at =
        lastAdded >= 0
          ? lastAdded + 1
          : rows.length && rows[0].action !== 'queue-header'
            ? 1
            : 0;
    rows.splice(at, 0, {
      label,
      action: 'queue-item',
      track,
      added: true,
      detail: track?.artists?.join(', ') || '',
    });
    draw();
    live.textContent = `Added ${label} to the queue, number ${at}`;
    const target = list.children[at];
    target.scrollIntoView({ block: 'nearest' });
    const land = () => {
      target.classList.remove('arriving');
      target.classList.add('landed');
    };
    if (!from || reducedMotion()) return land();
    target.classList.add('arriving');
    const to = target.firstChild.getBoundingClientRect(),
      fly = document.createElement('div');
    fly.className = 'queue-fly';
    fly.textContent = label;
    fly.setAttribute('aria-hidden', 'true');
    document.body.append(fly);
    const size = fly.getBoundingClientRect();
    fly.style.left = `${from.left}px`;
    fly.style.top = `${from.top + from.height / 2 - size.height / 2}px`;
    const dx = to.left - from.left,
      dy = to.top + to.height / 2 - (from.top + from.height / 2);
    fly.animate(
      [
        { transform: 'translate(0, 0) scale(1)', opacity: 0 },
        {
          transform: 'translate(0, -8px) scale(1.06)',
          opacity: 1,
          offset: 0.15,
        },
        { transform: `translate(${dx}px, ${dy}px) scale(0.9)`, opacity: 1 },
      ],
      { duration: 650, easing: 'cubic-bezier(.55,0,.25,1)' },
    ).onfinish = () => {
      fly.remove();
      land();
    };
  }
  return {
    setOpen,
    refresh,
    add,
    get open() {
      return open;
    },
  };
}
