// Romaji input: node test/romaji.test.mjs
import assert from 'node:assert/strict';
import { ROMAJI, RomajiInput } from '../core/romaji.js';
import { Keyboard } from '../core/keyboard.js';

const conv = (text) => { const r = new RomajiInput(); return [...text].map((c) => r.type(c)).join('') + r.flush(); };
for (const [romaji, kana] of Object.entries({
    aiueo: 'ｱｲｳｴｵ', ka: 'ｶ', ga: 'ｶﾞ', pa: 'ﾊﾟ', shi: 'ｼ', si: 'ｼ', chi: 'ﾁ', tsu: 'ﾂ', tu: 'ﾂ', fu: 'ﾌ', wo: 'ｦ', ji: 'ｼﾞ',
    kya: 'ｷｬ', sha: 'ｼｬ', syo: 'ｼｮ', cha: 'ﾁｬ', tya: 'ﾁｬ', ja: 'ｼﾞｬ', jya: 'ｼﾞｬ', kitte: 'ｷｯﾃ', matchi: 'ﾏｯﾁ', xtu: 'ｯ', xya: 'ｬ',
    hon: 'ﾎﾝ', honn: 'ﾎﾝ', kenka: 'ｹﾝｶ', konnnitiha: 'ｺﾝﾆﾁﾊ', sinnyu: 'ｼﾝﾕ', nya: 'ﾆｬ', sagasu: 'ｻｶﾞｽ', miru: 'ﾐﾙ', toru: 'ﾄﾙ',
    doa: 'ﾄﾞｱ', akeru: 'ｱｹﾙ', va: 'ｳﾞｧ', kzu: 'ｽﾞ',
})) assert.equal(conv(romaji), kana, romaji);
for (const key of ROMAJI.keys()) for (let n = 1; n < key.length; n++) assert.ok(!ROMAJI.has(key.slice(0, n)), key);
console.log(`ok conversion (${ROMAJI.size} syllables)`);

const kana = (s) => [...s].map((c) => (c >= '｡' ? 0xA1 + c.codePointAt(0) - 0xFF61 : c.charCodeAt(0)));
const drain = (k) => { const out = []; for (let i = 0; i < 200; i++) { k.advanceTime(16667); k.advanceAutoType(); if (k.hasKey()) out.push(k.readKeyData()); } return out; };
const ev = (code, shiftKey = false) => ({ code, shiftKey, ctrlKey: false, repeat: false, preventDefault() {} });
const type = (k, codes) => { for (const c of codes) { k.keyDown(ev(c)); k.keyUp(ev(c)); } };
const keys = (s) => [...s].map((c) => 'Key' + c.toUpperCase());

let k = new Keyboard();
k.setRomaji(true);
type(k, [...keys('ga'), ...keys('hon'), 'Enter']);          // typed faster than the machine reads
assert.deepEqual(drain(k), [...kana('ｶﾞﾎﾝ'), 0x0D]);
type(k, [...keys('ky'), 'Backspace', ...keys('a'), 'Digit1', 'Minus', 'Space', 'Backspace']);
assert.deepEqual(drain(k), [...kana('ｶ1ｰ '), 0x08]);
k.keyDown(ev('KeyA', true)); k.keyUp(ev('KeyA', true));
assert.deepEqual(drain(k), [0x41]);
k.keyDown(ev('AltRight')); k.keyUp(ev('AltRight'));         // the kana key: back to letters for a while
type(k, keys('ka'));
assert.equal(k.romajiActive, false);
k.setRomaji(false);
for (const c of keys('ka')) { k.pressKey(c); k.releaseKey(c); }
assert.equal(drain(k).at(-1), 0x61);
assert.equal(k.kanaMode, false);
k.pressKey('AltRight');                                     // kana without romaji, as before
k.pressKey('KeyT'); assert.deepEqual(drain(k).slice(0, 1), kana('ｶ')); k.releaseKey('KeyT');
console.log('ok keyboard, ASCII mode');

k = new Keyboard();
k._useScanCodes = k._enableBreakCodes = true;
k.setRomaji(true);
assert.deepEqual(drain(k), [0x5A, 0xDA]);
type(k, [...keys('kya'), 'Enter']);
assert.deepEqual(drain(k), [0x22, 0x22 | 0x80, 0x53, 0x08, 0x88, 0xD3, 0x1D, 0x9D]);
console.log('ok keyboard, scan code mode');
