// The keyboard with big keys for a phone: pages of ten keys across, rows that
// are on every page, two halves when the phone lies on its side, and the
// character that is being pressed, shown above the finger.
//
// core/easykbd.js and pc98/js/easykbd.js, and the two easykbd.css, are the
// same file twice: change both (test/easykbd.test.mjs compares them).

export const PAGES = [['abc', '文字'], ['num', '数字・記号'], ['edit', 'F・編集']];

// Plain signs, not emoji (iOS)
const LEFT = '◀\uFE0E', RIGHT = '▶\uFE0E';
const key = (code, label, w = 1, note = '') => ({ code, label, w, note });
const gap = (w) => ({ code: '', label: '', w });
const same = (w, list) => list.map(([code, label]) => key(code, label, w));
const letters = (row) => [...row].map((c) => key('Key' + c, c));
const pairs = (list) => list.flatMap((_, i) => (i % 2 ? [] : [same(2.5, list.slice(i, i + 2))]));

/**
 * The rows of a page. `m` is the machine: yen and bracket (codes of the ¥ and
 * ] keys), fn ([code, label] of the ten function keys), mods and space (the
 * keys of the two lowest rows, for an upright phone and for the left half),
 * edit (the keys of the last page, likewise).
 * Upright: { page, fixed }, ten keys wide. Split: { left, right }, each
 * { page, fixed }, five keys wide. A row that only kana need has `kana` set.
 */
export function easyRows(m, page, split) {
    const symbols = ['Minus', 'Equal', m.yen, 'BracketLeft', 'BracketRight', m.bracket, 'Semicolon', 'Quote', 'IntlRo', 'Comma', 'Period', 'Slash'];
    const ten = [
        same(1, [['Numpad7', '7'], ['Numpad8', '8'], ['Numpad9', '9'], ['NumpadMultiply', '*'], ['NumpadDivide', '/']]),
        same(1, [['Numpad4', '4'], ['Numpad5', '5'], ['Numpad6', '6'], ['NumpadAdd', '+'], ['NumpadSubtract', '-']]),
        same(1, [['Numpad1', '1'], ['Numpad2', '2'], ['Numpad3', '3'], ['NumpadEqual', '='], ['NumpadComma', ',']]),
        [key('Numpad0', '0', 2), key('NumpadDecimal', '.'), key('NumpadEnter', 'RET', 2)],
    ];
    const wide = (row, by) => row.map((k) => ({ ...k, w: k.w * by }));
    const sym = (i, w) => symbols.slice(i * 3, i * 3 + 3).map((code) => key(code, '', w));
    const abc = [
        [...'1234567890'].map((c) => key('Digit' + c, c)),
        letters('QWERTYUIOP'),
        [...letters('ASDFGHJKL'), key('Semicolon', ';')],
        [...letters('ZXCVBNM'), key('Comma', ','), key('Period', '.'), key('Slash', '/')],
    ];
    const kana = ['Minus', 'Equal', m.yen, 'BracketLeft', 'BracketRight', 'Quote', m.bracket, 'IntlRo'].map((code) => key(code, '', 1.25));
    const only = (row) => Object.assign(row, { kana: true });
    const fn = same(1, m.fn);
    if (!split) {
        const body = {
            abc: [fn, ...abc, only([...kana])],
            num: [fn, ...ten.map((row, i) => [...sym(i, 1.2), gap(0.4), ...wide(row, 1.2)])],
            edit: m.edit.tall,
        }[page];
        const arrows = same(1, [['ArrowLeft', LEFT], ['ArrowUp', '▲'], ['ArrowDown', '▼'], ['ArrowRight', RIGHT]]);
        return { page: body, fixed: [m.mods.tall, [key('Escape', 'ESC', 1.2), key('Space', m.space || 'スペース', 3.2), ...arrows, key('Enter', 'RET', 1.6)]] };
    }
    const half = (from) => ({
        abc: () => [fn.slice(from, from + 5), ...abc.map((row) => row.slice(from, from + 5)), only(kana.slice(from && 4, from ? 8 : 4))],
        num: () => [fn.slice(from, from + 5), ...ten.map((row, i) => (from ? row : sym(i, 5 / 3)))],
        edit: () => (from ? m.edit.right : pairs(m.fn)),
    }[page]());
    return {
        left: { page: half(0), fixed: m.mods.left },
        right: { page: half(5), fixed: [
            [key('Tab', 'TAB'), key('ArrowUp', '▲'), key('Delete', 'DEL'), key('Backspace', 'BS', 2)],
            [key('ArrowLeft', LEFT), key('ArrowDown', '▼'), key('ArrowRight', RIGHT), key('Enter', 'RET', 2)],
        ] },
    };
}
export { key as easyKey, gap as easyGap, same as easySame, pairs as easyPairs };

