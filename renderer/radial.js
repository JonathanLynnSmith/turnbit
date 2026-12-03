// Move retained labels along a circular path, rather than tweening straight chords.
class RadialCarousel {
  constructor(
    element,
    { activate, reducedMotion, curved = () => true, bow = () => 270 },
  ) {
    Object.assign(this, { element, activate, reducedMotion, curved, bow });
    this.nodes = new Map();
    this.page = null;
    this.position = 0;
    this.target = 0;
    this.frame = 0;
    this.playlistArtwork = new Map();
  }
  stop() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }
  snapTo(index) {
    this.stop();
    this.motion = null;
    this.position = this.target = index;
  }
  animateTo(index) {
    this.stop();
    this.motion = {
      from: this.position,
      to: index,
      start: null,
      duration: 240,
    };
    this.target = index;
  }
  update(page, rows, selected, { resolve = (row) => row, miniIndices } = {}) {
    if (this.page !== page) {
      this.stop();
      this.element.replaceChildren();
      this.nodes.clear();
      this.page = page;
      this.position = selected;
      this.motion = null;
    }
    if (this.motion && this.motion.to !== selected) this.motion = null;
    this.rows = rows;
    this.target = selected;
    this.miniIndices =
      miniIndices || rows.flatMap((row, i) => (row.mini ? [i] : []));
    for (const [i, node] of this.nodes)
      if (i >= rows.length) {
        node.remove();
        this.nodes.delete(i);
      }
    this.reach = Math.max(
      2,
      (this.element.clientHeight / 2 - 56) / this.rowStep(),
    );
    const extent = Math.ceil(this.reach) + 1;
    if (page.libraryKind === 'playlists') {
      this.playlistArtworkFor(rows[selected]?.playlist?.artwork, 'high');
      for (const row of rows) this.playlistArtworkFor(row.playlist?.artwork);
    }
    const low = Math.max(
        0,
        Math.floor(Math.min(this.position, selected)) - extent,
      ),
      high = Math.min(
        rows.length - 1,
        Math.ceil(Math.max(this.position, selected)) + extent,
      );
    // Bound work even on large playlists or a burst of hardware input.
    for (let i = low; i <= high; i++) {
      if (
        Math.abs(i - selected) > extent &&
        Math.abs(i - this.position) > extent
      )
        continue;
      const row = resolve(rows[i], i);
      let node = this.nodes.get(i);
      if (!node) {
        node = document.createElement('button');
        node.type = 'button';
        node.className = 'radial-label';
        node.id = `radial-item-${i}`;
        node.setAttribute('role', 'option');
        node.append(
          document.createElement('span'),
          document.createElement('small'),
        );
        node.onclick = () => {
          if (this.page.kind === 'list') this.activate(i);
        };
        this.nodes.set(i, node);
        this.element.append(node);
      }
      node.title = [row.label, row.detail].filter(Boolean).join(' — ');
      node.classList.toggle('radial-control', !!row.control);
      // Styles mark song rows in Queue Mode and the songs you queued in Up Next.
      node.dataset.action = row.action || '';
      node.toggleAttribute('data-added', !!row.added);
      const label = node.firstChild;
      const key = (row.icon ? row.icon + ':' : '') + row.label;
      if (label.dataset.text !== key) {
        const track = document.createElement('span'),
          text = document.createElement('span'),
          copy = document.createElement('span');
        const icon = () => {
          if (!row.icon) return [];
          if (row.icon === 'playing') {
            const bars = document.createElement('span');
            bars.className = 'eq row-icon-playing';
            bars.dataset.playing = 'true';
            bars.setAttribute('aria-hidden', 'true');
            bars.append(
              ...Array.from({ length: 3 }, () => document.createElement('i')),
            );
            return [bars];
          }
          const el = document.createElement('span');
          el.className = `row-icon row-icon-${row.icon}`;
          el.setAttribute('aria-hidden', 'true');
          return [el];
        };
        text.append(...icon(), row.label);
        copy.append(...icon(), row.label);
        copy.setAttribute('aria-hidden', 'true');
        track.append(text, copy);
        label.replaceChildren(track);
        label.dataset.text = key;
      }
      if (node.children[1].textContent !== (row.detail || ''))
        node.children[1].textContent = row.detail || '';
      this.renderMini(node, row.mini);
      this.renderPlaylistCover(node, row.playlistArt);
      const textWidth = label.firstChild.firstChild.scrollWidth,
        overflow = Math.max(0, textWidth - label.clientWidth);
      label.classList.toggle(
        'scrolling-title',
        overflow > 1 && (i === selected || !!row.mini?.playing),
      );
      label.style.setProperty('--title-travel', `-${textWidth + 32}px`);
      label.style.setProperty(
        '--title-duration',
        `${Math.max(5, (textWidth + 32) / 30)}s`,
      );
      node.disabled = !!row.disabled;
      node.setAttribute('aria-selected', String(i === selected));
      node.tabIndex = i === selected ? 0 : -1;
    }
    this.element.setAttribute(
      'aria-activedescendant',
      `radial-item-${selected}`,
    );
    if (this.reducedMotion()) {
      this.position = selected;
      this.motion = null;
    }
    this.paint();
    if (this.position !== this.target && !this.frame) {
      this.last = performance.now();
      this.frame = requestAnimationFrame((time) => this.tick(time));
    }
  }
  renderMini(node, data) {
    node.classList.toggle('has-mini', !!data);
    let mini = node.querySelector('.radial-mini');
    if (!data) {
      mini?.remove();
      node.removeAttribute('aria-label');
      return;
    }
    if (!mini) {
      mini = document.createElement('div');
      mini.className = 'radial-mini';
      const cover = document.createElement('div');
      cover.className = 'mini-cover';
      const image = document.createElement('img');
      image.alt = '';
      const fallback = document.createElement('span');
      fallback.className = 'turnbit-artwork';
      fallback.setAttribute('aria-hidden', 'true');
      cover.append(image, fallback);
      const info = document.createElement('div');
      info.className = 'mini-info';
      const title = document.createElement('strong'),
        artist = document.createElement('small'),
        track = document.createElement('div'),
        fill = document.createElement('i'),
        times = document.createElement('div');
      track.className = 'mini-progress';
      track.append(fill);
      times.className = 'mini-times';
      times.append(document.createElement('b'), document.createElement('b'));
      info.append(title, artist, track, times);
      mini.append(cover, info);
      node.append(mini);
    }
    const image = mini.querySelector('img');
    window.TurnbitArtwork.setSource(image, data.art);
    const title = mini.querySelector('strong'),
      artist = mini.querySelector('small'),
      artistText = data.artist + (data.playing ? '' : ' · Paused');
    if (title.textContent !== data.title) title.textContent = data.title;
    if (artist.textContent !== artistText) artist.textContent = artistText;
    mini.querySelector('i').style.transform =
      `scaleX(${Math.max(0, Math.min(1, data.ratio))})`;
    const times = mini.querySelector('.mini-times');
    if (times.firstChild.textContent !== data.elapsed)
      times.firstChild.textContent = data.elapsed;
    if (times.lastChild.textContent !== data.total)
      times.lastChild.textContent = data.total;
    node.setAttribute(
      'aria-label',
      `${data.title}, ${data.artist}, ${data.playing ? 'now playing' : 'paused'}, ${data.elapsed} of ${data.total}`,
    );
  }
  playlistArtworkFor(artwork, priority = 'low') {
    if (!artwork) return null;
    const cached = this.playlistArtwork.get(artwork);
    if (cached) return cached;
    const image = new Image();
    image.className = 'playlist-cover';
    image.alt = '';
    image.setAttribute('aria-hidden', 'true');
    image.decoding = 'async';
    image.fetchPriority = priority;
    const entry = { image, status: 'loading', waiters: new Set() };
    this.playlistArtwork.set(artwork, entry);
    image.onload = () => {
      entry.status = 'ready';
      for (const node of entry.waiters)
        if (node.isConnected && node.dataset.playlistArt === artwork)
          this.renderPlaylistCover(node, artwork);
      entry.waiters.clear();
    };
    image.onerror = () => {
      entry.status = 'failed';
      for (const node of entry.waiters)
        if (node.isConnected && node.dataset.playlistArt === artwork)
          this.renderPlaylistCover(node, artwork);
      entry.waiters.clear();
    };
    image.src = artwork;
    if (this.playlistArtwork.size > 60)
      this.playlistArtwork.delete(this.playlistArtwork.keys().next().value);
    return entry;
  }
  renderPlaylistCover(node, artwork) {
    const previous = node.dataset.playlistArt;
    if (previous && previous !== artwork)
      this.playlistArtwork.get(previous)?.waiters.delete(node);
    node.dataset.playlistArt = artwork || '';
    const shown = node.querySelector(':scope > .playlist-cover');
    if (!artwork) {
      node.classList.remove('has-playlist-cover');
      shown?.remove();
      return;
    }
    const entry = this.playlistArtworkFor(artwork, 'high');
    if (entry.status === 'failed') {
      node.classList.remove('has-playlist-cover');
      shown?.remove();
      return;
    }
    node.classList.add('has-playlist-cover');
    if (entry.status === 'loading') {
      shown?.remove();
      entry.waiters.add(node);
      return;
    }
    if (shown !== entry.image) {
      shown?.remove();
      node.append(entry.image);
    }
  }
  tick(time) {
    this.frame = 0;
    const elapsed = Math.min(50, time - this.last);
    this.last = time;
    if (this.motion) {
      const motion = this.motion;
      motion.start ??= time;
      const t = Math.min(1, (time - motion.start) / motion.duration);
      this.position =
        motion.from + (motion.to - motion.from) * (1 - Math.pow(1 - t, 3));
      if (t === 1) {
        this.position = this.target;
        this.motion = null;
      }
    } else
      // Follow direct turns closely; explicit animateTo() transitions retain
      // their own duration for idle/playing-song navigation.
      this.position +=
        (this.target - this.position) * (1 - Math.exp(-elapsed / 35));
    if (Math.abs(this.target - this.position) < 0.002)
      this.position = this.target;
    this.paint();
    if (this.position !== this.target)
      this.frame = requestAnimationFrame((next) => this.tick(next));
  }
  rowStep() {
    return Math.max(54, Math.min(76, this.element.clientHeight * 0.105));
  }
  paint() {
    const height = this.element.clientHeight,
      width = this.element.clientWidth;
    const radiusX = Math.min(this.bow(), width * 0.52),
      radiusY = Math.max(100, height / 2 - 70),
      right = document.body.dataset.edge === 'left';
    // Reserve space on both sides of the richer playback row, while keeping
    // every label on the same oval and the selected row vertically centered.
    const rowY = (i) =>
      i * this.rowStep() +
      this.miniIndices.reduce(
        (extra, mini) => extra + (i > mini ? 48 : i === mini ? 24 : 0),
        0,
      );
    const base = Math.floor(this.position),
      fraction = this.position - base;
    const center = rowY(base) + (rowY(base + 1) - rowY(base)) * fraction;
    for (const [i, node] of this.nodes) {
      // Keep a fixed step between labels; use more labels to fill a taller path.
      const distance = i - this.position,
        depth = Math.abs(distance),
        offset = rowY(i) - center;
      if (depth > this.reach + 0.15) {
        node.style.opacity = 0;
        node.style.pointerEvents = 'none';
        if (Math.abs(i - this.target) > this.reach + 1) {
          node.remove();
          this.nodes.delete(i);
        }
        continue;
      }
      const normalized = Math.min(1, Math.abs(offset) / radiusY);
      // Curved Menu: labels bow along the oval; off, they stay in a straight column at the highlighted row's position.
      const x =
          30 +
          (this.curved()
            ? radiusX * (1 - Math.sqrt(1 - normalized * normalized))
            : 0),
        y = height / 2 + offset;
      node.style.left = right ? 'auto' : x + 'px';
      node.style.right = right ? x + 'px' : 'auto';
      node.style.top = y + 'px';
      node.style.transform = `translateY(-50%) scale(${1.06 - Math.min(depth, 5) * 0.045})`;
      node.style.opacity = Math.max(
        0,
        0.98 * Math.pow(Math.max(0, 1 - depth / (this.reach + 1)), 1.4),
      );
      node.style.pointerEvents = depth < this.reach - 0.3 ? 'auto' : 'none';
      const light = Math.max(0, 1 - depth);
      // Keep glyphs stable while the carousel settles. Interpolating weight
      // with position makes selection look like a delayed switch to bold.
      node.style.setProperty('--light', light);
    }
  }
}
window.RadialCarousel = RadialCarousel;
