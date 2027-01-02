// node test/colours.test.mjs <np2|np2kai|np21kai> <disk of colours.asm>: a game for 8 colours on a machine left in the mode of 16
import fs from 'node:fs';
import assert from 'node:assert';
import { Machine } from '../js/machine.js';
const [, , core = 'np2', image] = process.argv;
const root = new URL('..', import.meta.url);
const factory = (await import(new URL(`wasm/${core}.js`, root))).default;
const files = { 'font.bmp': new Uint8Array(fs.readFileSync(new URL('wasm/font.bmp', root))) };
const disk = new Uint8Array(fs.readFileSync(image));
async function start(want, more = {}) {
    const m = await Machine.create(factory, { files, config: { clk_mult: 4, ExMemory: 1, ...more } });
    m.setColours(want);
    m.addDisk('t', 't.xdf', disk); m.setFdd(0, 't');
    const run = (n) => { for (let i = 0; i < n; i++) m.frame(true); };
    const press = (key, n = 30) => { m.key(key, true); run(3); m.key(key, false); run(n); };
    let last;
    // dots 0 to 7 of a line: colours 7 to 0
    const colours = () => { const p = m.picture(); if (p) last = p.data.slice(0); return Array.from({ length: 8 }, (_, c) => [...last.subarray((200 * 640 + 7 - c) * 4, (200 * 640 + 7 - c) * 4 + 3)].map((v) => Math.round(v / 17) * 17).join()); };      // the picture has 5 or 6 bits
    run(500);
    return { m, run, press, colours };
}
const K1 = 0x01, K2 = 0x02, K3 = 0x03, K4 = 0x04, K5 = 0x05, K6 = 0x06, K7 = 0x07, K8 = 0x08;
const EIGHT = ['0,0,0', '0,0,255', '255,0,0', '0,255,255', '0,255,0', '255,0,255', '255,255,0', '255,255,255'];
const EIGHT0 = ['0,0,0', '0,0,255', '255,0,0', '255,0,255', '0,255,0', '0,255,255', '255,255,0', '255,255,255'];      // as the machine starts
const SIXTEEN = EIGHT.map((_, n) => [15 - n, n, 5].map((v) => v * 17).join());

const a = await start(0);
a.press(K1); assert.deepEqual(a.colours(), EIGHT, 'the 8 colours are found out');
a.press(K2); assert.deepEqual(a.colours(), SIXTEEN, 'a palette of 16 brings the 16 back');
a.press(K1); assert.deepEqual(a.colours().slice(0, 7), SIXTEEN.slice(0, 7), 'a game of 16 colours stays one');
const st = a.m.save();
a.m.load(st); a.run(30); assert.deepEqual(a.colours().slice(0, 7), SIXTEEN.slice(0, 7), 'a state has its colours');

const b = await start(0);
b.press(K3); assert.deepEqual(b.colours(), SIXTEEN, 'a game that sets both is left alone');
b.press(K2); assert.deepEqual(b.colours(), SIXTEEN);

const f = await start(0);
f.press(K1); f.press(K5); assert.deepEqual(f.colours(), ['0,0,0', '0,0,255', '255,0,0', '0,0,0', '0,255,0', '255,0,255', '255,255,0', '255,255,255'], 'small numbers are no palette of 16');
f.press(K4); for (let i = 0; i < 120; i++) { f.run(1); assert.deepEqual(f.colours(), EIGHT, 'no flicker'); }

// every change is seen at once, as on a machine that has only 8
const w = [await start(0), await start(1)];
for (const x of w) { x.press(K1); x.m.key(K6, true); x.run(3); x.m.key(K6, false); }
const seen = new Set(); let wrong = 0;
for (let i = 0; i < 1500; i++) { const [p, q] = w.map((x) => { x.run(1); return x.colours().join(' '); }); seen.add(q); if (p !== q) wrong++; }
console.log('palettes', seen.size, 'wrong frames', wrong);
assert(seen.size > 50); assert.equal(wrong, 0, 'no change is lost');

const t = await start(0);
t.press(K7); assert.deepEqual(t.colours(), EIGHT0.map((v, i) => ({ 2: EIGHT0[1], 6: EIGHT0[3], 4: EIGHT0[5] }[i] || v)), 'two ports are enough');
const before = t.m.save(); t.m.load(before); t.press(K4, 5); assert.deepEqual(t.colours(), EIGHT, 'a state keeps what was found out');

const c = await start(2);
c.press(K1); assert.equal(c.colours()[7], [6, 3, 4].map((v) => v * 17).join(), 'as the program says: the fault of the old game');
c.m.setColours(1); c.run(2); c.press(K1); assert.deepEqual(c.colours(), EIGHT, 'always 8');
// a state from before, with the fault in it
c.m.setColours(2); c.m.reset(); c.run(500); c.press(K1);
const old = c.m.save();
for (const want of [0, 1]) {
    c.m.setColours(want); c.m.load(old); c.run(2); assert.deepEqual(c.colours(), EIGHT, 'an old state is put right at once');
    c.press(K8); assert.deepEqual(c.colours(), EIGHT.with(4, '0,255,255'), 'and its colours go on changing');
}
c.m.setColours(2); c.m.load(old); c.run(2); assert.notDeepEqual(c.colours(), EIGHT);
c.press(K2); const real = c.m.save(); c.m.setColours(0); c.m.load(real); c.run(30); assert.deepEqual(c.colours(), SIXTEEN, 'a state with 16 stays so');

// a machine without the board of 16, as configOf() makes it
const { configOf, MACHINE_DEFAULTS } = await import('../js/config.js');
const { color16b, DIPswtch } = configOf({ ...MACHINE_DEFAULTS, colours: 1 });
assert.equal(color16b, 0); assert.equal(DIPswtch[0] & 0x80, 0x80); assert.equal(configOf(MACHINE_DEFAULTS).color16b, undefined);
const e = await start(2, { color16b, DIPswtch });
assert.deepEqual(e.colours(), EIGHT0); e.press(K1); assert.deepEqual(e.colours(), EIGHT, 'no 16 colours there');
console.log(core, 'ok');
