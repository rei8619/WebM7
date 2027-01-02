// node test/bigfile.test.mjs: big files are hashed, unpacked and read in pieces exactly like whole ones
import { createHash, randomBytes } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { BlobReader, sha256, inflateBlob } from '../js/bigfile.js';
let bad = 0;
const ok = (name, good) => { console.log(good ? 'ok' : 'WRONG', name); if (!good) bad++; };
const hex = (b) => Buffer.from(b).toString('hex');
for (const n of [0, 1, 55, 56, 63, 64, 65, 119, 4194304, 9000001]) {
    const b = randomBytes(n);
    ok(`hash of ${n}`, hex(await sha256(new Blob([b]))) === createHash('sha256').update(b).digest('hex'));
}
const data = Buffer.concat([randomBytes(5 << 20), Buffer.alloc(30 << 20, 'abcdefg'), randomBytes(5 << 20)]);
let kept = 0;
const out = await inflateBlob(new Blob([deflateRawSync(data)]), async (b) => { kept++; return b; });
ok(`unpacked in ${kept} pieces`, kept > 1 && data.equals(Buffer.from(await out.arrayBuffer())));
let asked = 0;
const r = new BlobReader(new Blob([data]), () => { asked++; return now; });
let now;
// the machine waits for the first piece only
now = new Uint8Array(data.subarray(0, 256 << 10));
const buf = new Uint8Array(100000);
let same = true;
for (let at = 0; at < data.length; at += 99000) {
    const n = r.read(buf, 7, 99000, at);
    same &&= n === Math.min(99000, data.length - at) && data.subarray(at, at + n).equals(buf.subarray(7, 7 + n));
    if (at % 4 === 0) await new Promise((y) => setTimeout(y, 2));
}
ok(`read in order, waited ${asked} times`, same && asked === 1);
ok('nothing after the end', r.read(buf, 0, 10, data.length + 5) === 0 && r.chunks.size <= 96);
process.exit(bad ? 1 : 0);
