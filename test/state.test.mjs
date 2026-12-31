// Machine state: a restored machine must run on exactly like the original.
// Run: node test/state.test.mjs
import { readFileSync } from 'fs';
import { createHash } from 'crypto';
import assert from 'assert/strict';
import { FM7 } from '../core/fm7.js';
import { FloppyImage } from '../core/fdc.js';
import { RewindBuffer } from '../core/rewind.js';
import { captureState, restoreState } from '../core/state.js';

console.log = () => {};
const say = (s) => process.stdout.write(s + '\n');
const rom = (n) => new Uint8Array(readFileSync(new URL(`../assets/altroms/${n}.rom`, import.meta.url)));
const MODELS = ['fm7', 'fm77', 'fm77av', 'fm77av20', 'fm77av20ex', 'fm77av40', 'fm77av40ex'];

function machine(model) {
    const m = new FM7();
    m.loadFBasicROM(rom('7tbasic3')); m.loadBootROM(rom('boot_dos')); m.loadBootBasROM(rom('boot_bas'));
    m.loadSubROM(rom('subsys_c')); m.loadInitiateROM(rom('initiate')); m.loadSubROM_A(rom('subsys_a'));
    m.loadSubROM_B(rom('subsys_b')); m.loadCGROM(rom('subsyscg')); m.loadKanjiROM(rom('kanji'));
    m.loadKanji2ROM(rom('kanji2')); m.loadDicromROM(rom('dicrom')); m.loadExtSubROM(rom('extsub'));
    m.setMachineType(model);
    m.setFMCard(true);
    m.psg._audioCtx = m.opn._audioCtx = {};   // make the sound chips generate samples
    m.reset();
    return m;
}
const run = (m, frames) => { for (let i = 0; i < frames; i++) m.scheduler.runFor(16667); };
const cloned = (s) => structuredClone(s);
const digest = (m) => {
    const h = createHash('sha1');
    for (const n of captureState(m).nodes) {
        h.update(n.data ? Buffer.from(n.data.buffer) : JSON.stringify(n.items || n.props));
    }
    m.display._fullDirty = true;
    m.display.render && m.display.render();
    if (m.display.frame) h.update(m.display.frame.data);
    return h.digest('hex');
};
function check(name, m, model, frames = 90, other = 'fm7') {
    const s = cloned(captureState(m));
    const before = digest(m);
    run(m, frames);
    const after = digest(m);
    assert.notEqual(before, after, name + ': nothing moved');
    restoreState(m, cloned(s));
    assert.equal(digest(m), before, name + ': same machine, restored');
    run(m, frames);
    assert.equal(digest(m), after, name + ': same machine, run on');
    const m2 = machine(other);   // a new machine, first of another model
    run(m2, 20);
    restoreState(m2, cloned(s));
    run(m2, frames);
    assert.equal(digest(m2), after, name + ': new machine, run on');
    say('ok ' + name);
}

