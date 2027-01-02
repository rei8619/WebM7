// The keyboard of the PC-98: codes, a real keyboard, and one on the screen.
import { PAGES, KeyPopup, buildEasy, easyKey, easySame, easyPairs, keyboardBar, phoneShape, setLegend } from './easykbd.js';
import { holdButton } from './pads.js';
import { RomajiInput, ROMAJI_MARKS } from './romaji.js';

export const KEY = {
    Escape: 0x00, Digit1: 0x01, Digit2: 0x02, Digit3: 0x03, Digit4: 0x04, Digit5: 0x05, Digit6: 0x06, Digit7: 0x07, Digit8: 0x08,
    Digit9: 0x09, Digit0: 0x0A, Minus: 0x0B, Equal: 0x0C, IntlYen: 0x0D, Backspace: 0x0E, Tab: 0x0F,
    KeyQ: 0x10, KeyW: 0x11, KeyE: 0x12, KeyR: 0x13, KeyT: 0x14, KeyY: 0x15, KeyU: 0x16, KeyI: 0x17, KeyO: 0x18, KeyP: 0x19,
    BracketLeft: 0x1A, BracketRight: 0x1B, Enter: 0x1C, KeyA: 0x1D, KeyS: 0x1E, KeyD: 0x1F, KeyF: 0x20, KeyG: 0x21, KeyH: 0x22,
    KeyJ: 0x23, KeyK: 0x24, KeyL: 0x25, Semicolon: 0x26, Quote: 0x27, Backslash: 0x28, KeyZ: 0x29, KeyX: 0x2A, KeyC: 0x2B,
    KeyV: 0x2C, KeyB: 0x2D, KeyN: 0x2E, KeyM: 0x2F, Comma: 0x30, Period: 0x31, Slash: 0x32, IntlRo: 0x33, Space: 0x34,
    Convert: 0x35, PageUp: 0x36, PageDown: 0x37, Insert: 0x38, Delete: 0x39, ArrowUp: 0x3A, ArrowLeft: 0x3B, ArrowRight: 0x3C,
    ArrowDown: 0x3D, Home: 0x3E, End: 0x3F, NumpadSubtract: 0x40, NumpadDivide: 0x41, Numpad7: 0x42, Numpad8: 0x43, Numpad9: 0x44,
    NumpadMultiply: 0x45, Numpad4: 0x46, Numpad5: 0x47, Numpad6: 0x48, NumpadAdd: 0x49, Numpad1: 0x4A, Numpad2: 0x4B, Numpad3: 0x4C,
    NumpadEqual: 0x4D, Numpad0: 0x4E, NumpadComma: 0x4F, NumpadDecimal: 0x50, NonConvert: 0x51, F11: 0x52, F12: 0x53, F13: 0x54, F14: 0x55, F15: 0x56,
    Pause: 0x60, PrintScreen: 0x61, F1: 0x62, F2: 0x63, F3: 0x64, F4: 0x65, F5: 0x66, F6: 0x67, F7: 0x68, F8: 0x69, F9: 0x6A,
    F10: 0x6B, ShiftLeft: 0x70, ShiftRight: 0x70, CapsLock: 0x71, KanaMode: 0x72, AltLeft: 0x73, AltRight: 0x73,
    ControlLeft: 0x74, ControlRight: 0x74, NumpadEnter: 0x1C,
};
const REPEAT_FROM = 500, REPEAT_EVERY = 60;

/** What the keys give in kana mode: alone and with SHIFT. */
export const KANA = {
    Digit1: 'ﾇ', Digit2: 'ﾌ', Digit3: 'ｱｧ', Digit4: 'ｳｩ', Digit5: 'ｴｪ', Digit6: 'ｵｫ', Digit7: 'ﾔｬ', Digit8: 'ﾕｭ', Digit9: 'ﾖｮ', Digit0: 'ﾜｦ',
    Minus: 'ﾎ', Equal: 'ﾍ', IntlYen: 'ｰ', KeyQ: 'ﾀ', KeyW: 'ﾃ', KeyE: 'ｲｨ', KeyR: 'ｽ', KeyT: 'ｶ', KeyY: 'ﾝ', KeyU: 'ﾅ', KeyI: 'ﾆ',
    KeyO: 'ﾗ', KeyP: 'ｾ', BracketLeft: 'ﾞ', BracketRight: 'ﾟ｢', KeyA: 'ﾁ', KeyS: 'ﾄ', KeyD: 'ｼ', KeyF: 'ﾊ', KeyG: 'ｷ', KeyH: 'ｸ',
    KeyJ: 'ﾏ', KeyK: 'ﾉ', KeyL: 'ﾘ', Semicolon: 'ﾚ', Quote: 'ｹ', Backslash: 'ﾑ｣', KeyZ: 'ﾂｯ', KeyX: 'ｻ', KeyC: 'ｿ', KeyV: 'ﾋ',
    KeyB: 'ｺ', KeyN: 'ﾐ', KeyM: 'ﾓ', Comma: 'ﾈ､', Period: 'ﾙ｡', Slash: 'ﾒ･', IntlRo: 'ﾛ',
};
const KANA_KEY = new Map();
for (const name in KANA) [...KANA[name]].forEach((c, shift) => KANA_KEY.set(c, { code: KEY[name], shift: !!shift }));
const SHIFT = 0x70, KANA_LOCK = 0x72;

