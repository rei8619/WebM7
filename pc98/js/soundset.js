// The details of the sound: volume of each source, engine, settings of the boards.
// What belongs to the machine (engine, boards) goes into its config, and there only when it
// is not the usual value: a state from before these settings still fits its machine.

/** Volume of each source, in the order of w98_volume(): key, name, usual percent */
export const SOURCES = [
    ['fm', 'FM音源', 100], ['ssg', 'SSG（PSG）', 100], ['rhythm', 'リズム音源', 100], ['adpcm', 'ADPCM', 100],
    ['pcm', 'PCM（86など）', 100], ['beep', 'BEEP', 100], ['cd', 'CDの音楽', 100], ['drive', 'ディスクの動作音', 0],
];
export const MIX_DEFAULTS = Object.fromEntries(SOURCES.map(([key, , v]) => [key, v]));

export const BOARDS_WITH = {
    26: [0x02, 0x06, 0x32, 0x82, 0x22, 0x83],
    86: [0x04, 0x06, 0x14, 0x68, 0x24, 0x44, 0x46, 0x64, 0x42],
    spb: [0x20, 0x24, 0x40, 0x30, 0x50],
    118: [0x08, 0x68, 0x45, 0x46],
    sb16: [0x41, 0x44, 0x45, 0x46, 0x43, 0x42],
    wss: [0x60, 0x64, 0x43, 0x42],
};
const INTS = { 3: 'INT0（IRQ3）', 5: 'INT1（IRQ5）', 10: 'INT41（IRQ10）', 12: 'INT5（IRQ12）' };
const irq = (...n) => n.map((v) => [v, INTS[v]]);
const ROM = [[0, 'C8000'], [1, 'CC000'], [2, 'D0000'], [3, 'D4000'], [4, 'なし']];
const INT26 = [[0, 'INT0'], [0x80, 'INT41'], [0xC0, 'INT5'], [0x40, 'INT6']];
const IO = [[0x10, '0188h'], [0, '0088h']];
const all = 0xFFFF;
/** id, name, boards (null: always), setting of the core, usual value, bits of it, choices, only kai */
export const FIELDS = [
    ['26io', '26K系のI/Oポート', '26', 'opt26BRD', 0xD1, 0x10, IO],
    ['26int', '26K系の割り込み', '26', 'opt26BRD', 0xD1, 0xC0, INT26],
    ['26rom', '26K系のROMの場所', '26', 'opt26BRD', 0xD1, 7, ROM],
    ['86io', '86ボードのI/Oポート', '86', 'opt86BRD', 0x7F, 1, [[1, '0188h'], [0, '0288h']]],
    ['86int', '86ボードの割り込み', '86', 'opt86BRD', 0x7F, 0x1C, [[0x10, 'INT0'], [0x14, 'INT41'], [0x1C, 'INT5'], [0x18, 'INT6'], [0, '使わない']]],
    ['86id', '86ボードのID', '86', 'opt86BRD', 0x7F, 0xE0, [0, 1, 2, 3, 4, 5, 6, 7].map((n) => [(~n & 7) << 5, `${n}`])],
    ['86rom', '86ボードのROM', '86', 'opt86BRD', 0x7F, 2, [[2, 'あり'], [0, 'なし']]],
    ['spbio', 'スピークボード系のI/Oポート', 'spb', 'optSPBRD', 0xD1, 0x10, IO],
    ['spbint', 'スピークボード系の割り込み', 'spb', 'optSPBRD', 0xD1, 0xC0, INT26],
    ['spbrom', 'スピークボード系のROMの場所', 'spb', 'optSPBRD', 0xD1, 7, ROM],
    ['118io', '118ボードのI/Oポート', '118', 'opt118io', 0x188, all, [[0x188, '0188h'], [0x288, '0288h'], [0x388, '0388h'], [0x88, '0088h']], true],
    ['118if', '118ボードのFMの割り込み', '118', 'opt118if', 12, all, irq(3, 10, 12), true],
    ['118ip', '118ボードのPCMの割り込み', '118', 'opt118ip', 12, all, irq(3, 5, 10, 12), true],
    ['118dm', '118ボードのDMA', '118', 'opt118dm', 3, all, [[0, '0'], [1, '1'], [3, '3']], true],
    ['sb16p', 'Sound Blaster 16のI/Oポート', 'sb16', 'optsb16p', 0xD2, all, [0xD2, 0xD4, 0xD6, 0xD8, 0xDA, 0xDC, 0xDE].map((v) => [v, `20${v.toString(16).toUpperCase()}h`]), true],
    ['sb16i', 'Sound Blaster 16の割り込み', 'sb16', 'optsb16i', 5, all, irq(3, 5, 10, 12), true],
    ['sb16d', 'Sound Blaster 16のDMA', 'sb16', 'optsb16d', 3, all, [[0, '0'], [3, '3']], true],
    ['wssip', 'Mate-X PCMの割り込み', 'wss', 'optwssip', 3, all, irq(3, 10, 12), true],
    ['wssdm', 'Mate-X PCMのDMA', 'wss', 'optwssdm', 1, all, [[1, '1'], [3, '3']], true],
    ['mpuio', 'MIDIボード（MPU-PC98II）のI/Oポート', null, 'optMPU98', 0x82, 0xF0, Array.from({ length: 16 }, (_, n) => [n << 4, `${(0xC0D0 + 0x400 * n).toString(16).toUpperCase()}h`])],
    ['mpuint', 'MIDIボードの割り込み', null, 'optMPU98', 0x82, 3, [[0, 'INT0'], [1, 'INT1'], [2, 'INT2'], [3, 'INT5']]],
    ['mpuon', 'MIDIボード', null, 'USEMPU98', 1, all, [[1, 'つなぐ'], [0, '外す']]],
].map(([id, label, group, cfg, usual, mask, choices, kai]) => ({ id, label, group, cfg, usual, mask, choices, kai: !!kai }));

/** The settings that this board has in this emulator */
export const fieldsOf = (board, core) => FIELDS.filter((f) => (!f.group || BOARDS_WITH[f.group].includes(board)) && (!f.kai || core !== 'np2'));
/** `set`: { id: bits } of the fields that the user changed */
export const valueOf = (field, set = {}) => (field.id in set ? set[field.id] : field.usual & field.mask);
/** For the config of the machine */
export function soundConfig({ board, engine, sound: set = {} }, core) {
    const c = {};
    if (engine === 'fmgen') c.USEFMGEN = 1;
    for (const f of fieldsOf(board, core)) {
        const v = valueOf(f, set);
        if (v !== (f.usual & f.mask)) c[f.cfg] = ((c[f.cfg] ?? f.usual) & ~f.mask) | v;
    }
    return c;
}
