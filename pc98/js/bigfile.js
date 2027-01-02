// Files too big for the memory of a phone (a CD-ROM is up to 800 MB): read, hashed and unpacked a piece at a time.

/** From this size on a file stays where it is instead of being read into memory. */
export const BIG = 32 << 20;
const CHUNK = 256 << 10, KEEP = 96, AHEAD = 4;

/**
 * A piece of a blob, now. Only a request can wait for it on the main thread, and only as text.
 * A zero goes before it: a text that begins with a byte order mark is read in another way.
 */
function readNow(blob) {
    const url = URL.createObjectURL(new Blob([new Uint8Array(1), blob]));
    try {
        const r = new XMLHttpRequest();
        r.open('GET', url, false);
        r.overrideMimeType('text/plain; charset=x-user-defined');
        r.send();
        const text = r.responseText, out = new Uint8Array(text.length - 1);
        if (out.length !== blob.size) throw new Error('blob');
        for (let i = 0; i < out.length; i++) out[i] = text.charCodeAt(i + 1);
        return out;
    } finally { URL.revokeObjectURL(url); }
}

/** Reads a blob like a file. The pieces that come next are fetched before they are needed. */
export class BlobReader {
    constructor(blob, now = readNow) {
        this.blob = blob;
        this.size = blob.size;
        this.now = now;
        this.chunks = new Map();        // the one used last is the last one
        this.coming = new Set();
        this.waits = 0;                 // how often the machine had to wait
    }
    _put(n, bytes) {
        this.chunks.delete(n);
        this.chunks.set(n, bytes);
        if (this.chunks.size > KEEP) this.chunks.delete(this.chunks.keys().next().value);
        return bytes;
    }
    _blob(n) { return this.blob.slice(n * CHUNK, Math.min(this.size, (n + 1) * CHUNK)); }
    _ahead(n) {
        for (let i = n; i < n + AHEAD && i * CHUNK < this.size; i++) {
            if (this.chunks.has(i) || this.coming.has(i)) continue;
            this.coming.add(i);
            this._blob(i).arrayBuffer().then((b) => { if (!this.chunks.has(i)) this._put(i, new Uint8Array(b)); }, () => {}).finally(() => this.coming.delete(i));
        }
    }
    _chunk(n) {
        let bytes = this.chunks.get(n);
        if (!bytes) { bytes = this.now(this._blob(n)); this.waits++; }
        this._put(n, bytes);
        this._ahead(n + 1);
        return bytes;
    }
    read(out, offset, length, position) {
        const all = length = Math.max(0, Math.min(length, this.size - position));
        while (length > 0) {
            const n = Math.floor(position / CHUNK), from = position - n * CHUNK, part = this._chunk(n).subarray(from, from + length);
            out.set(part, offset);
            offset += part.length; position += part.length; length -= part.length;
        }
        return all;
    }
}
/** A reader, or null where the browser cannot do it: each byte value must come back as it is. */
export async function readerOf(blob) {
    try {
        const all = new Uint8Array(65536).map((_, i) => (i & 1 ? i >> 8 : i)), got = readNow(new Blob([all]));
        if (!all.every((v, i) => v === got[i])) throw new Error('bytes');
        const r = new BlobReader(blob), head = new Uint8Array(await r._blob(0).arrayBuffer()), first = r._chunk(0);
        if (!head.every((v, i) => v === first[i])) throw new Error('blob');
        return r;
    } catch (e) { console.warn('blob reader', e); return null; }
}

