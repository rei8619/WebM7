// node test/keys.test.mjs <keys.xdf>: the keys give what is printed on them, and romaji gives kana
import fs from 'node:fs';
import assert from 'node:assert';
import { Machine } from '../js/machine.js';
import { Keys, KEY, KANA } from '../js/keys.js';
const root = new URL('..', import.meta.url);
const files = { 'font.bmp': new Uint8Array(fs.readFileSync(new URL('wasm/font.bmp', root))) };
const code = (c) => { const n = c.codePointAt(0); return n >= 0xFF61 ? n - 0xFF61 + 0xA1 : n; };
const text = (bytes) => [...bytes].map((b) => (b >= 0xA1 && b <= 0xDF ? String.fromCodePoint(b - 0xA1 + 0xFF61) : String.fromCodePoint(b))).join('');
for (const core of ['np2', 'np21kai']) {
    const m = await Machine.create((await import(new URL(`wasm/${core}.js`, root))).default, { files, config: { clk_mult: 4, ExMemory: 0 }, module: { printErr() {} } });
    m.addDisk('d', 'k.xdf', new Uint8Array(fs.readFileSync(process.argv[2]))); m.setFdd(0, 'd'); m.reset();
    const keys = new Keys(); keys.machine = m;
    const run = (n) => { for (let i = 0; i < n; i++) { m.frame(false); keys.frame(); } };
    run(400);
    let seen = 0;
    const typed = () => { run(12); const s = Buffer.from(m._take()); let at = s.lastIndexOf('WEB98 KEYS:'); let best = []; for (at = -1; (at = s.indexOf('WEB98 KEYS:', at + 1)) >= 0;) { const b = s.subarray(at + 16, at + 1016); const end = b.indexOf(0); if (end > best.length) best = b.subarray(0, end); } const r = best.subarray(seen); seen = best.length; return text(r); };
    const press = (name, shift) => { if (shift) keys.press('ShiftLeft'); run(1); keys.press(name); run(2); keys.release(name); if (shift) keys.release('ShiftLeft'); run(2); };
    press('KeyA'); press('KeyA', true); press('Digit2', true); press('Space');
    assert.equal(typed(), 'aA" ');
    press('KanaMode'); run(5);
    assert.equal(m.locks & 2, 2, 'the kana key locks');
    for (const name in KANA) { press(name); }
    assert.equal(typed(), Object.values(KANA).map((v) => v[0]).join(''), 'kana');
    const two = Object.keys(KANA).filter((n) => KANA[n][1]);
    for (const name of two) press(name, true);
    assert.equal(typed(), two.map((n) => KANA[n][1]).join(''), 'kana with SHIFT');
    press('KanaMode'); run(5); assert.equal(m.locks & 2, 0);
    keys.setRomaji(true); run(12); assert.equal(m.locks & 2, 2, 'romaji turns kana on');
    const word = (w) => { for (const c of w) { press(c === '-' ? 'Minus' : c === ',' ? 'Comma' : c === '.' ? 'Period' : c === ' ' ? 'Space' : 'Key' + c.toUpperCase()); } run(60); return typed(); };
    for (const [w, kana] of [['konnnichiha', 'ｺﾝﾆﾁﾊ'], ['gakkou', 'ｶﾞｯｺｳ'], ['pa-thi-', 'ﾊﾟｰﾃｨｰ'], ['shashin ', 'ｼｬｼﾝ '], ['wo,tsu.', 'ｦ､ﾂ｡'], ['kyo', 'ｷｮ']]) assert.equal(word(w), kana, w);
    press('Digit1'); press('Enter');
    run(8); assert.equal(typed(), '1\r', 'numbers and return while in romaji');
    keys.setRomaji(false); run(12); assert.equal(m.locks & 2, 0, 'and off again');
    press('KeyK'); assert.equal(typed(), 'k');
    console.log(core, 'keys ok');
}
