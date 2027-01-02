// SPDX-License-Identifier: MIT
// Arrangements of the controls on a phone that the user makes: the picture, a
// mouse pad, mouse buttons, a game pad and groups of keys are parts that can be
// put anywhere in any size, one arrangement for an upright phone and one for a
// phone on its side.
//
// core/layout.js and pc98/js/layout.js, and the two layout.css, are the same
// file twice: change both (test/layout.test.mjs compares them). What differs
// between the machines comes from the page, as `host` (see class Layouts).

// ---- the parts. Places and sizes are fractions of the screen, so that an
// arrangement still fits when the bars of a browser come and go.

/** id, name, what it is made of: keys (a list that the user can change), rows (a fixed block), or its own kind. */
export const PARTS = [
    ['bar', '配置・メニュー・リセット', 'bar', 0.2, 0.16], ['screen', 'ゲーム画面', 'screen', 0.6, 0.76],
    ['mouse', 'マウスパッド', 'mouse', 0.24, 0.5], ['mbtn', 'マウスボタン', 'mbtn', 0.2, 0.3],
    ['pad', '十字キー', 'pad', 0.2, 0.46], ['abtn', 'パッドのA・Bボタン', 'abtn', 0.2, 0.46], ['small', 'パッドの小ボタン', 'small', 0.2, 0.3],
    ['arrows', '矢印キー', 'rows', 0.2, 0.32], ['ten', 'テンキーと周辺', 'rows', 0.28, 0.7], ['letters', '文字キー', 'rows', 0.6, 0.42],
    ['nums', '数字キー', 'keys', 0.5, 0.16], ['game', 'ゲームでよく使うキー', 'keys', 0.2, 0.28], ['special', '特殊キー', 'keys', 0.4, 0.24],
    ['edit', '編集キー', 'keys', 0.3, 0.26], ['fkeys', 'ファンクションキー', 'keys', 0.5, 0.16], ['sys', '機能ボタン（セーブなど）', 'keys', 0.2, 0.32],
    ['mine', '自分用のボタン1', 'keys', 0.2, 0.2], ['mine2', '自分用のボタン2', 'keys', 0.2, 0.2],
];
const KIND = Object.fromEntries(PARTS.map(([t, , kind]) => [t, kind]));
const NAME = Object.fromEntries(PARTS.map(([t, name]) => [t, name]));
const ALWAYS = ['bar', 'screen'];       // without them there is no way back, or nothing to see
export const MOST_KEYS = 30;

const part = ([t, x, y, w, h]) => ({ t, x, y, w, h });
const made = (name, alpha, ...list) => ({ name, alpha, parts: list.map(part) });
/** Ready-made arrangements, for the right hand. */
export const TEMPLATES = {
    wide: {
        mouse: made('マウス中心', 100, ['screen', 0.2, 0, 0.6, 0.76], ['sys', 0, 0, 0.2, 0.3], ['game', 0, 0.31, 0.2, 0.27], ['mbtn', 0, 0.59, 0.2, 0.41],
            ['bar', 0.8, 0, 0.2, 0.16], ['mouse', 0.8, 0.17, 0.2, 0.83], ['special', 0.2, 0.77, 0.6, 0.23]),
        mousekey: made('マウス＋キーボード', 100, ['screen', 0.2, 0, 0.6, 0.57], ['sys', 0, 0, 0.2, 0.28], ['special', 0, 0.29, 0.2, 0.42], ['mbtn', 0, 0.72, 0.2, 0.28],
            ['bar', 0.8, 0, 0.2, 0.16], ['arrows', 0.8, 0.17, 0.2, 0.29], ['mouse', 0.8, 0.47, 0.2, 0.53], ['letters', 0.2, 0.58, 0.6, 0.42]),
        padmouse: made('パッド＋マウス', 100, ['screen', 0.2, 0, 0.6, 0.8], ['sys', 0, 0, 0.2, 0.28], ['mbtn', 0, 0.29, 0.2, 0.22], ['pad', 0, 0.52, 0.2, 0.48],
            ['bar', 0.8, 0, 0.2, 0.16], ['abtn', 0.8, 0.17, 0.2, 0.34], ['mouse', 0.8, 0.52, 0.2, 0.48], ['small', 0.2, 0.81, 0.6, 0.19]),
        pad: made('パッド中心', 100, ['screen', 0.2, 0, 0.6, 1], ['sys', 0, 0, 0.2, 0.34], ['pad', 0, 0.5, 0.2, 0.5],
            ['bar', 0.8, 0, 0.2, 0.16], ['small', 0.8, 0.17, 0.2, 0.32], ['abtn', 0.8, 0.5, 0.2, 0.5]),
        ten: made('テンキー中心', 100, ['screen', 0.2, 0, 0.51, 0.8], ['sys', 0, 0, 0.2, 0.34], ['game', 0, 0.35, 0.2, 0.3], ['arrows', 0, 0.66, 0.2, 0.34],
            ['bar', 0.8, 0, 0.2, 0.16], ['ten', 0.72, 0.17, 0.28, 0.83], ['special', 0.2, 0.81, 0.51, 0.19]),
        bigmouse: made('大きい画面＋マウス', 50, ['screen', 0, 0, 1, 1], ['sys', 0, 0, 0.2, 0.3], ['mbtn', 0, 0.55, 0.16, 0.45],
            ['bar', 0.8, 0, 0.2, 0.16], ['mouse', 0.72, 0.4, 0.28, 0.6]),
    },
    tall: {
        mouse: made('マウス中心', 100, ['screen', 0, 0, 1, 0.38], ['sys', 0, 0.39, 0.64, 0.075], ['bar', 0.65, 0.39, 0.35, 0.075],
            ['game', 0, 0.47, 1, 0.075], ['mouse', 0, 0.55, 1, 0.31], ['mbtn', 0, 0.865, 1, 0.135]),
        mousekey: made('マウス＋キーボード', 100, ['screen', 0, 0, 1, 0.38], ['sys', 0, 0.39, 0.64, 0.075], ['bar', 0.65, 0.39, 0.35, 0.075],
            ['special', 0, 0.47, 1, 0.075], ['mbtn', 0, 0.55, 0.27, 0.17], ['mouse', 0.28, 0.55, 0.72, 0.17], ['letters', 0, 0.725, 1, 0.275]),
        padmouse: made('パッド＋マウス', 100, ['screen', 0, 0, 1, 0.38], ['sys', 0, 0.39, 0.64, 0.075], ['bar', 0.65, 0.39, 0.35, 0.075],
            ['small', 0, 0.47, 1, 0.075], ['mbtn', 0, 0.55, 0.27, 0.17], ['mouse', 0.28, 0.55, 0.72, 0.17], ['pad', 0, 0.73, 0.48, 0.27], ['abtn', 0.52, 0.73, 0.48, 0.27]),
        pad: made('パッド中心', 100, ['screen', 0, 0, 1, 0.38], ['sys', 0, 0.39, 0.64, 0.075], ['bar', 0.65, 0.39, 0.35, 0.075],
            ['small', 0, 0.47, 1, 0.075], ['pad', 0, 0.58, 0.48, 0.42], ['abtn', 0.52, 0.58, 0.48, 0.42]),
        ten: made('テンキー中心', 100, ['screen', 0, 0, 1, 0.38], ['sys', 0, 0.39, 0.64, 0.075], ['bar', 0.65, 0.39, 0.35, 0.075],
            ['game', 0, 0.47, 1, 0.075], ['edit', 0, 0.55, 0.39, 0.19], ['arrows', 0, 0.75, 0.39, 0.25], ['ten', 0.4, 0.55, 0.6, 0.45]),
    },
};

