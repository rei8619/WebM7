// SPDX-License-Identifier: MIT
// =============================================================================
// Backup files: what the browser keeps, as one file to put away. WebM7 and
// Web98 use the same module (core/backup.js and pc98/js/backup.js are copies).
//
//   File:    MAGIC, pieces, index (JSON), its length (u32), its hash (u32), END.
//   Index:   { app, made, items: [{ group, id, title, note, meta, size, records }] }
//   Record:  { key, blob, pieces: [[at, length, packed (1 = gzip), hash]] }
//            The pieces make up one value: a Blob, or a value as encode() writes it.
//
//   The index comes last, so a file is written in one go, and any item can be
//   read without the others. All numbers are little endian.
// =============================================================================
const MAGIC = new TextEncoder().encode('Web7/98 backup 1');
const END = new TextEncoder().encode('7/98 end');
const TAIL = 8 + END.length;
const PIECE = 4 << 20;          // large values are cut into these, to use little memory
const TYPED = { Uint8Array, Int8Array, Uint8ClampedArray, Uint16Array, Int16Array, Uint32Array, Int32Array, Float32Array, Float64Array };

/** Why a file cannot be read: 'format', 'broken', 'app' or 'unzip'. */
export class BackupError extends Error {
    constructor(reason) { super(`Backup: ${reason}`); this.reason = reason; }
}

function hashOf(bytes) {
    let h = 0x811C9DC5;
    for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193);
    return h >>> 0;
}
const through = async (bytes, stream) =>
    new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/** A value as structured clone knows it (without class instances) in bytes. */
export function encode(value) {
    const memories = [];
    let at = 0;
    const keep = (type, bytes, n) => {
        const out = { $: type, at, n };
        memories.push(bytes);
        at += bytes.length;
        return out;
    };
    const plain = (v) => {
        if (v === undefined) return { $: 'undefined' };
        if (typeof v === 'number') return Number.isFinite(v) && !Object.is(v, -0) ? v : { $: 'number', v: Object.is(v, -0) ? '-0' : String(v) };
        if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
        if (Array.isArray(v)) return Array.from(v, plain);
        const type = v.constructor && v.constructor.name;
        if (Object.hasOwn(TYPED, type)) return keep(type, new Uint8Array(v.buffer, v.byteOffset, v.byteLength), v.length);
        if (v instanceof ArrayBuffer) return keep('ArrayBuffer', new Uint8Array(v), v.byteLength);
        if (v instanceof Map) return { $: 'Map', v: [...v].map(([k, x]) => [plain(k), plain(x)]) };
        if (v instanceof Set) return { $: 'Set', v: [...v].map(plain) };
        if (v instanceof Date) return { $: 'Date', v: v.getTime() };
        if (type !== 'Object' || Object.hasOwn(v, '$')) throw new Error(`Backup: cannot write ${type || typeof v}`);
        const out = {};
        for (const k of Object.keys(v)) out[k] = plain(v[k]);
        return out;
    };
    const json = new TextEncoder().encode(JSON.stringify(plain(value)));
    const head = new Uint8Array(4);
    new DataView(head.buffer).setUint32(0, json.length, true);
    return new Blob([head, json, ...memories]);
}

// The file may come from anyone: no name in it may reach a prototype.
const BAD_NAMES = new Set(['__proto__', 'constructor', 'prototype']);

/** @param {ArrayBuffer} buffer  what encode() made */
export function decode(buffer) {
    const start = 4 + new DataView(buffer).getUint32(0, true);
    const revive = (v) => {
        if (v === null || typeof v !== 'object') {
            if (BAD_NAMES.has(v)) throw new Error('name');      // a path in a state
            return v;
        }
        if (Array.isArray(v)) return v.map(revive);
        if (Object.hasOwn(v, '$')) {
            switch (v.$) {
            case 'undefined': return undefined;
            case 'number': return Number(v.v);
            case 'Map': return new Map(v.v.map(([k, x]) => [revive(k), revive(x)]));
            case 'Set': return new Set(v.v.map(revive));
            case 'Date': return new Date(v.v);
            }
            const Type = Object.hasOwn(TYPED, v.$) ? TYPED[v.$] : null;
            const from = start + v.at, to = from + v.n * (Type ? Type.BYTES_PER_ELEMENT : 1);
            if ((!Type && v.$ !== 'ArrayBuffer') || !(from >= start && to <= buffer.byteLength)) throw new Error('memory');
            const part = buffer.slice(from, to);
            return Type ? new Type(part) : part;
        }
        const out = {};
        for (const k of Object.keys(v)) {
            if (BAD_NAMES.has(k)) throw new Error('name');
            out[k] = revive(v[k]);
        }
        return out;
    };
    return revive(JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, start - 4))));
}

