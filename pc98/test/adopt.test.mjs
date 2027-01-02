// node test/adopt.test.mjs <boards.xdf>: a state goes on with other settings of the machine, and what is saved then can be loaded
import fs from 'node:fs';
import assert from 'node:assert';
import { Machine } from '../js/machine.js';
import { MACHINE_DEFAULTS, configOf, settingsForState, partsChanged } from '../js/config.js';
const read = (f) => new Uint8Array(fs.readFileSync(f)), font = read(new URL('../wasm/font.bmp', import.meta.url)), disk = process.argv[2];
const create = async ({ core, noBios, ...config }) => {
    const m = await Machine.create((await import(`../wasm/${core}.js`)).default, { files: { 'font.bmp': font }, config, module: { printErr() {} } });
    m.addDisk('f', 'f.xdf', read(disk));
    return m;
};
const peak = (m) => { let p = 0; for (let i = 0; i < 100; i++) { m.frame(false); for (const v of m.pcm) p = Math.max(p, Math.abs(v)); } return p; };
const changes = [{}, { mhz: 5 }, { mhz: 33 }, { mhz: 8 }, { engine: 'fmgen' }, { memory: 8 }, { memory: 1, back: 'メモリ' }, { cpu: 'v30' }, { board: 2 }, { board: 6 }, { realBios: false, back: 'BIOS' }, { cpu: '486dx', back: 'CPU' }, { board: 0, silent: true }];
for (const base of [{}, { engine: 'fmgen' }, { emulator: 'kai' }, { cpu: '486dx', mhz: 66 }]) {
    const old = { ...MACHINE_DEFAULTS, ...base }, from = configOf(old, ['f.xdf']), m = await create(from);
    m.setFdd(0, 'f');
    m.reset();
    for (let i = 0; i < 400; i++) m.frame(false);
    const state = m.save();
    assert(peak(m) > 5000, 'plays');
    for (const { back = '', silent, ...change } of changes) {
        if (base.cpu && change.cpu) continue;
        const use = settingsForState(old, from, { ...old, ...change }, ['f.xdf']), n = await create(use.setup);
        assert.equal(use.back.join(), back);
        n.adopt(state, from, use.setup, partsChanged(from, use.setup));
        const again = n.save(), p = peak(n), o = await create(use.setup);
        o.load(again);
        assert(silent ? p === 0 : p > 5000, `${JSON.stringify([base, change])}: ${p}`);
        assert(silent ? peak(o) === 0 : peak(o) > 5000, 'after the next state');
    }
    console.log('ok', from.core, JSON.stringify(base));
}
