// node test/shift.test.mjs <np2|np2kai> <disk of shift.asm>: shifts and rotates in V30 and 286 mode
import fs from 'node:fs';
import assert from 'node:assert';
import { Machine } from '../js/machine.js';
const [, , core = 'np2', image] = process.argv;
const root = new URL('..', import.meta.url);
const factory = (await import(new URL(`wasm/${core}.js`, root))).default;
const bmp = new Uint8Array(fs.readFileSync(new URL('wasm/font.bmp', root)));
const NAMES = ['rol', 'ror', 'rcl', 'rcr', 'shl', 'shr', 'shl2', 'sar'], WAYS = ['r8,cl', 'r16,cl', 'm8,cl', 'm16,cl', 'r8,n', 'r16,n'];
function expect(op, v, n, bits) {
    const top = 1 << (bits - 1), all = top * 2 - 1;
    let c = 0;
    while (n--) {
        const hi = v & top ? 1 : 0, lo = v & 1;
        if (op === 0) v = (v << 1 | hi) & all; else if (op === 1) v = v >> 1 | (lo ? top : 0);
        else if (op === 2) { v = (v << 1 | c) & all; c = hi; } else if (op === 3) { v = v >> 1 | (c ? top : 0); c = lo; }
        else if (op === 4 || op === 6) v = (v << 1) & all; else if (op === 5) v >>= 1; else v = v >> 1 | (hi ? top : 0);
    }
    return v;
}
let failed = 0;
for (const [mode, sw3] of [['v30', 0xFB], ['286', 0x7B]]) {
    const m = await Machine.create(factory, { files: { 'font.bmp': bmp }, config: { clk_mult: 4, ExMemory: 1, DIPswtch: [0x3E, 0xF3, sw3] } });
    m.addDisk('t', 't.xdf', new Uint8Array(fs.readFileSync(image)));
    m.setFdd(0, 't');
    m.reset();
    for (let i = 0; i < 700; i++) m.frame(false);
    const s = m._take(), b = Buffer.from(s.buffer, s.byteOffset, s.length), at = b.indexOf(Buffer.from([0xEF, 0xBE, 0xFE, 0xCA, 0xC3])) + 4;
    assert(at > 4 && b.readUInt16LE(at + 8 * 41 * 12) === 0x600D, 'the program ran to its end');
    const bad = {};
    for (let op = 0; op < 8; op++) for (let n = 0; n <= 40; n++) for (let w = 0; w < 6; w++) {
        if (op === 6) continue;         // not an instruction of its own
        const wide = w === 1 || w === 3 || w === 5, count = mode === 'v30' ? n : n & 31;
        const want = wide ? expect(op, 0xA5C3, count, 16) : 0xA500 | expect(op, 0xC3, count, 8);
        const got = b.readUInt16LE(at + ((op * 41 + n) * 6 + w) * 2);
        if (got !== want) { (bad[`${NAMES[op]} ${WAYS[w]}`] ||= []).push(n); failed++; }
    }
    console.log(core, mode, Object.keys(bad).length ? 'wrong at counts ' + JSON.stringify(bad) : 'all right');
}
process.exit(failed ? 1 : 0);