// ---- sums

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const NEAR = 0.002;
export const mirror = (parts) => parts.map((p) => ({ ...p, x: 1 - p.x - p.w }));
export const overlaps = (a, b) => a.x + a.w > b.x + NEAR && b.x + b.w > a.x + NEAR && a.y + a.h > b.y + NEAR && b.y + b.h > a.y + NEAR;
/** The parts that `p` must not lie on. Everything may lie on the picture. */
export const others = (parts, p) => (p.t === 'screen' ? [] : parts.filter((o) => o.t !== p.t && o.t !== 'screen'));
const free = (r, around) => !around.some((o) => overlaps(r, o));
export const inside = (r) => { const w = Math.min(1, r.w), h = Math.min(1, r.h); return { ...r, w, h, x: clamp(r.x, 0, 1 - w), y: clamp(r.y, 0, 1 - h) }; };

/** The nearest place for `r` where it lies on nothing, or null. W, H: the screen in dots. */
export function place(r, around, W, H) {
    r = inside(r);
    if (free(r, around)) return r;
    // The corners of a free place touch the edges of the screen or of the others.
    const xs = [r.x, 0, 1 - r.w], ys = [r.y, 0, 1 - r.h];
    for (const o of around) { xs.push(o.x - r.w, o.x + o.w); ys.push(o.y - r.h, o.y + o.h); }
    let best = null, least = Infinity;
    for (const x of xs) for (const y of ys) {
        if (x < -1e-9 || y < -1e-9 || x + r.w > 1 + 1e-9 || y + r.h > 1 + 1e-9) continue;
        const far = Math.hypot((x - r.x) * W, (y - r.y) * H), at = { ...r, x, y };
        if (far < least && free(at, around)) { best = at; least = far; }
    }
    return best;
}
/** From `a`, which is free, as far toward `b` as it stays free. */
export function toward(a, b, around) {
    const at = (k) => ({ ...a, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, w: a.w + (b.w - a.w) * k, h: a.h + (b.h - a.h) * k });
    if (free(at(1), around)) return at(1);
    let low = 0, high = 1;
    for (let i = 0; i < 12; i++) { const k = (low + high) / 2; if (free(at(k), around)) low = k; else high = k; }
    return at(low);
}
/** In how many columns `n` buttons are the easiest to hit in w x h dots. */
export function columns(n, w, h, wide = 1.3) {
    let best = 1, most = 0;
    for (let c = 1; c <= n; c++) {
        const size = Math.min(w / c / wide, h / Math.ceil(n / c));
        if (size > most + 0.01) { most = size; best = c; }
    }
    return best;
}
/** How wide a text is, in heights of its letters. */
let pen = null;
const known = new Map();
function wideText(text) {
    if (!known.has(text)) {
        pen = pen || Object.assign(document.createElement('canvas').getContext('2d'), { font: '600 100px -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif' });
        known.set(text, pen.measureText(text).width / 100);
    }
    return known.get(text);
}
/**
 * The text and the size of its letters for a button of w x h dots: as large as it is easy to read, with room
 * around it. A Japanese word goes on in a second line when that makes it clearly larger. `measure`: see wideText.
 */
export function fit(text, w, h, round = false, measure = wideText) {
    const size = (t) => {
        const lines = t.split('\n');
        return Math.min(w * (round ? 0.76 : 0.87) / Math.max(...lines.map(measure), 0.1), lines.length > 1 ? h * (round ? 0.48 : 0.72) / lines.length / 1.15 : h * 0.46, 26);
    };
    let best = { text, size: size(text) };
    const letters = [...text];
    if (!text.includes('\n') && letters.length > 3 && !/[A-Z]/i.test(text)) {
        const at = Math.ceil(letters.length / 2), two = `${letters.slice(0, at).join('')}\n${letters.slice(at).join('')}`, s = size(two);
        if (best.size < 15 && s > best.size * 1.15) best = { text: two, size: s };
    }
    return { ...best, size: Math.max(7, best.size) };
}
const wideOf = (row) => row.reduce((sum, [, w = 1]) => sum + w, 0);
/** Whether a finger can still hit what is in a part of w x h dots. `n`: how many buttons, `rows`: of a fixed block. */
export function usable(t, w, h, n = 1, rows = null) {
    const kind = KIND[t];
    if (kind === 'screen') return w >= 120 && h >= 75;
    if (kind === 'mouse') return w >= 70 && h >= 60;
    if (kind === 'pad' || kind === 'abtn') return Math.min(w, h) >= 76;
    if (kind === 'rows') return w / Math.max(...rows.map(wideOf)) >= 22 && h / rows.length >= 22;
    const c = columns(n, w, h);
    return w / c >= 26 && h / Math.ceil(n / c) >= 22;
}