const K = new Uint32Array(64), H0 = new Uint32Array(8);
for (let n = 2, i = 0; i < 64; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; }
    if (!prime) continue;
    const part = (x) => (x - Math.floor(x)) * 0x100000000;
    if (i < 8) H0[i] = part(Math.sqrt(n));
    K[i++] = part(Math.cbrt(n));
}
/** SHA-256 in pieces, which the browser's own cannot do. */
export class Sha256 {
    constructor() { this.h = H0.slice(); this.w = new Int32Array(64); this.rest = new Uint8Array(64); this.fill = 0; this.length = 0; }
    _blocks(b, at, end) {
        const { h, w } = this;
        let [h0, h1, h2, h3, h4, h5, h6, h7] = h;
        for (; at + 64 <= end; at += 64) {
            for (let i = 0, p = at; i < 16; i++, p += 4) w[i] = (b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3];
            for (let i = 16; i < 64; i++) {
                const x = w[i - 15], y = w[i - 2];
                w[i] = (w[i - 16] + w[i - 7] + (((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)) + (((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10))) | 0;
            }
            let a = h0 | 0, c1 = h1 | 0, c = h2 | 0, d = h3 | 0, e = h4 | 0, f = h5 | 0, g = h6 | 0, k = h7 | 0;
            for (let i = 0; i < 64; i++) {
                const t = (k + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
                const u = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & c1) ^ (a & c) ^ (c1 & c))) | 0;
                k = g; g = f; f = e; e = (d + t) | 0; d = c; c = c1; c1 = a; a = (t + u) | 0;
            }
            h0 += a; h1 += c1; h2 += c; h3 += d; h4 += e; h5 += f; h6 += g; h7 += k;
            h0 |= 0; h1 |= 0; h2 |= 0; h3 |= 0; h4 |= 0; h5 |= 0; h6 |= 0; h7 |= 0;
        }
        h.set([h0, h1, h2, h3, h4, h5, h6, h7]);
        return at;
    }
    update(b) {
        this.length += b.length;
        let at = 0;
        if (this.fill) {
            at = Math.min(64 - this.fill, b.length);
            this.rest.set(b.subarray(0, at), this.fill);
            this.fill += at;
            if (this.fill < 64) return this;
            this._blocks(this.rest, 0, 64);
            this.fill = 0;
        }
        at = this._blocks(b, at, b.length);
        this.rest.set(b.subarray(at));
        this.fill = b.length - at;
        return this;
    }
    digest() {
        const bits = this.length * 8, tail = new Uint8Array(this.fill < 56 ? 64 : 128), v = new DataView(tail.buffer);
        tail.set(this.rest.subarray(0, this.fill));
        tail[this.fill] = 0x80;
        v.setUint32(tail.length - 8, Math.floor(bits / 0x100000000));
        v.setUint32(tail.length - 4, bits >>> 0);
        this._blocks(tail, 0, tail.length);
        const out = new DataView(new ArrayBuffer(32));
        this.h.forEach((x, i) => out.setUint32(i * 4, x));
        return new Uint8Array(out.buffer);
    }
}
const STEP = 4 << 20;
export async function sha256(blob, progress = () => {}) {
    const s = new Sha256();
    for (let at = 0; at < blob.size; at += STEP) {
        s.update(new Uint8Array(await blob.slice(at, at + STEP).arrayBuffer()));
        progress(Math.min(1, (at + STEP) / blob.size));
    }
    return s.digest();
}
/** Unpack (deflate) a big blob. `keep(blob)` puts a piece on the disk and returns it from there. */
export async function inflateBlob(blob, keep, progress = () => {}) {
    let at = 0;
    const source = new ReadableStream({ async pull(c) {
        if (at >= blob.size) { c.close(); return; }
        c.enqueue(new Uint8Array(await blob.slice(at, at += STEP).arrayBuffer()));
        progress(Math.min(1, at / blob.size));
    } }, { highWaterMark: 0 });
    const reader = source.pipeThrough(new DecompressionStream('deflate-raw')).getReader(), done = [];
    let parts = [], size = 0;
    const flush = async () => { if (size) done.push(await keep(new Blob(parts))); parts = []; size = 0; };
    for (;;) {
        const { value, done: end } = await reader.read();
        if (end) break;
        parts.push(value);
        size += value.length;
        if (size >= STEP * 4) await flush();
    }
    await flush();
    return new Blob(done);
}
