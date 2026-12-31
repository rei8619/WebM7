// node test/formats.test.mjs <core> <image>...: boots from each, writes a sector, takes it back
import fs from 'node:fs';
import assert from 'node:assert';
import { Machine } from '../js/machine.js';
const [, , core, ...images] = process.argv;
const root = new URL('..', import.meta.url);
const factory = (await import(new URL(`wasm/${core}.js`, root))).default;
const files = { 'font.bmp': new Uint8Array(fs.readFileSync(new URL('wasm/font.bmp', root))) };
let bad = 0;
for (const image of images) {
    const name = image.split('/').pop(), kind = name.startsWith('hd') ? 'Hdd' : 'Fdd';
    try {
        const m = await Machine.create(factory, { files, config: { clk_mult: 4, ExMemory: 1, DIPswtch: [0x3E, 0xF3, 0x7B], optMPU98: 0x82 }, module: { printErr() {} } });
        const run = (n) => { for (let i = 0; i < n; i++) m.frame(true); };
        const first = new Uint8Array(fs.readFileSync(image));
        m.addDisk('d', name, first.slice()); m['set' + kind](0, 'd'); m.reset();
        let midi = 0;
        for (let i = 0; i < 420; i++) { m.frame(true); midi += m.midi.length; }
        assert(midi > 20, 'boots');
        const before = m.save();
        m.key(0x11, true); run(4); m.key(0x11, false); run(60); m.syncDisks();
        const d = m.disks.get('d');
        assert(d.pages.size > 0, 'writes');
        const written = m.diskBytes('d');
        m.load(before); assert.deepEqual(m.diskBytes('d'), first, 'back');
        // what was written is read again after a new start
        const m2 = await Machine.create(factory, { files, config: { clk_mult: 4, ExMemory: 1, DIPswtch: [0x3E, 0xF3, 0x7B] }, module: { printErr() {} } });
        m2.addDisk('d', name, written.slice()); m2['set' + kind](0, 'd'); m2.reset();
        for (let i = 0; i < 420; i++) m2.frame(true);
        const row = (mm) => { const p = mm.picture(); let h = 0; for (let i = 640 * 4 * 0; i < 640 * 16 * 4; i += 4) { const x = (i >> 2) % 640; if (x >= 160 && x < 192) h = (Math.imul(h, 31) + p.data[i]) | 0; } return h; };
        m.reset(); m2.reset();      // the saved counter is at column 20
        for (let i = 0; i < 420; i++) { m.frame(true); m2.frame(true); }
        assert.notEqual(row(m), row(m2), 'reads what was written');
        console.log('ok  ', core, name);
    } catch (e) { bad++; console.log('FAIL', core, name, String(e.message).split('\n')[0]); }
}
process.exit(bad ? 1 : 0);