/** What was kept, made safe: known parts only, in the screen, with the ones that must be there. */
export function clean(edit) {
    const seen = new Set(), num = (v) => typeof v === 'number' && isFinite(v);
    const parts = (Array.isArray(edit && edit.parts) ? edit.parts : []).filter((p) => p && KIND[p.t] && !seen.has(p.t) && [p.x, p.y, p.w, p.h].every(num) && p.w > 0 && p.h > 0 && seen.add(p.t))
        .map(({ t, x, y, w, h, keys }) => ({ ...inside({ t, x, y, w, h }), ...(Array.isArray(keys) && KIND[t] === 'keys' ? { keys: keys.filter((k) => typeof k === 'string').slice(0, MOST_KEYS) } : {}) }));
    if (!seen.has('screen')) parts.unshift({ t: 'screen', x: 0.2, y: 0, w: 0.6, h: 0.76 });
    if (!seen.has('bar')) parts.push({ t: 'bar', x: 0.8, y: 0, w: 0.2, h: 0.16 });
    return { parts, alpha: clamp(num(edit && edit.alpha) ? edit.alpha : 100, 20, 100), lefty: !!(edit && edit.lefty) };
}
const emptyShape = () => ({ use: '', edits: {}, own: [] });
export function cleanStore(s) {
    s = s && typeof s === 'object' ? s : {};
    const shape = (o) => ({ ...emptyShape(), ...(o && typeof o === 'object' ? o : {}) });
    return { lefty: !!s.lefty, tall: shape(s.tall), wide: shape(s.wide), games: s.games && typeof s.games === 'object' ? s.games : {},
        full: { auto: !(s.full && s.full.auto === false), dots: !!(s.full && s.full.dots) } };
}
/**
 * The picture alone, as large as it gets. `crt`: as the monitor of the real machine showed it, 4:3, its dots a
 * little taller than wide; else the dots are square. Returns width / height.
 */
export const CRT = 4 / 3;
export const ratioOf = (full, dots) => (full.dots ? dots || 1.6 : CRT);

/** The arrangement `id` as it is shown now, or null for the usual screen. */
export function resolve(store, shape, id) {
    const { edits } = store[shape], edit = edits[id] && clean(edits[id]), from = edit || TEMPLATES[shape][id];
    if (!from) return null;
    return { alpha: from.alpha, parts: (edit ? edit.lefty : false) !== store.lefty ? mirror(from.parts) : from.parts.map((p) => ({ ...p })) };
}

// ---- on the page

const el = (tag, cls = '', text = '', props = {}) => Object.assign(document.createElement(tag), { className: cls, textContent: text }, props);
const tap = (text, act, cls = '') => el('button', cls, text, { type: 'button', onclick: act });
const PLAIN = [['', '標準']];

/**
 * host:
 *   rows         { arrows, ten, letters }: rows of [action, width], '' for a gap
 *   lists        { nums, game, special, edit, fkeys, sys, mine, mine2 }: actions
 *   actions      [[group, [[action, text]]]] to choose from
 *   label(a)     what is on the button of an action
 *   press(a, on) an action goes down or up ('mouse:1' and 'mouse:2' too)
 *   sticky, lit(a)   actions that stay down for the next one after a short tap; whether a lock is on
 *   small        names of the small buttons of the pad; padLabel(name)
 *   wirePad(pad, buttons), wireMouse(area), hold(element, down, up), letGo()
 *   screen       the element of the picture
 *   views        [[id, name]] of the usual screen on a phone on its side; view(), setView(id)
 *   start()      the arrangement to begin with when the usual screen is to be changed
 *   game()       the name of the game now, or ''
 *   back()       put the whole keyboard away, which was shown in place of the parts
 *   dots()       width / height of the picture in dots; wide(on): the browser's own full screen, may do nothing
 *   show(on), pause(on), menu(), reset() which asks first, load(), save(store)
 */
export class Layouts {
    constructor(host) {
        this.host = host;
        this.store = cleanStore(host.load());
        this.root = el('div', 'dk', '', { id: 'deck', hidden: true });
        this.now = null;            // what is shown: { alpha, parts }
        this.id = '';
        this.editing = false;
        this._parts = new Map();
        this._away = false;
        this.full = false;          // the picture alone, for a game controller
        this._stuck = new Map();    // action -> its button
        document.body.append(this.root);
        const names = Object.fromEntries(['a', 'b', ...host.small].map((n) => [n, el('button', `dk-key dk-${n}`, '', { type: 'button' })]));
        this._padButtons = names;
        this._seen = new ResizeObserver(() => this.labels());       // a part has another size, or can be seen again
        this._dpad = el('div', 'dk-pad');
        this._dpad.setAttribute('aria-label', '十字キー');
        this._dpad.append(...['▲', '▼', '◀', '▶'].map((c, i) => el('i', `dk-d${i}`, `${c}\uFE0E`)));
        host.wirePad(this._dpad, names);
        let wait = 0;
        const again = () => { cancelAnimationFrame(wait); wait = requestAnimationFrame(() => this.update()); };
        addEventListener('resize', again);
        addEventListener('orientationchange', again);
        addEventListener('blur', () => this.letGo());
        setInterval(() => this._lamps(), 150);
        this._makeBar();
        // Out of the browser's full screen by a gesture of the phone: the buttons come back too
        document.addEventListener('fullscreenchange', () => { const on = !!document.fullscreenElement; if (!on && this._wide && this.full) this.setFull(false); this._wide = on; });
        document.body.classList.toggle('lefty', this.store.lefty);
        this.update();
    }
    get shape() { return innerWidth > innerHeight ? 'wide' : 'tall'; }
    get size() { return [this.root.clientWidth || innerWidth, this.root.clientHeight || innerHeight]; }
    save() { this.host.save(this.store); }
    /** Which one is to be shown: as it was used with this game, or the last one. */
    wanted() {
        const own = (this.store.games[this.host.game()] || {})[this.shape], id = own !== undefined ? own : this.store[this.shape].use;
        return resolve(this.store, this.shape, id) ? id : '';
    }
    /** Take the other keyboard or a menu in place of all parts (true), or the parts again. */
    setAway(on) { if (this._away !== on) { this._away = on; this.update(); } }
    /** Show what is to be shown now. Call it when the game changes. */
    update() {
        if (this.editing && this.shape !== this._editShape) this.finish();
        if (!this.editing) this.id = this.wanted();
        const full = this.full && !this._away && !this.editing;
        this.now = this._away && !this.editing ? null : full ? { alpha: 100, parts: [{ t: 'screen', x: 0, y: 0, w: 1, h: 1 }] } : resolve(this.store, this.shape, this.id);
        document.body.classList.toggle('deck-full', full);
        this.bar.hidden = this.dots.hidden = !full;
        const on = !!this.now;
        if (on === this.root.hidden) {
            this.letGo();
            this.root.hidden = !on;
            document.body.classList.toggle('deck', on);
            this.host.show(on);
            if (!on) for (const k of ['left', 'top', 'width', 'height', '--dk-w', '--dk-h', '--dk-ratio']) this.host.screen.style.removeProperty(k);
        }
        if (on) this.draw();
        if (this.editing) this._frames();
    }
    choose(id) {
        this._keys = false;
        if (this.full) this.setFull(false);
        this.letGo();
        if (this._away && id) this.host.back();
        this.store[this.shape].use = id;
        const game = this.host.game();
        if (game) this.store.games[game] = { ...this.store.games[game], [this.shape]: id };
        this.save();
        this.update();
    }
    swap() {
        this.letGo();
        this.store.lefty = !this.store.lefty;
        document.body.classList.toggle('lefty', this.store.lefty);
        this.save();
        this.update();
    }

