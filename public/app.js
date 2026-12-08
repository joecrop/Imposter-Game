'use strict';
// Imposter: a pass-the-phone / join-by-QR party game. Min 3 players; one secret word, one or more imposters.
const MIN_PLAYERS = 3, MAX_PLAYERS = 100, MIN_CUSTOM_WORDS = 3;
const COLORS = ['#fcbd02','#fd5501','#32bbb4','#ffa669','#d7db12','#59c9fd','#c91c99','#71f0b2','#b7ccff','#ef3337','#d7bdf0','#8d25de','#aff01a','#fb1866','#d77a85','#272571','#385029'];   // each player's colour = the background of their avatar
const NAV = COLORS.length;
const av = (i, cls = '') => `<img class="av ${cls}" src="avatars/${i % NAV}.webp" alt="">`;
// Readable text colour (black or white) for a given background, by WCAG contrast.
const ink = hex => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
  const L = .2126 * r + .7152 * g + .0722 * b; return 1.05 / (L + .05) > (L + .05) / .05 ? '#fff' : '#000'; };
const KEY = 'imposter-pwa-v1';
const $app = document.getElementById('app');
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rnd = n => Math.floor(Math.random() * n);
const buzz = ms => { if (S.haptics && navigator.vibrate) navigator.vibrate(ms); };

let CATS = [], IMG = {};   // IMG: 'categoryId/wordId' -> picture info (public-domain images, see images.json)
const defaults = () => ({
  players: ['Player 1','Player 2','Player 3'].map((name, i) => ({ id: i + 1, name })), nextId: 4,
  imposters: 1, selected: null, custom: [],   // null = select all categories once loaded
  showCategory: true, showHint: true, cannotGoFirst: false, haptics: true, pictureMode: false, scores: {}, history: [], surprise: false,
});
let S = Object.assign(defaults(), JSON.parse(localStorage.getItem(KEY) || '{}'));
const save = () => localStorage.setItem(KEY, JSON.stringify(S));
const allCats = () => [...CATS, ...S.custom];
const imgOf = (catId, wordId) => IMG[catId + '/' + wordId];
const imgUrl = e => 'images/' + e.f;
const picWords = c => c.words.filter(w => imgOf(c.id, w.id));
const picCount = () => Object.keys(IMG).length;
// Can a game start with the current selection? Picture mode needs at least one selected category that has pictures.
const canStart = () => S.pictureMode ? CATS.some(c => S.selected.includes(c.id) && picWords(c).length) : S.selected.length > 0;
const ICON = {
  msg: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12c0 4.4-4 8-9 8-1.3 0-2.5-.2-3.6-.7L3 21l1.5-4.2C3.6 15.5 3 13.8 3 12c0-4.4 4-8 9-8s9 3.6 9 8z"/></svg>',
  share: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3M8 7l4-4 4 4M7 11H6a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-1"/></svg>',
  copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2.5"/><path d="M5.5 15H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v.5"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
};
const QMARK = '<svg viewBox="0 0 100 100" role="img" aria-label="Question mark"><circle cx="50" cy="50" r="40" fill="none" stroke="#000" stroke-width="7"/><path d="M36 40c0-9 6-15 15-15s15 6 15 14c0 6-3 9-8 13-4 3-6 5-6 10" fill="none" stroke="#000" stroke-width="8" stroke-linecap="round"/><circle cx="52" cy="76" r="5" fill="#000"/></svg>';
const maxImposters = () => Math.max(1, Math.floor((S.players.length - 1) / 2));

let view = { name: 'home' };   // home | cats | editor | pass | discuss | result
let game = null;

function go(v) { view = v; if (v.name === 'home' && typeof reloadIfIdle === 'function') reloadIfIdle(); render(); window.scrollTo(0, 0); }

// ---- Deterministic deal: every phone runs this on the same shared payload and gets the same result. ----
const xmur3 = str => { let h = 1779033703 ^ str.length; for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = h << 13 | h >>> 19; }
  return () => { h = Math.imul(h ^ h >>> 16, 2246822507); h = Math.imul(h ^ h >>> 13, 3266489909); return (h ^= h >>> 16) >>> 0; }; };
