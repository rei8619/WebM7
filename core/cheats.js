// SPDX-License-Identifier: MIT
// =============================================================================
// Cheats: find numbers in the memory of the running machine, and hold or
// multiply them. Only the memory is changed, never a disk.
//
//   An address is that of the main RAM below $10000; the RAM behind the MMR
//   ($00000 on) follows from $10000 on.
// =============================================================================

const MAIN = 0x10000;
const bytesFor = (fm7, at) => (at < MAIN ? fm7.mainRAM : fm7._physicalRam);
const indexOf = (at) => (at < MAIN ? at : at - MAIN);

// ---- numbers in memory

/** The forms of a number. The address is that of its lowest digits. */
export const KINDS = { int: '普通の数', bcd: '10進（上の桁が先）', intle: '普通の数（下の桁が先）', bcdle: '10進（下の桁が先）' };
const FORMS = Object.keys(KINDS);
const isBcd = (kind) => kind.startsWith('bcd');
const step = (kind) => (kind.endsWith('le') ? 1 : -1);
export const topOf = (kind, size) => (isBcd(kind) ? 100 ** size : 256 ** size) - 1;

/** The number whose lowest byte is at `i`, or -1 where there is none. */
export function numberAt(bytes, i, kind, size) {
    const d = step(kind), bcd = isBcd(kind);
    let v = 0;
    for (let k = size - 1; k >= 0; k--) {
        const b = bytes[i + d * k];
        if (b === undefined || (bcd && ((b & 15) > 9 || b > 0x99))) return -1;
        v = bcd ? v * 100 + (b >> 4) * 10 + (b & 15) : v * 256 + b;
    }
    return v;
}
export function putNumber(bytes, i, kind, size, value) {
    let v = Math.max(0, Math.min(topOf(kind, size), Math.round(value)));
    const d = step(kind), base = isBcd(kind) ? 100 : 256;
    for (let k = 0; k < size; k++) {
        const low = v % base;
        bytes[i + d * k] = base === 100 ? (Math.floor(low / 10) << 4) | (low % 10) : low;
        v = Math.floor(v / base);
    }
}
const sizeOf = (kind, v) => { let n = 1; while (v > topOf(kind, n)) n++; return n === 3 && !isBcd(kind) ? 4 : n; };

export const readValue = (fm7, c) => numberAt(bytesFor(fm7, c.at), indexOf(c.at), c.kind, c.size);
export const writeValue = (fm7, c, value) => putNumber(bytesFor(fm7, c.at), indexOf(c.at), c.kind, c.size, value);

// ---- search

const EDGE = 4;     // the longest number; the parts are kept this far apart
function copyOf(fm7) {
    const all = new Uint8Array(EDGE + MAIN + EDGE + fm7._physicalRam.length + EDGE);
    all.set(fm7.mainRAM.subarray(0, MAIN), EDGE);
    all.set(fm7._physicalRam, EDGE + MAIN + EDGE);
    return all;
}
const addressAt = (i) => (i < EDGE + MAIN ? i - EDGE : i - 2 * EDGE);
const OPS = { down: (a, b) => a < b, up: (a, b) => a > b, same: (a, b) => a === b };

export class Search {
    /** number: what the game shows now, or null when only a gauge is seen. */
    constructor(fm7, number = null) {
        this.last = copyOf(fm7);
        this.list = null;           // { at, kind, size }[]; null = everything still
        this.before = null;
        this.held = null;           // bytes that moved while the gauge did not
        if (number !== null) this.list = this._first(this.last, number);
    }
    get count() { return this.list ? this.list.length : this.last.length - 3 * EDGE; }