/** Takes keys from everywhere: a key goes up when the last one lets go of it. */
export class Keys {
    constructor() {
        this.machine = null;
        this.romaji = new RomajiInput();
        this._count = new Map();    // PC-98 code -> how many hold it
        this._repeat = null;
        this._queue = [];           // [code, down] that the romaji input still has to type
        this._wait = 0;
    }
    /** Letters are taken as romaji: chosen by the user, and the machine is in kana mode. */
    get romajiActive() { return this.romaji.enabled && !!this.machine && !!(this.machine.locks & 2); }
    setRomaji(on) {
        this.romaji.enabled = on;
        this.romaji.clear();
        if (this.machine && !!(this.machine.locks & 2) !== on) this._queue.push([KANA_LOCK, true], [KANA_LOCK, false]);
    }
    /** True when the key was taken as romaji. */
    _romaji(name) {
        const shifted = this._count.has(SHIFT);
        if (!this.romajiActive || this._count.has(0x73) || this._count.has(0x74)) return false;
        if (KEY[name] >= 0x70) return false;
        const r = this.romaji, letter = !shifted && /^Key[A-Z]$/.test(name) ? name[3].toLowerCase() : '';
        let kana = '', taken = true;
        if (letter) kana = r.type(letter);
        else if (name === 'Backspace' && r.backspace()) kana = '';
        else {
            const mark = shifted ? '' : ROMAJI_MARKS.get(name) || '';
            kana = r.flush() + mark;
            taken = !!mark;
        }
        for (const c of kana) {
            const { code, shift } = KANA_KEY.get(c);
            if (shift) this._queue.push([SHIFT, true]);
            this._queue.push([code, true], [code, false]);
            if (shift) this._queue.push([SHIFT, false]);
        }
        const digit = !shifted && /^Digit(\d)$/.exec(name);      // the numbers of the keypad stay numbers in kana mode
        if (!taken && (digit || this._queue.length)) {          // after the kana, not before them
            const code = KEY[digit ? 'Numpad' + digit[1] : name];
            this._queue.push([code, true], [code, false]);
            taken = true;
        }
        return taken;
    }
    press(name) {
        const code = KEY[name];
        if (code === undefined) return;
        if (!this._count.has(code) && this._romaji(name)) { this.romaji.held.add(name); return; }
        const n = this._count.get(code) || 0;
        this._count.set(code, n + 1);
        if (n || !this.machine) return;
        this.machine.key(code, true);
        this._repeat = code < 0x70 ? { code, next: performance.now() + REPEAT_FROM } : this._repeat;
    }
    release(name) {
        if (this.romaji.held.delete(name)) return;
        const code = KEY[name];
        const n = this._count.get(code);
        if (!n) return;
        if (n > 1) { this._count.set(code, n - 1); return; }
        this._count.delete(code);
        if (this._repeat && this._repeat.code === code) this._repeat = null;
        if (this.machine) this.machine.key(code, false);
    }
    releaseAll() {
        this._count.clear();
        this._repeat = null;
        this._queue = [];
        this.romaji.clear();
        if (this.machine) this.machine.releaseKeys();
    }
    /** The keyboard repeats the last key by itself. */
    tick(now, speed) {
        const r = this._repeat;
        if (!r || now < r.next || !this.machine) return;
        r.next = now + REPEAT_EVERY / Math.max(1, speed);
        this.machine.key(r.code, true);
    }
    /** Type what the romaji input made, one step in two frames. Call it with every frame of the machine. */
    frame() {
        if (!this._queue.length || (this._wait = (this._wait + 1) % 2)) return;
        const [code, down] = this._queue.shift();
        this.machine.key(code, down);
    }
}

