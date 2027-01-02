// node test/cheats.test.mjs: finding and changing values, with a memory of its own
import assert from 'node:assert';
import { Search, Cheats, readValue, writeValue, knownCheats } from '../js/cheats.js';
const EXT = 0xA0000, size = 0x100000, heap = new Uint8Array(EXT + size);
let seed = 1; const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) >>> 16 & 255;
for (let i = 0; i < heap.length; i++) heap[i] = rnd() & rnd();
const m = { jumps: 0, mod: { HEAPU8: heap, _w98_ram: () => 0, _w98_ext: () => EXT, _w98_ext_size: () => size } };
const noise = () => { for (let i = 0; i < 90000; i++) heap[0x20000 + (rnd() << 8 | rnd())] = rnd(); };
const found = (s, c) => s.some(1e6).some((x) => x.at === c.at && x.kind === c.kind);
const cases = [{ at: 0x1234, kind: 'int', size: 2 }, { at: 0x140001, kind: 'int', size: 4 }, { at: 0x5003, kind: 'bcd', size: 3 }, { at: 0x7003, kind: 'bcdbe', size: 3 }];
for (const c of cases) {
    writeValue(m, c, 90); const s = new Search(m, 90); assert(found(s, c));
    for (const v of [120, 385, 9120]) { writeValue(m, c, v); noise(); s.byNumber(m, v); assert(found(s, c), JSON.stringify(c)); }
    assert(s.count < 4, 'few left: ' + s.count);
    writeValue(m, c, 9000); s.byChange(m, 'down'); assert(found(s, c)); s.byChange(m, 'up'); assert(!found(s, c)); assert(s.undo() && found(s, c));
}
const g = { at: 0x3333, kind: 'int', size: 1 }; writeValue(m, g, 200); const s = new Search(m);
for (const [v, op] of [[200, 'same'], [180, 'down'], [180, 'same'], [120, 'down'], [150, 'up'], [90, 'down'], [90, 'same'], [40, 'down'], [41, 'up'], [10, 'down']]) { writeValue(m, g, v); noise(); s.byChange(m, op); }
assert(found(s, g)); assert(s.count < 40, 'gauge ' + s.count);
// both at once, each with its own factor
const exp = { at: 0x4000, kind: 'int', size: 2, on: true, mode: 'times', times: 4 }, gold = { at: 0x4010, kind: 'bcd', size: 3, on: true, mode: 'times', times: 2.5 }, hp = { at: 0x4020, kind: 'int', size: 2, on: true, mode: 'floor' }, k = { at: 0x4030, kind: 'int', size: 1, on: true, mode: 'hold', value: 9 };
const all = new Cheats(); all.set([exp, gold, hp, k]);
writeValue(m, exp, 100); writeValue(m, gold, 1000); writeValue(m, hp, 50); writeValue(m, k, 1); all.apply(m);
assert.deepEqual([exp, gold, hp, k].map((c) => readValue(m, c)), [100, 1000, 50, 9]);
writeValue(m, exp, 110); writeValue(m, gold, 1020); writeValue(m, hp, 30); all.apply(m); all.apply(m);
assert.deepEqual([exp, gold, hp].map((c) => readValue(m, c)), [140, 1050, 50]);
writeValue(m, gold, 50); writeValue(m, hp, 80); all.apply(m); assert.deepEqual([gold, hp].map((c) => readValue(m, c)), [50, 80]);
m.jumps++; writeValue(m, exp, 5000); all.apply(m); assert.equal(readValue(m, exp), 5000);     // a state came back
writeValue(m, exp, 25000); all.apply(m); assert.equal(readValue(m, exp), 65535);
all.awake = false; writeValue(m, k, 3); all.apply(m); assert.equal(readValue(m, k), 3);
const p = { ...knownCheats('marchen_veil', 0)[0], on: true }; all.set([p]); heap.fill(0, p.at, p.at + 4); all.apply(m); assert.equal(readValue(m, p), 0);
heap[p.max] = 100; heap[p.at] = 20; all.apply(m); assert.equal(readValue(m, p), 100); assert.equal(knownCheats('Other', 0).length, 0);
// the second Märchen Veil is another program than the first
const veil = (t, b = 0) => knownCheats(t, b)[0]?.at;
for (const t of ['Marchen_Veil_2_1986System_Sacom1_of_2_System_Disk', 'メルヘンヴェール2', 'メルヘンヴェールⅡ (Disk 1)', 'Marchen Veil II']) assert.equal(veil(t), 0xE044, t);
for (const t of ['marchen_veil', 'メルヘンヴェール', 'Marchen Veil (1985)(Disk 2 of 2)', 'Marchen Veil 2 of 2', 'メルヘンヴェール1']) assert.equal(veil(t), 0xA912, t);
assert.equal(veil('disk1', 0x096d0449), 0xE044); assert.equal(veil('disk1', 0xb4e50799), 0xA912);
const q = { ...knownCheats('Marchen Veil 2', 0)[0], on: true }, gain = { at: q.gain }, put = (power, g) => { writeValue(m, q, power); writeValue(m, gain, g & 65535); all.apply(m); return readValue(m, gain) << 16 >> 16; };
all.set([q]); writeValue(m, { at: q.max }, 0); assert.equal(put(500, -40), -40);                // its program is not there yet
writeValue(m, { at: q.max }, 800); assert.deepEqual([put(0, 0), put(800, -200), put(640, 0), put(800, 800), put(300, 700)], [0, 0, 160, 800, 700]);
assert.equal(heap[q.flag], 1);
console.log('ok   cheats');
