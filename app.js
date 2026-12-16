// Breathing Room — a small calm-down companion.
// Content comes from content.json; bookmarks and your own media links live in localStorage.

const LS = {
  bookmarks: 'br.bookmarks',
  media: 'br.media',
  volumes: 'br.volumes',
  checkins: 'br.checkins',
  plan: 'br.plan',
  settings: 'br.settings',
};

const store = {
  read(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  },
  write(key, value) { localStorage.setItem(key, JSON.stringify(value)); },
};

const state = {
  content: null,
  bookmarks: new Set(store.read(LS.bookmarks, [])),
  customMedia: store.read(LS.media, []),
  volumes: store.read(LS.volumes, {}),
  checkins: store.read(LS.checkins, []),
  plan: { signs: [], helps: [], people: [], note: '', ...store.read(LS.plan, {}) },
  settings: { voice: false, ...store.read(LS.settings, {}) },
  index: new Map(), // id -> { type, item }
  filters: { exercises: 'All', media: 'All' },
};

// ---------- tiny DOM helper (always uses textContent, so user input is safe) ----------
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'style') node.style.cssText = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}
const $ = (sel) => document.querySelector(sel);
const svg = (path, viewBox = '0 0 24 24') => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', viewBox);
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = path;
  return s;
};
const ICON = {
  bookmark: '<path d="M6 3.5h12a1 1 0 0 1 1 1V21l-7-4.5L5 21V4.5a1 1 0 0 1 1-1z"/>',
  play: '<path d="M7 4.5v15l13-7.5z"/>',
  pause: '<path d="M6 4h4.5v16H6zM13.5 4H18v16h-4.5z"/>',
};