const mulberry32 = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const totalWords = () => CATS.reduce((n, c) => n + c.words.length, 0);
const dataSig = () => totalWords() * 100000 + picCount();   // phones must have the same word list and picture set
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makePayload() {
  const sel = new Set(S.selected), k = CATS.map((c, i) => sel.has(c.id) ? i : -1).filter(i => i >= 0);
  const x = S.custom.filter(c => sel.has(c.id) && c.words.length).map(c => ({ n: c.name, w: c.words.map(w => [w.word, w.hint || '']) }));
  const seed = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => ALPHA[b % 32]).join('');
  return { v: 1, s: seed, n: S.players.map((p, i) => p.name.trim() || `Player ${i + 1}`), i: S.surprise ? rnd(maxImposters() + 1) : Math.min(S.imposters, maxImposters()),
    c: +S.showCategory, h: +S.showHint, f: +S.cannotGoFirst, k: k.length === CATS.length ? null : k, x, m: +S.pictureMode, d: dataSig() };
}
function dealGame(p) {
  const rand = mulberry32(xmur3(p.s)());
  const built = (p.k ?? CATS.map((_, i) => i)).map(i => CATS[i]).filter(Boolean);
  const custom = (p.x || []).map((c, j) => ({ id: 'x' + j, name: c.n, words: c.w.map(([word, hint]) => ({ id: word, word, hint })) }));
  // Picture mode only uses built-in words that have a picture; custom words never do.
  const pool = [...built, ...custom].map(c => ({ ...c, words: p.m ? picWords(c) : c.words })).filter(c => c.words.length);
  const cat = pool[Math.floor(rand() * pool.length)], word = cat.words[Math.floor(rand() * cat.words.length)];
  const n = p.n.length, idx = [...Array(n).keys()];
  for (let j = n - 1; j > 0; j--) { const r = Math.floor(rand() * (j + 1)); [idx[j], idx[r]] = [idx[r], idx[j]]; }
  const imposters = new Set(idx.slice(0, p.i));
  const all = [...Array(n).keys()], eligible = p.f && imposters.size < n ? all.filter(j => !imposters.has(j)) : all;
  return { cat, word, imposters, starter: eligible[Math.floor(rand() * eligible.length)] };
}
const enc = o => { let s = ''; new TextEncoder().encode(JSON.stringify(o)).forEach(b => s += String.fromCharCode(b)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const dec = t => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))));
const gameLink = p => location.href.split('#')[0] + '#j=' + enc(p);
function qrSvg(text) {
  const q = qrcode(0, 'L'); q.addData(text); q.make();
  const n = q.getModuleCount(), m = 4; let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
  return `<svg viewBox="0 0 ${n + 2 * m} ${n + 2 * m}" role="img" aria-label="QR code to join the game" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
const claimKey = p => 'imposter-claim-' + p.s;

const preload = e => { if (e) new Image().src = imgUrl(e); };

function startGame() {   // one game; players reveal on this phone, on their own phone via QR, or both
  const p = makePayload(), g = dealGame(p);
  game = { ...g, p, seen: new Set(), open: null, qrShown: false, votes: new Set(), none: false, sur: S.surprise, shared: false, guess: null, settled: false, delta: {} };
  if (p.m) { const pe = g.word.id && imgOf(g.cat.id, g.word.id); preload(pe); preload(pe && pe.h); }
  go({ name: 'pass' });
}

function enterJoin(p) {
  if (p.v !== 1 || p.d !== dataSig()) return go({ name: 'mismatch' });
  const c = localStorage.getItem(claimKey(p));
  if (c !== null && p.n[+c] !== undefined) return go({ name: 'mycard', p, me: +c, g: dealGame(p), open: false, viewed: false });
  go({ name: 'join', p });
}
function openFromHash() {
  const m = location.hash.match(/^#j=([\w-]+)$/); if (!m) return false;
  try { enterJoin(dec(m[1])); return true; } catch { return false; }
}

// Already running as an installed app (home-screen icon)? Then the install help is hidden.
const installed = () => navigator.standalone === true || !!(window.matchMedia && matchMedia('(display-mode: standalone)').matches);
const isAndroid = () => /android/i.test(navigator.userAgent);
function install() {
  const ios = ['iPhone or iPad', 'Open this page in <b>Safari</b>.', 'Tap the <b>⋯ More</b> button next to the address bar (on older versions, the <b>Share</b> button <span class="inl">⬆︎</span> at the bottom), then tap <b>Share</b>.', 'Scroll down and tap <b>Add to Home Screen</b>. If you don’t see it, tap <b>View More</b> first.', 'Leave <b>Open as Web App</b> switched on, then tap <b>Add</b>.', 'Open Imposter from your Home Screen.'];
  const and = ['Android', 'Open this page in <b>Chrome</b>.', 'Tap the <b>⋮ menu</b> at the top right.', 'Tap <b>Add to Home screen</b>, then <b>Install</b> (some versions say <b>Install app</b>).', 'Confirm with <b>Install</b> or <b>Add</b>.', 'Open Imposter from your Home screen or app drawer.'];
  const card = ([t, ...steps]) => `<div class="card"><h2>${t}</h2><ol class="ol">${steps.map(x => `<li>${x}</li>`).join('')}</ol></div>`;
  return `
  <div class="toolbar"><button class="sm" data-a="home">‹ Back</button><h2>Install the app</h2><span></span></div>
  <p class="sub">Installing gives Imposter its own icon, full screen, and lets it work offline.</p>
  ${isAndroid() ? card(and) + card(ios) : card(ios) + card(and)}`;
}

function home() {
  const n = S.players.length, many = S.selected.length, ok = canStart(), pics = picCount();
  return `
  <div class="hero"><img class="logo" src="logo.webp" alt="Imposter logo"><h1 class="sr">Imposter</h1><p class="sub">Spot the one who doesn’t know</p></div>
  <div class="card"><div class="row"><h2>Players</h2><button class="sm" data-a="reset-players">Reset</button></div>
    ${S.players.map((p, i) => `<div class="chip">${av(i)}
      <input type="text" value="${esc(p.name)}" data-a="rename" data-i="${i}" maxlength="24">
      <button class="sm danger" data-a="del-player" data-i="${i}" ${n <= MIN_PLAYERS ? 'disabled' : ''}>✕</button></div>`).join('')}
    <button data-a="add-player" ${n >= MAX_PLAYERS ? 'disabled' : ''}>＋ Add player</button></div>
  <div class="card"><div class="row"><h2>Imposters</h2>${S.surprise ? `<span class="sub">Random, 0 to ${maxImposters()}</span>` : `<div class="stepper">
    <button data-a="imp-" ${S.imposters <= 1 ? 'disabled' : ''}>−</button><b>${Math.min(S.imposters, maxImposters())}</b>
    <button data-a="imp+" ${S.imposters >= maxImposters() ? 'disabled' : ''}>＋</button></div>`}</div>
    <label class="row"><span>Surprise me<small class="sub" style="display:block">Random number of imposters, maybe none</small></span><input class="switch" type="checkbox" data-a="t-surprise" ${S.surprise ? 'checked' : ''}></label>
    <label class="row"><span>Imposter never starts</span><input class="switch" type="checkbox" data-a="t-first" ${S.cannotGoFirst ? 'checked' : ''}></label></div>
  <div class="card"><div class="row"><h2>Categories</h2><button class="sm" data-a="cats">${many} selected ›</button></div>
    <label class="row"><span>Show the category</span><input class="switch" type="checkbox" data-a="t-cat" ${S.showCategory ? 'checked' : ''}></label>
    <label class="row"><span>Give the imposter a hint</span><input class="switch" type="checkbox" data-a="t-hint" ${S.showHint ? 'checked' : ''}></label>
    <label class="row"><span>Picture mode<small class="sub" style="display:block">Show a picture of the word for early readers</small></span><input class="switch" type="checkbox" data-a="t-pic" ${S.pictureMode ? 'checked' : ''} ${pics ? '' : 'disabled'}></label>
    <label class="row"><span>Haptic feedback</span><input class="switch" type="checkbox" data-a="t-hap" ${S.haptics ? 'checked' : ''}></label></div>
  <div class="sticky"><button class="primary" style="width:100%" data-a="start" ${ok ? '' : 'disabled'}>Start</button>${S.pictureMode && !ok ? '<p class="sub center" style="margin:8px 0 0">Pick at least one category that has pictures.</p>' : ''}</div>
  ${S.history.length ? '<button class="link" data-a="history" data-from="home">Scores &amp; round history</button>' : ''}
  ${installed() ? '' : '<button class="link" data-a="install">Install as an app</button>'}
  ${pics && S.pictureMode ? '<button class="link" data-a="credits">Picture credits</button>' : ''}`;
}

function cats(q = '') {
  const list = allCats().filter(c => c.name.toLowerCase().includes(q.toLowerCase()) && (!S.pictureMode || picWords(c).length));
  return `
  <div class="toolbar"><button class="sm" data-a="home">‹ Back</button><h2>Categories</h2><button class="sm" data-a="new-cat">＋</button></div>
  <input type="text" id="q" placeholder="Search categories" value="${esc(q)}">
  <div class="row"><span class="sub">${S.selected.length} selected</span>
    <span><button class="sm" data-a="sel-all">Select all</button> <button class="sm" data-a="sel-none">Deselect all</button></span></div>
  <div class="grid">${list.map(c => `<button class="cat ${S.selected.includes(c.id) ? 'on' : ''}" data-a="tog" data-id="${esc(c.id)}">
    <span>${esc(c.name)}<small>${S.pictureMode ? picWords(c).length + ' pictures' : c.words.length + ' words'}${c.custom ? ' · custom' : ''}</small></span></button>`).join('')}</div>`;
}

function editor() {
  const c = view.cat;
  return `
  <div class="toolbar"><button class="sm" data-a="cats">‹ Back</button><h2>${c.isNew ? 'Create' : 'Edit'} category</h2><span></span></div>
  <input type="text" id="cname" placeholder="Category name, e.g. Colors" value="${esc(c.name)}">
  <div class="card"><h2>Words</h2>
    ${c.words.map((w, i) => `<div class="chip"><span class="grow">${esc(w.word)}${w.hint ? ` <small class="sub">· ${esc(w.hint)}</small>` : ''}</span>
      <button class="sm danger" data-a="del-word" data-i="${i}">✕</button></div>`).join('')}
    <input type="text" id="nw" placeholder="Add word…"><input type="text" id="nh" placeholder="Hint (optional)">
    <button data-a="add-word">Add</button></div>
  <p class="sub">${c.words.length < MIN_CUSTOM_WORDS ? `Add at least ${MIN_CUSTOM_WORDS} words to create a category.` : ''}</p>
  <div class="row">${c.isNew ? '' : '<button class="danger" data-a="del-cat">Delete</button>'}
    <button class="primary grow" data-a="save-cat" ${c.words.length >= MIN_CUSTOM_WORDS && c.name.trim() ? '' : 'disabled'}>Save</button></div>`;
}

function pass() {
  const total = S.players.length;
  if (game.open !== null) {
    const i = game.open;
    return revealHtml({ i, name: S.players[i].name, isImp: game.imposters.has(i), cat: game.cat, word: game.word, showCat: S.showCategory, showHint: S.showHint, act: 'dismiss', pm: game.p.m });
  }
  const done = game.seen.size === total;
  return `
  <div class="toolbar"><button class="sm" data-a="leave">‹ Leave</button><span class="sub">${game.seen.size} of ${total} revealed</span><span></span></div>
  <div class="bar"><i style="width:${game.seen.size / total * 100}%"></i></div>
  <div><h1>Who’s next?</h1><p class="sub">${done ? 'Everyone has seen their card.' : game.qrShown ? 'Tap your name here, or scan the code on your own phone.' : 'Tap your name to peek at your word.'}</p></div>
  <div class="group">${S.players.map((p, i) => { const seen = game.seen.has(i), c = COLORS[i % NAV];
    return `<button class="prow ${seen ? 'seen' : ''}" data-a="pick" data-i="${i}" ${seen ? 'disabled' : ''}>
      ${av(i, 'badge')}<span class="pname">${esc(p.name)}</span><span class="pst">${seen ? '✓ Done' : 'Tap to peek ›'}</span></button>`; }).join('')}</div>
  <button data-a="show-qr">${game.qrShown ? 'Show QR code again' : 'Show QR code for other phones'}</button>
  <div class="sticky"><button class="primary" style="width:100%" data-a="to-discuss" ${done || game.qrShown ? '' : 'disabled'}>Continue</button>${game.qrShown && !done ? '<p class="sub center" style="margin:8px 0 0">Continue when everyone, on this phone and others, has seen their card.</p>' : ''}</div>`;
}
// Full-screen card. The background is the player's own colour for everyone, imposter or not, so the colour never gives the role away.
function revealHtml({ i, name, isImp, cat, word, showCat, showHint, act, pm }) {
  const color = COLORS[i % NAV], fg = ink(color);
  const top = showCat ? `<div class="cat-top"><span class="eyebrow">Category</span><div class="hero-cat">${esc(cat.name)}</div></div>` : '';
  const sub = isImp && showHint && !pm ? `<div class="pill">Hint · ${esc(word.hint)}</div>` : '';
  // Picture mode: the same white frame for everyone. Crew see the picture, the imposter sees a question mark.
  const e = pm && !isImp ? imgOf(cat.id, word.id) : null;
  const hi = pm && isImp && showHint ? (imgOf(cat.id, word.id) || {}).h : null;   // imposter's hint picture (never the secret word)
  const frame = pm ? `<div class="pic">${isImp ? (hi ? `<img src="${imgUrl(hi)}" alt="Hint picture">` : QMARK) : e ? `<img src="${imgUrl(e)}" alt="${esc(word.word)}">` : ''}</div>` : '';
  return `<div class="reveal" style="--pc:${color};--pcfg:${fg}" data-a="${act}">
      ${top}
      <div class="who">${av(i)}${esc(name)}</div>
      <div class="eyebrow">${isImp ? 'Your role' : 'Your word'}</div>
      ${frame}
      <div class="hero-word" style="font-size:${pm ? 30 : heroSize(isImp ? 'You are the imposter' : word.word)}px">${isImp ? 'You are the imposter' : esc(word.word)}</div>
      <div class="subline">${isImp ? 'Keep it secret.' : 'Memorize it.'}</div>
      ${sub}
      <div class="dismiss">Tap to dismiss</div></div>`;
}
const heroSize = t => { const n = String(t).length; return n > 22 ? 34 : n > 14 ? 38 : n > 9 ? 50 : 66; };

function share() {
  const { p, link } = view;
  let qr = ''; try { qr = qrSvg(link); } catch { qr = '<p class="sub center">Too many custom words for a QR code. Use the link instead.</p>'; }
  const msg = `Join my Imposter game: ${link}`;
  const local = /^(localhost|127\.|\[::1\])/.test(location.hostname);
  return `
  <div class="toolbar"><button class="sm" data-a="back-pass">‹ Back</button><h2>Join on your own phone</h2><span></span></div>
  <div class="qr">${qr}</div>
  <p class="sub center">Scan with a camera, then tap your name.</p>
  ${local ? '<p class="sub center imp">You are on localhost, so other phones cannot open this link. Open the app from its hosted address to share it.</p>' : ''}
  <div class="actions">
    <a class="btn primary" href="sms:?&body=${encodeURIComponent(msg)}">${ICON.msg}<span>Send via text</span></a>
    ${navigator.share ? `<button data-a="native-share">${ICON.share}<span>Share</span></button>` : ''}
  </div>
  <div class="card linkrow"><input type="text" readonly id="lnk" value="${esc(link)}" onfocus="this.select()" aria-label="Game link"><button class="icon" data-a="copy-link" aria-label="${view.copied ? 'Copied' : 'Copy link'}" title="Copy link">${view.copied ? ICON.check : ICON.copy}</button></div>
  <div class="sticky tight"><button class="primary" style="width:100%" data-a="back-pass">Back to game</button></div>`;
}

function join() {
  const { p } = view;
  return `
  <div class="toolbar"><button class="sm" data-a="leave-join">‹ Host my own</button><span class="sub">${p.n.length} players</span><span></span></div>
  <div><h1>Join game</h1><p class="sub">Tap your own name. You can only see your own card.</p></div>
  <div class="group">${p.n.map((n, i) => { const c = COLORS[i % NAV];
    return `<button class="prow" data-a="claim" data-i="${i}">${av(i, 'badge')}<span class="pname">${esc(n)}</span><span class="pst">That's me ›</span></button>`; }).join('')}</div>`;
}

function mycard() {
  const { p, me, g } = view, isImp = g.imposters.has(me), c = COLORS[me % NAV];
  if (view.open) return revealHtml({ i: me, name: p.n[me], isImp, cat: g.cat, word: g.word, showCat: !!p.c, showHint: !!p.h, act: 'close-card', pm: p.m });
  return `
  <div class="hero">${av(me, 'big')}<h1>${esc(p.n[me])}</h1><p class="sub">Keep your screen to yourself.</p></div>
  <button class="primary big" data-a="view-card">${view.viewed ? 'See your card again' : 'Tap to see your card'}</button>
  ${view.viewed ? `<p class="sub center starts-label">Starts first</p>
  <div class="card center starter" style="background:${COLORS[g.starter % NAV]};color:${ink(COLORS[g.starter % NAV])}"><div class="st-row">${av(g.starter, 'side')}<strong>${esc(p.n[g.starter])}</strong></div></div>` : ''}
  <div class="grow"></div>
  ${view.viewed ? '<button data-a="reveal-imp">Reveal the imposter…</button>' : ''}
  <button class="sm" data-a="switch-name">Wrong name?</button>`;
}

const resultPic = (cat, word, pm) => { const e = pm && imgOf(cat.id, word.id); return e ? `<div class="pic small"><img src="${imgUrl(e)}" alt=""></div>` : ''; };

const impCards = (names, idxs) => idxs.length ? `<div class="r-label">${idxs.length > 1 ? 'The imposters were' : 'The imposter was'}</div>
    <div class="r-imps">${idxs.map(i => `<div class="r-imp" style="background:${COLORS[i % NAV]};color:${ink(COLORS[i % NAV])}">${av(i, 'side')}<strong>${esc(names[i])}</strong></div>`).join('')}</div>`
    : '<div class="card center"><h2>No imposter this round</h2></div>';
const wordCard = (cat, word, pm) => `<div class="r-word card center"><span class="sub">The word was</span>${resultPic(cat, word, pm)}<div class="r-w">${esc(word.word)}</div><span class="r-cat">${esc(cat.name)}</span></div>`;
const revealBody = (names, idxs, cat, word, pm) => {
  return `${impCards(names, idxs)}
  <div class="r-word card center"><span class="sub">The word was</span>${resultPic(cat, word, pm)}<div class="r-w">${esc(word.word)}</div><span class="r-cat">${esc(cat.name)}</span></div>`;
};

function credits() {
  const list = Object.entries(IMG).flatMap(([k, e]) => e.h ? [[k, e], [k + '#h', e.h]] : [[k, e]]).sort((a, b) => a[1].t.localeCompare(b[1].t));
  return `
  <div class="toolbar"><button class="sm" data-a="home">‹ Back</button><h2>Picture credits</h2><span></span></div>
  <p class="sub">All pictures are public domain or CC0, found through Openverse and Wikimedia Commons. Credit is not required, but here is where each one came from.</p>
  <div class="group">${list.map(([k, e]) => `<a class="prow credit" href="${esc(e.u)}" target="_blank" rel="noopener noreferrer"><span class="pname">${esc(e.t)}</span><span class="pst">${esc(e.c || e.s)} · ${esc(e.l.toUpperCase())}</span></a>`).join('')}</div>`;
}

function jresult() {
  const { p, g } = view;
  return `
  <div class="hero"><img class="logo small" src="logo.webp" alt=""><h1>The reveal</h1></div>
  ${revealBody(p.n, [...g.imposters], g.cat, g.word, p.m)}
  <div class="grow"></div><button class="primary" data-a="leave-join">Back to home</button><button data-a="back-card">Back to my card</button>`;
}

function mismatch() {
  return `<div class="hero"><h1>Update needed</h1><p class="sub">This game was made with a different version of Imposter. Reload the app to get the latest version, then open the link again.</p></div><button class="primary" data-a="reload">Reload</button>`;
}


function discuss() {
  const s = S.players[game.starter];
  return `
  <div class="hero"><h1>Discussion time</h1></div>
  <p class="sub center starts-label">Starts first</p>
  <div class="card center starter" style="background:${COLORS[game.starter % NAV]};color:${ink(COLORS[game.starter % NAV])}"><div class="st-row">${av(game.starter, 'side')}<strong>${esc(s.name)}</strong></div></div>
  <div class="card"><ol class="ol"><li>Take turns around the circle. Each person says one clue word about the secret word.</li><li>Go around once or twice more.</li><li>Debate, vote, then reveal the imposter.</li></ol></div>
  <div class="grow"></div>
  <button class="primary" data-a="to-vote">Vote for the imposter${game.imposters.size > 1 ? 's' : ''}</button>`;
}

const nImp = () => game.imposters.size;
const caught = () => game.votes.size === nImp() && [...game.votes].every(i => game.imposters.has(i));   // the vote matches the imposters exactly (an empty vote matches "no imposter")
const total = i => S.scores[S.players[i].id] || 0;

// Majority vote: the group agrees on who they suspect, then one person taps those names on this phone.
function vote() {
  const n = nImp(), v = game.votes, sur = game.sur;
  const ready = sur ? v.size > 0 || game.none : v.size === n;
  return `
  <div class="toolbar"><button class="sm" data-a="back-discuss">‹ Back</button><span class="sub">${sur ? `${v.size} chosen` : `${v.size} of ${n} chosen`}</span><span></span></div>
  <div><h1>Majority vote</h1><p class="sub">${sur ? 'Agree as a group, then tap everyone you think is an imposter, or say there is no imposter.' : `Agree as a group, then tap ${n > 1 ? `the ${n} players` : 'the player'} most of you think ${n > 1 ? 'are the imposters' : 'is the imposter'}.`}</p></div>
  <div class="group">${S.players.map((p, i) => { const on = v.has(i);
    return `<button class="prow ${on ? 'voted' : ''}" data-a="vote" data-i="${i}">${av(i, 'badge')}<span class="pname">${esc(p.name)}</span><span class="pst">${on ? '✓ Voted' : ''}</span></button>`; }).join('')}
    ${sur ? `<button class="prow ${game.none ? 'voted' : ''}" data-a="vote-none"><span class="pname">Nobody, there is no imposter</span><span class="pst">${game.none ? '✓ Voted' : ''}</span></button>` : ''}</div>
  <div class="grow"></div>
  <div class="sticky"><button class="primary" style="width:100%" data-a="result" ${ready ? '' : 'disabled'}>${sur ? 'Reveal' : `Reveal the imposter${n > 1 ? 's' : ''}`}</button></div>`;
}

function result() {
  const names = S.players.map(q => q.name), c = caught(), n = nImp();
  const voted = game.votes.size ? [...game.votes].map(i => esc(names[i])).join(', ') : 'nobody';
  const [title, text, next] = n === 0
    ? (c ? ['The group was right!', 'There was no imposter. Everyone knew the word.', 'score'] : ['Wrong, nobody was bluffing', `The group accused ${voted}, but there was no imposter.`, 'score'])
    : c ? ['The group found them!', `Voted: ${voted}. Now the ${n > 1 ? 'imposters get' : 'imposter gets'} one guess at the word.`, 'steal']
        : ['The group voted wrong', `Voted: ${voted}.`, 'score'];
  return `
  <div class="hero"><img class="logo small" src="logo.webp" alt=""><h1>The reveal</h1></div>
  ${impCards(names, [...game.imposters])}
  <div class="card center verdict ${c ? 'good' : 'bad'}"><h2>${title}</h2><p class="sub">${text}</p></div>
  <div class="grow"></div>
  ${next === 'steal' ? `<button class="primary" data-a="to-steal">Imposter: guess the word</button>` : `<button class="primary" data-a="score">Show the scores</button>`}`;
}

// The imposter's last chance: they say their guess out loud and the group, who know the word, taps whether it was right.
function steal() {
  return `
  <div class="hero"><h1>Steal the win</h1><p class="sub">${nImp() > 1 ? 'Imposters, talk it over and say one guess' : 'Imposter, say your guess'} out loud. The category is <b>${esc(game.cat.name)}</b>.</p></div>
  <div class="grow"></div>
  <p class="sub center">Everyone else: was the guess right?</p>
  <button class="primary" data-a="guess" data-ok="1">Guessed right</button><button data-a="guess" data-ok="0">Guessed wrong</button>`;
}

// 3 points to each imposter who wins (not caught, or caught but guessed the word); 1 point to each non-imposter when the group caught them and the guess failed.
// No imposter this round: everyone gets 1 point if the group correctly said so.
const OUTCOME = { escaped: 'Imposter escaped', stolen: 'Imposter stole the win', caught: 'Group caught the imposter', nobody: 'No imposter, group was right', wrong0: 'No imposter, group was wrong' };
function settle() {
  if (game.settled) return; game.settled = true;
  const c = caught(), stole = c && game.guess === true;
  game.outcome = nImp() === 0 ? (c ? 'nobody' : 'wrong0') : !c ? 'escaped' : stole ? 'stolen' : 'caught';
  S.players.forEach((p, i) => {
    const pts = game.outcome === 'nobody' ? 1 : game.outcome === 'wrong0' ? 0 : game.imposters.has(i) ? (game.outcome === 'caught' ? 0 : 3) : (game.outcome === 'caught' ? 1 : 0);
    game.delta[i] = pts; if (pts) S.scores[p.id] = (S.scores[p.id] || 0) + pts;
  });
  S.history.push({ w: game.word.word, c: game.cat.name, o: game.outcome, imps: [...game.imposters].map(i => S.players[i].name), pts: S.players.filter((_, i) => game.delta[i]).map((p, _, a) => [p.name, game.delta[S.players.indexOf(p)]]) });
  if (S.history.length > 60) S.history.shift();
  save();
}
const board = () => S.players.map((_, i) => i).sort((a, b) => total(b) - total(a) || a - b);
function score() {
  settle();
  const o = game.outcome, names = S.players.map(q => q.name);
  const head = { escaped: ['The imposter wins!', 'The group voted for the wrong player.'], stolen: ['The imposter stole the win!', 'They guessed the word.'], caught: ['The group wins!', 'The imposter guessed wrong.'], nobody: ['No imposter!', 'The group was right: nobody was bluffing.'], wrong0: ['No imposter!', 'The group accused someone, but everyone knew the word.'] }[o];
  return `
  <div class="hero"><img class="logo small" src="logo.webp" alt=""><h1>${head[0]}</h1><p class="sub">${head[1]}</p></div>
  ${wordCard(game.cat, game.word, game.p.m)}
  <h2 class="r-label">Scoreboard</h2>
  <div class="group">${board().map((i, r) => `<div class="prow score"><span class="rank">${r + 1}</span>${av(i, 'badge')}<span class="pname">${esc(names[i])}${game.imposters.has(i) ? ' <small>imposter</small>' : ''}</span>${game.delta[i] ? `<span class="plus">+${game.delta[i]}</span>` : ''}<strong class="tot">${total(i)}</strong></div>`).join('')}</div>
  <div class="actions"><button data-a="share-scores">${ICON.share} ${game.shared ? 'Copied' : 'Share scores'}</button><button data-a="history" data-from="score">Round history</button></div>
  <div class="grow"></div>
  <button class="primary" data-a="again">Play again</button><button data-a="home">Back to home</button><button class="sm" data-a="reset-scores">Reset scores</button>`;
}

// Every round played so far, newest first, plus who is ahead.
function historyView() {
  const h = [...S.history].reverse(), top = board()[0], lead = S.players.length && total(top) > 0 ? board().filter(i => total(i) === total(top)) : [];
  return `
  <div class="toolbar"><button class="sm" data-a="${view.from === 'score' ? 'score' : 'home'}">‹ Back</button><h2>Round history</h2><span></span></div>
  ${lead.length ? `<div class="card center"><span class="sub">${lead.length > 1 ? 'Tied for the lead' : 'Winner of the night so far'}</span><h2>${lead.map(i => esc(S.players[i].name)).join(' & ')} · ${total(top)} pts</h2></div>` : ''}
  ${h.length ? `<div class="group">${h.map((r, k) => `<div class="prow hist"><div><b>Round ${h.length - k}: ${esc(r.w)}</b><small class="sub" style="display:block">${esc(r.c)} · ${r.imps.length ? 'Imposter' + (r.imps.length > 1 ? 's' : '') + ': ' + esc(r.imps.join(', ')) : 'No imposter'}</small><small class="sub" style="display:block">${OUTCOME[r.o]}${r.pts.length ? ' · ' + r.pts.map(([n, p]) => `${esc(n)} +${p}`).join(', ') : ''}</small></div></div>`).join('')}</div>` : '<p class="sub center">No rounds yet.</p>'}`;
}
function shareText() {
  const names = S.players.map(q => q.name), o = game.outcome;
  return `Imposter: round result\n${OUTCOME[o]}. The word was ${game.word.word}.\n\nScoreboard\n` + board().map((i, r) => `${r + 1}. ${names[i]}: ${total(i)}${game.delta[i] ? ` (+${game.delta[i]})` : ''}`).join('\n');
}

// Scale each imposter name so it fills nearly the full width of its card (one line, wrapping only when very long).
function fitNames() {
  document.querySelectorAll('.r-imp strong, .st-row strong').forEach(el => {
    const box = el.parentElement, img = box.querySelector('img'), avail = box.clientWidth - (box.classList.contains('st-row') ? 0 : 36) - (img ? 2 * (img.offsetWidth + 12) : 0);
    if (avail <= 0) return;
    el.style.whiteSpace = 'nowrap'; el.style.fontSize = '100px';
    const fit = Math.floor(100 * avail / el.scrollWidth * 0.97);
    const size = Math.max(22, Math.min(64, fit));
    el.style.fontSize = size + 'px';
    el.style.whiteSpace = size === 22 && fit < 22 ? 'normal' : 'nowrap';
  });
}

function render() {
  const v = view.name;
  $app.innerHTML = v === 'home' ? home() : v === 'cats' ? cats(view.q) : v === 'editor' ? editor()
    : v === 'pass' ? pass() : v === 'discuss' ? discuss() : v === 'vote' ? vote() : v === 'steal' ? steal() : v === 'score' ? score()
    : v === 'history' ? historyView() : v === 'install' ? install() : v === 'credits' ? credits() : v === 'share' ? share() : v === 'join' ? join() : v === 'mycard' ? mycard() : v === 'jresult' ? jresult() : v === 'mismatch' ? mismatch() : result();
  fitNames();
  if (view.focus) { const el = document.getElementById(view.focus); el && el.focus(); view.focus = null; }
}

function modal(msg, ok, cb) {
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="card"><h2>${esc(msg)}</h2><div class="row"><button data-m="no">Cancel</button><button class="primary" data-m="yes">${ok}</button></div></div>`;
  m.onclick = e => { const b = e.target.dataset.m; if (b) { m.remove(); if (b === 'yes') cb(); } };
  document.body.appendChild(m);
}