    _first(now, n) {
        const list = [], ways = [];
        for (const kind of FORMS) {
            const size = sizeOf(kind, n);
            // One byte reads the same either way, and below 10 the same in both forms
            if ((kind.endsWith('le') && size === 1) || (isBcd(kind) && n < 10)) continue;
            const low = isBcd(kind) ? (Math.floor(n % 100 / 10) << 4) | (n % 10) : n % 256;
            ways.push({ kind, size, low });
        }
        for (let i = EDGE; i < now.length - EDGE; i++) {
            for (const w of ways) if (now[i] === w.low && numberAt(now, i, w.kind, w.size) === n) list.push({ at: i, kind: w.kind, size: w.size });
        }
        return list;
    }
    _next(now, list, held = this.held) {
        this.before = { list: this.list, last: this.last, held: this.held };
        this.list = list;
        this.last = now;
        this.held = held;
    }
    /** The number that the game shows now. */
    byNumber(fm7, n) {
        const now = copyOf(fm7);
        if (!this.list) { this._next(now, this._first(now, n)); return; }
        const list = [];
        for (const c of this.list) {
            // A number that grew may need more bytes, in either order
            const size = Math.max(c.size, sizeOf(c.kind, n));
            const kinds = c.size === 1 && size > 1 ? [c.kind, c.kind + 'le'] : [c.kind];
            if (size <= 4) for (const kind of kinds) if (numberAt(now, c.at, kind, size) === n) list.push({ at: c.at, kind, size });
        }
        this._next(now, list);
    }
    /** op: down, up or same, against the last time. */
    byChange(fm7, op) {
        const now = copyOf(fm7), old = this.last, is = OPS[op];
        if (this.list) {
            this._next(now, this.list.filter((c) => {
                const a = numberAt(now, c.at, c.kind, c.size), b = numberAt(old, c.at, c.kind, c.size);
                return a >= 0 && b >= 0 && is(a, b);
            }));
            return;
        }
        const held = this.held ? this.held.slice() : new Uint8Array(now.length);
        if (op === 'same') {
            for (let i = 0; i < now.length; i++) if (now[i] !== old[i]) held[i] = 1;
            this._next(now, null, held);
            return;
        }
        // Out of everything: bytes, and words that need two bytes
        const list = [];
        for (let i = EDGE; i < now.length - EDGE; i++) {
            if (held[i]) continue;
            if (is(now[i], old[i])) list.push({ at: i, kind: 'int', size: 1 });
            if ((now[i - 1] || old[i - 1]) && !held[i - 1] && is(now[i - 1] * 256 + now[i], old[i - 1] * 256 + old[i])) list.push({ at: i, kind: 'int', size: 2 });
        }
        this._next(now, list);
    }
    undo() {
        if (!this.before) return false;
        Object.assign(this, this.before);
        this.before = null;
        return true;
    }
    /** The first ones, as cheats without a name. */
    some(max = 40) { return (this.list || []).slice(0, max).map((c) => ({ ...c, at: addressAt(c.at) })); }
}

// ---- Death Force (FM77AV)
//
// LIF $35, MOV $36, WEP $37 and DUR $38 are followed by their limits at $39.
// Nothing is gained by using a weapon or the hover. What grows:
//   - the limit of LIF, MOV or WEP by 4, with an item that a boss leaves
//   - the limit of DUR by 1, each time the armour was worn 128 times ($48)
// The last scene is shown only to a player who falls to the own bomb after the
// last boss, so there the bomb must work, invincible or not.

const fnv = (ram, parts) => {
    let h = 0x811C9DC5;
    for (const [from, to] of parts) for (let i = from; i < to; i++) h = Math.imul(h ^ ram[i], 0x01000193);
    return h >>> 0;
};
const DF_CODE = [[0x05BC, 0x05BF], [0x05C0, 0x05C8], [0x07A8, 0x07AB], [0x07AC, 0x07B2], [0x1BFC, 0x1C01],
    [0x1C02, 0x1C31], [0x1C3C, 0x1C45], [0x2129, 0x2151], [0x1855, 0x1860], [0x1861, 0x1868],
    [0x05CC, 0x05D2], [0x05D3, 0x05D5], [0x05D6, 0x05DD]];
