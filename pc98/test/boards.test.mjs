// node test/boards.test.mjs <boards.xdf> <boards|v30|286|386|486dx>: every sound board makes a sound, and the clock sets the speed
import fs from 'node:fs';
import assert from 'node:assert';
import { Machine } from '../js/machine.js';
import { BOARDS, CLOCKS, MACHINE_DEFAULTS, configOf } from '../js/config.js';
const root = new URL('..', import.meta.url), factories = {};
const files = { 'font.bmp': new Uint8Array(fs.readFileSync(new URL('wasm/font.bmp', root))) };
const disk = fs.readFileSync(process.argv[2]);
const make = async (s) => {
    const { core, ...config } = configOf({ ...MACHINE_DEFAULTS, memory: 0, ...s });
    factories[core] = factories[core] || (await import(new URL(`wasm/${core}.js`, root))).default;
    const m = await Machine.create(factories[core], { files, config, module: { printErr() {} } });
    m.core = core;
    m.addDisk('d', 'boards.xdf', new Uint8Array(disk)); m.setFdd(0, 'd'); m.reset();
    return m;
};
const count = (m) => { const s = Buffer.from(m._take()); let n = 0; for (let at = -1; (at = s.indexOf('WEB98 COUNT:', at + 1)) >= 0;) n = Math.max(n, s.readUInt32LE(at + 16)); return n; };
let bad = 0;
const mode = process.argv[3] || 'boards', only = process.argv[4];
if (mode === 'boards') for (const [board, name] of BOARDS) for (const emulator of ['np2', 'kai']) {
    const m = await make({ board, emulator });
    if ((emulator === 'np2' && m.core !== 'np2') || (only && !name.includes(only))) continue;
    for (let i = 0; i < 300 && (i % 10 || !count(m)); i++) m.frame(true);
    let peak = 0, sum = 0, n = 0;
    for (let i = 0; i < 40; i++) m.frame(true);
    for (let i = 0; i < 40; i++) { m.frame(true); for (const v of m.pcm) { peak = Math.max(peak, Math.abs(v)); sum += v; n++; } }
    const st = m.save(); m.load(st); m.frame(true);
    let p2 = 0; for (let i = 0; i < 20; i++) { m.frame(true); for (const v of m.pcm) p2 = Math.max(p2, Math.abs(v)); }
    const ok = count(m) && ([0, 1, 0x60].includes(board) ? true : peak > 200 && Math.abs(p2 / peak - 1) < 0.1);
    if (!ok) bad++;
    console.log(ok ? 'ok  ' : 'FAIL', m.core, name, 'peak', peak, 'after a state', p2);
}
if (mode !== 'boards') { const cpu = mode;
    const row = [];
    for (const mhz of [4.77, 6, ...CLOCKS.map((c) => c[0])]) {
        const m = await make({ cpu, mhz, emulator: 'np2' });
        for (let i = 0; i < 400 && (i % 10 || !count(m)); i++) m.frame(false);
        const a = count(m); let t = 0;
        for (let i = 0; i < 56; i++) { t += m.frameSeconds; m.frame(false); }
        row.push([mhz, (count(m) - a) / t]);
    }
    const per = row.map(([mhz, v]) => v / mhz);
    const mid = [...per].sort((a, b) => a - b)[per.length >> 1];
    const worst = Math.max(...per.map((v) => Math.abs(v / mid - 1)));
    if (!(worst < 0.04)) bad++;
    console.log(worst < 0.04 ? 'ok  ' : 'FAIL', 'speed', cpu, row.map(([mhz, v]) => `${mhz}:${Math.round(v)}`).join(' '), `worst ${(worst * 100).toFixed(1)}%`);
}
process.exit(bad ? 1 : 0);
