// The keyboard with big keys: every key of the machine is on some page, and the rows are equally wide.
// Run: node test/easykbd.test.mjs
import { readFileSync } from 'fs';
import assert from 'assert/strict';
import { PAGES, easyRows } from '../core/easykbd.js';
import { easyMachine } from '../core/softkbd.js';
import { EASY, KEY } from '../pc98/js/keys.js';

const text = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
assert.equal(text('../pc98/js/easykbd.js'), text('../core/easykbd.js'), 'easykbd.js: the two copies differ');
assert.equal(text('../pc98/css/easykbd.css'), text('../css/easykbd.css'), 'easykbd.css: the two copies differ');

const fm = [...text('../core/softkbd.js').split('// --- Portrait (tall')[0].matchAll(/K\('[^']*','(\w+)'/g)].map((m) => m[1]);
assert.ok(fm.length > 90);
// the same key twice on the real keyboard
const TWICE = new Set(['ShiftRight', 'AltRight', 'ControlRight']);
const machines = {
    'FM-7': [easyMachine(false), fm.filter((c) => !['NonConvert', 'Convert', 'ShiftRight'].includes(c))],
    FM77AV: [easyMachine(true), fm.filter((c) => c !== 'ShiftRight')],
    'PC-98': [EASY, Object.keys(KEY).filter((c) => !TWICE.has(c))],
};
for (const [name, [m, wanted]] of Object.entries(machines)) {
    for (const split of [false, true]) {
        const seen = new Set();
        for (const [page] of PAGES) {
            const all = easyRows(m, page, split);
            for (const part of split ? [all.left, all.right] : [all]) {
                for (const row of [...part.page, ...part.fixed]) {
                    const width = row.reduce((sum, k) => sum + k.w, 0);
                    assert.ok(Math.abs(width - (split ? 5 : 10)) < 1e-6, `${name} ${page}: ${width} wide: ${row.map((k) => k.code)}`);
                    for (const k of row) seen.add(k.code);
                }
            }
        }
        assert.deepEqual(wanted.filter((c) => !seen.has(c)), [], `${name}, split ${split}: keys on no page`);
    }
}
console.log('easykbd: ok');
