// Arrangements of the controls: the ready-made ones fit on small phones, and parts never lie on each other.
// Run: node test/layout.test.mjs
import { readFileSync } from 'fs';
import assert from 'assert/strict';
import { PARTS, TEMPLATES, clean, cleanStore, columns, fit, inside, mirror, others, overlaps, place, ratioOf, resolve, toward, usable } from '../core/layout.js';
import { LAYOUT98 } from '../pc98/js/layout98.js';
import { KEY } from '../pc98/js/keys.js';
import { LAYOUT_FM } from '../core/layout_fm.js';

const text = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
assert.equal(text('../pc98/js/layout.js'), text('../core/layout.js'), 'layout.js: the two copies differ');
assert.equal(text('../pc98/css/layout.css'), text('../css/layout.css'), 'layout.css: the two copies differ');

// The smallest: an iPhone SE with the bars of the browser; the safe area of a notch taken away
const SCREENS = { wide: [[667, 320], [724, 320], [932, 430]], tall: [[375, 548], [360, 560], [430, 800]] };
const machines = { 'PC-98': LAYOUT98, FM: LAYOUT_FM };
for (const shape in TEMPLATES) for (const [id, t] of Object.entries(TEMPLATES[shape])) {
    for (const parts of [t.parts, mirror(t.parts)]) for (const p of parts) {
        assert.ok(p.x > -1e-9 && p.y >= 0 && p.x + p.w < 1 + 1e-9 && p.y + p.h < 1 + 1e-9, `${shape} ${id} ${p.t}: outside`);
        for (const o of others(parts, p)) assert.ok(!overlaps(p, o), `${shape} ${id}: ${p.t} lies on ${o.t}`);
        for (const [name, m] of Object.entries(machines)) for (const [W, H] of SCREENS[shape]) {
            const n = p.t in m.lists ? m.lists[p.t].length : p.t === 'small' ? m.small.length : 2;
            assert.ok(usable(p.t, p.w * W, p.h * H, n, m.rows[p.t]), `${name} ${shape} ${id} ${p.t}: too small on ${W}x${H}`);
        }
    }
    assert.ok(['bar', 'screen'].every((n) => t.parts.some((p) => p.t === n)));
}
for (const [name, m] of Object.entries(machines)) {
    const known = new Set(m.actions.flatMap(([, items]) => items.map(([a]) => a)));
    const used = [...Object.values(m.lists).flat(), ...Object.values(m.rows).flat(2).filter((a) => typeof a === 'string' && a.includes(':'))];
    for (const a of used) { assert.ok(known.has(a), `${name}: ${a} is not in the list to choose from`); assert.ok(m.label(a), `${name}: ${a} has no label`); }
    for (const [t, , kind] of PARTS) assert.ok(kind !== 'keys' || m.lists[t], `${name}: ${t} has no keys`);
}
for (const a of LAYOUT98.actions.flatMap(([, items]) => items.map(([x]) => x))) if (a.startsWith('key:')) assert.ok(a.slice(4) in KEY, a);

const a = { t: 'a', x: 0, y: 0, w: 0.5, h: 1 }, b = { t: 'b', x: 0.3, y: 0.2, w: 0.3, h: 0.3 };
assert.deepEqual(place(b, [a], 800, 400), { ...b, x: 0.5 });
assert.equal(place({ ...b, w: 0.6 }, [a], 800, 400), null);
const grown = toward({ ...b, x: 0.6 }, { ...b, x: 0.4, w: 0.5 }, [a]);
assert.ok(!overlaps(grown, a) && grown.x < 0.51);
assert.deepEqual(inside({ x: -1, y: 0.9, w: 0.2, h: 0.2 }), { x: 0, y: 0.8, w: 0.2, h: 0.2 });
assert.equal(columns(6, 300, 40), 6);
assert.equal(columns(6, 40, 300), 1);

// Broken things that were kept do no harm
for (const bad of [null, {}, { parts: 5 }, { parts: [null, { t: 'x' }, { t: 'pad', x: NaN, y: 0, w: 1, h: 1 }] }]) assert.deepEqual(clean(bad).parts.map((p) => p.t), ['screen', 'bar']);
const store = cleanStore({ lefty: true, wide: { edits: { pad: { parts: [{ t: 'pad', x: 0, y: 0, w: 0.2, h: 0.5 }], lefty: true } } } });
assert.equal(resolve(store, 'wide', 'pad').parts.find((p) => p.t === 'pad').x, 0);      // made for the left hand
store.lefty = false;
assert.equal(resolve(store, 'wide', 'pad').parts.find((p) => p.t === 'pad').x, 0.8);
assert.equal(resolve(store, 'wide', 'gone'), null);
assert.deepEqual(cleanStore({}).full, { auto: true, dots: false });
assert.deepEqual(cleanStore({ full: { auto: false, dots: true } }).full, { auto: false, dots: true });
assert.equal(ratioOf({ dots: false }, 1.6), 4 / 3);
assert.equal(ratioOf({ dots: true }, 640 / 480), 640 / 480);
// Text on the buttons: with room around it, in two lines when that is larger
const ems = (t) => [...t].reduce((n, c) => n + (c < '\u0100' ? 0.7 : 1), 0);
for (const [w, h] of [[40, 40], [48, 62], [86, 62], [115, 72], [30, 24]]) for (const t of ['左', 'ESC', 'メニュー', '巻き戻し', '左クリック', 'スペース＋\nトリガー1']) {
    const f = fit(t, w, h, false, ems), lines = f.text.split('\n');
    if (f.size > 7) { assert(Math.max(...lines.map(ems)) * f.size <= w * 0.88, `${t} ${w}`); assert(lines.length * f.size * 1.15 <= h * 0.73, `${t} ${h}`); }
}
assert.equal(fit('巻き戻し', 44, 62, false, ems).text, '巻き\n戻し');
assert.equal(fit('メニュー', 120, 50, false, ems).text, 'メニュー');
assert(fit('配置', 48, 62, false, ems).size > 15);
console.log('layout: ok');