// ---------- content ----------
async function loadContent() {
  const res = await fetch('content.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error(`content.json: ${res.status}`);
  return res.json();
}

function buildIndex() {
  state.index.clear();
  const c = state.content;
  c.breathing.forEach((item) => state.index.set(item.id, { type: 'breathing', item }));
  c.exercises.forEach((item) => state.index.set(item.id, { type: 'exercise', item }));
  c.sounds.forEach((item) => state.index.set(item.id, { type: 'sound', item }));
  allMedia().forEach((item) => state.index.set(item.id, { type: 'media', item }));
}
const allMedia = () => [...(state.content.media || []), ...state.customMedia];

// ---------- bookmarks ----------
function toggleBookmark(id) {
  state.bookmarks.has(id) ? state.bookmarks.delete(id) : state.bookmarks.add(id);
  store.write(LS.bookmarks, [...state.bookmarks]);
  document.querySelectorAll(`[data-bookmark="${CSS.escape(id)}"]`).forEach((b) => {
    b.setAttribute('aria-pressed', state.bookmarks.has(id));
  });
  renderSaved();
}

function bookmarkButton(id, title) {
  const on = state.bookmarks.has(id);
  return el('button', {
    class: 'bookmark', type: 'button', 'data-bookmark': id, 'aria-pressed': on,
    'aria-label': `Bookmark ${title}`, title: 'Bookmark',
    onclick: (e) => { e.stopPropagation(); toggleBookmark(id); },
  }, svg(ICON.bookmark));
}

// ---------- cards ----------
const KIND_LABEL = { breathing: 'Breathing', exercise: 'Exercise', sound: 'Sound', media: 'Media' };

function card(id) {
  const entry = state.index.get(id);
  if (!entry) return null;
  const { type, item } = entry;
  if (type === 'sound') return soundCard(item);

  const meta = [];
  if (type === 'breathing') meta.push(`${item.phases.map((p) => p.secs).join('-')} rhythm`);
  if (type === 'exercise' && item.minutes) meta.push(`~${item.minutes} min`);
  if (type === 'media') meta.push(item.kind === 'music' ? 'Music' : item.kind === 'video' ? 'Video' : 'Link');

  const yt = type === 'media' ? parseYouTube(item.url) : null;
  if (yt?.list) meta.push('Playlist');
  const open = () => openItem(id);

  return el('article', { class: `card ${type}` },
    yt && (yt.video
      ? el('div', { class: 'thumb', style: `background-image:url(https://i.ytimg.com/vi/${yt.video}/hqdefault.jpg)` })
      : el('div', { class: 'thumb playlist' }, el('span', {}, '▶ Playlist'))),
    el('span', { class: 'kind' }, KIND_LABEL[type], meta.length ? ` · ${meta.join(' · ')}` : ''),
    el('h3', {}, item.title),
    item.summary && el('p', {}, item.summary),
    item.tags?.length && el('div', { class: 'tags' }, item.tags.map((t) => el('span', { class: 'tag' }, t))),
    el('div', { class: 'actions' },
      el('button', { class: 'primary-btn', type: 'button', onclick: open },
        type === 'media' ? (yt ? 'Play' : 'Open ↗') : 'Start'),
      item.custom && el('button', {
        class: 'icon-btn', type: 'button', onclick: () => removeMedia(item.id),
      }, 'Remove'),
    ),
    bookmarkButton(id, item.title),
  );
}

function openItem(id) {
  const { type, item } = state.index.get(id);
  if (type === 'breathing') openBreathing(item);
  else if (type === 'exercise') openExercise(item);
  else if (type === 'media') openMedia(item);
}

function renderGrid(container, ids, emptyText) {
  container.dataset.empty = emptyText;
  container.replaceChildren(...ids.map(card).filter(Boolean));
}

function renderFilters(container, key, values, onChange) {
  const opts = ['All', ...values];
  if (values.length < 2) { container.replaceChildren(); return; }
  container.replaceChildren(...opts.map((v) => el('button', {
    type: 'button', class: state.filters[key] === v ? 'active' : '',
    onclick: () => { state.filters[key] = v; onChange(); },
  }, v)));
}

// ---------- sections ----------
function renderNow() {
  const h = new Date().getHours();
  $('#greeting').textContent = h < 5 ? 'Late night. Be gentle with yourself.'
    : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  const picks = state.content.quickPicks || ['breath-sigh', 'ex-54321', 'snd-rain', 'breath-478'];
  renderGrid($('#quick-picks'), picks.filter((id) => state.index.has(id)), '');
  renderNowSaved();
  renderCheckin();
  $('#now-plan').hidden = !planHasContent();
}
function renderNowSaved() {
  renderGrid($('#now-saved'), [...state.bookmarks].filter((id) => state.index.has(id)).slice(0, 6),
    'Tap the bookmark icon on anything that helps you, and it will show up here.');
}

let affirmationIdx = -1;
function nextAffirmation() {
  const list = state.content.affirmations || [];
  if (!list.length) return;
  let i;
  do { i = Math.floor(Math.random() * list.length); } while (list.length > 1 && i === affirmationIdx);
  affirmationIdx = i;
  $('#affirmation').textContent = list[i];
}

function renderBreathing() {
  renderGrid($('#breathing-list'), state.content.breathing.map((b) => b.id), 'No breathing patterns yet.');
}

function renderExercises() {
  const tags = [...new Set(state.content.exercises.flatMap((e) => e.tags || []))];
  renderFilters($('#exercise-filters'), 'exercises', tags, renderExercises);
  const f = state.filters.exercises;
  const ids = state.content.exercises.filter((e) => f === 'All' || e.tags?.includes(f)).map((e) => e.id);
  renderGrid($('#exercise-list'), ids, 'No exercises match.');
}

function renderSounds() {
  renderGrid($('#sound-list'), state.content.sounds.map((s) => s.id), 'No sounds yet.');
}

function renderMedia() {
  const media = allMedia();
  const kinds = { video: 'Videos', music: 'Music', other: 'Other' };
  const facets = [...new Set([
    ...media.map((m) => kinds[m.kind]).filter(Boolean),
    ...media.flatMap((m) => m.tags || []),
  ])];
  renderFilters($('#media-filters'), 'media', facets, renderMedia);
  const f = state.filters.media;
  const ids = media.filter((m) => f === 'All' || kinds[m.kind] === f || m.tags?.includes(f)).map((m) => m.id);
  renderGrid($('#media-list'), ids,
    'Nothing here yet. Add a guided meditation, a calming playlist or a video that helps you.');
}

function renderSaved() {
  const ids = [...state.bookmarks].filter((id) => state.index.has(id));
  renderGrid($('#saved-list'), ids, 'No bookmarks yet. Tap the bookmark icon on any card to keep it here.');
  renderNowSaved();
  syncSoundCards();
}

function renderAll() {
  buildIndex();
  renderPlan();
  renderHistory();
  renderNow();
  renderBreathing();
  renderExercises();
  renderSounds();
  renderMedia();
  renderSaved();
  syncSoundCards();
}

// ---------- tabs ----------
const TABS = ['now', 'breathe', 'exercises', 'sounds', 'media', 'saved', 'me'];
const currentTab = () => (TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'now');
function showTab() {
  const tab = currentTab();
  document.querySelectorAll('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== tab; });
  document.querySelectorAll('.tabs a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
  if (tab === 'now') { renderNow(); nextAffirmation(); }
  window.scrollTo({ top: 0 });
}

// ---------- player dialog ----------
const player = $('#player');
let cleanups = [];
function openPlayer(...children) {
  runCleanups();
  endSession();
  stopSpeaking();
  $('#player-body').replaceChildren(...children);
  if (!player.open) player.showModal();
}
function runCleanups() { cleanups.forEach((fn) => fn()); cleanups = []; }
function later(fn, ms) { const t = setTimeout(fn, ms); cleanups.push(() => clearTimeout(t)); return t; }
function every(fn, ms) { const t = setInterval(fn, ms); cleanups.push(() => clearInterval(t)); return t; }
player.addEventListener('close', () => {
  runCleanups();
  endSession();
  stopSpeaking();
  $('#player-body').replaceChildren();
});
$('#player-close').addEventListener('click', () => player.close());
player.addEventListener('click', (e) => { if (e.target === player) player.close(); }); // backdrop

// Breathing
function openBreathing(pattern, { minutes = 3, next } = {}) {
  const circle = el('div', { class: 'breath-circle' });
  const phaseLabel = el('strong', {}, 'Get comfortable');
  const count = el('span', {}, '');
  const status = el('p', { class: 'muted', style: 'text-align:center;margin:.5rem 0 1rem' }, '');
  const durations = [1, 3, 5, 0];
  const seg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Session length' });
  let chosen = minutes;

  const renderSeg = () => seg.replaceChildren(...durations.map((m) => el('button', {
    type: 'button', class: m === chosen ? 'active' : '',
    onclick: () => { chosen = m; renderSeg(); start(); },
  }, m ? `${m} min` : '∞')));

  const finish = () => {
    circle.style.transitionDuration = '2s';
    circle.style.transform = 'scale(.45)';
    phaseLabel.textContent = 'Well done';
    count.textContent = '';
    speak('Well done. Notice how you feel now.');
    const nextItem = next && state.index.get(next)?.item;
    status.replaceChildren('Notice how you feel now, without judging it.',
      afterRating(),
      el('div', { class: 'player-row', style: 'margin-top:1rem' },
        nextItem && el('button', { class: 'primary-btn', type: 'button', onclick: () => openItem(next) }, `Next: ${nextItem.title} →`),
        planHasContent() && el('a', { class: 'ghost-btn', href: '#me', onclick: () => player.close() }, 'Open my plan')));
  };

  const start = () => {
    runCleanups();
    status.textContent = '';
    const endAt = chosen ? Date.now() + chosen * 60_000 : Infinity;
    let i = 0;
    let breaths = 0;
    const runPhase = () => {
      const phase = pattern.phases[i];
      if (i === 0) {
        if (Date.now() >= endAt) return finish();
        breaths++;
        status.textContent = chosen
          ? `Breath ${breaths} · ${Math.max(0, Math.ceil((endAt - Date.now()) / 60_000))} min left`
          : `Breath ${breaths}`;
      }
      circle.style.transitionDuration = `${phase.secs}s`;
      circle.style.transform = `scale(${0.45 + 0.55 * phase.scale})`;
      phaseLabel.textContent = phase.label;
      speak(phase.label);
      let left = phase.secs;
      count.textContent = left;
      const tick = every(() => { left--; if (left > 0) count.textContent = left; }, 1000);
      later(() => { clearInterval(tick); i = (i + 1) % pattern.phases.length; runPhase(); }, phase.secs * 1000);
    };
    phaseLabel.textContent = 'Get ready';
    count.textContent = '';
    circle.style.transitionDuration = '1.5s';
    circle.style.transform = 'scale(.45)';
    later(runPhase, 1800);
  };

  renderSeg();
  openPlayer(
    el('div', { class: 'player-head' }, el('h2', {}, pattern.title), el('p', {}, pattern.summary)),
    beforeRating(),
    el('div', { class: 'breath-stage' }, el('div', { class: 'breath-ring' }), circle,
      el('div', { class: 'breath-label', 'aria-live': 'polite' }, phaseLabel, count)),
    status,
    el('div', { class: 'player-row' }, seg, voiceToggle(), bookmarkButtonInline(pattern)),
  );
  beginSession(pattern.id);
  start();
}

function bookmarkButtonInline(item) {
  const b = bookmarkButton(item.id, item.title);
  b.style.position = 'static';
  return b;
}

// Exercises
function openExercise(ex) {
  let i = 0;
  const bar = el('div');
  const text = el('p', { class: 'step-text', 'aria-live': 'polite' });
  const inputs = el('div', { class: 'step-inputs' });
  const timer = el('div', { class: 'step-timer' });
  const back = el('button', { class: 'ghost-btn', type: 'button', onclick: () => go(i - 1) }, '← Back');
  let finished = false;
  const fwd = el('button', { class: 'primary-btn', type: 'button', onclick: () => (finished ? player.close() : go(i + 1)) }, 'Next →');
  const answers = {}; // kept in memory only while the exercise is open

  const go = (n) => {
    saveAnswers();
    runCleanups();
    if (n >= ex.steps.length) return done();
    i = Math.max(0, n);
    const step = ex.steps[i];
    bar.style.width = `${((i + 1) / ex.steps.length) * 100}%`;
    text.textContent = step.text;
    speak(step.text);
    inputs.replaceChildren(...Array.from({ length: step.input || 0 }, (_, k) =>
      el('input', { 'aria-label': `Answer ${k + 1}`, placeholder: step.input > 1 ? `${k + 1}.` : 'Write here…', value: answers[`${i}.${k}`] || '' })));
    inputs.querySelector('input')?.focus();
    back.disabled = i === 0;
    fwd.textContent = i === ex.steps.length - 1 ? 'Finish' : 'Next →';
    timer.textContent = '';
    if (step.secs) {
      let left = step.secs;
      timer.textContent = `${left}s`;
      every(() => { left--; timer.textContent = left > 0 ? `${left}s` : ''; }, 1000);
      later(() => go(i + 1), step.secs * 1000);
    }
  };
  const saveAnswers = () => inputs.querySelectorAll('input').forEach((inp, k) => { answers[`${i}.${k}`] = inp.value; });
  const done = () => {
    bar.style.width = '100%';
    finished = true;
    text.textContent = 'Done. Take a moment to notice how you feel.';
    speak(text.textContent);
    inputs.replaceChildren(afterRating());
    timer.textContent = '';
    fwd.textContent = 'Close';
    back.disabled = true;
  };

  openPlayer(
    el('div', { class: 'player-head' }, el('h2', {}, ex.title), el('p', {}, ex.summary)),
    beforeRating(),
    el('div', { class: 'step-progress' }, bar),
    text, inputs, timer,
    el('div', { class: 'player-row', style: 'margin-top:1rem' }, back, fwd, voiceToggle(), bookmarkButtonInline(ex)),
  );
  beginSession(ex.id);
  go(0);
}

// Media
// Returns { video, list } for YouTube links (either may be null), or null for anything else.
function parseYouTube(url) {
  const safe = (v) => (v && /^[\w-]+$/.test(v) ? v : null);
  try {
    const u = new URL(url);
    const list = safe(u.searchParams.get('list'));
    if (u.hostname === 'youtu.be') {
      const video = safe(u.pathname.slice(1));
      return video || list ? { video, list } : null;
    }
    if (/(^|\.)youtube(-nocookie)?\.com$/.test(u.hostname)) {
      const m = u.pathname.match(/^\/(embed|shorts|live)\/([\w-]{6,})/);
      const video = safe(u.searchParams.get('v')) || (m && m[2] !== 'videoseries' ? m[2] : null);
      if (video || list) return { video, list };
    }
  } catch { /* not a URL */ }
  return null;
}

function youTubeEmbed({ video, list }) {
  const params = new URLSearchParams({ autoplay: '1', rel: '0' });
  if (list) params.set('list', list);
  return `https://www.youtube-nocookie.com/embed/${video || 'videoseries'}?${params}`;
}

function openMedia(item) {
  const yt = parseYouTube(item.url);
  if (!yt) { window.open(item.url, '_blank', 'noopener'); return; }
  openPlayer(
    el('div', { class: 'player-head' }, el('h2', {}, item.title)),
    el('iframe', {
      class: 'video-frame', src: youTubeEmbed(yt),
      allow: 'autoplay; encrypted-media; picture-in-picture', allowfullscreen: true, title: item.title,
    }),
    el('div', { class: 'player-row', style: 'margin-top:1rem' }, bookmarkButtonInline(item)),
  );
}

$('#add-media').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const item = {
    id: `my-${Date.now().toString(36)}`,
    title: f.get('title').trim(),
    url: f.get('url').trim(),
    kind: f.get('kind'),
    tags: f.get('tags').split(',').map((t) => t.trim()).filter(Boolean),
    custom: true,
  };
  state.customMedia.unshift(item);
  store.write(LS.media, state.customMedia);
  e.target.reset();
  renderAll();
});

function removeMedia(id) {
  if (!confirm('Remove this from your library?')) return;
  state.customMedia = state.customMedia.filter((m) => m.id !== id);
  store.write(LS.media, state.customMedia);
  state.bookmarks.delete(id);
  store.write(LS.bookmarks, [...state.bookmarks]);
  renderAll();
}

// ---------- sound engine (Web Audio, no files needed) ----------
const audio = { ctx: null, master: null, buffers: {}, active: new Map(), timer: null, timerEnd: 0 };

function ctx() {
  if (!audio.ctx) {
    audio.ctx = new (window.AudioContext || window.webkitAudioContext)();
    audio.master = audio.ctx.createGain();
    audio.master.connect(audio.ctx.destination);
  }
  if (audio.ctx.state === 'suspended') audio.ctx.resume();
  return audio.ctx;
}

function noise(type) {
  if (audio.buffers[type]) return audio.buffers[type];
  const c = ctx();
  const len = c.sampleRate * 8;
  const buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (type === 'white') d[i] = w * 0.35;
      else if (type === 'pink') {
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.09;
        b6 = w * 0.115926;
      } else { // brown
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3;
      }
    }
    // crossfade the loop seam so it doesn't click
    const fade = Math.floor(c.sampleRate * 0.5);
    for (let i = 0; i < fade; i++) {
      const t = i / fade;
      d[i] = d[i] * t + d[len - fade + i] * (1 - t);
    }
  }
  audio.buffers[type] = buf;
  return buf;
}

