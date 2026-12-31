// SPDX-License-Identifier: MIT
// =============================================================================
// On-screen game pad for touch devices: a direction pad and two buttons that
// act as keys or as the joystick on connector 1.
// =============================================================================

// Directions as bits, in the order of the joystick lines.
const UP = 1, DOWN = 2, LEFT = 4, RIGHT = 8;
const TRIGGER = [16, 32];

const TEN_KEY = {
    [UP]: 'Numpad8', [DOWN]: 'Numpad2', [LEFT]: 'Numpad4', [RIGHT]: 'Numpad6',
    [UP | LEFT]: 'Numpad7', [UP | RIGHT]: 'Numpad9', [DOWN | LEFT]: 'Numpad1', [DOWN | RIGHT]: 'Numpad3',
};
const CURSOR = { [UP]: 'ArrowUp', [DOWN]: 'ArrowDown', [LEFT]: 'ArrowLeft', [RIGHT]: 'ArrowRight' };

export const PAD_DIRECTIONS = [
    ['tenkey', 'テンキー'], ['tenkey5', 'テンキー（離すと5）'], ['cursor', 'カーソルキー'], ['joystick', 'ジョイスティック'],
];
export const PAD_KEYS = [
    ['Space', 'スペース'], ['Enter', 'リターン'], ['Escape', 'ESC'], ['ShiftLeft', 'シフト'],
    ['KeyZ', 'Z'], ['KeyX', 'X'], ['KeyC', 'C'], ['KeyA', 'A'], ['KeyS', 'S'], ['KeyY', 'Y'], ['KeyN', 'N'],
    ['Numpad0', 'テンキー0'], ['Numpad5', 'テンキー5'], ['Digit1', '1'], ['Digit2', '2'], ['F1', 'PF1'], ['F2', 'PF2'],
];
export const PAD_DEFAULTS = { directions: 'tenkey', a: 'Space', b: 'Enter' };

/** Direction bits for a touch at (x, y) from the centre of a pad of radius r. */
export function directionAt(x, y, r) {
    if (Math.hypot(x, y) < r * 0.22) return 0;
    const eighth = Math.round(Math.atan2(y, x) / (Math.PI / 4)) & 7;   // 0 = right, clockwise
    return [RIGHT, RIGHT | DOWN, DOWN, DOWN | LEFT, LEFT, LEFT | UP, UP, UP | RIGHT][eighth];
}

export class TouchPad {
    /**
     * @param {FM7Browser} fm7
     * @param {{ pad: HTMLElement, a: HTMLElement, b: HTMLElement }} parts
     */
    constructor(fm7, { pad, a, b }) {
        this._fm7 = fm7;
        this._pad = pad;
        this.settings = { ...PAD_DEFAULTS };
        this._bits = 0;             // direction held
        this._dirKey = null;        // key sent for it
        this._buttonKeys = [null, null];
        this._wirePad();
        this._wireButton(a, 0);
        this._wireButton(b, 1);
    }

    configure(settings) {
        this.releaseAll();
        this.settings = { ...this.settings, ...settings };
    }

    releaseAll() {
        this._setDirection(0);
        this._setButton(0, false);
        this._setButton(1, false);
    }

    _press(code) {
        if (code === 'ShiftLeft') this._fm7.keyboard.setVirtualShift(code, true);
        else this._fm7.keyboard.pressKey(code, false);
    }

    _release(code) {
        if (code === 'ShiftLeft') this._fm7.keyboard.setVirtualShift(code, false);
        else this._fm7.keyboard.releaseKey(code);
    }

    _setDirection(bits) {
        if (bits === this._bits) return;
        this._bits = bits;
        this._pad.dataset.dir = bits;
        const mode = this.settings.directions;
        if (mode === 'joystick') {
            this._fm7.touchPadLines = (this._fm7.touchPadLines | 15) & ~bits;
            return;
        }
        // The cursor keys have no diagonals: keep to the vertical one.
        const key = mode === 'cursor' ? CURSOR[bits] || CURSOR[bits & (UP | DOWN)] : TEN_KEY[bits];
        if ((key || null) === this._dirKey) return;
        if (this._dirKey) this._release(this._dirKey);
        this._dirKey = key || null;
        if (key) this._press(key);
        else if (mode === 'tenkey5') { this._press('Numpad5'); this._release('Numpad5'); }
    }

    _setButton(i, on) {
        if (this.settings.directions === 'joystick') {
            const line = TRIGGER[i];
            this._fm7.touchPadLines = on ? this._fm7.touchPadLines & ~line : this._fm7.touchPadLines | line;
            return;
        }
        const held = this._buttonKeys[i];
        if (on === (held !== null)) return;
        if (on) this._press(this._buttonKeys[i] = i === 0 ? this.settings.a : this.settings.b);
        else { this._release(held); this._buttonKeys[i] = null; }
    }

    _wirePad() {
        const pad = this._pad;
        let finger = null;
        const move = (e) => {
            const r = pad.getBoundingClientRect();
            this._setDirection(directionAt(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2, r.width / 2));
        };
        pad.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            if (finger !== null) return;
            finger = e.pointerId;
            pad.setPointerCapture(finger);   // follow the finger outside the pad
            move(e);
        });
        pad.addEventListener('pointermove', (e) => { if (e.pointerId === finger) move(e); });
        const end = (e) => { if (e.pointerId === finger) { finger = null; this._setDirection(0); } };
        pad.addEventListener('pointerup', end);
        pad.addEventListener('pointercancel', end);
        pad.addEventListener('contextmenu', (e) => e.preventDefault());
        keepTouch(pad);
    }

    _wireButton(el, i) {
        const set = (on) => { el.classList.toggle('active', on); this._setButton(i, on); };
        holdButton(el, () => set(true), () => set(false));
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
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
}