// ---- on the screen: all keys of the PC-98

const k = (name, label = '', up = '', width = 1) => ({ name, label, up, width });
const row = (letters) => [...letters].map((c) => k('Key' + c, c));
const gap = (width = 1) => k(null, '', '', width);
const MAIN = [
    [k('Pause', 'STOP'), k('PrintScreen', 'COPY'), ...Array.from({ length: 10 }, (_, i) => k(`F${i + 1}`, `f･${i + 1}`))],
    [k('Escape', 'ESC'), ...['!', '"', '#', '$', '%', '&', "'", '(', ')'].map((up, i) => k('Digit' + (i + 1), String(i + 1), up)), k('Digit0', '0'), k('Minus', '-', '='), k('Equal', '^', '`'), k('IntlYen', '¥', '|'), k('Backspace', 'BS')],
    [k('Tab', 'TAB', '', 1.3), ...row('QWERTYUIOP'), k('BracketLeft', '@', '~'), k('BracketRight', '[', '{'), k('Enter', '↵', '', 1.7)],
    [k('ControlLeft', 'CTRL'), k('CapsLock', 'CAPS'), ...row('ASDFGHJKL'), k('Semicolon', ';', '+'), k('Quote', ':', '*'), k('Backslash', ']', '}'), k('Enter', '↵', '', 1)],
    [k('ShiftLeft', 'SHIFT', '', 1.9), ...row('ZXCVBNM'), k('Comma', ',', '<'), k('Period', '.', '>'), k('Slash', '/', '?'), k('IntlRo', '_'), k('ShiftRight', 'SHIFT', '', 1.9)],
    [k('KanaMode', 'カナ', '', 1.4), k('AltLeft', 'GRPH', '', 1.4), k('NonConvert', 'NFER', '', 1.4), k('Space', 'スペース', '', 6), k('Convert', 'XFER', '', 1.8)],
];
const TEN = [
    [k('F11', 'vf･1'), k('F12', 'vf･2'), k('F13', 'vf･3'), k('F14', 'vf･4'), k('F15', 'vf･5')],
    [k('PageUp', 'ROLL UP'), k('PageDown', 'ROLL DOWN'), k('Insert', 'INS'), k('Home', 'HOME CLR'), k('End', 'HELP'), k('NumpadSubtract', '-'), k('NumpadDivide', '/')],
    [k('Delete', 'DEL'), k('ArrowUp', '↑'), gap(), k('Numpad7', '7'), k('Numpad8', '8'), k('Numpad9', '9'), k('NumpadMultiply', '*')],
    [k('ArrowLeft', '←'), gap(), k('ArrowRight', '→'), k('Numpad4', '4'), k('Numpad5', '5'), k('Numpad6', '6'), k('NumpadAdd', '+')],
    [gap(), k('ArrowDown', '↓'), gap(), k('Numpad1', '1'), k('Numpad2', '2'), k('Numpad3', '3'), k('NumpadEqual', '=')],
    [gap(3), k('Numpad0', '0'), k('NumpadComma', ','), k('NumpadDecimal', '.'), k('NumpadEnter', '↵')],
];
const STICKY = new Set(['ShiftLeft', 'ShiftRight', 'ControlLeft', 'AltLeft']);
const LOCKS = { CapsLock: 1, KanaMode: 2 };


// ---- the keyboard with big keys for a phone (easykbd.js)

