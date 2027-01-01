// node test/sound.test.mjs <np2|np2kai|np21kai> <disk of sound.asm> [fmgen]: the PCM of the 86 board, and the noise of the SSG
import fs from 'node:fs';
import { Machine } from '../js/machine.js';
const [, , core = 'np2', image, engine] = process.argv;
const root = new URL('..', import.meta.url), factory = (await import(new URL(`wasm/${core}.js`, root))).default;
const files = { 'font.bmp': new Uint8Array(fs.readFileSync(new URL('wasm/font.bmp', root))) }, disk = fs.readFileSync(image);
async function play(change, frames = 40, mult = 20, clean = false) {
    const d = new Uint8Array(disk);
    change(d, new DataView(d.buffer));
    const m = await Machine.create(factory, { files, config: { clk_mult: mult, ExMemory: 1, SNDboard: 4, USEFMGEN: engine ? 1 : 0, DIPswtch: [0x3E, 0xF3, 0x7B] } });
    if (clean) { m.setMix([0, 0, 0, 0, 100, 0, 0, 0]); m.setClean(true); }
    m.addDisk('t', 't.xdf', d);
    m.setFdd(0, 't');
    m.reset();
    for (let i = 0; i < 400; i++) m.frame(false);
    const l = [], r = [];
    for (let i = 0; i < frames; i++) { m.frame(false); m.pcm.forEach((v, n) => (n & 1 ? r : l).push(v)); }
    return [l, r];
}
/** How much of a sound is this pure tone: level, and what is left over, in dB below it. */
function tone(x, hz) {
    const mean = x.reduce((a, b) => a + b, 0) / x.length;
    let best = [0, 0];
    for (let k = -8; k <= 8; k++) {
        const w = 2 * Math.PI * hz * (1 + k * 0.0004) / 44100;
        let s = 0, c = 0, e = 0;
        x.forEach((v, i) => { s += (v - mean) * Math.sin(w * i); c += (v - mean) * Math.cos(w * i); });
        s *= 2 / x.length; c *= 2 / x.length;
        x.forEach((v, i) => { e += (v - mean - s * Math.sin(w * i) - c * Math.cos(w * i)) ** 2; });
        const level = Math.hypot(s, c), rest = 10 * Math.log10(level * level / 2 / Math.max(1e-9, e / x.length));
        if (rest > best[1]) best = [level, rest];
    }
    return best;
}
const RATES = [44100, 33075, 22050, 16538, 11025, 8269, 5513, 4134];
let failed = 0;
if (!engine) for (const mode of [0, 1]) for (const [name, dac, bytes] of [['16bit stereo', 0xB0, 4], ['16bit left', 0xA0, 2], ['8bit stereo', 0xF0, 2], ['8bit right', 0xD0, 1]]) {
    const out = [];
    for (let rate = 0; rate < 8; rate++) {
        const [l, r] = await play((d, v) => {
            const n = 2048 * 4 / bytes, step = Math.round(400 * n / RATES[rate]);
            d.set([mode, rate, dac], 0x3F0);
            v.setUint16(0x3F4, 0x800 + n * bytes, true);
            for (let i = 0; i < n; i++) for (const side of [0, 1]) {
                const s = Math.round(24000 * Math.sin(2 * Math.PI * step * i / n));
                if (bytes === 4) v.setInt16(0x800 + i * 4 + side * 2, s, false);
                else if (bytes === 2 && dac === 0xF0) v.setInt8(0x800 + i * 2 + side, s >> 8);
                else if (bytes === 2) v.setInt16(0x800 + i * 2, s, false); else v.setInt8(0x800 + i, s >> 8);
            }
        });
        const n = 2048 * 4 / bytes, hz = Math.round(400 * n / RATES[rate]) * RATES[rate] / n, x = name.endsWith('right') ? r : l;
        const [level, rest] = tone(x, hz);
        if (rest < 20) failed++;
        out.push(`${RATES[rate]}:${Math.round(level)}/${rest.toFixed(0)}dB`);
    }
    console.log(core, mode ? 'interrupts' : 'polling', name, out.join(' '));
}
// Noise: the register gives how often the sign can change, 124800 / n times a second
for (const n of [1, 4, 8, 16, 31]) {
    const [l] = await play((d) => { d[0x3F0] = 2; d.set([6, n, 7, 0x37, 8, 0x0F, 9, 0, 10, 0], 0x3F6); });
    let turns = 0, energy = 0;
    for (let i = 1; i < l.length; i++) { if (l[i] > 0 !== l[i - 1] > 0) turns++; energy += l[i] ** 2; }
    const got = turns / l.length * 44100, want = 124800 / n / 2;
    if (n > 8 && Math.abs(got / want - 1) > 0.15) failed++;
    console.log(core, 'SSG noise', n, `sign changes ${got.toFixed(0)}/s, expected ${want.toFixed(0)}, level ${Math.sqrt(energy / l.length).toFixed(0)}`);
}
// PCM on the SSG: a level holds until the next one
{
    const [l] = await play((d) => { d[0x3F0] = 3; });
    // fmgen gives levels below zero and silence in turn: put zero between them
    const between = engine ? (Math.max(...l) + Math.min(...l)) / 2 : 0;
    l.forEach((v, i) => { l[i] = v - between; });
    const top = Math.max(...l), full = l.filter((v) => Math.abs(v) > top * 0.6).length / l.length;
    if (top < 1000 || full < 0.9) failed++;
    console.log(core, `SSG levels: ${top}, held for ${(full * 100).toFixed(0)}% of the time`);
}
// The same with "clean PCM": heard with only the PCM turned up, as loud as before, and without jumps
{
    const [l] = await play((d) => { d[0x3F0] = 3; }, 40, 20, true);
    const top = Math.max(...l), jump = l.reduce((a, v, i) => Math.max(a, i ? Math.abs(v - l[i - 1]) : 0), 0);
    const [other] = await play((d) => { d[0x3F0] = 2; d.set([6, 16, 7, 0x37, 8, 0x0F, 9, 0, 10, 0], 0x3F6); }, 10, 20, true);
    const noise = Math.max(...other.map(Math.abs));
    if (top < 2000 || top > 7000 || noise > 0) failed++;
    console.log(core, `clean: ${top}, steepest ${jump}, noise of the SSG with its volume at 0: ${noise}`);
}
console.log(failed ? `${failed} wrong` : 'ok');
process.exit(failed ? 1 : 0);
