// SPDX-License-Identifier: MIT
// Copyright (c) 2026 7032 / Naomitsu Tsugiiwa
/**
 * FM-7 Virtual (Software) Keyboard for mobile/tablet.
 *
 * Keytop glyphs are rendered from the CG ROM and update on modifier changes.
 */

import { GRAPH_MODE_CODES, KANA_OVERRIDE, KANA_SHIFT_OVERRIDE } from './keyboard.js';
import { getCGKeyCompositeDataURL, getCGGlyphDataURL } from './cgrom_glyph.js';
import { keepTouch } from './pads.js';
import { PAGES, KeyPopup, buildEasy, easyKey, easyGap, easySame, easyPairs, keyboardBar, phoneShape, setLegend } from './easykbd.js';

const BREAK_CODE = '_BREAK_';
// Buttons on the keyboard (FM77AV series): what they choose, and the settings
// they keep. The first choice is the default.
const CHOICES = {
    _LAYOUT_: { pref: 'webm7.ui.kbdLayout', name: '並び', options: [['av', 'AV実機'], ['std', '標準']] },
    _COLOR_: { pref: 'webm7.ui.kbdColor', name: '色', options: [['std', '標準'], ['sx', '40SX']] },
};
function chosen(code) {
    const { pref, options } = CHOICES[code];
    const value = localStorage.getItem(pref);
    return options.find(([id]) => id === value) || options[0];
}

// --- Typewriter key glyph tables (same as Keyboard panel in index.html) ---

const TYPEWRITER_CODES = new Set([
    'Digit1','Digit2','Digit3','Digit4','Digit5','Digit6','Digit7','Digit8','Digit9','Digit0',
    'Minus','Equal','Backslash',
    'KeyQ','KeyW','KeyE','KeyR','KeyT','KeyY','KeyU','KeyI','KeyO','KeyP',
    'BracketLeft',
    'KeyA','KeyS','KeyD','KeyF','KeyG','KeyH','KeyJ','KeyK','KeyL',
    'Semicolon','Quote','IntlBackslash',
    'KeyZ','KeyX','KeyC','KeyV','KeyB','KeyN','KeyM',
    'Comma','Period','Slash','IntlRo',
]);

// Upper legend of each key cap (SHIFT gives the upper legend).
const LABEL_SHIFT = new Map([
    ['1','!'], ['2','"'], ['3','#'], ['4','$'], ['5','%'],
    ['6','&'], ['7','\''], ['8','('], ['9',')'],
    ['-','='], ['^','~'], ['\u00A5','|'],
    ['@','`'], ['[','{'], [']','}'],
    [';','+'], [':','*'],
    [',','<'], ['.','>'], ['/','?'], ['"','_'],
]);

const LABEL_FM7_CODE = new Map([
    ['\u00A5', 0x5C],
]);

function _labelCodeUnshifted(label) {
    if (!label || label.length !== 1) return null;
    if (/^[A-Z]$/.test(label)) return label.toLowerCase().charCodeAt(0);
    return LABEL_FM7_CODE.get(label) ?? label.charCodeAt(0);
}
function _labelCodeShifted(label) {
    if (!label || label.length !== 1) return null;
    if (/^[A-Z]$/.test(label)) return label.charCodeAt(0);
    const s = LABEL_SHIFT.get(label);
    if (!s) return null;
    return LABEL_FM7_CODE.get(s) ?? s.charCodeAt(0);
}
function _glyphCodesFor(code, label) {
    return {
        left:   _labelCodeUnshifted(label),
        top:    _labelCodeShifted(label),
        right:  GRAPH_MODE_CODES.get(code) ?? null,
        bottom: KANA_OVERRIDE.get(code) ?? null,
    };
}
function _activePosition(shift, caps, graph, kana, label) {
    if (graph) return 'right';
    if (kana)  return 'bottom';
    if (label && /^[A-Z]$/.test(label)) {
        return (shift || caps) ? 'top' : 'left';
    }
    return shift ? 'top' : 'left';
}

// --- Layout definition ---