const only = process.argv[2];
for (const model of MODELS) {
    if (only && only !== model) continue;
    const m = machine(model);
    run(m, 30);
    check(model + ' booting', m, model);
    run(m, 200);
    m.keyboard.queueText('10 FOR I=1 TO 9999\n20 LINE(0,0)-(I MOD 640,199),PSET,I MOD 8\n30 PRINT I;:BEEP:NEXT\nRUN\n');
    run(m, 25);
    check(model + ' typing', m, model);
    run(m, 400);
    // FM voice sounding, both timers counting
    const fm = (r, v) => { m.opn.writeReg(r, v); };
    try { for (const [r, v] of [[0x30, 1], [0x40, 0x10], [0x50, 0x1f], [0xB0, 7], [0xA4, 0x22], [0xA0, 0x69], [0x28, 0xF0], [0x24, 5], [0x26, 9], [0x27, 0x3F]]) fm(r, v); }
    catch (e) { say('  (no FM: ' + e.message + ')'); }
    check(model + ' drawing', m, model, 90, 'fm77av40ex');

    // Stop in the middle of a sector read and a sector write
    const d = new FloppyImage();
    const raw = new Uint8Array(327680).map((_, i) => (i * 7 + (i >> 8)) & 0xFF);
    d.parseRaw2D(raw.buffer);
    m.fdc.loadDisk(0, d.serializeD77());
    for (const [cmd, what] of [[0x80, 'read'], [0xA0, 'write']]) {
        const io = (a, v) => m.fdc.writeIO(a, v);
        io(0xFD1D, 0x80); io(0xFD1C, 0); io(0xFD1A, 3); io(0xFD18, cmd);
        const move = (mm, n) => {
            const got = [];
            for (let i = 0; i < 40000 && got.length < n; i++) {
                mm.fdc.step(64);
                if (mm.fdc.drqFlag) { if (what === 'read') got.push(mm.fdc.readIO(0xFD1B)); else { mm.fdc.writeIO(0xFD1B, got.length ^ 0x5A); got.push(1); } }
            }
            return got;
        };
        assert.equal(move(m, 100).length, 100, 'first bytes');
        const s = cloned(captureState(m));
        const rest = move(m, 156);
        const end = digest(m);
        assert.equal(rest.length, 156);
        const m2 = machine('fm7');
        restoreState(m2, cloned(s));
        assert.deepEqual(move(m2, 156), rest);
        assert.equal(digest(m2), end);
        assert.deepEqual(m2.saveDiskImage(0), m.saveDiskImage(0));
        restoreState(m, s);
        assert.deepEqual(move(m, 156), rest);
        assert.equal(digest(m), end);
        run(m, 5);
        say(`ok ${model} disk ${what} in progress`);
    }
}
// Rewinding: every step back must be the state of that time, and running on
// from there must give the same as the first time.
for (const model of only && MODELS.includes(only) ? [only] : ['fm7', 'fm77av40ex']) {
    const m = machine(model);
    run(m, 200);
    const d = new FloppyImage();
    d.parseRaw2D(new Uint8Array(327680).buffer);
    m.fdc.loadDisk(0, d.serializeD77());
    m.keyboard.queueText('10 FOR I=1 TO 9999\n20 LINE(0,0)-(I MOD 640,199),PSET,I MOD 8\n30 PRINT I;:NEXT\nRUN\n');
    const rw = new RewindBuffer(m, { maxStates: 40 });
    const times = [];
    const step = (i) => {
        run(m, 12);
        if (i % 7 === 3) {   // write a sector now and then
            const io = (a, v) => m.fdc.writeIO(a, v);
            io(0xFD1D, 0x80); io(0xFD1A, 1 + i % 16); io(0xFD18, 0xA0);
            for (let n = 0, g = 0; n < 256 && g < 40000; g++) { m.fdc.step(64); if (m.fdc.drqFlag) { io(0xFD1B, i); n++; } }
        }
    };
    for (let i = 0; i < 60; i++) { step(i); rw.push(); times.push(digest(m)); }
    assert.equal(rw.length, 40);
    for (let i = 59; i >= 45; i--) { assert.ok(rw.stepBack()); assert.equal(digest(m), times[i], `step back to ${i}`); }
    for (let i = 46; i < 60; i++) { step(i); rw.push(); assert.equal(digest(m), times[i], `run on to ${i}`); }
    for (let i = 59; i >= 30; i--) {
        if (i === 45) continue;   // used up by the first time
        rw.stepBack();
        assert.equal(digest(m), times[i], `second time back to ${i}`);
    }
    const seen = new Set(); let real = 0;
    const count = (a) => { if (!seen.has(a)) { seen.add(a); real += a.byteLength; } };
    for (const { state } of rw._states) for (const n of [...state.nodes, ...state.groups.flat()]) { if (n.data) count(n.data); if (n.pages) n.pages.forEach(count); }
    assert.ok(Math.abs(real - rw.bytes) < real * 0.05, `bytes counted ${rw.bytes}, real ${real}`);
    m.fdc.ejectDisk(0);
    assert.equal(rw.stepBack(), false, 'a changed disk ends the row');
    say(`ok ${model} rewind`);
}
{
    const m = machine('fm7'), before = digest(m), bad = cloned(captureState(machine('fm77av')));
    bad.nodes.find((n) => n.type === 'OpnTimer').path = ['nothing'];
    assert.throws(() => restoreState(m, bad));
    assert.equal(digest(m), before);
    say('ok a bad state changes nothing');
}
