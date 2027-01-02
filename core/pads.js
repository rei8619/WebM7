// SPDX-License-Identifier: MIT
// =============================================================================
// Game pads: what the directions and the buttons of the on-screen pad and of
// an external controller do. Both use PadOutput, each with its own settings.
//
// A button's action is a string:
//   key:<code>          a key of the machine (KeyboardEvent.code names)
//   joy:<1|2>           a trigger of the joystick
//   both:<code>:<1|2>   the two together
//   cmd:<name>          a function of the simulator (rewind, quick save, ...)
//   ''                  nothing
//
// A button may also repeat (rapid fire): while held it goes down and up again,
// timed by the clock of the machine, so that a game sees every shot at any speed.
// =============================================================================

import { MASTER_CLOCK_HZ } from './scheduler.js';
import { deathForce } from './cheats.js';

// Directions as bits, in the order of the joystick lines.
const UP = 1, DOWN = 2, LEFT = 4, RIGHT = 8;

const TEN_KEY = {
    [UP]: 'Numpad8', [DOWN]: 'Numpad2', [LEFT]: 'Numpad4', [RIGHT]: 'Numpad6',
    [UP | LEFT]: 'Numpad7', [UP | RIGHT]: 'Numpad9', [DOWN | LEFT]: 'Numpad1', [DOWN | RIGHT]: 'Numpad3',
};
// Each direction with its own key, two of them for a diagonal
const TEN_KEY_CROSS = { [UP]: 'Numpad8', [DOWN]: 'Numpad2', [LEFT]: 'Numpad4', [RIGHT]: 'Numpad6' };
const CURSOR = { [UP]: 'ArrowUp', [DOWN]: 'ArrowDown', [LEFT]: 'ArrowLeft', [RIGHT]: 'ArrowRight' };

export const PAD_DIRECTIONS = [
    ['both', 'テンキー＋ジョイスティック'], ['tenkey', 'テンキー'], ['tenkey5', 'テンキー（離すと5）'],
    ['tenkey4', 'テンキー2・4・6・8（斜めは2つ同時）'],
    ['cursor', 'カーソルキー'], ['joystick', 'ジョイスティック'],
];

const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c) => [`key:Key${c}`, c]);
const digits = [...'1234567890'].map((c) => [`key:Digit${c}`, c]);
const pads = [...'0123456789'].map((c) => [`key:Numpad${c}`, `テンキー${c}`]);
const pfs = Array.from({ length: 10 }, (_, i) => [`key:F${i + 1}`, `PF${i + 1}`]);
export const PAD_ACTIONS = [
    ['機能', [
        ['cmd:rewind', '巻き戻し（押す間）'], ['cmd:quicksave', 'クイックセーブ'], ['cmd:quickload', 'クイックロード'],
        ['cmd:states', 'セーブ一覧を開く'], ['cmd:fast', '早送り（押す間）'], ['cmd:pause', '一時停止'],
        ['cmd:speedup', '速度を上げる'], ['cmd:speeddown', '速度を下げる'], ['cmd:speed1', '速度を1倍に戻す'], ['cmd:speed', '速度を順に切り替え'],
        ['cmd:full', '最大画面の入・切'], ['cmd:rapid', '連射の入・切'], ['cmd:cheat', 'チートの入・切'],
    ]],
    ['ゲーム操作', [
        ['both:Space:1', 'スペース＋トリガー1'], ['both:Enter:2', 'リターン＋トリガー2'], ['joy:1', 'トリガー1'], ['joy:2', 'トリガー2'],
    ]],
    ['キー', [
        ['key:Space', 'スペース'], ['key:NonConvert', 'スペース1（無変換）'], ['key:Convert', 'スペース2（変換）'], ['key:AltLeft', 'GRAPH'],
        ['key:Enter', 'リターン'], ['key:Escape', 'ESC'], ['key:ShiftLeft', 'シフト'], ['cmd:break', 'BREAK'],
        ['key:Tab', 'TAB'], ['key:Backspace', 'BS'], ['key:ArrowUp', '↑'], ['key:ArrowDown', '↓'], ['key:ArrowLeft', '←'], ['key:ArrowRight', '→'],
        ...letters, ...digits, ...pads, ...pfs,
    ]],
    ['その他', [['', '割り当てなし']]],
];

// Rapid fire: frames (1/60 s of the machine) down, and the same number up.
export const RAPID_RATES = [['', '連射なし'], ['slow', '遅い'], ['mid', '普通'], ['fast', '速い']];
const RAPID_FRAMES = { slow: 6, mid: 4, fast: 2 };
const FRAME_TICKS = MASTER_CLOCK_HZ / 60;