const K = (label, code, ...cls) => [label, code, ...cls];
const _ = ['', ''];
// A key, or a gap, `w` keys wide
const W = (w, label, code, ...cls) => Object.assign([label, code, ...cls], { w });
const G = (w) => W(w, '', '');
const LAYOUT = [
    // --- Top row 1 ---
    [W(4,'並び','_LAYOUT_'),W(4,'色','_COLOR_'),_,_,_,_,_,K('EL','End'),K('CLS','PageUp'),_,K('INS','Insert'),K('\u25B2','ArrowUp'),K('DEL','Delete')],
    // --- Top row 2 ---
    [K('BRK',BREAK_CODE,'break-key'),_,K('PF1','F1'),K('PF2','F2'),K('PF3','F3'),K('PF4','F4'),K('PF5','F5'),K('PF6','F6'),K('PF7','F7'),K('PF8','F8'),K('PF9','F9'),K('PF10','F10'),_,K('DUP','PageDown'),K('HOM','Home'),_,K('\u25C0','ArrowLeft'),K('\u25BC','ArrowDown'),K('\u25B6','ArrowRight')],
    // --- Main row 1: ESC~BS + numpad */+- ---
    [K('ESC','Escape'),K('1','Digit1'),K('2','Digit2'),K('3','Digit3'),K('4','Digit4'),K('5','Digit5'),K('6','Digit6'),K('7','Digit7'),K('8','Digit8'),K('9','Digit9'),K('0','Digit0'),K('-','Minus'),K('^','Equal'),K('\u00A5','Backslash'),K('BS','Backspace'),_,K('*','NumpadMultiply'),K('/','NumpadDivide'),K('+','NumpadAdd'),K('-','NumpadSubtract')],
    // --- Main row 2: TAB~RET + numpad 789= ---
    [K('TAB','Tab'),K('Q','KeyQ'),K('W','KeyW'),K('E','KeyE'),K('R','KeyR'),K('T','KeyT'),K('Y','KeyY'),K('U','KeyU'),K('I','KeyI'),K('O','KeyO'),K('P','KeyP'),K('@','BracketLeft'),K('[','BracketRight'),K('RET','Enter'),_,K('7','Numpad7'),K('8','Numpad8'),K('9','Numpad9'),K('=','NumpadEqual')],
    // --- Main row 3: CTR~] + numpad 456, ---
    [K('CTR','ControlLeft','ctrl'),K('A','KeyA'),K('S','KeyS'),K('D','KeyD'),K('F','KeyF'),K('G','KeyG'),K('H','KeyH'),K('J','KeyJ'),K('K','KeyK'),K('L','KeyL'),K(';','Semicolon'),K(':','Quote'),K(']','IntlBackslash'),_,_,_,K('4','Numpad4'),K('5','Numpad5'),K('6','Numpad6'),K(',','NumpadComma')],
    // --- Main row 4: SHF~SHF + numpad 123 + RT (two rows tall) ---
    [K('SHF','ShiftLeft','shift'),K('Z','KeyZ'),K('X','KeyX'),K('C','KeyC'),K('V','KeyV'),K('B','KeyB'),K('N','KeyN'),K('M','KeyM'),K(',','Comma'),K('.','Period'),K('/','Slash'),K('"','IntlRo'),K('SHF','ShiftRight'),_,_,_,K('1','Numpad1'),K('2','Numpad2'),K('3','Numpad3'),K('RT','NumpadEnter','key-tall')],
    // --- Main row 5: CAP/GRP/(無変換)/(変換)/SPACE/カナ + numpad 0 (two cells wide) . ---
    // 無変換 / 変換 は FM77AV 以降のみ表示
    [K('CAP','CapsLock','led'),K('GRP','AltLeft'),K('\u7121\u5909\u63DB','NonConvert','av-key'),K('\u5909\u63DB','Convert','av-key'),K('SPACE','Space','space'),K('\u30AB\u30CA','AltRight','led'),_,_,_,_,_,K('0','Numpad0','key-wide'),K('.','NumpadDecimal'),_],
];

