// Cheats: finding and changing numbers in a memory of its own.
// Run: node test/cheats.test.mjs
import assert from 'assert/strict';
import { Search, Cheats, readValue, writeValue, deathForce } from '../core/cheats.js';

const m = { mainRAM: new Uint8Array(0x10000), _physicalRam: new Uint8Array(0x30000), mainCPU: { pc: 0 } };
let seed = 1;
const rnd = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 16 & 255;
for (const r of [m.mainRAM, m._physicalRam]) for (let i = 0; i < r.length; i++) r[i] = rnd() & rnd();
const noise = () => { for (let i = 0; i < 20000; i++) m.mainRAM[0x8000 + ((rnd() & 127) << 8 | rnd())] = rnd(); };
const found = (s, c) => s.some(1e6).some((x) => x.at === c.at && x.kind === c.kind);

for (const c of [{ at: 0x1235, kind: 'int', size: 2 }, { at: 0x11003, kind: 'int', size: 4 }, { at: 0x5003, kind: 'bcd', size: 3 },
    { at: 0x1400, kind: 'intle', size: 2 }, { at: 0x7003, kind: 'bcdle', size: 3 }]) {
    writeValue(m, c, 120);
    const s = new Search(m, 120);
    for (const v of [385, 9120, 9121]) { writeValue(m, c, v); noise(); s.byNumber(m, v); }
    assert(found(s, c), JSON.stringify(c));
    assert(s.count < 4, `few left: ${s.count}`);
    writeValue(m, c, 9000); s.byChange(m, 'down'); assert(found(s, c));
    s.byChange(m, 'up'); assert(!found(s, c));
    assert(s.undo() && found(s, c));
}
// The first and the last places can be searched and written
for (const at of [0, 0xFFFF, 0x10000, 0x3FFFF]) {
    const c = { at, kind: 'int', size: 1 };
    writeValue(m, c, 77); assert(found(new Search(m, 77), c), at.toString(16)); assert.equal(readValue(m, c), 77);
}
// A gauge, without a number
const g = { at: 0x3333, kind: 'int', size: 1 };
writeValue(m, g, 200);
const s = new Search(m);
for (const [v, op] of [[200, 'same'], [180, 'down'], [180, 'same'], [120, 'down'], [150, 'up'], [90, 'down'], [40, 'down'], [41, 'up'], [10, 'down']]) {
    writeValue(m, g, v); noise(); s.byChange(m, op);
}
assert(found(s, g)); assert(s.count < 40, `gauge ${s.count}`);

// At work: each with its own factor
const exp = { at: 0x4001, kind: 'int', size: 2, on: true, mode: 'times', times: 4 }, gold = { at: 0x4010, kind: 'bcd', size: 3, on: true, mode: 'times', times: 2.5 };
const hp = { at: 0x4021, kind: 'int', size: 2, on: true, mode: 'floor' }, held = { at: 0x4030, kind: 'int', size: 1, on: true, mode: 'hold', value: 9 };
const all = new Cheats();
const set = (...v) => [exp, gold, hp].forEach((c, i) => writeValue(m, c, v[i]));
const get = () => [exp, gold, hp].map((c) => readValue(m, c));
let now = 1e9;
const frame = () => all.apply(m, now += 133336);
all.set([exp, gold, hp, held]);
set(100, 1000, 50); writeValue(m, held, 1);
frame(); assert.equal(readValue(m, held), 1);              // asleep until the game runs
all.loaded();
frame(); assert.deepEqual(get(), [100, 1000, 50]); assert.equal(readValue(m, held), 9);
set(110, 1020, 30); frame(); frame(); assert.deepEqual(get(), [140, 1050, 50]);
set(140, 50, 80); frame(); assert.deepEqual(get(), [140, 50, 80]);      // paid, healed
now -= 1e8; set(5000, 50, 10); frame(); assert.deepEqual(get(), [5000, 50, 10]);     // rewound: no gain
set(40000, 50, 10); frame(); assert.equal(get()[0], 65535);
now = 0; frame(); assert.equal(all.awake, false);          // started anew

// A game that is not there is left alone
const copy = m.mainRAM.slice();
assert.equal(deathForce.apply(m, { safe: true, grow: 16 }), false); assert.deepEqual(m.mainRAM, copy);
assert(deathForce.title.test('DFORCE1 (階段修正版)') && !deathForce.title.test('Hydlide'));
console.log('ok cheats');