$app.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.a === 'rename') { S.players[+t.dataset.i].name = t.value; save(); }
  else if (t.id === 'q') { view.q = t.value; render(); const q = document.getElementById('q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
  else if (t.id === 'cname') { view.cat.name = t.value; const b = document.querySelector('[data-a=save-cat]'); if (b) b.disabled = !(view.cat.words.length >= MIN_CUSTOM_WORDS && t.value.trim()); }
});

$app.addEventListener('click', e => {
  const el = e.target.closest('[data-a]'); if (!el || el.tagName === 'INPUT' && el.type === 'text') return;
  const a = el.dataset.a, i = +el.dataset.i;
  switch (a) {
    case 'add-player': S.players.push({ id: S.nextId++, name: `Player ${S.players.length + 1}` }); break;
    case 'del-player': S.players.splice(i, 1); S.imposters = Math.min(S.imposters, maxImposters()); break;
    case 'reset-players': return modal('This will reset all players. Are you sure?', 'Reset', () => { const d = defaults(); S.players = d.players; S.nextId = d.nextId; S.imposters = 1; S.scores = {}; S.history = []; save(); render(); });
    case 'imp-': S.imposters = Math.max(1, S.imposters - 1); break;
    case 'imp+': S.imposters = Math.min(maxImposters(), S.imposters + 1); break;
    case 't-surprise': S.surprise = el.checked; break;
    case 't-first': S.cannotGoFirst = el.checked; break;
    case 't-cat': S.showCategory = el.checked; break;
    case 't-hint': S.showHint = el.checked; break;
    case 't-hap': S.haptics = el.checked; break;
    case 't-pic': S.pictureMode = el.checked; break;
    case 'credits': return go({ name: 'credits' });
    case 'install': return go({ name: 'install' });
    case 'start': if (!canStart()) return; save(); return startGame();
    case 'cats': return go({ name: 'cats', q: '' });
    case 'home': save(); return go({ name: 'home' });
    case 'tog': { const id = el.dataset.id, k = S.selected.indexOf(id); k < 0 ? S.selected.push(id) : S.selected.splice(k, 1); save(); return render(); }
    case 'sel-all': S.selected = allCats().map(c => c.id); break;
    case 'sel-none': S.selected = []; break;
    case 'new-cat': return go({ name: 'editor', cat: { isNew: true, id: 'custom_' + Date.now(), name: '', words: [], custom: true } });
    case 'add-word': { const w = document.getElementById('nw').value.trim(); if (!w) return;
      view.cat.words.push({ id: w, word: w, hint: document.getElementById('nh').value.trim() }); return go({ ...view, focus: 'nw' }); }
    case 'del-word': view.cat.words.splice(i, 1); return render();
    case 'save-cat': { const c = view.cat; c.name = c.name.trim(); delete c.isNew;
      const k = S.custom.findIndex(x => x.id === c.id); k < 0 ? S.custom.push(c) : (S.custom[k] = c);
      if (!S.selected.includes(c.id)) S.selected.push(c.id); save(); return go({ name: 'cats', q: '' }); }
    case 'del-cat': return modal('Delete this category?', 'Delete', () => { S.custom = S.custom.filter(x => x.id !== view.cat.id); S.selected = S.selected.filter(x => x !== view.cat.id); save(); go({ name: 'cats', q: '' }); });
    case 'pick': buzz(20); game.open = i; return render();
    case 'dismiss': buzz(15); game.seen.add(game.open); game.open = null; return render();
    case 'to-discuss': return go({ name: 'discuss' });
    case 'leave': return modal('If you leave now, the round will be interrupted.', 'Leave', () => go({ name: 'home' }));
    case 'to-vote': game.votes = new Set(); return go({ name: 'vote' });
    case 'back-discuss': return go({ name: 'discuss' });
    case 'vote': { const v = game.votes; game.none = false; v.has(i) ? v.delete(i) : ((game.sur || v.size < nImp()) && v.add(i)); buzz(10); return render(); }
    case 'vote-none': game.none = !game.none; if (game.none) game.votes.clear(); buzz(10); return render();
    case 'history': return go({ name: 'history', from: el.dataset.from || 'home' });
    case 'share-scores': { const text = shareText(); if (navigator.share) { navigator.share({ title: 'Imposter', text }).catch(() => {}); return; }
      navigator.clipboard.writeText(text).then(() => { game.shared = true; render(); }, () => {}); return; }
    case 'result': buzz([30, 40, 30]); return go({ name: 'result' });
    case 'to-steal': return go({ name: 'steal' });
    case 'guess': game.guess = el.dataset.ok === '1'; return go({ name: 'score' });
    case 'score': return go({ name: 'score' });
    case 'reset-scores': return modal('Reset all scores and round history?', 'Reset', () => { S.scores = {}; S.history = []; save(); render(); });
    case 'again': return startGame();
    case 'show-qr': game.qrShown = true; return go({ name: 'share', p: game.p, link: gameLink(game.p), copied: false });
    case 'back-pass': return go({ name: 'pass' });
    case 'native-share': navigator.share({ title: 'Imposter', text: 'Join my Imposter game', url: view.link }).catch(() => {}); return;
    case 'copy-link': navigator.clipboard.writeText(view.link).then(() => { view.copied = true; render(); }, () => { const l = document.getElementById('lnk'); l.focus(); l.select(); }); return;
    case 'claim': { const p = view.p; return modal(`Join as ${p.n[i]}?`, 'Join', () => { localStorage.setItem(claimKey(p), i); enterJoin(p); }); }
    case 'view-card': buzz(20); view.open = true; view.viewed = true; return render();
    case 'close-card': buzz(15); view.open = false; return render();
    case 'switch-name': { const p = view.p; return modal('Switching shows another player’s card. Only do this if you picked the wrong name.', 'Switch', () => { localStorage.removeItem(claimKey(p)); go({ name: 'join', p }); }); }
    case 'reveal-imp': return modal('Only reveal once the discussion is over.', 'Reveal', () => { buzz([30, 40, 30]); go({ ...view, name: 'jresult' }); });
    case 'back-card': return go({ ...view, name: 'mycard' });
    case 'leave-join': history.replaceState(null, '', location.pathname + location.search); return go({ name: 'home' });
    case 'reload': return location.reload();
  }
  save(); render();
});