// --- Portrait (tall phone) layout ---
// Same key set as LAYOUT, but the cursor / edit cluster and the numeric
// keypad are stacked BELOW the main typewriter block instead of sitting to
// its right. This keeps the keyboard narrow (fits a portrait phone width) so
// each key can be drawn larger. Widest rows are the main block = 15 columns.
const PORTRAIT_LAYOUT = [
    // --- Function keys ---
    [K('BRK',BREAK_CODE,'break-key'),K('PF1','F1'),K('PF2','F2'),K('PF3','F3'),K('PF4','F4'),K('PF5','F5'),K('PF6','F6'),K('PF7','F7'),K('PF8','F8'),K('PF9','F9'),K('PF10','F10')],
    // --- Main row 1: ESC~BS ---
    [K('ESC','Escape'),K('1','Digit1'),K('2','Digit2'),K('3','Digit3'),K('4','Digit4'),K('5','Digit5'),K('6','Digit6'),K('7','Digit7'),K('8','Digit8'),K('9','Digit9'),K('0','Digit0'),K('-','Minus'),K('^','Equal'),K('\u00A5','Backslash'),K('BS','Backspace')],
    // --- Main row 2: TAB~RET ---
    [K('TAB','Tab'),K('Q','KeyQ'),K('W','KeyW'),K('E','KeyE'),K('R','KeyR'),K('T','KeyT'),K('Y','KeyY'),K('U','KeyU'),K('I','KeyI'),K('O','KeyO'),K('P','KeyP'),K('@','BracketLeft'),K('[','BracketRight'),K('RET','Enter')],
    // --- Main row 3: CTR~] ---
    [K('CTR','ControlLeft','ctrl'),K('A','KeyA'),K('S','KeyS'),K('D','KeyD'),K('F','KeyF'),K('G','KeyG'),K('H','KeyH'),K('J','KeyJ'),K('K','KeyK'),K('L','KeyL'),K(';','Semicolon'),K(':','Quote'),K(']','IntlBackslash')],
    // --- Main row 4: SHF~SHF ---
    [K('SHF','ShiftLeft','shift'),K('Z','KeyZ'),K('X','KeyX'),K('C','KeyC'),K('V','KeyV'),K('B','KeyB'),K('N','KeyN'),K('M','KeyM'),K(',','Comma'),K('.','Period'),K('/','Slash'),K('"','IntlRo'),K('SHF','ShiftRight')],
    // --- Main row 5: CAP/GRP/(\u7121\u5909\u63DB)/(\u5909\u63DB)/SPACE/\u30AB\u30CA ---
    [K('CAP','CapsLock','led'),K('GRP','AltLeft'),K('\u7121\u5909\u63DB','NonConvert','av-key'),K('\u5909\u63DB','Convert','av-key'),K('SPACE','Space','space'),K('\u30AB\u30CA','AltRight','led')],
    // --- Cursor / edit cluster (left) + numeric keypad (right), below main ---
    [K('CLS','PageUp'),K('\u25B2','ArrowUp'),K('INS','Insert'),_,K('*','NumpadMultiply'),K('/','NumpadDivide'),K('+','NumpadAdd'),K('-','NumpadSubtract')],
    [K('\u25C0','ArrowLeft'),K('\u25BC','ArrowDown'),K('\u25B6','ArrowRight'),_,K('7','Numpad7'),K('8','Numpad8'),K('9','Numpad9'),K('=','NumpadEqual')],
    [K('HOM','Home'),K('DEL','Delete'),K('EL','End'),_,K('4','Numpad4'),K('5','Numpad5'),K('6','Numpad6'),K(',','NumpadComma')],
    [K('DUP','PageDown'),W(3,'並び','_LAYOUT_'),K('1','Numpad1'),K('2','Numpad2'),K('3','Numpad3'),K('RT','NumpadEnter','key-tall')],
    [_,W(3,'色','_COLOR_'),K('0','Numpad0','key-wide'),K('.','NumpadDecimal'),_],
];