const DF_HASH = 0xFB61AFD1;
// Where the damage leaves LIF: as it is; passed by; only for the own bomb ($51), which then takes all.
// The code that follows notes that the bomb did it ($50).
const DF_DAMAGE = 0x1C31;
const DF_PLAIN = [0x34, 0x04, 0xD6, 0x35, 0xE0, 0xE0, 0x24, 0x01, 0x5F, 0xD7, 0x35];
const DF_SAFE = [0x20, 0x09, ...DF_PLAIN.slice(2)];
const DF_BOMB = [0x0D, 0x51, 0x27, 0x07, 0x5F, 0xD7, 0x35, 0x12, 0x12, 0x12, 0x12];
export const deathForce = {
    id: 'deathforce',
    title: /デス[・\s]*フォース|death[\s_-]*force|\bdforce/i,
    growths: [1, 2, 4, 8, 16],
    /** Is its program in the memory? */
    present: (fm7) => fm7.mainRAM[0x1BFC] === 0x0C && fnv(fm7.mainRAM, DF_CODE) === DF_HASH
        && [DF_PLAIN, DF_SAFE, DF_BOMB].some((code) => code.every((b, i) => fm7.mainRAM[DF_DAMAGE + i] === b)),
    /** opts: { safe, ammo, move, grow } */
    apply(fm7, opts) {
        if (!this.present(fm7)) return false;
        const ram = fm7.mainRAM, grow = this.growths.includes(opts.grow) ? opts.grow : 1;
        const put = (at, bytes) => { for (let i = 0; i < bytes.length; i++) if (ram[at + i] !== bytes[i]) ram[at + i] = bytes[i]; };
        const last = ram[0x46] === 3 && ram[0x40] === 15;
        const code = !opts.safe ? DF_PLAIN : last ? DF_BOMB : DF_SAFE;
        // Not while the CPU is in the middle of it
        const pc = fm7.mainCPU.pc;
        if (pc <= DF_DAMAGE || pc >= DF_DAMAGE + code.length) put(DF_DAMAGE, code);
        put(0x05BF, [opts.safe ? 0 : 2]);                       // walking without MOV costs LIF
        put(0x1860, [opts.ammo ? 0 : 1]);                       // what every shot, blow and bomb takes of WEP
        if (opts.ammo && !ram[0x37]) ram[0x37] = ram[0x3B];     // nothing can be fired without any
        for (const at of [0x05D2, 0x05D5]) put(at, [opts.move ? 0x12 : 0x4A]);      // moving takes 1 of MOV, hovering 2
        if (opts.move && !ram[0x36]) ram[0x36] = ram[0x3A];
        put(0x07AB, [4 * grow]);
        put(0x1C01, [128 / grow - 1]);
        return true;
    },
};

// ---- at work

const ONE_SECOND = 8000000;
export const MODES = { floor: '減らない', hold: 'この数で固定', times: '増えた分を倍にする' };

/**
 * list: { name, at, kind, size, on, mode, value, times, top }, found by the user.
 * They wait after a start (awake = false): the same place holds other things
 * until the game runs.
 */
export class Cheats {
    constructor() {
        this.list = [];
        this.force = { safe: false, ammo: false, move: false, grow: 1 };
        this.awake = false;
        this.off = false;
        this.forget();
        this._at = 0;
    }
    /** What is in the memory now is no gain: the machine started, or a state came back. */
    forget() { this._seen = new Map(); }
    /** The game of a loaded state is running already. */
    loaded() { this.forget(); this.awake = true; this._at = 0; }
    set(list) { this.list = list; this._seen = new Map(); }

    /** Before every frame. now: the clock of the machine. */
    apply(fm7, now) {
        if (now < this._at) {                   // rewound, or started anew
            this.forget();
            if (now < ONE_SECOND) this.awake = false;
        }
        this._at = now;
        deathForce.apply(fm7, this.off ? {} : this.force);
        if (this.off || !this.awake) { this._seen.clear(); return; }
        for (const c of this.list) {
            if (!c.on) { this._seen.delete(c); continue; }
            const is = readValue(fm7, c), was = this._seen.get(c);
            if (is < 0) continue;
            let to = is;
            if (c.mode === 'hold') to = c.value;
            else if (was !== undefined && c.mode === 'floor') to = Math.max(is, was);
            else if (was !== undefined && c.mode === 'times' && is > was) to = Math.max(is, Math.min(c.top || topOf(c.kind, c.size), was + Math.round((is - was) * c.times)));
            if (to !== is) writeValue(fm7, c, to);
            this._seen.set(c, to);
        }
    }
}
