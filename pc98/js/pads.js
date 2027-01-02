// SPDX-License-Identifier: MIT
// Game pads, from the unofficial WebM7 mod (WebM7: Copyright (c) 2026 7032 /
// Naomitsu Tsugiiwa, see licenses/WebM7-MIT.md), changed for the PC-98.
//
// A button's action is a string:
//   key:<name>          a key of the machine (names in keys.js)
//   joy:<1|2>           a trigger of the joystick
//   both:<name>:<1|2>   the two together
//   mouse:<1|2>         a mouse button, left or right
//   cmd:<name>          a function of the page (rewind, quick save, ...)
//   ''                  nothing

// Directions as bits, in the order of the joystick lines.
const UP = 1, DOWN = 2, LEFT = 4, RIGHT = 8;

const TEN_KEY = {
    [UP]: 'Numpad8', [DOWN]: 'Numpad2', [LEFT]: 'Numpad4', [RIGHT]: 'Numpad6',
    [UP | LEFT]: 'Numpad7', [UP | RIGHT]: 'Numpad9', [DOWN | LEFT]: 'Numpad1', [DOWN | RIGHT]: 'Numpad3',
};
const CURSOR = { [UP]: 'ArrowUp', [DOWN]: 'ArrowDown', [LEFT]: 'ArrowLeft', [RIGHT]: 'ArrowRight' };

export const PAD_DIRECTIONS = [
    ['both', 'テンキー＋ジョイスティック'], ['tenkey', 'テンキー'], ['tenkey5', 'テンキー（離すと5）'],
    ['cursor', 'カーソルキー'], ['joystick', 'ジョイスティック'], ['mouse', 'マウスを動かす'],
];

const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c) => [`key:Key${c}`, c]);
const digits = [...'1234567890'].map((c) => [`key:Digit${c}`, c]);
const pads = [...'0123456789'].map((c) => [`key:Numpad${c}`, `テンキー${c}`]);
const pfs = Array.from({ length: 10 }, (_, i) => [`key:F${i + 1}`, `F${i + 1}`]);
export const PAD_ACTIONS = [
    ['機能', [
        ['cmd:rewind', '巻き戻し（押す間）'], ['cmd:quicksave', 'クイックセーブ'], ['cmd:quickload', 'クイックロード'],
        ['cmd:states', 'セーブ一覧を開く'], ['cmd:fast', '早送り（押す間）'], ['cmd:speedup', '速度を上げる'], ['cmd:speeddown', '速度を下げる'], ['cmd:speednormal', '速度を1倍に戻す'], ['cmd:speed', '速度を順に切り替え'], ['cmd:rapid', '連射の入・切'], ['cmd:pause', '一時停止'], ['cmd:cheat', 'チートの入・切'],
        ['cmd:disks', 'ディスクを開く'], ['cmd:full', '最大画面の入・切'], ['cmd:keyboard', 'キーボードを開く・閉じる'], ['cmd:mouse', 'パッドとマウスの切り替え'],
    ]],
    ['ゲーム操作', [
        ['both:Space:1', 'スペース＋トリガー1'], ['both:Enter:2', 'リターン＋トリガー2'], ['joy:1', 'トリガー1'], ['joy:2', 'トリガー2'],
        ['mouse:1', 'マウス左ボタン'], ['mouse:2', 'マウス右ボタン'],
    ]],
    ['キー', [
        ['key:Space', 'スペース'], ['key:Enter', 'リターン'], ['key:Escape', 'ESC'], ['key:ShiftLeft', 'SHIFT'], ['key:ControlLeft', 'CTRL'], ['key:AltLeft', 'GRPH'],
        ['key:Convert', 'XFER'], ['key:NonConvert', 'NFER'], ['key:Pause', 'STOP'], ['key:PageUp', 'ROLL UP'], ['key:PageDown', 'ROLL DOWN'],
        ['key:Home', 'HOME CLR'], ['key:End', 'HELP'], ['key:Insert', 'INS'], ['key:Delete', 'DEL'],
        ['key:Tab', 'TAB'], ['key:Backspace', 'BS'], ['key:ArrowUp', '↑'], ['key:ArrowDown', '↓'], ['key:ArrowLeft', '←'], ['key:ArrowRight', '→'],
        ...letters, ...digits, ...pads, ...pfs,
    ]],
    ['その他', [['', '割り当てなし']]],
];

