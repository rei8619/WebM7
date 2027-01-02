// SPDX-License-Identifier: MIT
// =============================================================================
// State files: saved states as one file to keep outside the browser.
//
//   File:   MAGIC, then records until the end.
//   Record: packed (u8, 1 = gzip), body length (u32), hash of the body (u32),
//           body. All numbers are little endian.
//   Body:   length of the JSON (u32), JSON, memories one after another. The
//           JSON is { key, entry }; a typed array in it is
//           { $: type, at, n } and a number JSON has no way to write is
//           { $: 'number', v }.
// =============================================================================
import { STATE_VERSION } from './state.js';

const MAGIC = new TextEncoder().encode('WebM7 state 1\r\n\x1a');
const RECORD_HEAD = 9;
const TYPED = { Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Float64Array };

/** Why a file cannot be read: 'format', 'broken', 'version' or 'unzip'. */
export class StateFileError extends Error {
    constructor(reason) { super(`State file: ${reason}`); this.reason = reason; }
}

function hashOf(bytes) {
    let h = 0x811C9DC5;
    for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193);
    return h >>> 0;
}

const through = async (parts, stream) =>
    new Uint8Array(await new Response(new Blob(parts).stream().pipeThrough(stream)).arrayBuffer());

// What only the device that saved it understands stays out of the file.
function portable(entry) {
    return {
        ...entry, imported: undefined,
        drives: entry.drives.map((d) => ({ ...d, handle: null, recentId: null, libId: null })),
        tape: { ...entry.tape, libId: null },
    };
}

function encode(record) {
    const memories = [];
    let at = 0;
    const plain = (v) => {
        if (v === undefined) return { $: 'undefined' };
        if (typeof v === 'number') {
            return Number.isFinite(v) && !Object.is(v, -0) ? v : { $: 'number', v: Object.is(v, -0) ? '-0' : String(v) };
        }
        if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
        if (Array.isArray(v)) return v.map(plain);
        const type = v.constructor.name;
        if (TYPED[type]) {
            const out = { $: type, at, n: v.length };
            memories.push(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
            at += v.byteLength;
            return out;
        }
        if (type !== 'Object') throw new Error(`State file: cannot write ${type}`);
        const out = {};
        for (const k in v) out[k] = plain(v[k]);
        return out;
    };
    const json = new TextEncoder().encode(JSON.stringify(plain(record)));
    const size = new Uint8Array(4);
    new DataView(size.buffer).setUint32(0, json.length, true);
    return [size, json, ...memories];
}

// The file may come from anyone: no name in it may reach a prototype.
const BAD_NAMES = new Set(['__proto__', 'constructor', 'prototype']);

function decode(body) {
    const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
    const start = 4 + view.getUint32(0, true);
    const tree = JSON.parse(new TextDecoder().decode(body.subarray(4, start)));
    const revive = (v) => {
        if (v === null || typeof v !== 'object') return v;
        if (Array.isArray(v)) return v.map(revive);
        if (v.$ === 'undefined') return undefined;
        if (v.$ === 'number') return Number(v.v);
        if (v.$ !== undefined) {
            const Type = Object.hasOwn(TYPED, v.$) && TYPED[v.$];
            const from = body.byteOffset + start + v.at;
            return new Type(body.buffer.slice(from, from + v.n * Type.BYTES_PER_ELEMENT));
        }
        const out = {};
        for (const k of Object.keys(v)) {
            if (BAD_NAMES.has(k)) throw new Error('name');
            out[k] = revive(v[k]);
        }
        return out;
    };
    return revive(tree);
}

function checkRecord({ key, entry }) {
    const { state, drives, tape } = entry;
    const good = typeof key === 'string' && key.includes('@')
        && Number.isFinite(Date.parse(entry.savedAt)) && typeof entry.model === 'string'
        && /^data:image\/png;base64,[\w+/=]*$/.test(entry.thumb)
        && entry.roms && typeof entry.roms === 'object'
        && Array.isArray(drives) && drives.length === 2 && drives.every((d) => d && typeof d === 'object')
        && tape && typeof tape === 'object'
        && Array.isArray(state.nodes) && Array.isArray(state.groups)
        && state.nodes.every((n) => !n.path || !n.path.some((k) => BAD_NAMES.has(k)));
    if (!good) throw new Error('shape');
}

/**
 * Make a file of saved states, one after another to use little memory.
 * @param {AsyncIterable<{key: string, entry: object}>} records
 * @returns {Promise<Blob>}
 */
export async function packStates(records) {
    const parts = [MAGIC];
    for await (const { key, entry } of records) {
        let body = encode({ key, entry: portable(entry) });
        const zip = typeof CompressionStream !== 'undefined';
        const bytes = zip ? await through(body, new CompressionStream('gzip'))
            : new Uint8Array(await new Blob(body).arrayBuffer());
        body = null;
        const head = new DataView(new ArrayBuffer(RECORD_HEAD));
        head.setUint8(0, zip ? 1 : 0);
        head.setUint32(1, bytes.length, true);
        head.setUint32(5, hashOf(bytes), true);
        parts.push(new Blob([head.buffer, bytes]));
    }
    return new Blob(parts, { type: 'application/octet-stream' });
}

/**
 * Read the saved states of a file one by one.
 * @param {Blob} file
 * @yields {{key: string, entry: object}}
 */
export async function* unpackStates(file) {
    const read = async (from, n) => new Uint8Array(await file.slice(from, from + n).arrayBuffer());
    const magic = await read(0, MAGIC.length);
    if (magic.length !== MAGIC.length || magic.some((b, i) => b !== MAGIC[i])) throw new StateFileError('format');
    let at = MAGIC.length;
    while (at < file.size) {
        const head = await read(at, RECORD_HEAD);
        if (head.length !== RECORD_HEAD) throw new StateFileError('broken');
        const view = new DataView(head.buffer);
        const length = view.getUint32(1, true);
        at += RECORD_HEAD;
        let body = await read(at, length);
        at += length;
        if (body.length !== length || hashOf(body) !== view.getUint32(5, true)) throw new StateFileError('broken');
        if (view.getUint8(0) === 1 && typeof DecompressionStream === 'undefined') throw new StateFileError('unzip');
        let record;
        try {
            if (view.getUint8(0) === 1) body = await through([body], new DecompressionStream('gzip'));
            record = decode(body);
        } catch { throw new StateFileError('broken'); }
        if (record?.entry?.state?.version !== STATE_VERSION) throw new StateFileError('version');
        try { checkRecord(record); } catch { throw new StateFileError('broken'); }
        yield record;
    }
}
