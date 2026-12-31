// SPDX-License-Identifier: MIT
// ROMs of the machine itself: which file is what, by its size, contents and name.

const at = (b, pos, ...want) => want.every((v, i) => b[pos + i] === v);
const u32 = (b, pos) => (b[pos] | b[pos + 1] << 8 | b[pos + 2] << 16 | b[pos + 3] << 24) >>> 0;
const blank = (b, from, to) => { for (let i = from; i < to; i++) if (b[i]) return false; return true; };

const isBios = (b) => b.length === 0x18000 && b[0x17FF0] === 0xEA;                          // the jump that a CPU starts with
// 8x8 letters, then 8x16 ones: the space is empty and the A is not
const isFontRom = (b) => b.length === 0x46800 && blank(b, 0x100, 0x108) && !blank(b, 0x208, 0x210) && blank(b, 0xA00, 0xA10) && !blank(b, 0xC10, 0xC20);
const isFontBmp = (b) => at(b, 0, 0x42, 0x4D) && u32(b, 18) === 2048 && Math.abs(u32(b, 22) | 0) === 2048 && b[28] === 1;
const isSound = (b) => b.length === 0x4000 && at(b, 0x2E00, 1, 0, 0, 0, 0xD2, 0);            // its entry in the table of the machine's BIOS
const isWave = (b) => at(b, 0, 0x52, 0x49, 0x46, 0x46) && at(b, 8, 0x57, 0x41, 0x56, 0x45);

const sized = (n) => (b) => b.length === n;
const drum = (id, text, re) => ({ id: `2608_${id}.wav`, text: `リズム音 ${text}`, group: 'リズム音', re, fits: isWave, need: 'WAVファイル' });
const board = (id, text, re) => ({ id: `sound${id}.rom`, text: `音源ボードのROM（${text}）`, group: '音源ボードのROM', re, fits: sized(0x4000), need: '16 KB' });
/** Where a ROM can go. `re` is for the name, `fits` must hold, `sure` is enough without the name. */
export const SLOTS98 = [
    { id: 'bios.rom', text: '本体のBIOS', group: '本体のBIOS', re: /bios/, not: /9821|ide|scsi|sasi|sound/, fits: sized(0x18000), sure: isBios, need: '96 KB' },
    { id: 'font.rom', text: '文字（font.rom）', group: '文字', re: /font/, fits: sized(0x46800), sure: isFontRom, need: '282 KB' },
    { id: 'font.bmp', text: '文字（font.bmp）', group: '文字', re: /font/, fits: isFontBmp, sure: isFontBmp, need: '2048×2048の白黒BMP' },
    board('26', '26K', /sound.?26|26k?.?sound/), board('86', '86', /sound.?86|86.?sound/), board('118', '118', /sound.?118|118.?sound/),
    board('14', '14', /sound.?14(?!\d)/), board('spb', 'スピークボード', /sound.?spb|spb/), board('mo', 'マルチメディアオーケストラ', /sound.?mo(?![a-z])/),
    { id: 'sound.rom', text: '音源ボードのROM（共通）', group: '音源ボードのROM', re: /sound/, fits: sized(0x4000), sure: isSound, need: '16 KB' },
    { id: 'scsi.rom', text: 'SCSIのROM', group: 'SCSIのROM', re: /scsi/, fits: sized(0x4000), need: '16 KB' },
    drum('bd', 'バスドラム', /(^|[^a-z])bd$/), drum('sd', 'スネア', /(^|[^a-z])sd$/), drum('top', 'シンバル', /(^|[^a-z])top$/),
    drum('hh', 'ハイハット', /(^|[^a-z])hh$/), drum('tom', 'タム', /(^|[^a-z])tom$/), drum('rim', 'リムショット', /(^|[^a-z])(rim|rym)$/),
];
// Real ones, but the emulators bring their own.
const SPARE = /^(itf|sasi|ide|pci|gpib|bios9821|d8000|bank\d|n88|basic)[^/]*\.(rom|bin)$/;

/**
 * Sort files into the slots.
 * @param {{ name: string, bytes: Uint8Array }[]} files
 * @returns {{ found: { file, slot }[], spare: object[], doubt: { files, slot }[], wrong: { file, slot }[], rest: object[] }}
 *   doubt: several different files for one slot; wrong: the name of a ROM, but it cannot be one
 */
export function sortRoms(files) {
    const found = [], spare = [], doubt = [], wrong = [], rest = [], wanted = new Map();
    for (const file of files) {
        const name = file.name.toLowerCase(), stem = name.replace(/\.\w+$/, '');
        const romName = /\.(rom|bin|bmp|wav|dat)$/.test(name) || !/\./.test(name);
        const exact = SLOTS98.find((s) => s.id === name);
        const slot = (exact && exact.fits(file.bytes) && exact)
            || (romName && SLOTS98.find((s) => s.re.test(stem) && !(s.not && s.not.test(stem)) && s.fits(file.bytes)))
            || SLOTS98.find((s) => s.sure && s.sure(file.bytes));
        if (slot) { if (!wanted.has(slot)) wanted.set(slot, []); wanted.get(slot).push({ file, exact: slot === exact }); }
        else if (SPARE.test(name)) spare.push(file);
        else if (exact) wrong.push({ file, slot: exact });
        else rest.push(file);
    }
    const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    for (const [slot, list] of wanted) {
        const pick = list.some((c) => c.exact) ? list.filter((c) => c.exact) : list;
        if (pick.some((c) => !same(c.file.bytes, pick[0].file.bytes))) { doubt.push({ slot, files: list.map((c) => c.file) }); continue; }
        found.push({ slot, file: pick[0].file });
        const others = list.filter((c) => c !== pick[0] && !same(c.file.bytes, pick[0].file.bytes)).map((c) => c.file);
        spare.push(...others);
    }
    return { found, spare, doubt, wrong, rest };
}

/** The names that the programs look for. */
export function romPaths(name) {
    if (name === 'soundspb.rom') return ['soundSPB.rom'];
    if (name === 'soundmo.rom') return ['soundMO.rom'];
    if (/^2608_/.test(name)) return [name, name.replace(/_(\w+)\.wav$/, (_, d) => `_${d.toUpperCase()}.WAV`)];
    return [name];
}