// --- The arrangement of a real FM77AV (docs/Keyboard_Manual.md, 1-5) ---
// The three space bars, RETURN over two rows, and the rows shifted against
// each other. The main block is 15 keys wide. The left and middle space bars
// are drawn wider than the real ones, to be easy to hit.
const keys = (...list) => list.map(([label, code]) => K(label, code));
const PF = (from) => [0, 1, 2, 3, 4].map((i) => K(`PF${from + i}`, `F${from + i}`));
const AV_MAIN = [
    LAYOUT[2].slice(0, 15),
    [W(1.5,'TAB','Tab'), ...LAYOUT[3].slice(1, 13), G(0.25), W(1.25,'RET','Enter','key-tall')],
    [W(1.75,'CTRL','ControlLeft','ctrl'), ...LAYOUT[4].slice(1, 13), G(1.25)],
    [W(2.25,'SHIFT','ShiftLeft','shift'), ...LAYOUT[5].slice(1, 12), W(1.75,'SHIFT','ShiftRight')],
    [G(0.75), K('CAP','CapsLock','led'), W(1.5,'GRAPH','AltLeft'), W(3,'スペース1','NonConvert','bar'), W(3,'スペース2','Convert','bar'),
        W(4,'スペース3','Space','bar'), K('かな','AltRight','led'), G(0.75)],
];
const TEN = [
    keys(['*','NumpadMultiply'], ['/','NumpadDivide'], ['+','NumpadAdd'], ['-','NumpadSubtract']),
    keys(['7','Numpad7'], ['8','Numpad8'], ['9','Numpad9'], ['=','NumpadEqual']),
    keys(['4','Numpad4'], ['5','Numpad5'], ['6','Numpad6'], [',','NumpadComma']),
    [...keys(['1','Numpad1'], ['2','Numpad2'], ['3','Numpad3']), K('RET','NumpadEnter','key-tall')],
    [W(2,'0','Numpad0'), K('.','NumpadDecimal'), _],
];
const AV_LAYOUT = [
    [W(4,'並び','_LAYOUT_'), W(4,'色','_COLOR_'), G(5), K('EL','End'), K('CLS','PageUp'), G(0.5), W(1.25,'INS','Insert'), W(1.5,'\u25B2','ArrowUp'), W(1.25,'DEL','Delete')],
    [W(1.5,'BREAK',BREAK_CODE,'break-key'), G(0.5), ...PF(1), G(0.5), ...PF(6), G(0.5), K('DUP','PageDown'), K('HOME','Home'),
        G(0.5), W(1.25,'\u25C0','ArrowLeft'), W(1.5,'\u25BC','ArrowDown'), W(1.25,'\u25B6','ArrowRight')],
    ...AV_MAIN.map((row, i) => [...row, G(0.5), ...TEN[i]]),
];
// Upright phone: the edit and cursor keys and the ten key pad go below, wider.
const LOW = 1.7;
const wide = (row) => row.map((k) => Object.assign([...k], { w: (k.w || 1) * LOW }));
const AV_PORTRAIT_LAYOUT = [
    [W(1.5,'BREAK',BREAK_CODE,'break-key'), G(0.25), ...PF(1), G(0.25), ...PF(6), G(3)],
    ...AV_MAIN,
    ...[
        [K('EL','End'), K('CLS','PageUp'), _],
        [K('DUP','PageDown'), K('HOME','Home'), _],
        [K('INS','Insert'), K('\u25B2','ArrowUp'), K('DEL','Delete')],
        keys(['\u25C0','ArrowLeft'], ['\u25BC','ArrowDown'], ['\u25B6','ArrowRight']),
        [W(1.5,'並び','_LAYOUT_'), W(1.5,'色','_COLOR_')],
    ].map((row, i) => [...wide(row), G(15 - 7 * LOW), ...wide(TEN[i])]),
];
// What the real space bars do as the keys of a Japanese PC keyboard
// Keys in the colour of the letters; the rest are in the other one
const MAIN_KEYS = /^(Digit|Key[A-Z]$|Numpad(\d|Decimal)|F\d|Minus|Equal|Backslash|Bracket|Semicolon|Quote|Intl|Comma|Period|Slash|Space|Convert|NonConvert)/;
const KEY_NOTE = new Map([['NonConvert', '無変換'], ['Convert', '変換']]);

// --- The keyboard with big keys (easykbd.js) ---
const EASY_PREF = 'webm7.ui.kbdStyle';      // easy (the default) or full: all keys at once
const PAGE_PREF = 'webm7.ui.kbdPage';
const EDIT_KEYS = [['Insert', 'INS'], ['Delete', 'DEL'], ['End', 'EL'], ['PageUp', 'CLS'], ['PageDown', 'DUP'], ['Home', 'HOME']];
export function easyMachine(av) {
    const fn = Array.from({ length: 10 }, (_, i) => [`F${i + 1}`, `PF${i + 1}`]);
    const colour = (w) => (av ? easyKey('_COLOR_', '色：標準', w) : easyGap(w));
    const bars = (w) => [easyKey('NonConvert', 'スペース1', w, '無変換'), easyKey('Convert', 'スペース2', w, '変換')];
    const mods = (shift, ctrl, w, graph) => [easyKey('ShiftLeft', 'SHIFT', shift), easyKey('ControlLeft', 'CTRL', ctrl), ...easySame(w, [['CapsLock', 'CAP'], ['AltRight', 'かな']]), easyKey('AltLeft', 'GRPH', graph)];
    return {
        yen: 'Backslash', bracket: 'IntlBackslash', fn, space: av ? 'スペース3' : 'スペース',
        mods: {
            tall: av ? [...mods(1.3, 1.15, 0.95, 1.2), ...bars(1.6), easyKey('Backspace', 'BS', 1.25)]
                : [...mods(1.6, 1.2, 1.2, 1.3), easyKey('Tab', 'TAB', 1.3), easyKey('Backspace', 'BS', 2.2)],
            left: [mods(1.15, 1, 0.85, 1.15), av ? [easyKey('Escape', 'ESC', 0.9), ...bars(1.35), easyKey('Space', 'スペース3', 1.4)] : [easyKey('Escape', 'ESC', 1.5), easyKey('Space', 'スペース', 3.5)]],
        },
        edit: {
            tall: [easySame(2, fn.slice(0, 5)), easySame(2, fn.slice(5)), [easyKey(BREAK_CODE, 'BREAK', 2), ...easySame(2, EDIT_KEYS.slice(0, 4))],
                [...easySame(2, EDIT_KEYS.slice(4)), easyKey('Tab', 'TAB', 2), colour(4)]],
            right: [...easyPairs(EDIT_KEYS), [easyKey(BREAK_CODE, 'BREAK', 5)], [colour(5)]],
        },
    };
}
const LEGENDS = new Set([...TYPEWRITER_CODES, 'BracketRight']);
const LABEL_OF = new Map(LAYOUT.flat().filter(([, code]) => LEGENDS.has(code)).map(([label, code]) => [code, label]));
function kanaText(code) {
    const c = String.fromCharCode(code - 0xA1 + 0xFF61);
    return c === '\uFF9E' ? '゛' : c === '\uFF9F' ? '゜' : c.normalize('NFKC');
}