// Rapid fire: frames of the machine that a button stays down, and then up.
export const RAPID = [[0, '連射なし'], [6, '遅い'], [4, '普通'], [2, '速い']];
/** Only what the game itself reads can be fired rapidly, and not the STOP key. */
export const canRapid = (action) => /^(key|joy|both|mouse):/.test(action) && action !== 'key:Pause';

/** Label of an action, for a button face. */
export function actionLabel(action) {
    for (const [, items] of PAD_ACTIONS) for (const [id, text] of items) if (id === action) return text;
    return '';
}

export class PadOutput {
    /**
     * @param {{ press: Function, release: Function }} keys
     * @param {(lines: number) => void} setLines  takes the joystick lines (active low)
     * @param {(name: string, on: boolean, source: object) => void} command
     * @param {(button: number, on: boolean) => void} mouseButton
     */
    constructor(keys, setLines, command, mouseButton) {
        this._keys = keys;
        this._mouseButton = mouseButton;
        this._setLines = setLines;
        this._command = command;
        this.settings = { directions: 'both', buttons: {} };
        this._bits = 0;
        this._dirKey = null;
        this._held = new Map();     // button -> { action, every, down, count } being held
        this.rapid = true;          // the switch for all rapid buttons
        this._menu = null;          // buttons in the machine's setup menu
        this._over = null;          // buttons of the mouse mode
    }

    configure(settings) {
        this.releaseAll();
        this.settings = settings;
    }

    /** In the machine's setup menu: cursor keys, and these buttons. null: as set. */
    get menu() { return this._menu; }
    set menu(buttons) {
        if (buttons === this._menu) return;
        this.releaseAll();
        this._menu = buttons;
    }
    /** In the mouse mode: these buttons, and all others as set. null: as set. */
    get over() { return this._over; }
    set over(buttons) {
        if (buttons === this._over) return;
        this.releaseAll();
        this._over = buttons;
    }
    get _mode() { return this._menu ? 'cursor' : this.settings.directions; }

    releaseAll() {
        this.setDirection(0);
        for (const name of [...this._held.keys()]) this.setButton(name, false);
    }

    _key(code, on) {
        if (on) this._keys.press(code); else this._keys.release(code);
    }

    /** Direction bits while they move the mouse. */
    get mouseBits() { return this._mode === 'mouse' ? this._bits : 0; }

    _updateLines() {
        const mode = this._mode;
        let low = (mode === 'joystick' || mode === 'both') ? this._bits : 0;
        for (const { action, down } of this._held.values()) {
            if (!down) continue;
            const [kind, a, b] = action.split(':');
            const trigger = kind === 'joy' ? a : kind === 'both' ? b : null;
            if (trigger) low |= trigger === '1' ? 16 : 32;
        }
        this._setLines(0xFF & ~low);
    }

    /** @param {number} bits  1 up, 2 down, 4 left, 8 right */
    setDirection(bits) {
        if (bits === this._bits) return;
        this._bits = bits;
        const mode = this._mode;
        this._updateLines();
        if (mode === 'joystick' || mode === 'mouse') return;
        // The cursor keys have no diagonals: keep to the vertical one.
        const key = (mode === 'cursor' ? CURSOR[bits] || CURSOR[bits & (UP | DOWN)] : TEN_KEY[bits]) || null;
        if (key === this._dirKey) return;
        if (this._dirKey) this._key(this._dirKey, false);
        this._dirKey = key;
        if (key) this._key(key, true);
        else if (mode === 'tenkey5') { this._key('Numpad5', true); this._key('Numpad5', false); }
    }