function lfo(c, freq, depth, target) {
  const o = c.createOscillator();
  const g = c.createGain();
  o.frequency.value = freq;
  g.gain.value = depth;
  o.connect(g).connect(target);
  o.start();
  return o;
}

function source(c, type) {
  const s = c.createBufferSource();
  s.buffer = noise(type);
  s.loop = true;
  s.loopStart = 0;
  s.loopEnd = s.buffer.duration - 0.5; // tail is crossfaded into the head
  s.start(0, Math.random() * 7);
  return s;
}

const GENERATORS = {
  rain(c, out) {
    const s = source(c, 'pink');
    const hp = new BiquadFilterNode(c, { type: 'highpass', frequency: 400 });
    const lp = new BiquadFilterNode(c, { type: 'lowpass', frequency: 7000 });
    s.connect(hp).connect(lp).connect(out);
    return [s];
  },
  ocean(c, out) {
    const s = source(c, 'brown');
    const lp = new BiquadFilterNode(c, { type: 'lowpass', frequency: 600, Q: 0.5 });
    const swell = new GainNode(c, { gain: 0.55 });
    s.connect(lp).connect(swell).connect(out);
    return [s, lfo(c, 0.09, 0.45, swell.gain), lfo(c, 0.09, 350, lp.frequency)];
  },
  brown(c, out) {
    const s = source(c, 'brown');
    const lp = new BiquadFilterNode(c, { type: 'lowpass', frequency: 500 });
    s.connect(lp).connect(out);
    return [s];
  },
  wind(c, out) {
    const s = source(c, 'white');
    const bp = new BiquadFilterNode(c, { type: 'bandpass', frequency: 600, Q: 0.9 });
    const gust = new GainNode(c, { gain: 0.6 });
    s.connect(bp).connect(gust).connect(out);
    return [s, lfo(c, 0.06, 380, bp.frequency), lfo(c, 0.11, 0.35, gust.gain)];
  },
  drone(c, out) {
    const lp = new BiquadFilterNode(c, { type: 'lowpass', frequency: 900 });
    const breath = new GainNode(c, { gain: 0.7 });
    lp.connect(breath).connect(out);
    const nodes = [lfo(c, 0.05, 0.25, breath.gain)];
    [110, 164.81, 220, 277.18, 329.63].forEach((f, k) => {
      const o = new OscillatorNode(c, { type: k % 2 ? 'triangle' : 'sine', frequency: f });
      const g = new GainNode(c, { gain: 0.09 });
      o.connect(g).connect(lp);
      o.start();
      nodes.push(o, lfo(c, 0.03 + k * 0.017, 6, o.detune));
    });
    return nodes;
  },
};