// Use the portrait layout on narrow, portrait-oriented screens.
function _portraitMode() {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(orientation: portrait) and (max-width: 600px)').matches;
}

class SoftKeyboard {
    constructor(container, keyboard, fm7) {
        this._container = container;
        this._keyboard = keyboard;
        this._fm7 = fm7;
        this._shiftHeld = false;
        this._grphHeld = false;
        this._keyElements = new Map();
        this._prevGlyphState = '';
        this._down = new Set();
        this._pop = new KeyPopup();
        this._build();
        this._startLabelRefresh();
        this._watchOrientation();
    }

    /** tall, wide, or '' where the keyboard is a part of a longer page. */
    _shape() {
        const shape = phoneShape();
        if (shape === 'wide' && (document.body.dataset.view === 'page' || !window.matchMedia('(any-pointer: coarse)').matches)) return '';
        return shape;
    }

    /** The arrangement to show: easy, av or std, and a letter for an upright phone. */
    _wanted() {
        const machine = document.body.classList.contains('machine-av');
        const shape = this._shape();
        if (shape && localStorage.getItem(EASY_PREF) !== 'full') return `easy ${shape}${machine ? ' av' : ''}`;
        const av = machine && chosen('_LAYOUT_')[0] === 'av';
        return (av ? 'av' : 'std') + (_portraitMode() ? ' p' : '');
    }