    // ---- the picture alone

    /** `auto`: a controller came, not a touch. */
    setFull(on, auto = false) {
        const keys = on && !!this._away;
        if (on === this.full && !keys) return;
        this.letGo();
        this.close();
        if (keys) this.host.back();
        const again = !on && this._keys;
        this._keys = keys;          // the keyboard was there: it comes back with the other buttons
        this.full = on;
        if (!auto || !on) this.host.wide(on);
        this.update();
        if (again && !this._away) this.host.keyboard();
        if (on) this._showBar('画面を触ると、このボタンが出ます', 6000);
    }
    /** A game controller came or went. */
    controller(there) {
        if (there && !this.editing && this.store.full.auto && matchMedia('(any-pointer: coarse)').matches) this.setFull(true, true);
        else if (!there) this.setFull(false);
    }
    _setFullOption(o) { this.store.full = { ...this.store.full, ...o }; this.save(); this.update(); }
    _makeBar() {
        const { host } = this, once = (a) => () => { host.press(a, true); host.press(a, false); this._showBar(); };
        this.bar = el('div', 'dk-full', '', { hidden: true });
        this.dots = tap('⋯', () => this._showBar(), 'dk-dots');
        this.dots.hidden = true;
        this.dots.setAttribute('aria-label', 'ボタンを出す');
        this._barNote = el('p');
        this._barShape = tap('', () => { this._setFullOption({ dots: !this.store.full.dots }); this._showBar(); });
        const buttons = [tap('元の画面に戻る', () => this.setFull(false), 'dk-main'), tap('セーブ', once('cmd:quicksave')), tap('ロード', once('cmd:quickload')),
            tap('メニュー', () => host.menu()), this._barShape];
        if (document.fullscreenEnabled) buttons.push(tap('ブラウザも全画面', () => { host.wide(!document.fullscreenElement); this._showBar(); }));
        buttons.push(tap('リセット', () => this._reset(), 'dk-reset'));
        this.bar.append(...buttons, this._barNote);
        this.root.append(this.bar, this.dots);
        document.addEventListener('pointerdown', (e) => { if (this.full && !this.bar.contains(e.target)) this._showBar(); }, true);
    }
    _reset() { this.letGo(); this.host.reset(); }
    /** Ask before something that cannot be undone. */
    sure(text, yes, act) { this._sheet(yes, el('p', '', text), tap(yes, () => { this.close(); act(); }, 'dk-main'), tap('やめる', () => this.close())); }
    _showBar(note = '', ms = 4000) {
        this._barNote.textContent = note;
        this._barShape.textContent = `縦横比：${this.store.full.dots ? 'ドットのまま' : '実機（4:3）'}`;
        this.bar.classList.add('shown');
        clearTimeout(this._barTimer);
        this._barTimer = setTimeout(() => this.bar.classList.remove('shown'), ms);
    }

    // ---- what works