function playSound(item) {
  const c = ctx();
  const out = new GainNode(c, { gain: 0 });
  out.connect(audio.master);
  const nodes = GENERATORS[item.generator](c, out);
  const vol = state.volumes[item.id] ?? 0.6;
  audio.master.gain.cancelScheduledValues(c.currentTime);
  audio.master.gain.setTargetAtTime(1, c.currentTime, 0.1);
  out.gain.setTargetAtTime(vol, c.currentTime, 0.8);
  audio.active.set(item.id, { out, nodes });
  ensureSleepTimer();
  syncSoundCards();
}

function stopSound(id, fade = 0.3) {
  const a = audio.active.get(id);
  if (!a) return;
  audio.active.delete(id);
  const t = audio.ctx.currentTime;
  a.out.gain.setTargetAtTime(0, t, fade);
  setTimeout(() => { a.nodes.forEach((n) => { try { n.stop(); } catch {} }); a.out.disconnect(); }, fade * 6000);
  if (!audio.active.size) clearSleepTimer();
  syncSoundCards();
}
const stopAll = (fade) => [...audio.active.keys()].forEach((id) => stopSound(id, fade));

function setVolume(id, v) {
  state.volumes[id] = v;
  store.write(LS.volumes, state.volumes);
  const a = audio.active.get(id);
  if (a) a.out.gain.setTargetAtTime(v, audio.ctx.currentTime, 0.1);
  document.querySelectorAll(`.sound[data-id="${CSS.escape(id)}"] input[type=range]`).forEach((r) => { r.value = v; });
}

function soundCard(item) {
  const btn = el('button', {
    class: 'play', type: 'button', 'aria-label': `Play ${item.title}`,
    onclick: () => (audio.active.has(item.id) ? stopSound(item.id) : playSound(item)),
  }, svg(ICON.play));
  const range = el('input', {
    type: 'range', min: 0, max: 1, step: 0.01, value: state.volumes[item.id] ?? 0.6,
    'aria-label': `${item.title} volume`,
    oninput: (e) => setVolume(item.id, Number(e.target.value)),
  });
  return el('article', { class: 'card sound', 'data-id': item.id },
    el('span', { class: 'kind' }, 'Sound ', el('span', { class: 'wave' }, el('i'), el('i'), el('i'))),
    el('h3', {}, item.title),
    el('p', {}, item.summary),
    el('div', { class: 'actions' }, btn, range),
    bookmarkButton(item.id, item.title),
  );
}

