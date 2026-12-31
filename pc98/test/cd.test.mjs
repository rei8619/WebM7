// node test/cd.test.mjs <cdboot.xdf>: every CD-ROM image format is read, and its audio plays
import fs from 'node:fs';
import { Machine } from '../js/machine.js';
import { takeCds } from '../js/cd.js';
const root = new URL('..', import.meta.url);
const factory = (await import(new URL('wasm/np21kai.js', root))).default;
const files = { 'font.bmp': new Uint8Array(fs.readFileSync(new URL('wasm/font.bmp', root))) };
const DATA = 400, AUDIO = 2000, text = (s) => new TextEncoder().encode(s);
const iso = new Uint8Array(DATA * 2048); iso.set(text('\x01CD001\x01'), 16 * 2048);
const bcd = (n) => (Math.floor(n / 10) << 4) | (n % 10);
const raw = new Uint8Array(DATA * 2352);
for (let i = 0; i < DATA; i++) {
    const at = i * 2352, f = i + 150;
    raw.fill(255, at + 1, at + 11);
    raw.set([bcd(Math.floor(f / 4500)), bcd(Math.floor(f / 75) % 60), bcd(f % 75), 1], at + 12);
    raw.set(iso.subarray(i * 2048, (i + 1) * 2048), at + 16);
}
// the error codes of a real disc
const F = new Uint8Array(256), B = new Uint8Array(256), EDC = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
    const j = (i << 1) ^ (i & 0x80 ? 0x11D : 0);
    F[i] = j; B[i ^ (j & 255)] = i;
    let e = i; for (let k = 0; k < 8; k++) e = (e >>> 1) ^ (e & 1 ? 0xD8018001 : 0);
    EDC[i] = e;
}
for (let i = 0; i < DATA; i++) {
    const c = raw.subarray(i * 2352, (i + 1) * 2352), head = c.slice(12, 16);
    let e = 0; for (let k = 0; k < 2064; k++) e = (e >>> 8) ^ EDC[(e ^ c[k]) & 255];
    new DataView(c.buffer, c.byteOffset).setUint32(2064, e >>> 0, true);
    const ecc = (major, minor, mult, inc, dest) => {
        const size = major * minor;
        for (let m = 0; m < major; m++) {
            let index = (m >> 1) * mult + (m & 1), a = 0, b = 0;
            for (let n = 0; n < minor; n++) { const t = c[12 + index]; index += inc; if (index >= size) index -= size; a ^= t; b ^= t; a = F[a]; }
            a = B[F[a] ^ b];
            c[dest + m] = a; c[dest + m + major] = a ^ b;
        }
    };
    ecc(86, 24, 2, 86, 2076); ecc(52, 43, 86, 88, 2248);
    c.set(head, 12);
}
const audio = new Uint8Array(AUDIO * 2352), av = new DataView(audio.buffer);
for (let i = 0; i < audio.length / 4; i++) { const v = Math.round(12000 * Math.sin(i / 16)); av.setInt16(i * 4, v, true); av.setInt16(i * 4 + 2, v, true); }
const join = (...a) => new Uint8Array(Buffer.concat(a));
const both = join(raw, audio);
const f = (name, bytes) => ({ name, bytes });
const cueText = (mode, single) => text(`FILE "Data ゲーム.bin" BINARY\r\n  TRACK 01 ${mode}\r\n    INDEX 01 00:00:00\r\n${single ? '' : 'FILE "Audio.BIN" BINARY\r\n'}  TRACK 02 AUDIO\r\n    INDEX 01 ${single ? '00:05:25' : '00:00:00'}\r\n`);
// Shift_JIS name of the data track
const sjis = (u8) => { const s = Buffer.from(u8).toString('utf8'); return new Uint8Array(Buffer.concat(s.split('ゲーム').flatMap((p, i) => (i ? [Buffer.from([0x83, 0x51, 0x81, 0x5B, 0x83, 0x80]), Buffer.from(p)] : [Buffer.from(p)])))); };
function mds() {
    const b = Buffer.alloc(88 + 24 + 160 + 16);
    b.write('MEDIA DESCRIPTOR'); b.writeUInt32LE(88, 0x50); b[88 + 10] = 2;
    [[0xAA, 0x14, 1, 0, 0, DATA], [0xA9, 0x10, 2, DATA, raw.length, AUDIO]].forEach(([mode, ctl, point, start, offset, length], i) => {
        const at = 112 + i * 80;
        b[at] = mode; b[at + 2] = ctl; b[at + 4] = point;
        const t = start + 150; b[at + 9] = Math.floor(t / 4500); b[at + 10] = Math.floor(t / 75) % 60; b[at + 11] = t % 75;
        b.writeUInt32LE(272 + i * 8, at + 12); b.writeUInt16LE(2352, at + 16);
        b.writeUInt32LE(start, at + 36); b.writeUInt32LE(offset, at + 40);
        b.writeUInt32LE(i ? 0 : 150, 272 + i * 8); b.writeUInt32LE(length, 276 + i * 8);
    });
    return new Uint8Array(b);
}
function nrg(old) {
    const cues = [[0x41, 1, 0, -150], [0x41, 1, 1, 0], [0x01, 2, 0, DATA], [0x01, 2, 1, DATA], [0x01, 0xAA, 1, DATA + AUDIO]];
    const cue = Buffer.alloc(8 * cues.length);
    cues.forEach(([ctl, track, index, at], i) => { cue[i * 8] = ctl; cue[i * 8 + 1] = track; cue[i * 8 + 2] = index; cue.writeInt32BE(at, i * 8 + 4); });
    const w = old ? 4 : 8, block = 18 + 3 * w, dao = Buffer.alloc(22 + 2 * block);
    dao[20] = 1; dao[21] = 2;
    [[0, 0, raw.length], [raw.length, raw.length, both.length]].forEach((o, i) => {
        const at = 22 + i * block;
        dao.writeUInt16BE(2352, at + 12); dao[at + 14] = i ? 7 : 5;
        o.forEach((v, k) => dao.writeUInt32BE(v, at + 18 + k * w + w - 4));
    });
    const chunk = (id, d) => { const h = Buffer.alloc(8); h.write(id); h.writeUInt32BE(d.length, 4); return Buffer.concat([h, d]); };
    const tail = Buffer.alloc(old ? 8 : 12); tail.write(old ? 'NERO' : 'NER5'); tail.writeUInt32BE(both.length, tail.length - 4);
    return join(both, chunk(old ? 'CUES' : 'CUEX', cue), chunk(old ? 'DAOI' : 'DAOX', dao), chunk('END!', Buffer.alloc(0)), tail);
}
const ccd = text(`[CloneCD]\r\nVersion=3\r\n[TRACK 1]\r\nMODE=1\r\nINDEX 1=0\r\n[TRACK 2]\r\nMODE=0\r\nINDEX 1=${DATA}\r\n`);
const cases = {
    'iso 2048': [[f('a.iso', iso)], false], 'iso 2352': [[f('a.iso', raw)], false],
    'cue + bin': [[f('a.cue', sjis(cueText('MODE1/2352', true))), f('Data ゲーム.bin', both)], true],
    'cue + bins': [[f('a.cue', sjis(cueText('MODE1/2352'))), f('data ゲーム.bin', raw), f('audio.bin', audio)], true],
    'cue 2048 + audio': [[f('a.cue', sjis(cueText('MODE1/2048'))), f('Data ゲーム.bin', iso), f('Audio.BIN', audio)], true],
    'ccd + img': [[f('x.ccd', ccd), f('X.img', both), f('x.sub', new Uint8Array(4))], true],
    'cdm + img': [[f('x.cdm', ccd), f('x.img', both)], true],
    'mds + mdf': [[f('m.mds', mds()), f('m.mdf', both)], true],
    'nrg': [[f('n.nrg', nrg())], true], 'nrg (old)': [[f('n.nrg', nrg(true))], true],
};
let bad = 0;
const only = process.argv[3];
for (const name in cases) {
    if (only && !name.includes(only)) continue;
    const [list, hasAudio] = cases[name];
    const { cds, rest, errors } = takeCds(list);
    let ok = cds.length === 1 && !rest.length && !errors.length, peak = 0, sig = '';
    if (ok) {
        const m = await Machine.create(factory, { files, config: { clk_mult: 8, ExMemory: 1, ide_type: [0, 0, 2, 0].map((v) => v) , ...JSON.parse(process.env.CFG || '{}') }, module: { printErr() {} } });
        m.addDisk('d', 'c.xdf', new Uint8Array(fs.readFileSync(process.argv[2]))); m.setFdd(0, 'd');
        m.addCd('cd', name, cds[0].parts.map((p) => ({ name: p.name, bytes: join(...p.bytes) }))); m.setCd('cd');
        m.reset();
        for (let i = 0; i < 480; i++) { m.frame(true); if (i > 440) for (const v of m.pcm) peak = Math.max(peak, Math.abs(v)); }
        const see = () => { const s = Buffer.from(m._take()); let r = ''; for (let at = -1; (at = s.indexOf('WEB98 CDROM:', at + 1)) >= 0;) r = r || s.toString('latin1', at + 17, at + 22).replace(/\0/g, ''); return r; };
        sig = see();
        let after = 0; const st = m.save(); m.load(st); for (let i = 0; i < 20; i++) { m.frame(true); for (const v of m.pcm) after = Math.max(after, Math.abs(v)); }
        ok = sig === 'CD001' && (!hasAudio || (peak > 1000 && after > 1000));
        peak = `${peak} ${after}`;
    }
    if (!ok) bad++;
    console.log(ok ? 'ok  ' : 'FAIL', name, sig, peak, errors.join());
}
process.exit(bad ? 1 : 0);