    _build() {
        // The keys that are down will not see their finger leave.
        for (const code of this._down) this._keyboard.releaseKey(code);
        this._down.clear();
        if (this._breakHeld) { this._breakHeld = false; this._fm7.releaseBreak(); }
        this._pop.clear();
        this._grphHeld = false;
        this._shown = this._wanted();
        if (this._shown.startsWith('easy')) { this._buildEasy(); return; }
        this._easyKeys = null;
        const av = this._shown.startsWith('av');
        this._portrait = this._shown.endsWith('p');
        const el = this._container;
        el.innerHTML = '';
        this._keyElements = new Map();
        this._prevGlyphState = '';
        const layout = av ? (this._portrait ? AV_PORTRAIT_LAYOUT : AV_LAYOUT) : this._portrait ? PORTRAIT_LAYOUT : LAYOUT;
        el.classList.remove('easy', 'split', 'kana');
        el.classList.toggle('portrait', this._portrait);
        el.classList.toggle('color-sx', chosen('_COLOR_')[0] === 'sx');

        // Close button
        const closeBtn = document.createElement('button');
        closeBtn.className = 'skb-close';
        closeBtn.textContent = '\u00D7';
        closeBtn.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            this._close();
        });
        closeBtn.addEventListener('contextmenu', e => e.preventDefault());
        el.appendChild(closeBtn);
        if (this._shape()) {
            const bar = keyboardBar([...(this._portrait ? [this._padButton()] : []), { text: '大きいキー', title: 'キーを大きくして、ページに分ける', act: () => this._choose(EASY_PREF, 'easy') }, this._fullButton()]);
            bar.classList.add('skb-bar');
            el.appendChild(bar);
        }

        layout.forEach((row, ri) => {
            const rowEl = document.createElement('div');
            rowEl.className = 'skb-row';
            // Add a small gap above the main block (wide: row 2, portrait: row 1).
            if (ri === (this._portrait ? 1 : 2)) rowEl.style.marginTop = '2px';

            row.forEach((key) => {
                const [label, code, ...extra] = key;
                const size = (node) => {
                    if (!key.w) return;
                    node.classList.add('skb-w');
                    node.style.setProperty('--w', key.w);
                };
                if (!label && !code) {
                    const sp = document.createElement('div');
                    sp.className = 'skb-spacer';
                    size(sp);
                    rowEl.appendChild(sp);
                    return;
                }

                const btn = document.createElement('button');
                let cls = 'skb-key';
                extra.forEach(c => { if (c) cls += ' ' + c; });
                if (code === 'Enter') cls += ' enter-wide';
                btn.className = cls;
                btn.dataset.code = code || '';
                btn.dataset.label = label;
                if (MAIN_KEYS.test(code)) btn.classList.add('main');
                size(btn);

                const labelSpan = document.createElement('span');
                labelSpan.className = 'skb-label';
                labelSpan.textContent = label;
                btn.appendChild(labelSpan);

                const choice = CHOICES[code];
                if (choice) {
                    const now = chosen(code);
                    const next = choice.options[(choice.options.indexOf(now) + 1) % choice.options.length];
                    btn.classList.add('choice');
                    btn.title = `キーボードの${choice.name}を「${next[1]}」に変える`;
                    labelSpan.textContent = `${choice.name}:${now[1]}`;
                    btn.addEventListener('click', () => {
                        localStorage.setItem(choice.pref, next[0]);
                        this._rebuild();
                    });
                    rowEl.appendChild(btn);
                    return;
                }
                if (av && KEY_NOTE.has(code)) {
                    const note = document.createElement('small');
                    note.textContent = KEY_NOTE.get(code);
                    btn.appendChild(note);
                }

                if (code) this._keyElements.set(code, btn);

                this._attachEvents(btn, code);
                rowEl.appendChild(btn);
            });

            el.appendChild(rowEl);
        });
    }

    _choose(pref, value) {
        localStorage.setItem(pref, value);
        this._rebuild();
    }
    _close() {
        this.hide();
        const kbdBtn = document.getElementById('mobileKbdBtn');
        if (kbdBtn) kbdBtn.classList.remove('active');
        localStorage.setItem('webm7.ui.vkbd', '0');
    }
    _padButton() {
        return { text: '\u{1F3AE} パッド', title: 'ゲームパッドに切り替える', cls: 'pad', act: () => document.getElementById('mobilePadBtn').click() };
    }

    _fullButton() {
        return { text: this._portrait ? '最大' : '最大画面', title: 'ボタンを消して、ゲーム画面を最大にする', act: () => document.getElementById('tallFullBtn').click() };
    }

    /** The keyboard with big keys. */
    _buildEasy() {
        const el = this._container, split = this._shown.includes('wide');
        const stored = localStorage.getItem(PAGE_PREF), page = PAGES.some(([id]) => id === stored) ? stored : 'abc';
        this._portrait = !split;
        this._keyElements = new Map();
        el.classList.remove('portrait');
        el.classList.add('easy');
        el.classList.toggle('split', split);
        el.classList.toggle('color-sx', chosen('_COLOR_')[0] === 'sx');
        const bar = keyboardBar([
            ...(split ? [] : [{ ...this._padButton(), text: '\u{1F3AE}' }]),
            ...PAGES.map(([id, text]) => ({ text, on: id === page, act: () => this._choose(PAGE_PREF, id) })),
            ...(split ? [this._padButton()] : []),
            { text: '全キー', title: '全部のキーを一度に並べる', cls: 'small', act: () => this._choose(EASY_PREF, 'full') },
            { ...this._fullButton(), cls: 'small' },
            ...(split ? [{ text: 'リセット', title: '本体をリセットする（先に確かめます）', cls: 'small', act: () => document.getElementById('mobileResetBtn').click() }] : []),
            { text: split ? '閉じる' : '\u00D7', title: 'キーボードを閉じる', cls: 'small', act: () => this._close() },
        ]);
        const { box, keys } = buildEasy(easyMachine(this._shown.endsWith('av')), page, split, bar, (b, code) => {
            const choice = CHOICES[code];
            if (choice) {
                const now = chosen(code), next = choice.options.find((o) => o !== now);
                b.firstChild.textContent = `${choice.name}：${now[1]}`;
                b.addEventListener('click', () => this._choose(choice.pref, next[0]));
                return;
            }
            if (/^(Shift|Control|AltLeft)/.test(code)) b.classList.add('mod');
            if (code === 'CapsLock' || code === 'AltRight') b.classList.add('lock');
            this._attachEvents(b, code);
        });
        for (const [code, [b]] of keys) this._keyElements.set(code, b);
        this._easyKeys = keys;
        el.replaceChildren(box);
    }

    /** What a key gives now: { main, sub, img }. */
    _legend(code, label) {
        label = LABEL_OF.get(code) || label;
        if (!LEGENDS.has(code)) return { main: label };
        const shift = this._shiftHeld, caps = !!this._keyboard.capsLock;
        if (this._grphHeld) {
            const img = GRAPH_MODE_CODES.has(code) && getCGGlyphDataURL(this._fm7.cgROM, GRAPH_MODE_CODES.get(code), { scale: 3, fg: '#6db8ee' });
            return { main: label, img: img || '' };
        }
        if (this._keyboard.kanaMode && !this._keyboard.romajiActive) {
            const own = KANA_OVERRIDE.get(code), up = KANA_SHIFT_OVERRIDE.get(code);
            const k = shift && up !== undefined ? up : own;
            if (k >= 0xA1 && k <= 0xDF) return { main: kanaText(k), sub: shift ? '' : label };
        }
        if (/^[A-Z]$/.test(label)) return { main: shift || caps ? label : label.toLowerCase() };
        const up = LABEL_SHIFT.get(label) || '';
        return shift && up ? { main: up } : { main: label, sub: up };
    }

    _attachEvents(btn, code) {
        const isBreak = code === BREAK_CODE;
        const isShift = code === 'ShiftLeft' || code === 'ShiftRight';
        const isGrph = code === 'AltLeft';
        const isToggle = code === 'CapsLock' || code === 'AltRight'
            || code === 'KanaMode' || code === 'ControlLeft';

        // A key may be held while others are pressed: no pinch, scroll or menu.
        keepTouch(btn);
        btn.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            if (typeof navigator.vibrate === 'function') navigator.vibrate(10);

            if (isBreak) { this._breakHeld = true; this._fm7.pressBreak(); btn.classList.add('active'); return; }
            if (isShift) {
                this._shiftHeld = !this._shiftHeld;
                this._keyboard.setVirtualShift(code, this._shiftHeld);
                this._updateShiftState();
                this._refreshKeyLabels(true);
                return;
            }
            if (isGrph) {
                this._grphHeld = true;
                this._down.add(code);
                this._keyboard.pressKey(code, false);
                btn.classList.add('active');
                this._refreshKeyLabels(true);
                return;
            }
            if (isToggle) {
                this._keyboard.pressKey(code, false);
                this._updateModState();
                this._refreshKeyLabels(true);
                return;
            }

            btn.classList.add('active');
            this._pop.show(btn, code, this._legend(code, btn.dataset.label));
            this._down.add(code);
            this._keyboard.pressKey(code, this._shiftHeld);
        });

        btn.addEventListener('pointerup', (e) => {
            e.preventDefault();
            this._pop.hide(btn);
            this._down.delete(code);
            if (isBreak) { this._breakHeld = false; this._fm7.releaseBreak(); btn.classList.remove('active'); return; }
            if (isShift || isToggle) return;
            if (isGrph) {
                this._grphHeld = false;
                this._keyboard.releaseKey(code);
                btn.classList.remove('active');
                this._refreshKeyLabels(true);
                return;
            }
            btn.classList.remove('active');
            this._keyboard.releaseKey(code);
            this._updateModState();
            if (this._shiftHeld) {
                this._shiftHeld = false;
                this._keyboard.setVirtualShift(code, false);
                this._updateShiftState();
                this._refreshKeyLabels(true);
            }
        });

        btn.addEventListener('pointercancel', (e) => {
            this._pop.hide(btn);
            this._down.delete(code);
            if (isBreak) { this._breakHeld = false; this._fm7.releaseBreak(); btn.classList.remove('active'); return; }
            if (isGrph) {
                this._grphHeld = false;
                this._keyboard.releaseKey(code);
                btn.classList.remove('active');
                this._refreshKeyLabels(true);
                return;
            }
            btn.classList.remove('active');
            this._keyboard.releaseKey(code);
            this._updateModState();
        });

        btn.addEventListener('contextmenu', e => e.preventDefault());
    }

    // Modifier display
    _updateShiftState() {
        const sl = this._keyElements.get('ShiftLeft');
        const sr = this._keyElements.get('ShiftRight');
        if (sl) sl.classList.toggle('active', this._shiftHeld);
        if (sr) sr.classList.toggle('active', this._shiftHeld);
    }

    _updateModState() {
        const cap = this._keyElements.get('CapsLock');
        const kana = this._keyElements.get('AltRight');
        const ctrl = this._keyElements.get('ControlLeft');
        if (cap) cap.classList.toggle('active', this._keyboard.capsLock);
        if (kana) kana.classList.toggle('active', this._keyboard.kanaMode);
        // CTR is sticky: set by the key, released by the simulator after the next key.
        if (ctrl) ctrl.classList.toggle('active', !!this._keyboard.ctrlHeld);
    }

    // --- CG ROM composite glyph system (matches Keyboard panel exactly) ---

    _refreshKeyLabels(force = false) {
        const shift = this._shiftHeld;
        const caps  = !!this._keyboard.capsLock;
        const graph = this._grphHeld;
        const kana  = !!this._keyboard.kanaMode && !this._keyboard.romajiActive;
        const rom   = this._fm7.cgROM;
        const romReady = rom && rom.length >= 0x800;
        const key = `${shift ? 1 : 0}|${caps ? 1 : 0}|${graph ? 1 : 0}|${kana ? 1 : 0}|${romReady ? 1 : 0}`;
        if (!force && key === this._prevGlyphState) return;
        this._prevGlyphState = key;
        if (this._easyKeys) {
            this._container.classList.toggle('kana', kana);
            for (const [code, list] of this._easyKeys) {
                if (LEGENDS.has(code)) for (const b of list) setLegend(b, this._legend(code, b.dataset.label));
            }
            return;
        }

        for (const [code, btn] of this._keyElements) {
            if (!TYPEWRITER_CODES.has(code)) continue;
            const label = btn.dataset.label;
            const glyphs = _glyphCodesFor(code, label);
            const active = _activePosition(shift, caps, graph, kana, label);
            const url = getCGKeyCompositeDataURL(rom, glyphs, active);
            const img = btn.querySelector('img.skb-glyph');
            const labelSpan = btn.querySelector('.skb-label');
            if (url) {
                if (img) {
                    if (img.src !== url) img.src = url;
                } else {
                    const g = document.createElement('img');
                    g.className = 'skb-glyph';
                    g.src = url;
                    g.alt = '';
                    btn.appendChild(g);
                }
                if (labelSpan) labelSpan.style.display = 'none';
            } else {
                if (img) img.remove();
                if (labelSpan) labelSpan.style.display = '';
            }
        }
    }

    _startLabelRefresh() {
        setInterval(() => {
            // another machine, or put away while a key was down
            if (this._shown !== this._wanted() || (this._container.hidden && (this._down.size || this._breakHeld))) this._rebuild();
            this._updateModState();
            this._refreshKeyLabels();
        }, 100);
    }

    _rebuild() {
        this._build();
        // Re-apply the SHIFT, CAPS, KANA and CTRL key visuals and refresh keytop glyphs.
        this._updateShiftState();
        this._updateModState();
        this._refreshKeyLabels(true);
    }

    // Rebuild the keyboard when the device rotates between portrait/landscape
    // so the layout (wide vs. stacked) matches the current orientation.
    _watchOrientation() {
        const onChange = () => {
            if (this._shown !== this._wanted()) this._rebuild();
        };
        if (window.matchMedia) {
            const mq = window.matchMedia('(orientation: portrait)');
            if (mq.addEventListener) mq.addEventListener('change', onChange);
            else if (mq.addListener) mq.addListener(onChange);
        }
        window.addEventListener('orientationchange', onChange);
        window.addEventListener('resize', onChange);
    }

    /** Opened on an upright phone: move the page up by what is above the picture, if the lowest keys are cut off. */
    settle() {
        if (!this._easyKeys || !this._portrait) return;
        const below = this._container.getBoundingClientRect().bottom - window.innerHeight;
        const header = document.querySelector('.app-header')?.getBoundingClientRect().bottom || 0;
        if (below > 0 && header > 0) window.scrollBy(0, Math.min(below, header));
    }

    show() { this._container.hidden = false; }
    hide() { this._container.hidden = true; }
    get visible() { return !this._container.hidden; }
}

// =====================================================================
// Auto-initialize
// =====================================================================
// Narrow portrait screens (phones, including desktop-browser device emulation
// that reports no touch) get the keyboard by default.
function isNarrowPortrait() {
    return _portraitMode();
}

function isTouchDevice() {
    if (window.matchMedia('(any-pointer: coarse)').matches) return true;
    return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
}

function init() {
    const container = document.getElementById('softKbd');
    if (!container) return;

    const checkReady = () => {
        if (!window.fm7) { setTimeout(checkReady, 200); return; }
        const fm7 = window.fm7;
        const softKbd = new SoftKeyboard(container, fm7.keyboard, fm7);
        window.softKbd = softKbd;

        // Auto-show on touch devices (user can toggle via button)
        const pref = localStorage.getItem('webm7.ui.vkbd');
        if ((isTouchDevice() || isNarrowPortrait()) && pref !== '0') {
            container.hidden = false;
            const kbdBtn = document.getElementById('mobileKbdBtn');
            if (kbdBtn) kbdBtn.classList.add('active');
        }
    };
    checkReady();
}

if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
}

export { SoftKeyboard };
