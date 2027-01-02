// Values in the memory of the running machine: finding them, and holding or multiplying them.
// Disks are never changed. An address is that of the machine: below 0xA0000, or from 0x100000 on.
const MAIN = 0xA0000, HIGH = 0x100000;

/**
 * Games whose place of the power is known: nothing to search. The word at `max` is the full power.
 * `gain`: what the game adds to the power at its next step, and draws. `flag`: a byte that is 1 while nothing kills.
 * The second Märchen Veil comes first: the name of the first is in its name.
 */
const KNOWN = [
    // max: the 800 in the program itself, so nothing is written before it is in the memory. flag: what six keys held down set.
    { title: /(メルヘン[・\s]*(ヴェ|ベ|ヴ)ー?ル|m[aä]rchen[\s_-]*ve[ir]l)[\s_-]*(2|ii)(?![0-9a-z]|[\s_]*of)/i, boot: 0x096d0449, cheats: [{ id: 'power', name: '無敵（パワーが減らない）', at: 0xE044, max: 0x0BA9, gain: 0xE046, flag: 0xD21E }] },
    { title: /メルヘン[・\s]*(ヴェ|ベ|ヴ)ー?ル|m[aä]rchen[\s_-]*ve[ir]l/i, boot: 0xb4e50799, cheats: [{ id: 'power', name: '無敵（パワーが減らない）', at: 0xA912, max: 0xA914 }] },
    { title: /ドラゴン[・\s]*バスター|dragon[\s_-]*buster/i, boot: 0xa99cee8c, cheats: [{ id: 'power', name: '無敵（VITALITYが減らない）', at: 0x650E, max: 0x650C }] },
];
export const knownCheats = (title, boot) => (KNOWN.find((k) => (title && k.title.test(title.normalize('NFKC'))) || (boot && k.boot === boot)) || { cheats: [] }).cheats;

// ---- numbers in memory

export const KINDS = { int: '普通の数', bcd: '10進（下の桁が先）', bcdbe: '10進（上の桁が先）' };
export const topOf = (kind, size) => (kind === 'int' ? 2 ** (8 * size) - 1 : 10 ** (2 * size) - 1);
/** The number at `i` of `bytes`, or -1 where the digits are none. Of bcdbe, `i` is its last byte. */
export function numberAt(bytes, i, kind, size) {
    let v = 0;
    if (kind === 'int') { for (let k = size - 1; k >= 0; k--) v = v * 256 + bytes[i + k]; return v; }
    for (let k = size - 1; k >= 0; k--) {
        const b = bytes[kind === 'bcd' ? i + k : i - k];
        if ((b & 15) > 9 || b > 0x99) return -1;
        v = v * 100 + (b >> 4) * 10 + (b & 15);
    }
    return v;
}
export function putNumber(bytes, i, kind, size, v) {
    v = Math.max(0, Math.min(topOf(kind, size), Math.round(v)));
    for (let k = 0; k < size; k++) {
        if (kind === 'int') { bytes[i + k] = v % 256; v = Math.floor(v / 256); } else { const d = v % 100; bytes[kind === 'bcd' ? i + k : i - k] = ((d / 10 | 0) << 4) | (d % 10); v = Math.floor(v / 100); }
    }
}
const sizeOf = (kind, v) => { let n = 1; while (v > topOf(kind, n)) n++; return n === 3 && kind === 'int' ? 4 : n; };

/** The memory of a machine as { bytes, base } for an address, or null. The view does not outlive a frame. */
function view(m, at) {
    const heap = m.mod.HEAPU8;
    if (at < MAIN) return { bytes: heap, i: m.mod._w98_ram() + at };
    const size = m.mod._w98_ext_size();
    return at >= HIGH && at < HIGH + size ? { bytes: heap, i: m.mod._w98_ext() + at - HIGH } : null;
}
export function readValue(m, c) { const v = view(m, c.at); return v ? numberAt(v.bytes, v.i, c.kind || 'int', c.size || 2) : -1; }
export function writeValue(m, c, value) { const v = view(m, c.at); if (v) putNumber(v.bytes, v.i, c.kind || 'int', c.size || 2, value); }

// ---- search

/** Everything that can hold a value: the first 640 KB, then the memory above 1 MB. */
function copyOf(m) {
    const { mod } = m, ram = mod._w98_ram(), ext = mod._w98_ext(), size = mod._w98_ext_size();
    const all = new Uint8Array(MAIN + size + 4);
    all.set(mod.HEAPU8.subarray(ram, ram + MAIN));
    if (size) all.set(mod.HEAPU8.subarray(ext, ext + size), MAIN);
    return all;
}
const LETTERS = ['int', 'bcd', 'bcdbe'];
const OPS = { down: (a, b) => a < b, up: (a, b) => a > b, same: (a, b) => a === b, other: (a, b) => a !== b };