    setButton(name, on) {
        if (on === this._held.has(name)) return;
        // A button lets go of what it pressed, even after a new assignment.
        if (on) {
            const own = (this._menu && this._menu[name]) || (this._over && this._over[name]), action = own || this.settings.buttons[name] || '';
            const held = { action, every: !own && canRapid(action) ? (this.settings.rapid || {})[name] || 0 : 0, down: false, count: 0 };
            this._held.set(name, held);
            this._act(held, true);
        } else {
            const held = this._held.get(name);
            this._held.delete(name);
            if (held.down) this._act(held, false);
        }
    }

    /** Rapid fire goes by the time of the machine: call it after every frame. */
    frame() {
        for (const held of this._held.values()) {
            if (!held.every) continue;
            if (!this.rapid) { if (!held.down) this._act(held, true); held.count = 0; continue; }
            if (++held.count < held.every) continue;
            held.count = 0;
            this._act(held, !held.down);
        }
    }

    _act(held, on) {
        held.down = on;
        this._updateLines();
        const [kind, arg] = held.action.split(':');
        if (kind === 'key' || kind === 'both') this._key(arg, on);
        else if (kind === 'mouse') this._mouseButton(+arg, on);
        else if (kind === 'cmd') this._command(arg, on, this);
    }
}

// ---- On-screen pad ----

export const TOUCH_BUTTONS = [['a', 'A'], ['b', 'B'], ['s1', '1'], ['s2', '2'], ['s3', '3'], ['s4', '4'], ['s5', '5']];
export const TOUCH_DEFAULTS = {
    directions: 'both',
    buttons: { a: 'both:Space:1', b: 'both:Enter:2', s1: 'key:Convert', s2: 'key:NonConvert', s3: 'key:Escape', s4: 'mouse:1', s5: 'mouse:2' },
};

/** Direction bits for a touch at (x, y) from the centre of a pad of radius r. */
export function directionAt(x, y, r) {
    if (Math.hypot(x, y) < r * 0.22) return 0;
    const eighth = Math.round(Math.atan2(y, x) / (Math.PI / 4)) & 7;   // 0 = right, clockwise
    return [RIGHT, RIGHT | DOWN, DOWN, DOWN | LEFT, LEFT, LEFT | UP, UP, UP | RIGHT][eighth];
}

/** Wire the elements of the on-screen pad to `output`. */
export function wireTouchPad(output, pad, buttons) {
    let finger = null;
    const set = (bits) => { pad.dataset.dir = bits; output.setDirection(bits); };
    const move = (e) => {
        const r = pad.getBoundingClientRect();
        set(directionAt(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2, r.width / 2));
    };
    keepTouch(pad);
    pad.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (finger !== null) return;
        finger = e.pointerId;
        pad.setPointerCapture(finger);   // follow the finger outside the pad
        move(e);
    });
    pad.addEventListener('pointermove', (e) => { if (e.pointerId === finger) move(e); });
    const end = (e) => { if (e.pointerId === finger) { finger = null; set(0); } };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(type, end);
    pad.addEventListener('contextmenu', (e) => e.preventDefault());
    for (const name in buttons) {
        const el = buttons[name];
        const press = (on) => { el.classList.toggle('active', on); output.setButton(name, on); };
        holdButton(el, () => press(true), () => press(false));
    }
}

/**
 * Keep a long touch for the element: without this, iOS may take it for a
 * scroll, a text selection or a menu and end it early.
 */
function keepTouch(el) {
    for (const type of ['touchstart', 'touchmove']) {
        el.addEventListener(type, (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    }
}

/** Call `down` while an element is pressed and `up` when it is let go. */
export function holdButton(el, down, up) {
    let finger = null;
    keepTouch(el);
    el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (finger !== null || el.disabled) return;
        finger = e.pointerId;
        el.setPointerCapture(finger);
        down();
    });
    const end = (e) => { if (e.pointerId === finger) { finger = null; up(); } };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(type, end);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
}

// ---- External controller ----