function syncSoundCards() {
  document.querySelectorAll('.card.sound').forEach((cardEl) => {
    const on = audio.active.has(cardEl.dataset.id);
    cardEl.classList.toggle('playing', on);
    const b = cardEl.querySelector('.play');
    b.replaceChildren(svg(on ? ICON.pause : ICON.play));
    b.setAttribute('aria-label', `${on ? 'Pause' : 'Play'} ${cardEl.querySelector('h3').textContent}`);
  });
}

function ensureSleepTimer() {
  const mins = Number($('#sleep-timer').value);
  if (!mins || audio.timer || !audio.active.size) return updateTimerStatus();
  audio.timerEnd = Date.now() + mins * 60_000;
  audio.timer = setInterval(() => {
    const left = audio.timerEnd - Date.now();
    if (left <= 0) {
      audio.master.gain.setTargetAtTime(0, audio.ctx.currentTime, 8); // ~30s gentle fade
      const t = setTimeout(() => stopAll(0.05), 30_000);
      clearSleepTimer();
      audio.fadeTimeout = t;
    }
    updateTimerStatus();
  }, 1000);
  updateTimerStatus();
}
function clearSleepTimer() {
  clearInterval(audio.timer);
  audio.timer = null;
  updateTimerStatus();
}
function updateTimerStatus() {
  const s = $('#timer-status');
  if (!audio.timer) { s.textContent = ''; return; }
  const left = Math.max(0, audio.timerEnd - Date.now());
  const m = Math.floor(left / 60_000);
  const sec = Math.floor((left % 60_000) / 1000);
  s.textContent = `Fading out in ${m}:${String(sec).padStart(2, '0')}`;
}
$('#sleep-timer').addEventListener('change', () => { clearSleepTimer(); ensureSleepTimer(); });
$('#stop-all').addEventListener('click', () => { clearTimeout(audio.fadeTimeout); stopAll(); });

// ---------- export / import / sync ----------
const exportData = ({ history = true } = {}) => ({
  v: 1,
  bookmarks: [...state.bookmarks], media: state.customMedia, volumes: state.volumes,
  plan: state.plan, settings: state.settings,
  ...(history ? { checkins: state.checkins } : {}),
});

// Adds everything from `data` that this device doesn't have yet. Never deletes.
function mergeData(data) {
  if (!data || typeof data !== 'object') throw new Error('Not Breathing Room data');
  if (Array.isArray(data.bookmarks)) state.bookmarks = new Set([...state.bookmarks, ...data.bookmarks.filter((b) => typeof b === 'string')]);
  if (Array.isArray(data.media)) {
    const have = new Set(state.customMedia.map((m) => m.id));
    state.customMedia.push(...data.media.filter((m) => m?.id && typeof m.url === 'string' && !have.has(m.id)));
  }
  if (data.volumes && typeof data.volumes === 'object') state.volumes = { ...data.volumes, ...state.volumes };
  if (Array.isArray(data.checkins)) {
    const have = new Set(state.checkins.map((c) => c.ts));
    state.checkins.push(...data.checkins.filter((c) => c?.ts && !have.has(c.ts)));
    state.checkins.sort((a, b) => a.ts - b.ts);
  }
  if (data.plan && typeof data.plan === 'object') {
    for (const k of ['signs', 'helps']) {
      if (!Array.isArray(data.plan[k])) continue;
      const have = new Set(state.plan[k].map((t) => t.toLowerCase()));
      state.plan[k].push(...data.plan[k].filter((t) => typeof t === 'string' && !have.has(t.toLowerCase())));
    }
    if (Array.isArray(data.plan.people)) {
      const key = (p) => `${p.name}|${p.phone}`.toLowerCase();
      const have = new Set(state.plan.people.map(key));
      state.plan.people.push(...data.plan.people.filter((p) => p?.name && !have.has(key(p))));
    }
    const note = typeof data.plan.note === 'string' ? data.plan.note.trim() : '';
    if (note && !state.plan.note.includes(note)) state.plan.note = state.plan.note.trim() ? `${state.plan.note.trim()}\n\n${note}` : note;
  }
  store.write(LS.bookmarks, [...state.bookmarks]);
  store.write(LS.media, state.customMedia);
  store.write(LS.volumes, state.volumes);
  store.write(LS.checkins, state.checkins);
  savePlan();
  renderAll();
}

function summarize(data) {
  const n = (x) => (Array.isArray(x) ? x.length : 0);
  const planItems = n(data.plan?.signs) + n(data.plan?.helps) + n(data.plan?.people) + (data.plan?.note?.trim() ? 1 : 0);
  return [
    [n(data.bookmarks), 'bookmark'], [n(data.media), 'link'], [planItems, 'plan item'], [n(data.checkins), 'check-in'],
  ].filter(([c]) => c).map(([c, w]) => `${c} ${w}${c === 1 ? '' : 's'}`).join(', ') || 'nothing new';
}

$('#export-data').addEventListener('click', () => {
  const a = el('a', {
    href: URL.createObjectURL(new Blob([JSON.stringify(exportData(), null, 2)], { type: 'application/json' })),
    download: 'breathing-room-data.json',
  });
  a.click();
  URL.revokeObjectURL(a.href);
});
$('#import-data').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    mergeData(JSON.parse(await file.text()));
    flash('#sync-status', 'Imported.');
  } catch {
    alert("That file couldn't be read.");
  }
  e.target.value = '';
});

// Sync links carry the data in the #fragment, which browsers never send to the server.
const b64url = {
  encode(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },
  decode(str) {
    const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  },
};
const canCompress = typeof CompressionStream === 'function';
const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

async function makeSyncLink(opts) {
  const json = new TextEncoder().encode(JSON.stringify(exportData(opts)));
  const payload = canCompress ? `1.${b64url.encode(await pipe(json, new CompressionStream('deflate-raw')))}` : `0.${b64url.encode(json)}`;
  return `${location.origin}${location.pathname}#sync=${payload}`;
}

