// What is on the parts of layout.js for the PC-98.
import { PAD_ACTIONS, TOUCH_BUTTONS, actionLabel } from './pads.js';

const keys = (...list) => list.map((n) => `key:${n}`);
const row = (text) => [...text].map((c) => [`key:Key${c}`]);
const MORE = [
    ['key:CapsLock', 'CAPS'], ['key:KanaMode', 'カナ'], ['key:PrintScreen', 'COPY'], ['key:Minus', '-'], ['key:Equal', '^'], ['key:IntlYen', '¥'], ['key:BracketLeft', '@'], ['key:BracketRight', '['],
    ['key:Backslash', ']'], ['key:Semicolon', ';'], ['key:Quote', ':'], ['key:Comma', ','], ['key:Period', '.'], ['key:Slash', '/'], ['key:IntlRo', '_'],
    ['key:NumpadMultiply', 'テンキー*'], ['key:NumpadDivide', 'テンキー/'], ['key:NumpadAdd', 'テンキー+'], ['key:NumpadSubtract', 'テンキー-'], ['key:NumpadEqual', 'テンキー='], ['key:NumpadComma', 'テンキー,'], ['key:NumpadDecimal', 'テンキー.'],
    ...[1, 2, 3, 4, 5].map((n) => [`key:F${n + 10}`, `vf${n}`]),
];
const PAGE = [['cmd:menu', 'メニュー'], ['cmd:reset', 'リセット']];      // functions that the pads do not have
const SHORT = {
    'cmd:full': '最大画面', 'cmd:rewind': '巻き戻し', 'cmd:fast': '早送り', 'cmd:quicksave': 'セーブ', 'cmd:quickload': 'ロード', 'cmd:states': 'セーブ一覧', 'cmd:disks': 'ディスク', 'cmd:keyboard': 'キーボード', 'cmd:rapid': '連射', 'cmd:cheat': 'チート',
    'cmd:mouse': 'パッド⇄マウス', 'cmd:speedup': '速度＋', 'cmd:speeddown': '速度－', 'cmd:speednormal': '速度1倍', 'cmd:speed': '速度',
    'mouse:1': '左クリック', 'mouse:2': '右クリック', 'both:Space:1': 'スペース＋\nトリガー1', 'both:Enter:2': 'リターン＋\nトリガー2',
    'key:PageUp': 'ROLL\nUP', 'key:PageDown': 'ROLL\nDOWN', 'key:Home': 'HOME\nCLR',
};
const ALL = new Map([...MORE, ...PAGE]);
export const LAYOUT98 = {
    small: TOUCH_BUTTONS.map(([id]) => id).filter((id) => id.startsWith('s')),
    actions: [...PAD_ACTIONS.filter(([name]) => name !== 'その他'), ['記号・そのほかのキー', MORE], ['画面', PAGE]],
    label: (a) => SHORT[a] || ALL.get(a) || actionLabel(a),
    sticky: keys('ShiftLeft', 'ControlLeft', 'AltLeft'),
    rows: {
        arrows: [[['', 1], ['key:ArrowUp', 1], ['', 1]], keys('ArrowLeft', 'ArrowDown', 'ArrowRight').map((a) => [a])],
        ten: [
            [['key:Home', 1], ['key:End', 1], ['key:NumpadSubtract', 1, '-'], ['key:NumpadDivide', 1, '/']],
            ...[['7', '8', '9', ['Multiply', '*']], ['4', '5', '6', ['Add', '+']], ['1', '2', '3', ['Equal', '=']]].map((r) => r.map((k) => (Array.isArray(k) ? [`key:Numpad${k[0]}`, 1, k[1]] : [`key:Numpad${k}`, 1, k]))),
            [['key:Numpad0', 1, '0'], ['key:NumpadComma', 1, ','], ['key:NumpadDecimal', 1, '.'], ['key:Enter', 1, '↵']],
        ],
        letters: [row('QWERTYUIOP'), [...row('ASDFGHJKL'), ['key:Enter', 1, '↵']], [...row('ZXCVBNM'), ['key:Comma'], ['key:Period'], ['key:Backspace']],
            [['key:ShiftLeft', 2], ['key:Space', 5], ['key:Minus'], ['key:Slash'], ['key:Escape']]],
    },
    lists: {
        nums: keys(...[...'1234567890'].map((c) => `Digit${c}`)),
        game: keys('Space', 'Enter', 'Escape', 'ShiftLeft', 'KeyZ', 'KeyX'),
        special: keys('Escape', 'Tab', 'ShiftLeft', 'ControlLeft', 'AltLeft', 'CapsLock', 'KanaMode', 'NonConvert', 'Convert', 'Backspace'),
        edit: keys('Insert', 'Delete', 'PageUp', 'PageDown', 'Home', 'End', 'Pause', 'PrintScreen'),
        fkeys: keys(...Array.from({ length: 10 }, (_, i) => `F${i + 1}`)),
        sys: ['cmd:rewind', 'cmd:fast', 'cmd:quickload', 'cmd:quicksave', 'cmd:pause', 'cmd:disks'],
        mine: keys('KeyY', 'KeyN'), mine2: keys('Space', 'Enter'),
    },
};