    letGo() {
        for (const a of this._stuck.keys()) this.host.press(a, false);
        for (const b of this._stuck.values()) b.classList.remove('stuck', 'active');
        this._stuck.clear();
        this.host.letGo();
    }
    _lamps() {
        if (this.full && this.now && this.store.full.dots && this._ratio !== ratioOf(this.store.full, this.host.dots())) this.draw();      // the game changed the mode of the screen
        if (!this.now || !this.host.lit) return;
        for (const b of this.root.querySelectorAll('[data-lock]')) b.classList.toggle('on', !!this.host.lit(b.dataset.lock));
    }
    _key(action, text = this.host.label(action)) {
        const { host } = this, b = el('button', 'dk-key', text, { type: 'button' });
        b.dataset.act = action;
        if (host.lit && host.lit(action) !== undefined) b.dataset.lock = action;
        const sticky = host.sticky.includes(action);
        let since = 0, drop = false, down = false;
        host.hold(b, () => {
            down = true;
            b.classList.add('active');
            drop = false;
            if (sticky && this._stuck.has(action)) { drop = true; return; }
            since = performance.now();
            host.press(action, true);
        }, () => {
            if (!down) return;
            down = false;
            b.classList.remove('active');
            if (sticky && !drop && performance.now() - since < 300) { this._stuck.set(action, b); b.classList.add('stuck'); return; }
            b.classList.remove('stuck');
            this._stuck.delete(action);
            host.press(action, false);
            // SHIFT and the like were for this key
            if (!sticky && /^(key|both):/.test(action)) for (const [a, k] of [...this._stuck]) { host.press(a, false); k.classList.remove('stuck'); this._stuck.delete(a); }
        });
        return b;
    }
    keysOf(p) { return p.keys || this.host.lists[p.t] || []; }
    _build(p) {
        const box = el('div', `dk-part dk-is-${KIND[p.t]}`), { host } = this;
        box.dataset.part = p.t;
        const kind = KIND[p.t];
        if (kind === 'bar') box.append(tap('配置', () => this.open(), 'dk-key'), tap(host.menuText || 'メニュー', () => { this.letGo(); host.menu(); }, 'dk-key'), tap('リセット', () => this._reset(), 'dk-key dk-reset'));
        else if (kind === 'mouse') { const area = el('div', 'dk-mouse'); area.append(el('span', '', 'マウス')); host.wireMouse(area); box.append(area); }
        else if (kind === 'mbtn') box.append(this._key('mouse:1', '左'), this._key('mouse:2', '右'));
        else if (kind === 'pad') box.append(this._dpad);
        else if (kind === 'abtn') box.append(this._padButtons.b, this._padButtons.a);
        else if (kind === 'small') box.append(...host.small.map((n) => this._padButtons[n]));
        else if (kind === 'keys') box.append(...this.keysOf(p).map((a) => this._key(a)));
        else if (kind === 'rows') for (const row of host.rows[p.t]) {
            const line = el('div', 'dk-row');
            for (const [a, w = 1, text] of row) { const b = a ? this._key(a, text) : el('span'); b.style.flexGrow = w; line.append(b); }
            box.append(line);
        }
        box.addEventListener('contextmenu', (e) => e.preventDefault());
        return box;
    }
    _at(box, p) {
        const [W, H] = this.size;
        Object.assign(box.style, { left: `${p.x * W}px`, top: `${p.y * H}px`, width: `${p.w * W}px`, height: `${p.h * H}px` });
    }
    _screen(p) {
        const [W, H] = this.size, r = this.root.getBoundingClientRect(), s = this.host.screen.style;
        this._ratio = document.body.classList.contains('deck-full') ? ratioOf(this.store.full, this.host.dots()) : 1.6;
        s.setProperty('--dk-ratio', this._ratio);
        for (const [k, v] of [['left', r.left + p.x * W], ['top', r.top + p.y * H], ['width', p.w * W], ['height', p.h * H], ['--dk-w', p.w * W], ['--dk-h', p.h * H]]) s.setProperty(k, `${v}px`);
    }
    draw() {
        const [W, H] = this.size, seen = new Set();
        this.root.style.setProperty('--dk-alpha', this.now.alpha / 100);
        for (const p of this.now.parts) {
            const w = p.w * W, h = p.h * H;
            if (p.t === 'screen') { this._screen(p); continue; }
            seen.add(p.t);
            const made = KIND[p.t] === 'keys' ? this.keysOf(p).join() : '';
            let known = this._parts.get(p.t);
            if (!known || known.made !== made) {
                if (known) { this.letGo(); known.box.remove(); }
                known = { box: this._build(p), made };
                this._parts.set(p.t, known);
                this.root.append(known.box);
                this._seen.observe(known.box);
            }
            const { box } = known;
            box.hidden = false;
            this._at(box, p);
            if (!['pad', 'abtn', 'mouse', 'rows'].includes(KIND[p.t])) box.style.gridTemplateColumns = `repeat(${columns(box.children.length || 1, w, h)}, minmax(0, 1fr))`;
        }
        for (const [t, { box }] of this._parts) if (!seen.has(t)) box.hidden = true;
        this.labels();
    }
    /** Text on the buttons of the pad, and its size on all. Call it when the pad gets other actions. */
    labels() {
        for (const n in this._padButtons) { const b = this._padButtons[n]; b.textContent = this.host.padLabel(n); delete b.dataset.text; }
        if (!this.now) return;
        // Parts behind a menu or the start screen have no size: they get here again when they are seen (_seen)
        const all = [...this.root.querySelectorAll('.dk-part:not([hidden]) .dk-key')].map((b) => [b, b.clientWidth, b.clientHeight]).filter(([, w, h]) => w && h);
        const least = new Map();
        for (const k of all) {
            const [b, w, h] = k, box = b.closest('.dk-part'), text = b.dataset.text || (b.dataset.text = b.textContent);
            k.push(fit(text, w, h, !!b.closest('.dk-is-abtn')), box);
            least.set(box, Math.min(k[3].size, least.get(box) || 99));
        }
        for (const [b, , , { size, text }, box] of all) {
            if (b.textContent !== text) b.textContent = text;
            b.style.fontSize = `${Math.min(size, least.get(box) * 1.4)}px`;      // not too different from each other
        }
    }

    // ---- to choose one

