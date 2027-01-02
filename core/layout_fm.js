// SPDX-License-Identifier: MIT
// What is on the parts of layout.js for the FM-7 series.
import { PAD_ACTIONS, TOUCH_BUTTONS, actionLabel } from './pads.js';

const keys = (...list) => list.map((n) => `key:${n}`);
const row = (text) => [...text].map((c) => [`key:Key${c}`]);
const MORE = [
    ['key:ControlLeft', 'CTRL'], ['key:CapsLock', 'CAP'], ['key:AltRight', 'かな'], ['key:Insert', 'INS'], ['key:Delete', 'DEL'], ['key:End', 'EL'], ['key:PageUp', 'CLS'], ['key:PageDown', 'DUP'], ['key:Home', 'HOME'],
    ['key:Minus', '-'], ['key:Equal', '^'], ['key:Backslash', '¥'], ['key:BracketLeft', '@'], ['key:BracketRight', '['], ['key:IntlBackslash', ']'], ['key:Semicolon', ';'], ['key:Quote', ':'],
    ['key:Comma', ','], ['key:Period', '.'], ['key:Slash', '/'], ['key:IntlRo', '_'],
    ['key:NumpadMultiply', 'テンキー*'], ['key:NumpadDivide', 'テンキー/'], ['key:NumpadAdd', 'テンキー+'], ['key:NumpadSubtract', 'テンキー-'], ['key:NumpadEqual', 'テンキー='], ['key:NumpadComma', 'テンキー,'], ['key:NumpadDecimal', 'テンキー.'], ['key:NumpadEnter', 'テンキーRET'],
];
// Functions of the page that the pads do not have
const PAGE = [['cmd:disk', 'ディスク'], ['cmd:settings', '設定'], ['cmd:cheats', 'チートの画面'], ['cmd:keyboard', 'キーボード'], ['cmd:reset', 'リセット'], ['mouse:1', 'マウス左ボタン'], ['mouse:2', 'マウス右ボタン']];
const SHORT = {
    'cmd:full': '最大画面', 'cmd:rewind': '巻き戻し', 'cmd:fast': '早送り', 'cmd:quicksave': 'セーブ', 'cmd:quickload': 'ロード', 'cmd:states': 'セーブ一覧', 'cmd:rapid': '連射', 'cmd:cheat': 'チート', 'cmd:break': 'BREAK',
    'cmd:speedup': '速度＋', 'cmd:speeddown': '速度－', 'cmd:speed1': '速度1倍', 'cmd:speed': '速度', 'mouse:1': '左クリック', 'mouse:2': '右クリック',
    'both:Space:1': 'スペース＋\nトリガー1', 'both:Enter:2': 'リターン＋\nトリガー2', 'key:NonConvert': 'スペース1', 'key:Convert': 'スペース2', 'key:ShiftLeft': 'SHIFT',
};
const ALL = new Map([...MORE, ...PAGE]);
export const LAYOUT_FM = {
    small: TOUCH_BUTTONS.map(([id]) => id).filter((id) => id.startsWith('s')),
    actions: [...PAD_ACTIONS.filter(([name]) => name !== 'その他'), ['記号・そのほかのキー', MORE], ['画面とマウス', PAGE]],
    label: (a) => SHORT[a] || ALL.get(a) || actionLabel(a),
    sticky: keys('ShiftLeft', 'AltLeft'),       // CTRL does this by itself
    rows: {
        arrows: [[['', 1], ['key:ArrowUp', 1], ['', 1]], keys('ArrowLeft', 'ArrowDown', 'ArrowRight').map((a) => [a])],
        ten: [
            [['key:NumpadMultiply', 1, '*'], ['key:NumpadDivide', 1, '/'], ['key:NumpadAdd', 1, '+'], ['key:NumpadSubtract', 1, '-']],
            ...[['7', '8', '9', ['Equal', '=']], ['4', '5', '6', ['Comma', ',']], ['1', '2', '3', ['Decimal', '.']]].map((r) => r.map((k) => (Array.isArray(k) ? [`key:Numpad${k[0]}`, 1, k[1]] : [`key:Numpad${k}`, 1, k]))),
            [['key:Numpad0', 2, '0'], ['key:NumpadEnter', 2, 'RET']],
        ],
        letters: [row('QWERTYUIOP'), [...row('ASDFGHJKL'), ['key:Enter', 1, 'RET']], [...row('ZXCVBNM'), ['key:Comma'], ['key:Period'], ['key:Backspace']],
            [['key:ShiftLeft', 2], ['key:Space', 5], ['key:Minus'], ['key:Slash'], ['key:Escape']]],
    },
    lists: {
        nums: keys(...[...'1234567890'].map((c) => `Digit${c}`)),
        game: keys('Space', 'Enter', 'Escape', 'ShiftLeft', 'KeyZ', 'KeyX'),
        special: [...keys('Escape', 'Tab', 'ShiftLeft', 'ControlLeft', 'AltLeft', 'CapsLock', 'AltRight', 'NonConvert', 'Convert'), 'cmd:break'],
        edit: keys('Insert', 'Delete', 'End', 'PageUp', 'PageDown', 'Home'),
        fkeys: keys(...Array.from({ length: 10 }, (_, i) => `F${i + 1}`)),
        sys: ['cmd:rewind', 'cmd:fast', 'cmd:quickload', 'cmd:quicksave', 'cmd:pause', 'cmd:disk'],
        mine: keys('KeyY', 'KeyN'), mine2: keys('Space', 'Enter'),
    },
};
