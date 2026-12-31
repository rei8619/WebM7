// node test/core.test.mjs <np2|np21> <test disk> [picture.ppm]
import fs from 'node:fs';
import assert from 'node:assert';
import { Machine, Rewind } from '../js/machine.js';
const [, , core = 'np2', image, shot] = process.argv;
const root = new URL('..', import.meta.url);
const factory = (await import(new URL(`wasm/${core}.js`, root))).default;
const files = { 'font.bmp': new Uint8Array(fs.readFileSync(new URL('wasm/font.bmp', root))) };
const make = () => Machine.create(factory, { files, config: { clk_mult: 4, ExMemory: 1, optMPU98: 0x82, no_mouse: false } });
const disk = new Uint8Array(fs.readFileSync(image));
const text = (m, at) => { const w = []; m.syncDisks(); const s = m._take(); return s; };

const m = await make();
m.addDisk('t1', 'test.xdf', disk);
m.setFdd(0, 't1');
let sound = 0, peak = 0, midi = [];
const run = (mm, n) => { for (let i = 0; i < n; i++) { mm.frame(true); sound += mm.pcm.length / 2; for (const v of mm.pcm) peak = Math.max(peak, Math.abs(v)); midi.push(...mm.midi); } };
const t0 = performance.now();
run(m, 600);
const ms = performance.now() - t0;
console.log(core, `600 frames in ${ms.toFixed(0)} ms, frame ${(m.frameSeconds * 1000).toFixed(3)} ms, samples/frame ${(sound / 600).toFixed(1)}, peak ${peak}`);
const pic = m.picture();
if (shot) { const o = Buffer.alloc(640 * pic.height * 3); for (let i = 0; i < 640 * pic.height; i++) { o[i * 3] = pic.data[i * 4]; o[i * 3 + 1] = pic.data[i * 4 + 1]; o[i * 3 + 2] = pic.data[i * 4 + 2]; } fs.writeFileSync(shot, Buffer.concat([Buffer.from(`P6 640 ${pic.height} 255\n`), o])); }
assert(Math.abs(sound / 600 / 44100 - m.frameSeconds) < 1e-4, 'sound keeps time');
console.log('midi', midi.slice(0, 9).map((v) => (v & 255).toString(16)).join(' '), 'events', midi.length);
assert(peak > 100, 'sound is heard');
assert(midi.length >= 9 && (midi[midi.length - 3] & 255) === 0x90, 'midi comes out');

// a state gives the same future, in this machine and in a new one
const digest = (mm, n) => { let h = 0; for (let i = 0; i < n; i++) { mm.frame(true); for (const v of mm.pcm) h = (Math.imul(h, 31) + v) | 0; } const s = mm._take(); let g = 0; for (let i = 0x1000; i < 0xa0000; i++) g = (Math.imul(g, 31) + s[i]) | 0; return [h, g]; };
const st = m.save();
console.log('state', st.main.length, 'bytes');
const a = digest(m, 200);
m.load(st);
const b = digest(m, 200);
const m2 = await make();
m2.addDisk('t1', 'test.xdf', disk);
m2.load(structuredClone(st));
const c = digest(m2, 200);
console.log('after load: memory', a[1] === b[1], a[1] === c[1], 'sound', a[0] === b[0], a[0] === c[0]);
assert.equal(a[1], b[1]); assert.equal(a[1], c[1]);

// 'w' writes the counter to the disk; a state from before takes it back
m.load(st);
m.key(0x11, true); run(m, 4); m.key(0x11, false); run(m, 60);
m.syncDisks();
const d = m.disks.get('t1');
assert.equal(d.pages.size, 1, 'the write is seen');
const written = m.diskBytes('t1');
m.load(st);
assert.deepEqual(m.diskBytes('t1'), disk, 'the disk goes back too');

// rewind
const r = new Rewind(m);
let t = 0;
for (let i = 0; i < 100; i++) { m.frame(true); m.frame(true); const x = performance.now(); r.push(); t += performance.now() - x; if (i === 60) { m.key(0x11, true); } if (i === 62) m.key(0x11, false); }
console.log(`rewind: ${r.length} states, ${(r.bytes / 1024 / r.length).toFixed(0)} KB each, ${(t / 100).toFixed(2)} ms to take`);
assert.equal(m.disks.get('t1').pages.size, 1);
t = performance.now();
while (r.length > 1) r.back();
console.log(`back: ${((performance.now() - t) / 99).toFixed(2)} ms each`);
r.back(); m.frame(true);
assert.deepEqual(m.diskBytes('t1'), disk);
// the changed disk in a new machine
const m3 = await make();
m3.addDisk('t1', 'test.xdf', written); m3.setFdd(0, 't1'); run(m3, 300);
console.log('ok');