    _sheet(title, ...content) {
        this.close();
        const box = el('div', 'dk-sheet'), inner = el('div', 'dk-panel'), head = el('header');
        inner.setAttribute('role', 'dialog');
        inner.setAttribute('aria-label', title);
        for (const type of ['keydown', 'keyup']) box.addEventListener(type, (e) => e.stopPropagation());       // a name that is typed is not for the game
        head.append(el('b', '', title), tap('閉じる', () => this.close()));
        inner.append(head, ...content);
        box.append(inner);
        box.addEventListener('click', (e) => { if (e.target === box) this.close(); });
        document.body.append(box);
        this._open = box;
        document.body.classList.add('dk-open');      // the game stands still
        return inner;
    }
    close() { if (this._open) this._open.remove(); this._open = null; document.body.classList.remove('dk-open'); }
    /** The game is to stand still: something is chosen or changed here. */
    get busy() { return this.editing || !!this._open; }
    _picture(parts) {
        const box = el('span', `dk-mini dk-${this.shape}`);
        for (const p of [...parts].sort((a, b) => (b.t === 'screen') - (a.t === 'screen'))) {
            const i = el('i', `dk-m-${p.t}`);
            Object.assign(i.style, { left: `${p.x * 100}%`, top: `${p.y * 100}%`, width: `${p.w * 100}%`, height: `${p.h * 100}%` });
            box.append(i);
        }
        return box;
    }
    names() {
        const { own } = this.store[this.shape];
        return [...Object.entries(TEMPLATES[this.shape]).map(([id, t]) => [id, t.name]), ...own.map(({ id, name }) => [id, name])].filter(([id]) => resolve(this.store, this.shape, id));
    }
    open() {
        this.letGo();
        const { host } = this, usual = el('div', 'dk-choices'), list = el('div', 'dk-choices dk-minis');
        const now = this.wanted(), wide = this.shape === 'wide';
        for (const [id, name] of wide ? host.views : PLAIN) {
            const b = tap(name, () => { this.close(); if (wide) host.setView(id); this.choose(''); });
            b.setAttribute('aria-pressed', !now && (!wide || host.view() === id));
            usual.append(b);
        }
        for (const [id, name] of this.names()) {
            const b = tap('', () => { this.close(); this.choose(id); });
            b.append(this._picture(resolve(this.store, this.shape, id).parts), el('span', '', name));
            b.setAttribute('aria-pressed', now === id);
            list.append(b);
        }
        const swap = tap('', () => { this.swap(); this.open(); }, 'dk-swap');
        swap.textContent = `⇄ 左右を入れ替え（左利き用）：${this.store.lefty ? '入' : '切'}`;
        swap.setAttribute('aria-pressed', this.store.lefty);
        const game = host.game() ? '選んだ配置は、ゲームごとに覚えます。' : '';
        const top = el('div', 'dk-choices');
        top.append(swap, tap('✎\uFE0E 配置を変える', () => { this.close(); this.edit(); }, 'dk-main'));
        const { full } = this.store, max = el('div', 'dk-choices'), set = (text, on, o) => { const b = tap(text, () => { this._setFullOption(o); this.open(); }); b.setAttribute('aria-pressed', on); return b; };
        max.append(tap('⛶\uFE0E 画面を最大にする', () => this.setFull(true), 'dk-main'), set(`コントローラーをつないだら自動で最大：${full.auto ? '入' : '切'}`, full.auto, { auto: !full.auto }),
            set('実機のモニターの形（4:3）', !full.dots, { dots: false }), set('ドットのままの形', full.dots, { dots: true }));
        this._sheet('配置', top, el('h3', '', 'いつもの画面'), usual, el('h3', '', '部品を自由に置ける画面'), list,
            el('h3', '', 'ゲーム画面だけを最大に（コントローラー向き）'), max,
            el('p', '', `「配置を変える」で、部品を動かす、大きさを変える、出す・隠すができます。${game}縦と横は別々に覚えます。`));
    }

    // ---- to change one