async function readSyncLink(text) {
  const m = String(text).match(/#sync=([01])\.([\w-]+)/);
  if (!m) throw new Error('Not a sync link');
  let bytes = b64url.decode(m[2]);
  if (m[1] === '1') bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
  return JSON.parse(new TextDecoder().decode(bytes));
}

function flash(sel, msg) {
  const n = $(sel);
  if (!n) return;
  n.textContent = msg;
  setTimeout(() => { if (n.textContent === msg) n.textContent = ''; }, 6000);
}

async function openSendDialog() {
  const { qrSvg } = await import('./qr.js');
  const includeHistory = el('input', { type: 'checkbox', checked: true });
  const qr = el('div', { class: 'qr' });
  const note = el('p', { class: 'muted', style: 'text-align:center' });
  const copyBtn = el('button', { class: 'primary-btn', type: 'button' }, 'Copy link');
  const shareBtn = navigator.share && el('button', { class: 'ghost-btn', type: 'button' }, 'Share… (AirDrop)');
  let link = '';

  const refresh = async () => {
    link = await makeSyncLink({ history: includeHistory.checked });
    const svgText = qrSvg(link);
    if (svgText) {
      qr.innerHTML = svgText;
      note.textContent = 'Scan with your iPhone camera, or copy the link and paste it on the other device.';
    } else {
      qr.replaceChildren(el('p', { class: 'muted' }, 'Too much data for a QR code.'));
      note.textContent = 'Turn off history, or use Copy link / Share instead.';
    }
  };
  includeHistory.addEventListener('change', refresh);
  copyBtn.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(link); copyBtn.textContent = 'Copied ✓'; } catch { prompt('Copy this link:', link); }
    setTimeout(() => { copyBtn.textContent = 'Copy link'; }, 2500);
  });
  shareBtn?.addEventListener('click', () => navigator.share({ title: 'Breathing Room sync', url: link }).catch(() => {}));

  openPlayer(
    el('div', { class: 'player-head' }, el('h2', {}, 'Send to your other device'),
      el('p', {}, 'This link carries your bookmarks, links and plan. Only send it to yourself.')),
    el('label', { class: 'check-row' }, includeHistory, ' Include my feelings history'),
    qr, note,
    el('div', { class: 'player-row' }, copyBtn, shareBtn),
  );
  await refresh();
}

async function receive(text) {
  let data;
  try { data = await readSyncLink(text); } catch {
    alert("That doesn't look like a Breathing Room sync link.");
    return;
  }
  const add = el('button', {
    class: 'primary-btn', type: 'button',
    onclick: () => {
      try { mergeData(data); } catch { alert("That link couldn't be read."); return; }
      player.close();
      location.hash = '#me';
      flash('#sync-status', 'Added from your other device ✓');
    },
  }, 'Add to this device');
  openPlayer(
    el('div', { class: 'player-head' }, el('h2', {}, 'Add from your other device?'),
      el('p', {}, `This link has ${summarize(data)}. Anything already here stays; nothing gets deleted.`)),
    el('div', { class: 'player-row', style: 'margin-top:1.5rem' },
      add, el('button', { class: 'ghost-btn', type: 'button', onclick: () => player.close() }, 'Cancel')),
  );
}

$('#send-sync').addEventListener('click', openSendDialog);
$('#receive-sync').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = e.target.elements.link;
  receive(input.value.trim());
  input.value = '';
});
$('#paste-sync')?.addEventListener('click', async () => {
  try { receive(await navigator.clipboard.readText()); } catch { $('#receive-sync input').focus(); }
});



// ---------- check-ins & before/after ratings ----------
const LEVELS = ['Calm', 'Okay', 'Uneasy', 'Anxious', 'Overwhelmed'];

function ratingRow(question, onPick, initial = null) {
  const chips = el('div', { class: 'rating-chips', role: 'group', 'aria-label': question });
  const draw = (picked) => chips.replaceChildren(...LEVELS.map((name, k) => el('button', {
    type: 'button', class: `lvl lvl-${k + 1}`, 'aria-pressed': picked === k + 1,
    onclick: () => { onPick(k + 1); draw(k + 1); },
  }, name)));
  draw(initial);
  return el('div', { class: 'rating' }, el('span', { class: 'rating-q' }, question), chips);
}

function logEntry(entry) {
  state.checkins.push({ ts: Date.now(), ...entry });
  store.write(LS.checkins, state.checkins);
  renderHistory();
}

// A "session" is one breathing pattern or exercise opened in the player.
let session = null;
function beginSession(itemId) { session = { itemId, before: null, after: null }; }
function endSession() {
  if (session && (session.before || session.after)) logEntry({ kind: 'session', ...session });
  session = null;
}
const beforeRating = () => ratingRow('How do you feel right now? (optional)', (v) => { if (session) session.before = v; });
const afterRating = () => ratingRow('And now?', (v) => { if (session) session.after = v; });

const CHECKIN_REPLY = {
  1: ["Glad to hear it. Bookmark what's working so it's easy to find again.", null],
  2: ['Okay is good. A few slow breaths can help keep it that way.', 'breath-coherent'],
  3: ["Let's take the edge off with a couple of long exhales.", 'breath-sigh'],
  4: ['Try this quick reset. It works on your body first, then your thoughts.', 'ex-cold'],
  5: ["You're not alone in this, and it will pass. Start here:", 'sos'],
};

function renderCheckin() {
  const box = $('#checkin');
  const reply = el('div', { class: 'checkin-reply', 'aria-live': 'polite' });
  const onPick = (level) => {
    const last = state.checkins.at(-1);
    if (last?.kind === 'checkin' && Date.now() - last.ts < 5 * 60_000) { // changed their mind: update
      last.level = level;
      store.write(LS.checkins, state.checkins);
      renderHistory();
    } else {
      logEntry({ kind: 'checkin', level });
    }
    const [msg, action] = CHECKIN_REPLY[level];
    const item = action && action !== 'sos' && state.index.get(action)?.item;
    reply.replaceChildren(el('p', {}, msg), el('div', { class: 'player-row', style: 'justify-content:flex-start' },
      action === 'sos' && el('button', { class: 'primary-btn', type: 'button', onclick: () => $('#sos').click() }, 'Start calming breath'),
      item && el('button', { class: 'primary-btn', type: 'button', onclick: () => openItem(action) }, item.title),
      level >= 4 && planHasContent() && el('a', { class: 'ghost-btn', href: '#me' }, 'Open my plan')));
  };
  box.replaceChildren(el('h2', {}, 'How are you feeling right now?'), ratingRow('Pick one', onPick), reply);
}