// Custom-category editing from the list: long-press / double-click a custom category to edit it.
$app.addEventListener('dblclick', e => {
  const el = e.target.closest('[data-a=tog]'); if (!el) return;
  const c = S.custom.find(x => x.id === el.dataset.id);
  if (c) go({ name: 'editor', cat: JSON.parse(JSON.stringify(c)) });
});

Promise.all([fetch('categories.json').then(r => r.json()), fetch('images.json').then(r => r.ok ? r.json() : {}).catch(() => ({}))]).then(([d, im]) => { CATS = d; IMG = im;
  const keep = (S.selected || []).filter(id => allCats().some(c => c.id === id));
  S.selected = keep.length ? keep : allCats().map(c => c.id);
  // Categories added in an update start out selected; ones the player already knew about keep their choice.
  if (S.known) CATS.forEach(c => { if (!S.known.includes(c.id) && !S.selected.includes(c.id)) S.selected.push(c.id); });
  S.known = CATS.map(c => c.id); save();
  if (!picCount()) S.pictureMode = false;
  if (!openFromHash()) render(); });
addEventListener('hashchange', () => { if (CATS.length) openFromHash(); });
// Updates: the worker takes over a new version by itself; reload to pick it up, but only from the home screen so a round or an edit is never lost.
let updateReady = false;
const reloadIfIdle = () => { if (updateReady && view.name === 'home') location.reload(); };
function watchUpdates() {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) { updateReady = true; reloadIfIdle(); } });
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').then(reg => {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    setInterval(() => reg.update().catch(() => {}), 30 * 60 * 1000);
  }));
}
if ('serviceWorker' in navigator) watchUpdates();