/** How the phone is held: tall, wide, or '' for a bigger screen, where all keys fit. */
export function phoneShape() {
    if (matchMedia('(orientation: portrait) and (max-width: 600px)').matches) return 'tall';
    return matchMedia('(orientation: landscape) and (max-height: 600px)').matches ? 'wide' : '';
}

const el = (tag, cls, text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });

/**
 * A row of buttons that change the keyboard: [{ text, title, on, cls, act }].
 * They act when they are touched, so that a change takes no time in a game.
 */
export function keyboardBar(buttons) {
    const bar = el('div', 'ek-bar');
    for (const { text, title, on, cls = '', act } of buttons) {
        const b = el('button', `ek-tab ${cls}`, text);
        b.type = 'button';
        if (title) b.title = title;
        if (on !== undefined) b.setAttribute('aria-pressed', String(on));
        b.addEventListener('click', act);
        bar.append(b);
    }
    return bar;
}

/** The whole keyboard. `attach(button, code)` makes a key work. Returns the element and its keys by code. */
export function buildEasy(m, page, split, bar, attach) {
    const box = el('div', `ek ${split ? 'ek-split' : 'ek-tall'} ek-page-${page}`), keys = new Map();
    const rows = (list, cls) => {
        const part = el('div', cls);
        for (const row of list) {
            const line = el('div', row.kana ? 'ek-row kana-only' : 'ek-row');
            for (const k of row) {
                const b = el(k.code ? 'button' : 'span', k.code ? 'ek-key' : 'ek-gap');
                b.style.setProperty('--w', k.w);
                line.append(b);
                if (!k.code) continue;
                b.type = 'button';
                b.dataset.code = k.code;
                b.dataset.label = k.label;
                b.append(el('b', '', k.label), el('i', '', k.note));
                if (k.label.length > 1) b.classList.add('word');
                keys.set(k.code, [...(keys.get(k.code) || []), b]);
                attach(b, k.code);
            }
            part.append(line);
        }
        return part;
    };
    const pane = (cls, { page: body, fixed }) => {
        const p = el('div', `ek-pane ${cls}`);
        p.append(rows(body, 'ek-body'), rows(fixed, 'ek-fixed'));
        return p;
    };
    const all = easyRows(m, page, split);
    if (split) box.append(pane('ek-left', all.left), bar, pane('ek-right', all.right));
    else box.append(bar, pane('', all));
    return { box, keys };
}

/** Put the character that a key gives now on it: main (or img, an address) and the small one in the corner. */
export function setLegend(b, { main, sub = '', img = '' }) {
    const text = `${main}\n${sub}\n${img}`;
    if (b.dataset.legend === text) return;
    b.dataset.legend = text;
    b.firstChild.textContent = img ? '' : main;
    if (img) b.firstChild.append(Object.assign(new Image(), { src: img, alt: main }));
    b.lastChild.textContent = sub;
}

// What is shown above the finger: keys with one character, and the function keys
const POPS = /^(Digit|Key[A-Z]$|Numpad(?!Enter)|F\d|Minus|Equal|Backslash|Bracket|Semicolon|Quote|Intl|Comma|Period|Slash|Arrow)/;
/** The character of a pressed key, large, where the finger does not hide it. */
export class KeyPopup {
    constructor() { this._shown = new Map(); }
    show(button, code, { main, img }) {
        if (!POPS.test(code) || !(main || img)) return;
        this.hide(button);
        const pop = el('div', `ek-pop${!img && main.length > 1 && !main.endsWith('\uFE0E') ? ' word' : ''}`, img ? '' : main);
        if (img) pop.append(Object.assign(new Image(), { src: img, alt: '' }));
        document.body.append(pop);
        const r = button.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
        let x = r.left + r.width / 2 - w / 2, y = r.top - h - 4;
        if (y < 2) {        // no room above: beside the finger, toward the middle
            y = 2;
            x = r.left + r.width / 2 < innerWidth / 2 ? r.right + 24 : r.left - w - 24;
        }
        pop.style.left = `${Math.max(2, Math.min(innerWidth - w - 2, x))}px`;
        pop.style.top = `${y}px`;
        this._shown.set(button, pop);
    }
    hide(button) {
        this._shown.get(button)?.remove();
        this._shown.delete(button);
    }
    clear() { for (const b of [...this._shown.keys()]) this.hide(b); }
}
