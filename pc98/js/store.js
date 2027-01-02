// What stays on the device: images, what was written to them, ROMs, states.
import { BIG, sha256, inflateBlob } from './bigfile.js';
const DB = 'web98';     // the name keeps clear of WebM7, which lives on the same site
let opened = null;

const done = (request) => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
});
function open() {
    return opened = opened || new Promise((resolve, reject) => {
        const r = indexedDB.open(DB, 1);
        r.onupgradeneeded = () => {
            for (const name of ['disks', 'images', 'pages', 'files', 'states', 'stateinfo']) r.result.createObjectStore(name);
        };
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => { opened = null; reject(r.error); };
    });
}
export async function get(store, key) { return done((await open()).transaction(store).objectStore(store).get(key)); }
export async function all(store, range) {
    const s = (await open()).transaction(store).objectStore(store);
    const [keys, values] = await Promise.all([done(s.getAllKeys(range)), done(s.getAll(range))]);
    return keys.map((key, i) => [key, values[i]]);
}
export async function keysOf(store, range) { return done((await open()).transaction(store).objectStore(store).getAllKeys(range)); }
/** @param {[store: string, key: any, value?: any][]} list  no value: delete. All of it or nothing. */
export async function write(list) {
    if (!list.length) return;
    const t = (await open()).transaction([...new Set(list.map(([s]) => s))], 'readwrite');
    for (const [store, key, value] of list) {
        if (value === undefined) t.objectStore(store).delete(key); else t.objectStore(store).put(value, key);
    }
    await new Promise((resolve, reject) => {
        t.oncomplete = resolve;
        t.onerror = t.onabort = () => reject(t.error || new Error('storage'));
    });
}
export const pageRange = (id) => IDBKeyRange.bound([id, 0], [id, Infinity]);

let packer = null, packId = 0;
const packs = new Map();
/** The bytes are given away: do not use them afterwards. */
export async function pack(bytes) {
    if (!('CompressionStream' in self)) return { bytes };
    if (packer === null) packer = new Promise((resolve) => {
        const w = new Worker(new URL('pack-worker.js', import.meta.url), { type: 'module' });
        const none = () => { packer = Promise.resolve(false); resolve(false); for (const [, no] of packs.values()) no(new Error('pack')); packs.clear(); };
        const late = setTimeout(none, 5000);
        w.onerror = none;
        w.onmessage = ({ data }) => {
            if (data === 'ready') { clearTimeout(late); resolve(w); return; }
            const p = packs.get(data.id);
            packs.delete(data.id);
            if (p) { if (data.gzip) p[0]({ gzip: data.gzip }); else p[1](new Error(data.error)); }
        };
    });
    const w = await packer;
    if (w && bytes.byteLength === bytes.buffer.byteLength) return new Promise((yes, no) => { const id = ++packId; packs.set(id, [yes, no]); w.postMessage({ id, bytes }, [bytes.buffer]); });
    const s = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
    return { gzip: new Uint8Array(await new Response(s).arrayBuffer()) };
}
async function inflate(bytes, format) {
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format))).arrayBuffer());
}
export async function unpack(p) { return p.bytes || inflate(p.gzip, 'gzip'); }

export async function hash(bytes) {
    return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}
/** The same of a blob, however big. */
export async function hashBlob(blob, progress) {
    return blob.size < BIG ? hash(await blob.arrayBuffer()) : hex(await sha256(blob, progress));
}
function hex(d) {
    return Array.from(d.subarray(0, 10), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Pieces of a file on its way into the store. Those left over when the page was closed go with the next start. */
const PIECES = IDBKeyRange.bound('tmp/', 'tmp/\uffff');
let pieces = 0;
async function keepPiece(blob) {
    const key = `tmp/${Date.now()}-${pieces++}`;
    await write([['images', key, blob]]);
    return get('images', key);
}
export async function dropPieces() { await write((await keysOf('images', PIECES)).map((key) => ['images', key])); }

/** The files in a zip archive: [{ name, bytes }], and { name, blob } for big ones. */
export async function unzip(zip, progress = () => {}) {
    const read = async (from, to) => new Uint8Array(await zip.slice(from, to).arrayBuffer());
    const tail = Math.max(0, zip.size - 65557);
    let bytes = await read(tail, zip.size), v = new DataView(bytes.buffer), end = bytes.length - 22;
    while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error('ZIPとして読めません');
    const files = [];
    const count = v.getUint16(end + 10, true), list = v.getUint32(end + 16, true);
    bytes = await read(list, tail + end);
    v = new DataView(bytes.buffer);
    let at = 0;
    for (let n = count; n > 0; n--) {
        if (v.getUint32(at, true) !== 0x02014b50) throw new Error('ZIPが壊れています');
        const flags = v.getUint16(at + 8, true), method = v.getUint16(at + 10, true), packed = v.getUint32(at + 20, true), size = v.getUint32(at + 24, true);
        const nameLength = v.getUint16(at + 28, true), local = v.getUint32(at + 42, true);
        const raw = bytes.subarray(at + 46, at + 46 + nameLength);
        at += 46 + nameLength + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
        let name;
        try { name = new TextDecoder(flags & 0x800 ? 'utf-8' : 'shift_jis', { fatal: true }).decode(raw); } catch { name = new TextDecoder().decode(raw); }
        name = name.split(/[/\\]/).pop();
        if (!name || name.startsWith('._')) continue;       // folders, and what a Mac adds
        if (flags & 1) throw new Error('パスワード付きのZIPは読めません');
        if (size >= BIG / 8 && /\.sub$/i.test(name)) continue;       // what goes with a CD image and is not used
        const head = new DataView((await read(local, local + 30)).buffer);
        const from = local + 30 + head.getUint16(26, true) + head.getUint16(28, true);
        const part = zip.slice(from, from + packed);
        if (method === 0) files.push(size < BIG ? { name, bytes: await read(from, from + packed) } : { name, blob: part });
        else if (method === 8 && size >= BIG) {
            const blob = await inflateBlob(part, keepPiece, progress);
            if (blob.size !== size) throw new Error('ZIPが壊れています');
            files.push({ name, blob });
        } else if (method === 8) files.push({ name, bytes: await inflate(await read(from, from + packed), 'deflate-raw') });
        else throw new Error('この圧縮方式のZIPは読めません');
    }
    return files;
}