function renderHistory() {
  const box = $('#history');
  if (!box) return;
  const entries = state.checkins;
  if (!entries.length) {
    box.replaceChildren(el('p', { class: 'muted' },
      'Nothing yet. Check in on the Now tab, or rate how you feel before and after an exercise, and your history will show up here.'));
    return;
  }
  // Daily average over the last 14 days (all ratings: check-ins, before and after).
  const days = [];
  const today = new Date(); today.setHours(0, 0, 0, 0);
  for (let d = 13; d >= 0; d--) {
    const start = new Date(today); start.setDate(today.getDate() - d);
    const end = start.getTime() + 86_400_000;
    const vals = entries.filter((e) => e.ts >= start.getTime() && e.ts < end)
      .flatMap((e) => (e.kind === 'checkin' ? [e.level] : [e.before, e.after]).filter(Boolean));
    days.push({ date: start, avg: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null });
  }
  const W = 560, H = 150, bw = W / 14;
  const bars = days.map((d, k) => {
    const x = k * bw + 6, w = bw - 12;
    const label = `<text x="${x + w / 2}" y="${H + 16}" text-anchor="middle" class="axis">${d.date.toLocaleDateString(undefined, { weekday: 'narrow' })}</text>`;
    if (d.avg == null) return `<rect x="${x}" y="${H - 3}" width="${w}" height="3" rx="1.5" class="bar-empty"/>${label}`;
    const h = (d.avg / 5) * (H - 10);
    return `<rect x="${x}" y="${H - h}" width="${w}" height="${h}" rx="6" class="bar lvl-${Math.round(d.avg)}"><title>${d.date.toLocaleDateString()}: ${LEVELS[Math.round(d.avg) - 1]} (${d.avg.toFixed(1)})</title></rect>${label}`;
  }).join('');
  const chart = el('div', { class: 'chart' });
  chart.innerHTML = `<svg viewBox="0 0 ${W} ${H + 22}" role="img" aria-label="Average feeling per day, last 14 days">${bars}</svg>`;

  // What helped: average improvement for sessions rated before and after.
  const byItem = new Map();
  entries.filter((e) => e.kind === 'session' && e.before && e.after).forEach((e) => {
    const a = byItem.get(e.itemId) || []; a.push(e.before - e.after); byItem.set(e.itemId, a);
  });
  const helped = [...byItem].map(([id, diffs]) => ({
    id, n: diffs.length, avg: diffs.reduce((a, b) => a + b, 0) / diffs.length,
  })).filter((h) => state.index.has(h.id)).sort((a, b) => b.avg - a.avg).slice(0, 5);

  const recent = entries.slice(-6).reverse().map((e) => {
    const when = new Date(e.ts).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
    const what = e.kind === 'checkin' ? `Check-in: ${LEVELS[e.level - 1]}`
      : `${state.index.get(e.itemId)?.item.title || 'Exercise'}: ${[e.before, e.after].map((v) => (v ? LEVELS[v - 1] : '—')).join(' → ')}`;
    return el('li', {}, el('span', { class: 'muted' }, when), ' ', what);
  });

  box.replaceChildren(
    el('p', { class: 'muted' }, 'Average per day, last 14 days. Shorter bars mean calmer days.'),
    chart,
    el('div', { class: 'history-cols' },
      el('div', {}, el('h3', {}, 'What helps you most'),
        helped.length ? el('ul', { class: 'plain' }, helped.map((h) => el('li', {},
          el('strong', {}, state.index.get(h.id).item.title), ' ',
          el('span', { class: 'muted' }, h.avg > 0
            ? `eased things by ${h.avg.toFixed(1)} step${h.avg >= 1.05 ? 's' : ''} on average`
            : 'no change on average', ` · ${h.n}×`))))
          : el('p', { class: 'muted' }, 'Rate how you feel before and after an exercise to see what works best for you.')),
      el('div', {}, el('h3', {}, 'Recent'), el('ul', { class: 'plain' }, recent))),
    el('button', {
      class: 'icon-btn', type: 'button',
      onclick: () => {
        if (!confirm('Delete your whole check-in history? This cannot be undone.')) return;
        state.checkins = []; store.write(LS.checkins, []); renderHistory();
      },
    }, 'Clear history'),
  );
}

// ---------- spoken guidance ----------
const canSpeak = 'speechSynthesis' in window;
let voice = null;
function pickVoice() {
  const voices = speechSynthesis.getVoices().filter((v) => v.lang?.toLowerCase().startsWith('en'));
  return voices.find((v) => /samantha|serena|karen|moira|ava|natural|google uk english female/i.test(v.name))
    || voices.find((v) => v.localService) || voices[0] || null;
}
if (canSpeak) speechSynthesis.addEventListener?.('voiceschanged', () => { voice = pickVoice(); });

function speak(text) {
  if (!canSpeak || !state.settings.voice || !text) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/…/g, '.'));
  voice ||= pickVoice();
  if (voice) u.voice = voice;
  u.rate = 0.85;
  u.pitch = 0.95;
  speechSynthesis.speak(u);
}
function stopSpeaking() { if (canSpeak) speechSynthesis.cancel(); }

function voiceToggle() {
  if (!canSpeak) return null;
  const label = () => (state.settings.voice ? 'Voice on' : 'Voice off');
  const b = el('button', {
    class: 'ghost-btn voice-btn', type: 'button', 'aria-pressed': state.settings.voice,
    title: 'Read the guidance out loud',
    onclick: () => {
      state.settings.voice = !state.settings.voice;
      store.write(LS.settings, state.settings);
      b.setAttribute('aria-pressed', state.settings.voice);
      b.textContent = label();
      if (!state.settings.voice) stopSpeaking();
      else speak('Voice guidance on.');
    },
  }, label());
  return b;
}