/**
 * Make a backup, one value after another.
 * @param {string} app
 * @param {{ group, id, title, note, meta, read: () => AsyncIterable<[key: any, value: any]> }[]} items
 * @param {(done: number) => void} [progress]
 * @returns {Promise<Blob>}
 */
export async function packBackup(app, items, progress = () => {}) {
    const parts = [MAGIC], list = [];
    let at = MAGIC.length;
    const zip = typeof CompressionStream !== 'undefined';
    for (const { group, id, title, note, meta, read } of items) {
        const item = { group, id, title, note, meta, size: 0, records: [] };
        for await (const [key, value] of read()) {
            const blob = value instanceof Blob, body = blob ? value : encode(value), pieces = [];
            for (let from = 0; from < body.size; from += PIECE) {
                const raw = new Uint8Array(await body.slice(from, from + PIECE).arrayBuffer());
                const bytes = zip ? await through(raw, new CompressionStream('gzip')) : raw;
                pieces.push([at, bytes.length, zip ? 1 : 0, hashOf(bytes)]);
                parts.push(new Blob([bytes]));
                at += bytes.length;
                item.size += bytes.length;
            }
            item.records.push({ key, blob, pieces });
        }
        list.push(item);
        progress(list.length);
    }
    const index = new TextEncoder().encode(JSON.stringify({ app, made: Date.now(), items: list }));
    const tail = new DataView(new ArrayBuffer(8));
    tail.setUint32(0, index.length, true);
    tail.setUint32(4, hashOf(index), true);
    return new Blob([...parts, index, tail.buffer, END], { type: 'application/octet-stream' });
}

/**
 * Look into a backup.
 * @param {Blob} file
 * @returns {Promise<{ app: string, made: number, items: { group, id, title, note, meta, size, read }[] }>}
 *   `read()` of an item yields its [key, value] pairs.
 */
export async function openBackup(file) {
    const part = async (from, n) => new Uint8Array(await file.slice(from, from + n).arrayBuffer());
    if (!same(await part(0, MAGIC.length), MAGIC)) throw new BackupError('format');
    const tail = await part(Math.max(0, file.size - TAIL), TAIL);
    if (tail.length !== TAIL || !same(tail.subarray(8), END)) throw new BackupError('broken');
    const v = new DataView(tail.buffer), length = v.getUint32(0, true);
    const json = await part(file.size - TAIL - length, length);
    if (json.length !== length || hashOf(json) !== v.getUint32(4, true)) throw new BackupError('broken');
    const index = JSON.parse(new TextDecoder().decode(json));
    const piece = async ([at, n, zip, hash]) => {
        const bytes = await part(at, n);
        if (bytes.length !== n || hashOf(bytes) !== hash) throw new BackupError('broken');
        if (!zip) return bytes;
        if (typeof DecompressionStream === 'undefined') throw new BackupError('unzip');
        try { return await through(bytes, new DecompressionStream('gzip')); } catch { throw new BackupError('broken'); }
    };
    return {
        app: index.app, made: index.made,
        items: index.items.map(({ records, ...item }) => ({
            ...item,
            async* read() {
                for (const { key, blob, pieces } of records) {
                    const parts = [];
                    for (const p of pieces) parts.push(new Blob([await piece(p)]));
                    const whole = new Blob(parts);
                    let value = whole;
                    if (!blob) { try { value = decode(await whole.arrayBuffer()); } catch { throw new BackupError('broken'); } }
                    yield [key, value];
                }
            },
        })),
    };
}
