// State files: a state must come back from a file exactly as it was.
// Run: node test/state_file.test.mjs
import assert from 'assert/strict';
import { FM7 } from '../core/fm7.js';
import { captureState, restoreState, STATE_VERSION } from '../core/state.js';
import { packStates, unpackStates } from '../core/state_file.js';

console.log = console.warn = () => {};
const MODELS = ['fm7', 'fm77', 'fm77av', 'fm77av20', 'fm77av20ex', 'fm77av40', 'fm77av40ex'];
const entryOf = (m, model) => ({
    savedAt: '2027-01-02T03:04:05.678Z', model, roms: { boot: 1 }, thumb: 'data:image/png;base64,AAAA',
    drives: [{ name: 'ゲーム.d77', modified: true, handle: { kind: 'file' }, recentId: 3, libId: 4, status: 's' },
             { name: '', modified: false, handle: null, recentId: null, libId: null, status: '--' }],
    tape: { status: '--', libId: 5 }, state: captureState(m),
});
const readAll = async (file) => { const out = []; for await (const r of unpackStates(file)) out.push(r); return out; };
const fails = (file, reason) => assert.rejects(readAll(file), { reason });

const records = MODELS.map((model) => {
    const m = new FM7();
    m.setMachineType(model);
    m.reset();
    for (let i = 0; i < 20; i++) m.scheduler.runFor(16667);
    return { key: `slot1@${model}`, entry: entryOf(m, model) };
});
const odd = records[0].entry.state.nodes[0].props;
Object.assign(odd, { testA: Infinity, testB: -0, testC: NaN, testD: undefined });

const file = await packStates(records);
const back = await readAll(file);
assert.equal(back.length, MODELS.length);
back.forEach(({ key, entry }, i) => {
    assert.equal(key, records[i].key);
    assert.deepStrictEqual(entry.state, records[i].entry.state);
    assert.deepStrictEqual(entry.drives[0], { ...records[i].entry.drives[0], handle: null, recentId: null, libId: null });
    assert.equal(entry.tape.libId, null);
});
for (const k of ['testA', 'testB', 'testC', 'testD']) delete back[0].entry.state.nodes[0].props[k];
for (const { entry } of back) restoreState(new FM7(), entry.state);

// Without CompressionStream (iOS before 16.4)
const { CompressionStream } = globalThis;
globalThis.CompressionStream = undefined;
const flat = await packStates(records.slice(0, 1));
globalThis.CompressionStream = CompressionStream;
assert.deepStrictEqual((await readAll(flat))[0].entry.state, records[0].entry.state);

// Files that must not be taken
const bytes = new Uint8Array(await file.arrayBuffer());
await fails(new Blob(['not a state']), 'format');
await fails(new Blob([bytes.subarray(0, bytes.length - 10)]), 'broken');
const bent = bytes.slice(); bent[bent.length >> 1] ^= 1;
await fails(new Blob([bent]), 'broken');
const change = async (f) => {
    const r = structuredClone(back[0]); f(r.entry);
    return packStates([r]);
};
await fails(await change((e) => { e.state.version = STATE_VERSION + 1; }), 'version');
await fails(await change((e) => { e.thumb = 'https://example.com/x.png'; }), 'broken');
await fails(await change((e) => { e.state.nodes[1].path = ['constructor', 'prototype']; }), 'broken');

process.stdout.write(`state file: ok (${MODELS.length} states, ${file.size} bytes)\n`);