    edit() {
        if (this.full) this.setFull(false);
        if (this._away) this.host.back();
        if (!this.wanted()) this.choose(this.host.start());
        this.letGo();
        this._editShape = this.shape;
        this.editing = true;
        this._undo = [];
        this._picked = '';
        document.body.classList.add('deck-edit');
        this.host.pause(true);
        this.layer = el('div', 'dk-edit');
        this.tools = el('div', 'dk-tools');
        this.layer.append(this.tools);
        document.body.append(this.layer);
        this._gestures();
        this._say = '指で動かします。角を引くか、2本の指で大きさを変えます';
        this.update();
    }
    finish() {
        this.editing = false;
        this.close();
        this.layer.remove();
        document.body.classList.remove('deck-edit');
        this.host.pause(false);
        this.update();
    }
    /** Keep the arrangement as `next` is. */
    _keep(next, say = '', undo = true) {
        const shape = this.store[this.shape];
        if (undo) { this._undo.push(shape.edits[this.id] ? JSON.stringify(shape.edits[this.id]) : ''); if (this._undo.length > 50) this._undo.shift(); }
        shape.edits = { ...shape.edits, [this.id]: { parts: next.parts, alpha: next.alpha, lefty: this.store.lefty } };
        this._say = say;
        this.save();
        this.update();
    }
    _put(p, say) { this._keep({ ...this.now, parts: this.now.parts.map((o) => (o.t === p.t ? p : o)) }, say); }
    _count(p) { const kind = KIND[p.t]; return kind === 'keys' ? this.keysOf(p).length || 1 : kind === 'small' ? this.host.small.length : 2; }
    _usable(p) { const [W, H] = this.size; return usable(p.t, p.w * W, p.h * H, this._count(p), this.host.rows[p.t]); }
    /** A new size for a part: not too small, in the screen, not on another one. */
    _resize(from, to) {
        const [W, H] = this.size;
        to = inside(to);
        if (!this._usable(to) && (to.w * W < from.w * W || to.h * H < from.h * H)) return [from, 'これより小さくすると、押しにくくなります'];
        const got = toward(from, to, others(this.now.parts, from));
        return [got, Math.abs(got.w - to.w) + Math.abs(got.h - to.h) > 0.01 ? 'となりの部品に当たるので、ここまでです' : ''];
    }
    _scale(by) {
        const p = this.now.parts.find((o) => o.t === this._picked), w = Math.min(1, p.w * by), h = Math.min(1, p.h * by);
        const to = inside({ ...p, w, h, x: p.x + (p.w - w) / 2, y: p.y + (p.h - h) / 2 });
        let [got, say] = this._resize(p, to);
        // No room around it: it may move a little to grow.
        if (by > 1 && say) { const moved = place(to, others(this.now.parts, p), ...this.size); if (moved) { got = moved; say = ''; } }
        this._put(got, say);
    }
    _snap(r, around) {
        const [W, H] = this.size, near = (v, size, edges, scale) => {
            let best = v, least = 8;
            for (const e of edges) for (const at of [e, e - size]) { const d = Math.abs(at - v) * scale; if (d < least) { least = d; best = at; } }
            return best;
        };
        return inside({ ...r, x: near(r.x, r.w, [0, 1, ...around.flatMap((o) => [o.x, o.x + o.w])], W), y: near(r.y, r.h, [0, 1, ...around.flatMap((o) => [o.y, o.y + o.h])], H) });
    }
    _gestures() {
        const { layer } = this, fingers = new Map();
        let from = null, at = null, corner = '', far = 0, pinch = null;
        const gap = () => { const [a, b] = [...fingers.values()]; return Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)); };
        const rect = (p) => { this._at(this._frame.get(p.t), p); if (p.t === 'screen') this._screen(p); else this._at(this._parts.get(p.t).box, p); };
        for (const type of ['touchstart', 'touchmove']) layer.addEventListener(type, (e) => { if (!e.target.closest('.dk-tools') && e.cancelable) e.preventDefault(); }, { passive: false });
        layer.addEventListener('contextmenu', (e) => e.preventDefault());
        layer.addEventListener('pointerdown', (e) => {
            if (e.target.closest('.dk-tools')) return;
            e.preventDefault();
            layer.setPointerCapture(e.pointerId);
            fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY });
            if (fingers.size === 2 && from) { pinch = { gap: gap(), from: at }; return; }
            if (fingers.size > 1) return;
            const f = e.target.closest('.dk-frame');
            this._picked = f ? f.dataset.part : '';
            corner = e.target.dataset.corner || '';
            from = at = f ? this.now.parts.find((p) => p.t === this._picked) : null;
            far = 0; pinch = null;
            this._say = '';
            this._frames();
            layer.classList.add('moving');
        });
        layer.addEventListener('pointermove', (e) => {
            const f = fingers.get(e.pointerId);
            if (!f) return;
            f.x = e.clientX; f.y = e.clientY;
            if (!from) return;
            const [W, H] = this.size;
            if (pinch) {
                if (fingers.size < 2) return;
                const p = pinch.from, by = gap() / pinch.gap, w = Math.min(1, p.w * by), h = Math.min(1, p.h * by);
                at = inside({ ...p, w, h, x: p.x + (p.w - w) / 2, y: p.y + (p.h - h) / 2 });
                far = 99;
            } else {
                const dx = (f.x - f.x0) / W, dy = (f.y - f.y0) / H;
                far = Math.max(far, Math.hypot(f.x - f.x0, f.y - f.y0));
                if (far < 5) return;
                const around = this.now.parts.filter((o) => o.t !== from.t);
                if (!corner) at = this._snap({ ...from, x: from.x + dx, y: from.y + dy }, around);
                else {
                    let { x, y } = from, r = x + from.w, b = y + from.h;
                    const stick = (v, edges, scale) => edges.reduce((best, e) => (Math.abs(e - v) * scale < 8 ? e : best), clamp(v, 0, 1));
                    const xs = [0, 1, ...around.flatMap((o) => [o.x, o.x + o.w])], ys = [0, 1, ...around.flatMap((o) => [o.y, o.y + o.h])];
                    if (corner.includes('w')) x = Math.min(r - 0.03, stick(x + dx, xs, W)); else r = Math.max(x + 0.03, stick(r + dx, xs, W));
                    if (corner.includes('n')) y = Math.min(b - 0.03, stick(y + dy, ys, H)); else b = Math.max(y + 0.03, stick(b + dy, ys, H));
                    at = { ...from, x, y, w: r - x, h: b - y };
                }
            }
            rect(at);
            this._frame.get(at.t).classList.toggle('bad', !free(at, others(this.now.parts, at)) || !this._usable(at));
        });
        const end = (e) => {
            if (!fingers.delete(e.pointerId) || fingers.size) return;
            layer.classList.remove('moving');
            const was = from, to = at;
            from = at = null;
            if (!was || far < 5 || e.type !== 'pointerup') { this.update(); return; }
            if (corner || pinch) { this._put(...this._resize(was, to)); return; }
            const got = place(to, others(this.now.parts, was), ...this.size);
            if (!got) { this._say = 'ここには置けません。小さくするか、ほかの部品を動かしてください'; this.update(); return; }
            this._put(got, got.x !== to.x || got.y !== to.y ? '重ならない所に置きました' : '');
        };
        layer.addEventListener('pointerup', end);
        layer.addEventListener('pointercancel', end);
    }
    _frames() {
        const [W, H] = this.size, r = this.root.getBoundingClientRect(), { layer, tools } = this;
        Object.assign(layer.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${W}px`, height: `${H}px` });
        this._frame = new Map();
        const list = [...this.now.parts].sort((a, b) => (b.t === 'screen') - (a.t === 'screen') || (a.t === this._picked) - (b.t === this._picked)).map((p) => {
            const f = el('div', `dk-frame${p.t === this._picked ? ' picked' : ''}`);
            f.dataset.part = p.t;
            f.append(el('b', '', NAME[p.t]));
            if (p.t === this._picked) for (const c of ['nw', 'ne', 'sw', 'se']) { const k = el('i', `dk-corner dk-${c}`); k.dataset.corner = c; f.append(k); }
            this._at(f, p);
            this._frame.set(p.t, f);
            return f;
        });
        for (const f of layer.querySelectorAll('.dk-frame')) f.remove();
        layer.prepend(...list);
        const p = this.now.parts.find((o) => o.t === this._picked);
        tools.replaceChildren();
        const row = el('div', 'dk-line'), undo = tap('1つ戻す', () => this._back());
        undo.disabled = !this._undo.length;
        if (p) {
            row.append(el('b', '', NAME[p.t]), tap('－', () => this._scale(1 / 1.1)), tap('＋', () => this._scale(1.1)));
            if (KIND[p.t] === 'keys') row.append(tap('ボタンを選ぶ', () => this._chooseKeys(p.t)));
            if (!ALWAYS.includes(p.t)) row.append(tap('隠す', () => this._remove(p.t)));
            row.append(undo, tap('完了', () => this.finish(), 'dk-main'));
        } else {
            row.append(tap('部品', () => this._chooseParts()), tap('⇄ 左右', () => { this.swap(); this._undo = []; this._frames(); }),
                tap(`濃さ ${this.now.alpha}%`, () => { const all = [100, 75, 50, 30]; this._keep({ ...this.now, alpha: all.find((a) => a < this.now.alpha) || 100 }); }),
                undo, tap('ほか', () => this._more()), tap('完了', () => this.finish(), 'dk-main'));
        }
        tools.append(row);
        if (this._say) tools.append(el('p', '', this._say));
        // Out of the way of the part that is being changed
        tools.classList.toggle('low', p ? p.y + p.h / 2 < 0.5 : false);
    }
    _back() {
        const was = this._undo.pop(), edits = { ...this.store[this.shape].edits };
        if (was) edits[this.id] = JSON.parse(was); else delete edits[this.id];
        this.store[this.shape].edits = edits;
        this._say = '';
        this.save();
        this.update();
    }
    _remove(t) { this._picked = ''; this._keep({ ...this.now, parts: this.now.parts.filter((p) => p.t !== t) }, `「${NAME[t]}」を隠しました。「部品」でまた出せます`); }
    _add(t) {
        const [, , , w, h] = PARTS.find(([id]) => id === t), tall = this.shape === 'tall', around = this.now.parts.filter((p) => p.t !== 'screen');
        for (const k of [1, 0.85, 0.7, 0.55, 0.45]) for (const over of [false, true]) {
            const size = { t, w: Math.min(1, (tall ? w * 1.7 : w) * k), h: (tall ? h * 0.5 : h) * k };
            const spot = this._usable(size) && place({ ...size, x: 0.5 - size.w / 2, y: 0.5 - size.h / 2 }, over ? around : this.now.parts, ...this.size);
            if (!spot) continue;
            this._picked = t;
            this._keep({ ...this.now, parts: [...this.now.parts, spot] }, `「${NAME[t]}」を出しました。好きな所へ動かしてください`);
            return true;
        }
        return false;
    }
    _chooseParts() {
        const list = el('div', 'dk-choices'), note = el('p', '', '押すと、出したり隠したりできます。');
        for (const [t, name] of PARTS) {
            if (ALWAYS.includes(t)) continue;
            const has = this.now.parts.some((p) => p.t === t), b = tap(name, () => {
                if (has) { this._remove(t); this._chooseParts(); } else if (this._add(t)) this.close(); else note.textContent = `「${name}」を置く場所がありません。ほかの部品を小さくするか、隠してください。`;
            });
            b.setAttribute('aria-pressed', has);
            list.append(b);
        }
        this._sheet('部品', note, list);
    }
    _chooseKeys(t) {
        const p = this.now.parts.find((o) => o.t === t), keys = [...this.keysOf(p)], note = el('p'), groups = [];
        const say = (text = '') => { note.textContent = text || `今のボタン（この順に並びます）：${keys.map((a) => this.host.label(a)).join('、') || 'なし'}`; };
        const keep = () => { this._put({ ...this.now.parts.find((o) => o.t === t), keys: [...keys] }, ''); say(); };
        for (const [name, items] of this.host.actions) {
            const list = el('div', 'dk-choices dk-many');
            for (const [a, text] of items) {
                const b = tap(text, () => {
                    const at = keys.indexOf(a);
                    if (at >= 0) keys.splice(at, 1);
                    else {
                        keys.push(a);
                        const [W, H] = this.size, at = this.now.parts.find((o) => o.t === t);
                        if (keys.length > MOST_KEYS || !usable(t, at.w * W, at.h * H, keys.length)) { keys.pop(); say('これ以上は小さくなって押しにくいので、先に部品を大きくしてください。'); return; }
                    }
                    b.setAttribute('aria-pressed', at < 0);
                    keep();
                });
                b.setAttribute('aria-pressed', keys.includes(a));
                list.append(b);
            }
            groups.push(el('h3', '', name), list);
        }
        say();
        this._sheet(`${NAME[t]}のボタン`, note, tap('最初のボタンに戻す', () => { const q = { ...this.now.parts.find((o) => o.t === t) }; delete q.keys; this._put(q, ''); this._chooseKeys(t); }), ...groups);
    }
    _more() {
        const shape = this.store[this.shape], own = shape.own.find((o) => o.id === this.id), name = (this.names().find(([id]) => id === this.id) || [])[1] || '';
        const sure = (text, act) => { const b = tap(text, () => { if (b.dataset.sure) act(); else { b.dataset.sure = 1; b.textContent = `もう一度押すと：${text}`; } }); return b; };
        const field = el('input', '', '', { type: 'text', maxLength: 20, placeholder: '例：ウルティマ用' }), line = el('div', 'dk-name');
        field.setAttribute('aria-label', '新しい配置の名前');
        line.append(field, tap('別の名前で保存', () => {
            const id = `own${Date.now().toString(36)}`, title = field.value.trim() || `${name} ${shape.own.length + 2}`;
            shape.own = [...shape.own, { id, name: title, from: own ? own.from : this.id }];
            shape.edits = { ...shape.edits, [id]: { parts: this.now.parts, alpha: this.now.alpha, lefty: this.store.lefty } };
            this.id = id;
            this._undo = [];
            this._say = `「${title}」として保存しました`;
            this.choose(id);
            this.close();
        }, 'dk-main'));
        const back = sure('最初の配置に戻す', () => {
            const from = TEMPLATES[this.shape][own ? own.from : this.id] || TEMPLATES[this.shape].pad;
            this._picked = '';
            this._keep({ alpha: from.alpha, parts: this.store.lefty ? mirror(from.parts) : from.parts }, '最初の配置に戻しました');
            this.close();
        });
        const drop = own ? [sure('この配置を消す', () => {
            shape.own = shape.own.filter((o) => o.id !== this.id);
            const { [this.id]: gone, ...rest } = shape.edits;
            shape.edits = rest;
            this.id = own.from;
            for (const g of Object.values(this.store.games)) if (g[this.shape] === own.id) g[this.shape] = own.from;
            this._undo = [];
            this.choose(own.from);
            this.finish();
        })] : [];
        this._sheet(`「${name}」`, el('p', '', '変えた内容は、そのつど保存されます。'), line, back, ...drop);
    }
}
