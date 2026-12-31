// node test/roms.test.mjs <np2|np2kai|np21kai> <boot disk>: stand-in ROMs, sorted by their contents and read by the emulator
import fs from 'node:fs';
import assert from 'node:assert';
import { Machine } from '../js/machine.js';
import { sortRoms, SLOTS98 } from '../js/roms.js';
const [, , core = 'np2', image] = process.argv;
const root = new URL('..', import.meta.url);
const factory = (await import(new URL(`wasm/${core}.js`, root))).default;
const bmp = new Uint8Array(fs.readFileSync(new URL('wasm/font.bmp', root)));
const base = { clk_mult: 4, ExMemory: 1 };
const start = async (files, more = {}) => { const m = await Machine.create(factory, { files, config: { ...base, ...more } }); m.addDisk('t', 't.xdf', new Uint8Array(fs.readFileSync(image))); m.setFdd(0, 't'); return m; };
const run = (m, n) => { for (let i = 0; i < n; i++) m.frame(true); return m; };
const find = (hay, want) => Buffer.from(hay.buffer, hay.byteOffset, hay.length).indexOf(Buffer.from(want));

// font.rom out of font.bmp, in the order of the real one
const font = new Uint8Array(0x46800), bits = new DataView(bmp.buffer, bmp.byteOffset).getUint32(10, true);
const row = (x, y) => ~bmp[bits + (2047 - y) * 256 + x] & 255;
for (let c = 0; c < 256; c++) for (let y = 0; y < 16; y++) { font[0x800 + c * 16 + y] = row(c, y); if (!(y & 1)) font[c * 8 + y / 2] = row(c, y); }
for (let i = 1; i < 0x5D; i++) for (let j = 0x20; j < 0x80; j++) for (let k = 0; k < 16; k++) { const p = 0x1800 + 0x60 * 32 * (i - 1) + (j - 0x20) * 32 + k; font[p] = row(i * 2, j * 16 + k); font[p + 16] = row(i * 2 + 1, j * 16 + k); }

const plain = run(await start({ 'font.bmp': bmp }), 600), shotPlain = Buffer.from((plain._take(), plain.picture() || { data: [] }).data);
const mark = [...'WEB98 STAND-IN'].map((c) => c.charCodeAt(0));
const mem = plain._take().slice(), at = find(mem, [0xEA, 0x00, 0x00, 0x80, 0xFD]);
const heapBase = at - 0xFFFF0;
console.log(core, 'memory found', at >= 0);
const bios = mem.slice(heapBase + 0xE8000, heapBase + 0x100000);
bios.set(mark, 0x7000);
const sound = (n) => { const s = new Uint8Array(0x4000).fill(0xCB); s.set([1, 0, 0, 0, 0xD2, 0, 8, 0, 0xCB], 0x2E00); s.set([...mark, n], 0x100); return s; };
const wav = (n) => { const b = Buffer.alloc(44 + 8000); b.write('RIFF'); b.writeUInt32LE(8036, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(44100, 24); b.writeUInt32LE(88200, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(8000, 40); b[50] = n; return new Uint8Array(b); };
const F = (name, bytes) => ({ name, bytes });
const said = (r) => Object.fromEntries(r.found.map(({ slot, file }) => [slot.id, file.name]));

// other names, all at once
const set = [F('PC98RS_a.bin', bios), F('dump2', font), F('sound_rs.rom', sound(1)), F('SOUND86.ROM', sound(2)), F('itf_rs.rom', new Uint8Array(0x8000)), ...['BD', 'SD', 'TOP', 'HH', 'TOM', 'RYM'].map((d, i) => F(`2608_${d}.WAV`, wav(i)))];
let r = sortRoms(set);
assert.deepEqual(said(r), { 'bios.rom': 'PC98RS_a.bin', 'font.rom': 'dump2', 'sound.rom': 'sound_rs.rom', 'sound86.rom': 'SOUND86.ROM', '2608_bd.wav': '2608_BD.WAV', '2608_sd.wav': '2608_SD.WAV', '2608_top.wav': '2608_TOP.WAV', '2608_hh.wav': '2608_HH.WAV', '2608_tom.wav': '2608_TOM.WAV', '2608_rim.wav': '2608_RYM.WAV' });
assert.deepEqual(r.spare.map((f) => f.name), ['itf_rs.rom']); assert(!r.rest.length && !r.doubt.length && !r.wrong.length);
// what is not certain stays out
const other = bios.slice(); other[5] ^= 1;
r = sortRoms([F('a.bin', bios), F('b.bin', other)]); assert(r.doubt.length === 1 && !r.found.length);
r = sortRoms([F('a.bin', bios), F('copy.bin', bios.slice())]); assert(r.found.length === 1 && !r.doubt.length);
r = sortRoms([F('bios.rom', bios), F('b.bin', other)]); assert(said(r)['bios.rom'] === 'bios.rom' && r.spare.length === 1);
r = sortRoms([F('bios.rom', bios.slice(1)), F('x.bin', new Uint8Array(0x18000)), F('y.bin', new Uint8Array(0x4000)), F('game.d88', new Uint8Array(700)), F('CM32L_CONTROL.ROM', new Uint8Array(65536)), F('ms_dos_bd.txt', wav(1))]);
assert(r.wrong.length === 1 && !r.found.length && r.rest.length === 5);
console.log('sorted ok,', SLOTS98.length, 'slots');

// and the emulator reads them
const files = Object.fromEntries(sortRoms(set).found.map(({ slot, file }) => [slot.id, file.bytes]));
const boards = { np2: [4, 2, 0x20], np2kai: [4, 2, 0x20, 0x83], np21kai: [4, 2, 0x20, 0x83] }[core];
for (const SNDboard of boards) {
    const all = { ...files, 'soundspb.rom': sound(3), 'soundmo.rom': sound(4) };
    const m = await start(all, { fontfile: '/rom/font.rom', SNDboard });
    const opened = new Set(), { FS } = m.mod, open = FS.open;
    FS.open = (p, ...a) => { const s = open.call(FS, p, ...a); if (String(p).startsWith('/rom/')) opened.add(p.slice(5)); return s; };
    m.reset(); run(m, 600);
    const s = m._take(), rom = find(s.subarray(heapBase + 0xC8000, heapBase + 0xD8000), mark);
    assert(Buffer.from(s.buffer, s.byteOffset + heapBase + 0xEF000, mark.length).equals(Buffer.from(mark)), 'bios.rom is in the memory');
    const pic = m.picture();
    const same = pic && Buffer.from(pic.data).equals(shotPlain);
    console.log('board', SNDboard.toString(16), 'opened', [...opened].join(' '), '| sound ROM', rom < 0 ? 'none' : s[heapBase + 0xC8000 + rom + mark.length], '| picture', pic ? (same ? 'same' : 'differs') : 'none');
}