/** Whether rapid fire makes sense for an action: keys and triggers only. */
export const canRepeat = (action) => /^(key|joy|both):/.test(action);

/** Label of an action, for a button face. */
export function actionLabel(action) {
    for (const [, items] of PAD_ACTIONS) for (const [id, text] of items) if (id === action) return text;
    return '';
}

export class PadOutput {
    /** Switch of rapid fire as a whole, for all pads. */
    static rapidOn = true;
    /**
     * While set, the machine waits for a press: any button or direction calls
     * it. A button for the machine does nothing else then.
     */
    static onWaitedPress = null;

    /**
     * @param {FM7Browser} fm7
     * @param {(lines: number) => void} setLines  takes the joystick lines (active low)
     * @param {(name: string, on: boolean, source: object) => void} command
     */
    constructor(fm7, setLines, command) {
        this._fm7 = fm7;
        this._setLines = setLines;
        this._command = command;
        this.settings = { directions: 'both', buttons: {} };
        this._bits = 0;
        this._dirKeys = [];
        this._held = new Map();     // button -> action being held
        this._rapid = new Map();    // button held with rapid fire -> { ticks, since, down }
    }

    configure(settings) {
        this.releaseAll();
        this.settings = settings;
    }

    releaseAll() {
        this.setDirection(0);
        for (const name of [...this._held.keys()]) this.setButton(name, false);
    }

    _key(code, on) {
        const k = this._fm7.keyboard;
        if (code === 'ShiftLeft') k.setVirtualShift(code, on);
        else if (on) k.pressKey(code, false);
        else k.releaseKey(code);
    }

    _updateLines() {
        const mode = this.settings.directions;
        let low = (mode === 'joystick' || mode === 'both') ? this._bits : 0;
        for (const [name, action] of this._held) {
            if (this._rapid.has(name) && !this._rapid.get(name).down) continue;
            const [kind, a, b] = action.split(':');
            const trigger = kind === 'joy' ? a : kind === 'both' ? b : null;
            if (trigger) low |= trigger === '1' ? 16 : 32;
        }
        this._setLines(0xFF & ~low);
    }

    /** @param {number} bits  1 up, 2 down, 4 left, 8 right */
    setDirection(bits) {
        if (bits === this._bits) return;
        if (bits && PadOutput.onWaitedPress) PadOutput.onWaitedPress();
        this._bits = bits;
        const mode = this.settings.directions;
        this._updateLines();
        if (mode === 'joystick') return;
        // The cursor keys have no diagonals: keep to the vertical one.
        const keys = mode === 'tenkey4' ? [UP, DOWN, LEFT, RIGHT].filter((d) => bits & d).map((d) => TEN_KEY_CROSS[d])
            : [mode === 'cursor' ? CURSOR[bits] || CURSOR[bits & (UP | DOWN)] : TEN_KEY[bits]].filter(Boolean);
        const was = this._dirKeys;
        this._dirKeys = keys;
        // A key that stays down is left alone
        for (const key of was) if (!keys.includes(key)) this._key(key, false);
        for (const key of keys) if (!was.includes(key)) this._key(key, true);
        if (mode === 'tenkey5' && was.length && !keys.length) { this._key('Numpad5', true); this._key('Numpad5', false); }
    }

    setButton(name, on) {
        if (on === this._held.has(name)) return;
        // A button lets go of what it pressed, even after a new assignment.
        const action = on ? this.settings.buttons[name] || '' : this._held.get(name);
        if (on && action && PadOutput.onWaitedPress) {
            PadOutput.onWaitedPress();
            if (!action.startsWith('cmd:')) return;
        }
        const wasUp = this._rapid.has(name) && !this._rapid.get(name).down;
        this._rapid.delete(name);
        if (on) {
            this._held.set(name, action);
            const frames = RAPID_FRAMES[this.settings.rapid && this.settings.rapid[name]];
            if (frames && PadOutput.rapidOn && canRepeat(action)) {
                this._rapid.set(name, { ticks: frames * FRAME_TICKS, since: null, down: true });
            }
        } else {
            this._held.delete(name);
        }
        this._updateLines();
        const [kind, arg] = action.split(':');
        if (kind === 'key' || kind === 'both') { if (!wasUp) this._key(arg, on); }
        else if (kind === 'cmd') this._command(arg, on, this);
    }

    /** True while a button repeats: call step() for every frame of the machine. */
    get repeating() { return this._rapid.size > 0; }