export class Search {
    /** number: what the game shows now, or null when only a gauge is seen. */
    constructor(machine, number = null) {
        this.last = copyOf(machine);
        this.list = null;           // { at, kind, size }[] as three arrays; null = everything still
        this.before = null;
        if (number !== null) this._first(number);
    }
    get count() { return this.list ? this.list.at.length : this.last.length - 4; }
    _keep(at, kind, size) { this.before = { list: this.list, last: this.last }; this.list = { at: Uint32Array.from(at), kind: Uint8Array.from(kind), size: Uint8Array.from(size) }; }
    _first(n) {
        const b = this.last, end = b.length - 4, at = [], kind = [], size = [];
        const si = sizeOf('int', n), low = n % 256;
        const sb = sizeOf('bcd', n), d = n % 100, dec = ((d / 10 | 0) << 4) | (d % 10);
        for (let i = 0; i < end; i++) {
            if (b[i] === low && numberAt(b, i, 'int', si) === n) { at.push(i); kind.push(0); size.push(si); }
            if (n < 10 || b[i] !== dec) continue;
            if (numberAt(b, i, 'bcd', sb) === n) { at.push(i); kind.push(1); size.push(sb); }
            if (i >= sb - 1 && numberAt(b, i, 'bcdbe', sb) === n) { at.push(i); kind.push(2); size.push(sb); }
        }
        this._keep(at, kind, size);
        this.before = null;
    }
    /** The number that the game shows now. */
    byNumber(machine, n) {
        const now = copyOf(machine);
        if (!this.list) { this.last = now; const old = { list: null, last: this.last }; this._first(n); this.before = old; return; }
        this._filter(now, (i, k, s) => { const need = Math.max(s, sizeOf(LETTERS[k], n)); return need <= 4 && numberAt(now, i, LETTERS[k], need) === n ? need : 0; });
    }
    /** op: down, up, same or other, against the last time. */
    byChange(machine, op) {
        const now = copyOf(machine), old = this.last, is = OPS[op];
        if (this.list) {
            this._filter(now, (i, k, s) => {
                const a = numberAt(now, i, LETTERS[k], s), b = numberAt(old, i, LETTERS[k], s);
                return a >= 0 && b >= 0 && is(a, b) ? s : 0;
            });
            return;
        }
        // Out of everything: bytes, and words that need two bytes.
        const at = [], kind = [], size = [], end = now.length - 4;
        if (op === 'same') { this.before = { list: null, last: old, held: this.held }; this.last = now; this.held = this.held ? this.held.slice() : new Uint8Array(end); for (let i = 0; i < end; i++) if (now[i] !== old[i]) this.held[i] = 1; return; }
        for (let i = 0; i < end; i++) {
            const moved = this.held && this.held[i];
            if (!moved && is(now[i], old[i])) { at.push(i); kind.push(0); size.push(1); }
            if ((now[i + 1] || old[i + 1]) && !(moved || (this.held && this.held[i + 1])) && is(now[i] + now[i + 1] * 256, old[i] + old[i + 1] * 256)) { at.push(i); kind.push(0); size.push(2); }
        }
        this._keep(at, kind, size);
        this.last = now;
    }
    _filter(now, test) {
        const { at, kind, size } = this.list, a = [], k = [], s = [];
        for (let j = 0; j < at.length; j++) { const n = test(at[j], kind[j], size[j]); if (n) { a.push(at[j]); k.push(kind[j]); s.push(n); } }
        this._keep(a, k, s);
        this.last = now;
    }
    undo() { if (!this.before) return false; this.list = this.before.list; this.last = this.before.last; if ('held' in this.before) this.held = this.before.held; this.before = null; return true; }
    /** The first ones, as cheats without a name. */
    some(max = 40) {
        const out = [];
        for (let j = 0; this.list && j < this.list.at.length && out.length < max; j++) {
            const i = this.list.at[j];
            out.push({ at: i < MAIN ? i : HIGH + i - MAIN, kind: LETTERS[this.list.kind[j]], size: this.list.size[j] });
        }
        return out;
    }
}

// ---- at work

export const MODES = { floor: '減らない', hold: 'この数で固定', times: '増えた分を倍にする' };

/**
 * list: { name, at, kind, size, on, mode, value, times } or a known one { at, max, on }.
 * Those the user found wait after a start (awake = false): the same place holds other things until the game runs.
 */
export class Cheats {
    constructor() { this.list = []; this.awake = true; this.off = false; this._seen = new Map(); this._jumps = -1; }
    set(list) { this.list = list; this._seen.clear(); }
    /** After every frame. */
    apply(m) {
        if (this.off || !this.list.length) { this._seen.clear(); return; }
        // A state came back, or the machine started: what is there now is no gain.
        if (m.jumps !== this._jumps || m !== this._machine) { this._jumps = m.jumps; this._machine = m; this._seen.clear(); }
        for (const c of this.list) {
            if (!c.on) { this._seen.delete(c); continue; }
            if (c.max) {
                const full = readValue(m, { at: c.max }), now = readValue(m, c);
                if (!(full > 0 && full < 1000)) continue;
                if (c.gain) {
                    // The game fills its gauge itself. At 0 it has not begun, or is reading what was saved.
                    const at = { at: c.gain }, gain = readValue(m, at) << 16 >> 16;
                    if (now > full) writeValue(m, c, full);          // below 0: more was lost in one step than there is
                    else if (now > 0 && gain < full - now) writeValue(m, at, full - now);
                    writeValue(m, { at: c.flag, size: 1 }, 1);
                } else if (now < full) writeValue(m, c, full);
                continue;
            }
            if (!this.awake) { this._seen.delete(c); continue; }
            const now = readValue(m, c), before = this._seen.get(c);
            if (now < 0) continue;
            let to = now;
            if (c.mode === 'hold') to = c.value;
            else if (before !== undefined && c.mode === 'floor') to = Math.max(now, before);
            else if (before !== undefined && c.mode === 'times' && now > before) to = Math.max(now, Math.min(c.top || topOf(c.kind, c.size), before + Math.round((now - before) * c.times)));
            if (to !== now) writeValue(m, c, to);
            this._seen.set(c, to);
        }
    }
}