const FN = Array.from({ length: 10 }, (_, i) => [`F${i + 1}`, `f･${i + 1}`]);
const VF = Array.from({ length: 5 }, (_, i) => [`F${i + 11}`, `vf･${i + 1}`]);
const mods = (shift, w, kana, graph) => [easyKey('ShiftLeft', 'SHIFT', shift), ...easySame(w, [['ControlLeft', 'CTRL'], ['CapsLock', 'CAPS']]), easyKey('KanaMode', 'カナ', kana), easyKey('AltLeft', 'GRPH', graph)];
const FER = [['NonConvert', 'NFER'], ['Convert', 'XFER']];
const EDIT = [['Insert', 'INS'], ['Delete', 'DEL'], ['PageUp', 'ROLL UP'], ['PageDown', 'ROLL DN'], ['Home', 'HOME'], ['End', 'HELP'], ['Pause', 'STOP'], ['PrintScreen', 'COPY']];
export const EASY = {
    yen: 'IntlYen', bracket: 'Backslash', fn: FN,
    mods: {
        tall: [...mods(1.4, 1.2, 1, 1.25), ...easySame(1.25, FER), easyKey('Backspace', 'BS', 1.45)],
        left: [mods(1.1, 1, 0.85, 1.05), [easyKey('Escape', 'ESC'), ...easySame(1, FER), easyKey('Space', 'スペース', 2)]],
    },
    edit: {
        tall: [easySame(2, FN.slice(0, 5)), easySame(2, FN.slice(5)), easySame(2, VF), easySame(2, EDIT.slice(0, 5)), easySame(2, [...EDIT.slice(5), ['Tab', 'TAB'], ['NumpadEnter', 'RET']])],
        right: [easySame(1, VF), ...easyPairs(EDIT)],
    },
};
const PRINTED = new Map([...MAIN, ...TEN].flat().filter((key) => key.name).reverse().map((key) => [key.name, key]));
const kanaMark = (c) => (c === 'ﾞ' ? '゛' : c === 'ﾟ' ? '゜' : c.normalize('NFKC'));

/**
 * Build the keyboard in `box`. SHIFT, CTRL and GRPH stay down until the next key.
 * `settings` keeps kbdFull (all keys at once on a phone too) and kbdPage; `save`
 * is called when they change, `toPad` to go to the pad, `toFull` to the picture alone, `toReset` asks and resets.
 */