// Buttons of the standard layout, by the names on an Xbox controller. The
// direction pad (12-15) and the left stick give the direction.
export const CONTROLLER_BUTTONS = [
    [0, 'A'], [1, 'B'], [2, 'X'], [3, 'Y'], [4, 'LB'], [5, 'RB'], [6, 'LT'], [7, 'RT'],
    [8, 'View'], [9, 'Menu'], [10, '左スティック押し込み'], [11, '右スティック押し込み'],
];
export const CONTROLLER_DEFAULTS = {
    directions: 'both',
    buttons: {
        0: 'both:Space:1', 1: 'both:Enter:2', 2: 'key:KeyZ', 3: 'key:KeyX', 4: 'cmd:rewind', 5: 'cmd:fast',
        6: 'cmd:quickload', 7: 'cmd:quicksave', 8: 'cmd:states', 9: 'cmd:pause', 10: 'key:Escape', 11: 'mouse:1',
    },
};

/** The speed a stick asks for: nothing near the middle, slow for a small tilt, 1 at the edge. */
export function tilt(x, y) {
    const r = Math.hypot(x, y), v = Math.min(1, Math.max(0, (r - 0.15) / 0.8)) ** 1.8;
    return v ? [x / r * v, y / r * v] : [0, 0];
}

export class Controller {
    /** @param {PadOutput} output */
    constructor(output) {
        this._output = output;
        this._timer = 0;
        this._down = new Set();
        this.name = '';
        this.stick = [0, 0];        // how fast the mouse goes
        this.mousing = false;       // the mouse mode: the left stick moves the mouse too
        // While set, presses go there (for the settings) and not to the machine.
        this.capture = null;
        this.used = false;          // the last one the player used was the controller
        this.blocked = null;        // a function: buttons go there and not to the game
        this.onChange = null;       // a controller came or went
        const wake = () => { if (!this._timer) this._timer = requestAnimationFrame(() => this._poll()); };
        window.addEventListener('gamepadconnected', wake);
        wake();
    }

    _poll() {
        this._timer = 0;
        const pad = [...(navigator.getGamepads ? navigator.getGamepads() : [])].find((g) => g && g.connected);
        const name = pad ? pad.id || 'コントローラー' : '';
        if (name !== this.name) {
            this.name = name;
            if (this.onChange) this.onChange();
        }
        if (!pad) {
            this._down.clear();
            this.stick = [0, 0];
            this._output.releaseAll();
            return;                 // gamepadconnected starts it again
        }
        this._timer = requestAnimationFrame(() => this._poll());
        const on = (i) => { const b = pad.buttons[i]; return !!b && (b.pressed || b.value > 0.5); };
        for (const [i] of CONTROLLER_BUTTONS) {
            const now = on(i);
            if (now === this._down.has(i)) continue;
            if (now) { this._down.add(i); this.used = true; } else this._down.delete(i);
            if (this.blocked) { if (now) this.blocked(); }
            else if (this.capture) { if (now) this.capture(i); }
            else this._output.setButton(i, now);
        }
        if (this.capture || this.blocked) { this.stick = [0, 0]; this._output.releaseAll(); return; }
        const x = pad.axes[0] || 0, y = pad.axes[1] || 0;
        const r = tilt(pad.axes[2] || 0, pad.axes[3] || 0), l = this.mousing ? tilt(x, y) : [0, 0];
        this.stick = [r[0] + l[0], r[1] + l[1]];
        let bits = 0;
        if (!this.mousing && Math.hypot(x, y) > 0.45) {
            if (y < -0.3) bits |= UP; else if (y > 0.3) bits |= DOWN;
            if (x < -0.3) bits |= LEFT; else if (x > 0.3) bits |= RIGHT;
        }
        if (on(12)) bits |= UP;
        if (on(13)) bits |= DOWN;
        if (on(14)) bits |= LEFT;
        if (on(15)) bits |= RIGHT;
        if ((bits & 3) === 3) bits &= ~3;
        if ((bits & 12) === 12) bits &= ~12;
        if (bits || this.stick[0] || this.stick[1]) this.used = true;
        this._output.setDirection(bits);
    }
}