    /** @param {number} now  the clock of the machine, in master ticks */
    step(now) {
        for (const [name, r] of this._rapid) {
            // First call, or the clock went back (reset, rewind, a state loaded)
            if (r.since === null || now < r.since) r.since = now;
            if (now - r.since < r.ticks) continue;
            r.since += r.ticks;
            if (now - r.since >= r.ticks) r.since = now;
            r.down = !r.down;
            this._updateLines();
            const [kind, code] = this._held.get(name).split(':');
            if (kind !== 'joy') this._key(code, r.down);
        }
    }
}

// ---- On-screen pad ----

export const TOUCH_BUTTONS = [['a', 'A'], ['b', 'B'], ['s1', '1'], ['s2', '2'], ['s3', '3'], ['s4', '4']];
export const TOUCH_DEFAULTS = {
    directions: 'both',
    buttons: { a: 'both:Space:1', b: 'both:Enter:2', s1: 'cmd:quicksave', s2: 'cmd:quickload', s3: 'cmd:rewind', s4: 'cmd:fast' },
};

/**
 * Games with a pad of their own, used while the game runs.
 *   names  what the actions do in the game, for the button faces
 *   touch  what differs from the user's own settings of the on-screen pad
 * Death Force: the sword held with a direction is the hover. It looks at the
 * keys 2, 4, 6 and 8 alone (7 is not up and left), and the sword key does not
 * go together with the directions of the joystick.
 */
export const GAME_PADS = [{
    id: deathForce.id,
    name: 'デスフォース',
    title: deathForce.title,
    running: (fm7) => deathForce.present(fm7),
    names: { 'key:NonConvert': '剣', 'key:Convert': '銃', 'key:AltLeft': 'アイテム' },
    touch: { directions: 'tenkey4', buttons: { a: 'key:Convert', b: 'key:NonConvert', s4: 'key:AltLeft' } },
}];

/** The settings of a game's pad, made from the user's own ones. */
export function gamePadSettings(game, own) {
    const rapid = { ...own.rapid };
    for (const id in game.touch.buttons) delete rapid[id];
    return { directions: game.touch.directions, buttons: { ...own.buttons, ...game.touch.buttons }, rapid };
}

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
export function keepTouch(el) {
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
        6: 'cmd:quickload', 7: 'cmd:quicksave', 8: 'cmd:states', 9: 'cmd:pause', 10: '', 11: '',
    },
};

export class Controller {
    /** @param {PadOutput} output */
    constructor(fm7, output) {
        this._fm7 = fm7;
        this._output = output;
        this._timer = 0;
        this._down = new Set();
        this.name = '';
        // While set, presses go there (for the settings) and not to the machine.
        this.capture = null;
        this.onChange = null;       // a controller came or went
        const wake = () => { if (!this._timer) this._timer = requestAnimationFrame(() => this._poll()); };
        window.addEventListener('gamepadconnected', wake);
        wake();
    }

    _poll() {
        this._timer = 0;
        const pad = [...(navigator.getGamepads ? navigator.getGamepads() : [])].find((g) => g && g.connected);
        const name = pad ? pad.id || 'コントローラー' : '';
        this._fm7.mappedPad = pad ? pad.index : null;
        if (name !== this.name) {
            this.name = name;
            if (this.onChange) this.onChange();
        }
        if (!pad) {
            this._down.clear();
            this._output.releaseAll();
            return;                 // gamepadconnected starts it again
        }
        this._timer = requestAnimationFrame(() => this._poll());
        const on = (i) => { const b = pad.buttons[i]; return !!b && (b.pressed || b.value > 0.5); };
        for (const [i] of CONTROLLER_BUTTONS) {
            const now = on(i);
            if (now === this._down.has(i)) continue;
            if (now) this._down.add(i); else this._down.delete(i);
            if (this.capture) { if (now) this.capture(i); }
            else this._output.setButton(i, now);
        }
        if (this.capture) { this._output.releaseAll(); return; }
        const x = pad.axes[0] || 0, y = pad.axes[1] || 0;
        let bits = 0;
        if (Math.hypot(x, y) > 0.45) {
            if (y < -0.3) bits |= UP; else if (y > 0.3) bits |= DOWN;
            if (x < -0.3) bits |= LEFT; else if (x > 0.3) bits |= RIGHT;
        }
        if (on(12)) bits |= UP;
        if (on(13)) bits |= DOWN;
        if (on(14)) bits |= LEFT;
        if (on(15)) bits |= RIGHT;
        if ((bits & 3) === 3) bits &= ~3;
        if ((bits & 12) === 12) bits &= ~12;
        this._output.setDirection(bits);
    }
}