export function softKeyboard(box, keys, { settings, save, onHide, toPad, toFull, toReset }) {
    const sticky = new Map(), held = new Map(), pop = new KeyPopup();
    let locks = new Map(), easy = null, shape = '', bits = 0, ten = false, romaji = null;
    const kana = () => !!(bits & 2) && !keys.romaji.enabled;
    const shift = () => sticky.has('ShiftLeft') || sticky.has('ShiftRight');
    /** What a key gives now. */
    const legend = (name, label) => {
        const own = PRINTED.get(name);
        if (!KANA[name] || !own) return { main: label };
        if (kana()) return { main: kanaMark((shift() && KANA[name][1]) || KANA[name][0]), sub: shift() ? '' : own.label };
        if (/^Key/.test(name)) return { main: shift() !== !!(bits & 1) ? own.label : own.label.toLowerCase() };
        return shift() && own.up ? { main: own.up } : { main: own.label, sub: own.up };
    };
    const show = () => {
        const on = keys.romaji.enabled;
        box.classList.toggle('shifted', shift());
        box.classList.toggle('kana', kana());
        for (const [name, list] of locks) for (const b of list) b.classList.toggle('on', !!(bits & LOCKS[name]));
        romaji.classList.toggle('on', on);
        romaji.setAttribute('aria-pressed', on);
        romaji.textContent = on && keys.romaji.pending ? `ローマ字 ${keys.romaji.pending}` : 'ローマ字';
        if (easy) for (const [name, list] of easy) if (KANA[name]) for (const b of list) setLegend(b, legend(name, ''));
    };
    const drop = () => { for (const [name, el] of sticky) { keys.release(name); el.classList.remove('on'); } sticky.clear(); show(); };
    const attach = (b, name) => {
        if (STICKY.has(name)) {
            b.classList.add('mod');
            if (sticky.has(name)) { b.classList.add('on'); sticky.set(name, b); }     // still down from before the change
            holdButton(b, () => {
                if (sticky.has(name)) { keys.release(name); sticky.delete(name); b.classList.remove('on'); }
                else { keys.press(name); sticky.set(name, b); b.classList.add('on'); }
                show();
            }, () => {});
            return;
        }
        if (LOCKS[name]) { b.classList.add('lock'); locks.set(name, [...(locks.get(name) || []), b]); }
        holdButton(b, () => { held.set(b, name); pop.show(b, name, legend(name, b.dataset.label)); keys.press(name); b.classList.add('active'); }, () => letGo(b));
    };
    const letGo = (b) => {
        const name = held.get(b);
        if (!held.delete(b)) return;        // the keyboard changed under the finger
        pop.hide(b);
        keys.release(name);
        b.classList.remove('active');
        if (!LOCKS[name]) drop();
    };
    const change = (o) => { Object.assign(settings, o); save(); build(); };
    const PAD = { text: '🎮', title: 'ゲームパッドに切り替える', cls: 'pad', act: () => toPad() };
    const RESET = { text: 'リセット', title: '本体をリセットする（先に確かめます）', cls: 'small reset', act: () => toReset() };
    const close = (text) => ({ text, title: 'キーボードを閉じる', cls: 'small', act: onHide });
    const romajiButton = { text: 'ローマ字', title: 'ローマ字で打つとカナが入ります（例：ka → カ）', cls: 'small romaji', act: () => { keys.setRomaji(!keys.romajiActive); show(); } };

    function build() {
        for (const b of [...held.keys()]) letGo(b);
        pop.clear();
        locks = new Map();
        shape = phoneShape();
        const big = !!shape && !settings.kbdFull, split = big && shape === 'wide';
        box.classList.toggle('easy', big);
        box.classList.toggle('split', split);
        box.classList.toggle('ten', !big && ten);
        if (big) {
            const page = PAGES.some(([id]) => id === settings.kbdPage) ? settings.kbdPage : 'abc';
            const bar = keyboardBar([
                ...(split ? [] : [PAD]),
                ...PAGES.map(([id, text]) => ({ text: split ? text : text.replace('数字・', '数・'), on: id === page, act: () => change({ kbdPage: id }) })),
                ...(split ? [{ ...PAD, text: '🎮 パッド' }] : []),
                romajiButton, { text: '全キー', title: '全部のキーを一度に並べる', cls: 'small', act: () => change({ kbdFull: true }) },
                ...(split ? [{ text: '最大画面', title: 'ボタンを消して、ゲーム画面を最大にする', cls: 'small', act: () => toFull() }] : []), RESET, close(split ? '閉じる' : '×'),
            ]);
            const made = buildEasy(EASY, page, split, bar, attach);
            easy = made.keys;
            box.replaceChildren(made.box);
        } else {
            easy = null;
            const bar = keyboardBar([
                ...(shape ? [{ ...PAD, text: '🎮 パッド' }] : []),
                { text: ten ? '文字キー' : 'テンキー等', title: 'テンキーと編集のキー', cls: 'swap', act: () => { ten = !ten; build(); } }, romajiButton,
                ...(shape ? [{ text: '大きいキー', title: 'キーを大きくして、ページに分ける', act: () => change({ kbdFull: false }) }, RESET] : []), close('閉じる'),
            ]);
            bar.classList.add('kbd-bar');
            box.replaceChildren(bar, allKeys(attach));
        }
        romaji = box.querySelector('.romaji');
        show();
    }
    addEventListener('resize', () => { if (phoneShape() !== shape) build(); });
    keys.romaji.onChange = show;
    build();
    return {
        /** Let go of everything. */
        release() { for (const b of [...held.keys()]) letGo(b); drop(); },
        /** Show the locks as the machine has them. */
        lamps(now) { if (now !== bits || romaji.getAttribute('aria-pressed') !== String(keys.romaji.enabled)) { bits = now; show(); } },
    };
}

/** All keys as they are printed on the real keyboard. */
function allKeys(attach) {
    const area = document.createElement('div');
    area.className = 'kbd-pages';
    for (const rows of [MAIN, TEN]) {
        const el = document.createElement('div');
        el.className = 'kbd-page';
        for (const r of rows) {
            const line = document.createElement('div');
            line.className = 'kbd-row';
            for (const key of r) {
                const b = document.createElement(key.name ? 'button' : 'span');
                b.style.flexGrow = key.width;
                b.className = key.name ? 'key' : 'gap';
                line.append(b);
                if (!key.name) continue;
                b.type = 'button';
                b.dataset.label = key.label;
                const kana = KANA[key.name];
                if (key.label.length > 1) b.classList.add('small');
                if (kana) {
                    // letter, its shifted sign, kana, its shifted kana: as printed on the keys
                    for (const [name, text] of [['c', key.label], ['s', key.up], ['k', kanaMark(kana[0])], ['j', kana[1] ? kanaMark(kana[1]) : '']]) {
                        const s = document.createElement('i');
                        s.className = name;
                        s.textContent = text;
                        b.append(s);
                    }
                    b.classList.add('print');
                } else b.append(key.label);
                b.setAttribute('aria-label', key.name === 'Enter' || key.name === 'NumpadEnter' ? 'リターン' : key.label);
                attach(b, key.name);
            }
            el.append(line);
        }
        area.append(el);
    }
    return area;
}