// ---------- my calm-down plan ----------
const PLAN_LISTS = [
  { key: 'signs', title: "Signs I'm getting anxious", placeholder: 'e.g. tight chest, racing thoughts' },
  { key: 'helps', title: 'Things that help me', placeholder: 'e.g. a walk outside, cold water, a song' },
];
const planHasContent = () => !!(state.plan.signs.length || state.plan.helps.length || state.plan.people.length || state.plan.note.trim());
function savePlan() { store.write(LS.plan, state.plan); }

function listEditor({ key, title, placeholder }) {
  const input = el('input', { placeholder, 'aria-label': title });
  return el('div', { class: 'card plan-card' },
    el('h3', {}, title),
    el('ul', { class: 'plan-list' }, state.plan[key].map((text, k) => el('li', {}, text,
      el('button', {
        class: 'icon-btn', type: 'button', 'aria-label': `Remove ${text}`,
        onclick: () => { state.plan[key].splice(k, 1); savePlan(); renderPlan(); },
      }, '×')))),
    el('form', {
      class: 'inline-form',
      onsubmit: (e) => {
        e.preventDefault();
        const v = input.value.trim();
        if (!v) return;
        state.plan[key].push(v); savePlan(); renderPlan();
        $(`#plan [aria-label="${CSS.escape(title)}"]`)?.focus();
      },
    }, input, el('button', { class: 'ghost-btn', type: 'submit' }, 'Add')));
}

function peopleEditor() {
  const name = el('input', { placeholder: 'Name', 'aria-label': 'Name', required: true });
  const phone = el('input', { placeholder: 'Phone (optional)', 'aria-label': 'Phone', type: 'tel' });
  return el('div', { class: 'card plan-card' },
    el('h3', {}, 'People I can reach out to'),
    el('ul', { class: 'plan-list' }, state.plan.people.map((p, k) => el('li', {},
      el('span', {}, p.name),
      el('span', { class: 'contact-actions' },
        p.phone && el('a', { href: `tel:${p.phone.replace(/[^\d+]/g, '')}` }, 'Call'),
        p.phone && el('a', { href: `sms:${p.phone.replace(/[^\d+]/g, '')}` }, 'Text'),
        el('button', {
          class: 'icon-btn', type: 'button', 'aria-label': `Remove ${p.name}`,
          onclick: () => { state.plan.people.splice(k, 1); savePlan(); renderPlan(); },
        }, '×'))))),
    el('form', {
      class: 'inline-form',
      onsubmit: (e) => {
        e.preventDefault();
        state.plan.people.push({ name: name.value.trim(), phone: phone.value.trim() });
        savePlan(); renderPlan();
      },
    }, name, phone, el('button', { class: 'ghost-btn', type: 'submit' }, 'Add')));
}

function renderPlan() {
  const note = el('textarea', {
    rows: 4, 'aria-label': 'A note to my anxious self',
    placeholder: "e.g. You've felt this before and it passed. Your body is safe. Breathe out slowly.",
    oninput: (e) => { state.plan.note = e.target.value; savePlan(); $('#now-plan').hidden = !planHasContent(); },
  });
  note.value = state.plan.note;
  $('#plan').replaceChildren(
    el('div', { class: 'card plan-card plan-note' }, el('h3', {}, 'A note to my anxious self'), note),
    ...PLAN_LISTS.map(listEditor),
    peopleEditor(),
  );
  $('#now-plan').hidden = !planHasContent();
}

// ---------- calendar reminders (.ics) ----------
function icsEscape(t) { return t.replace(/\\/g, '\\\\').replace(/[,;]/g, (m) => `\\${m}`).replace(/\n/g, '\\n'); }
$('#reminder').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const [hh, mm] = f.get('time').split(':');
  const start = new Date(); start.setHours(+hh, +mm, 0, 0);
  if (start < new Date()) start.setDate(start.getDate() + 1);
  const pad = (n) => String(n).padStart(2, '0');
  const local = `${start.getFullYear()}${pad(start.getMonth() + 1)}${pad(start.getDate())}T${pad(hh)}${pad(mm)}00`;
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const msg = icsEscape(f.get('msg').trim() || 'Take a minute to breathe');
  const rule = f.get('repeat') === 'weekdays' ? 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR' : 'FREQ=DAILY';
  const appUrl = location.href.split('#')[0];
  const ics = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Breathing Room//EN', 'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT', `UID:${Date.now()}@breathing-room`, `DTSTAMP:${stamp}`,
    `DTSTART:${local}`, 'DURATION:PT5M', `RRULE:${rule}`,
    `SUMMARY:${msg}`, `DESCRIPTION:${icsEscape(`A gentle check-in from Breathing Room. ${appUrl}`)}`, 'TRANSP:TRANSPARENT',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:PT0M', `DESCRIPTION:${msg}`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n');
  const a = el('a', {
    href: URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })),
    download: 'breathing-room-reminder.ics',
  });
  a.click();
  URL.revokeObjectURL(a.href);
  $('#reminder-status').textContent = 'Downloaded. Open the file to add it to your calendar.';
});

// ---------- offline / install ----------
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch((err) => console.warn('Offline mode unavailable:', err));
}

// ---------- boot ----------
$('#next-affirmation').addEventListener('click', nextAffirmation);
$('#sos').addEventListener('click', () => {
  const sigh = state.index.get('breath-sigh')?.item || state.content.breathing[0];
  openBreathing(sigh, { minutes: 1, next: 'ex-54321' });
});
window.addEventListener('hashchange', showTab);

const incomingSync = location.hash.startsWith('#sync=') ? location.hash : null;
if (incomingSync) history.replaceState(null, '', `${location.pathname}#me`);

try {
  state.content = await loadContent();
  renderAll();
  showTab();
  if (incomingSync) receive(incomingSync);
} catch (err) {
  console.error(err);
  $('main').replaceChildren(el('p', { class: 'lede' },
    "Couldn't load content.json. Open this app through a local web server (see README)."));
}
