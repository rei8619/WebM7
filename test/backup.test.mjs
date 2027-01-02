// Backup files: every value must come back exactly as it was, and a bad file must not be taken.
// Run: node test/backup.test.mjs
import { readFileSync } from 'fs';
import assert from 'assert/strict';
import { FM7 } from '../core/fm7.js';
import { captureState, restoreState } from '../core/state.js';
import { packBackup, openBackup, encode, decode } from '../core/backup.js';

console.log = console.warn = () => {};
for (const name of ['backup', 'backup_panel']) {
    const text = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
    assert.equal(text(`../pc98/js/${name}.js`), text(`../core/${name}.js`), `${name}.js: the two copies differ`);
}

const values = new Map([['odd', [Infinity, -0, NaN, undefined, null, 1.5, '字', true]],
    ['memories', { a: new Uint8Array([1, 2, 3]), b: new Uint8Array([1, 2, 3, 4]).subarray(1, 3), c: new Float64Array([0.5]), d: new Uint8Array([7]).buffer }],
    ['sets', { m: new Map([[1, new Uint8Array([5])], ['x', null]]), s: new Set([1, 'a']), t: new Date(5) }]]);
for (const model of ['fm7', 'fm77', 'fm77av', 'fm77av20', 'fm77av20ex', 'fm77av40', 'fm77av40ex']) {
    const m = new FM7();
    m.setMachineType(model);
    m.reset();
    for (let i = 0; i < 20; i++) m.scheduler.runFor(16667);
    values.set(model, captureState(m));
}
const big = new Uint8Array((9 << 20) + 5).map((_, i) => i * 7 ^ i >> 9);
const items = [...values].map(([id, v]) => ({ group: 'g', id, title: id, note: '', meta: { id }, read: async function* () { yield ['v', v]; } }));
items.push({ group: 'g', id: 'big', title: 'big', read: async function* () { yield [['a', 1], new Blob([big])]; yield ['array', big]; } });
const all = async (item) => { const out = []; for await (const r of item.read()) out.push(r); return out; };

async function check(file) {
    const back = await openBackup(file);
    assert.equal(back.app, 'test');
    assert.deepEqual(back.items.map((i) => i.id), items.map((i) => i.id));
    for (const item of back.items.slice(0, -1).reverse()) {       // in any order
        const [[, v]] = await all(item);
        assert.deepStrictEqual(v, item.id === 'memories' ? { ...values.get('memories'), b: new Uint8Array([2, 3]) } : values.get(item.id));
        if (item.id.startsWith('fm7')) restoreState(new FM7(), v);
    }
    const [[key, blob], [, array]] = await all(back.items.at(-1));
    assert.deepEqual(key, ['a', 1]);
    assert.ok(Buffer.from(await blob.arrayBuffer()).equals(Buffer.from(big)) && Buffer.from(array).equals(Buffer.from(big)));
}
const file = await packBackup('test', items);
await check(file);
const { CompressionStream } = globalThis;      // iOS before 16.4 has none
globalThis.CompressionStream = undefined;
await check(await packBackup('test', items));
globalThis.CompressionStream = CompressionStream;

const bytes = new Uint8Array(await file.arrayBuffer());
await assert.rejects(openBackup(new Blob(['something else'])), { reason: 'format' });
await assert.rejects(openBackup(new Blob([bytes.subarray(0, bytes.length - 9)])), { reason: 'broken' });
const bent = bytes.slice(); bent[40] ^= 1;
await assert.rejects(all((await openBackup(new Blob([bent]))).items[0]), { reason: 'broken' });
assert.throws(() => encode({ f: new (class Thing {})() }));
for (const v of [{ path: ['constructor'] }, JSON.parse('{"__proto__": 1}')]) assert.throws(() => decodeOf(v));
function decodeOf(v) {
    const json = new TextEncoder().encode(JSON.stringify(v)), out = new Uint8Array(4 + json.length);
    new DataView(out.buffer).setUint32(0, json.length, true);
    out.set(json, 4);
    return decode(out.buffer);
}
process.stdout.write(`backup: ok (${items.length} items, ${file.size} bytes)\n`);
