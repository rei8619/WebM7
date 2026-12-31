// What a MIDI module was told so far, to bring it back after a state is loaded.
// It keeps the last value of everything, not the whole history.

const MAX_SYSEX = 512 << 10;
const LENGTH = { 0x80: 2, 0x90: 2, 0xA0: 2, 0xB0: 2, 0xC0: 1, 0xD0: 1, 0xE0: 2 };
const channel = () => ({ cc: {}, program: -1, bend: null, pressure: -1, params: {}, select: null, notes: {} });
const channels = () => Array.from({ length: 16 }, channel);

/** 'all' for a message that sets the module back to its power-on values. */
function resets(m) {
    if (m[1] === 0x7E && m[3] === 0x09) return true;                                    // GM on / off
    if (m[1] !== 0x41 || m[4] !== 0x12) return false;
    if (m[3] === 0x42 && m[5] === 0x40 && m[6] === 0x00 && m[7] === 0x7F) return true;  // GS reset
    return m[3] === 0x16 && m[5] === 0x7F;                                              // MT-32 reset
}
/** Where a message writes: two messages with the same key replace each other. */
function place(m) {
    if (m[1] === 0x41 && m[4] === 0x12) return `${m[2]},${m[3]},${m[5]},${m[6]},${m[7]},${m.length}`;
    return Array.from(m).join();
}

export class MidiState {
    constructor() { this.clear(); }
    clear() {
        this.channels = channels();
        this.sysex = new Map();     // replaced when it changes, so a copy costs nothing
        this.sysexBytes = 0;
        this._parse = { status: 0, data: [], long: null };
    }

    /** @param {number} b one byte on its way to the module */
    feed(b) {
        const p = this._parse;
        if (b >= 0xF8) return;
        if (b === 0xF0) { p.long = [b]; p.status = 0; return; }
        if (p.long) {
            if (b < 0x80) { if (p.long.length < 1 << 16) p.long.push(b); return; }
            if (b === 0xF7) { p.long.push(b); this._sysex(Uint8Array.from(p.long)); }
            p.long = null;
            if (b === 0xF7) return;
        }
        if (b >= 0x80) { p.status = b < 0xF0 ? b : 0; p.data = []; return; }
        if (!p.status) return;
        p.data.push(b);
        if (p.data.length < LENGTH[p.status & 0xF0]) return;
        this._message(p.status & 0xF0, this.channels[p.status & 15], p.data[0], p.data[1]);
        p.data = [];
    }
    _sysex(m) {
        if (resets(m)) { this.channels = channels(); this.sysex = new Map(); this.sysexBytes = 0; }
        const key = place(m);
        const next = new Map(this.sysex);
        const old = next.get(key);
        if (old) { this.sysexBytes -= old.length; next.delete(key); }
        next.set(key, m);
        this.sysexBytes += m.length;
        for (const [k, v] of next) { if (this.sysexBytes <= MAX_SYSEX) break; next.delete(k); this.sysexBytes -= v.length; }
        this.sysex = next;
    }
    _message(kind, ch, a, b) {
        if (kind === 0x90 && b) ch.notes[a] = b;
        else if (kind === 0x80 || kind === 0x90) delete ch.notes[a];
        else if (kind === 0xC0) ch.program = a;
        else if (kind === 0xD0) ch.pressure = a;
        else if (kind === 0xE0) ch.bend = [a, b];
        else if (kind === 0xB0) {
            if (a === 120 || a >= 123) ch.notes = {};
            else if (a === 121) {
                ch.bend = null; ch.pressure = -1; ch.select = null;
                for (const c of [1, 11, 64, 65, 66, 67]) delete ch.cc[c];
            }
            else if (a === 98 || a === 99) { const s = ch.select && ch.select[0] === 98 ? ch.select : [98, 127, 127]; ch.select = a === 98 ? [98, b, s[2]] : [98, s[1], b]; }
            else if (a === 100 || a === 101) { const s = ch.select && ch.select[0] === 100 ? ch.select : [100, 127, 127]; ch.select = a === 100 ? [100, b, s[2]] : [100, s[1], b]; }
            else if (a === 6 || a === 38) { if (ch.select) { const key = ch.select.join(); ch.params[key] = { ...ch.params[key], [a]: b }; } }
            else ch.cc[a] = b;
        }
    }

    /** A plain copy, for a saved state. */
    take() {
        return { sysex: this.sysex, sysexBytes: this.sysexBytes, channels: structuredClone(this.channels) };
    }
    put(copy) {
        this.clear();
        if (!copy) return;
        this.sysex = copy.sysex;
        this.sysexBytes = copy.sysexBytes;
        this.channels = structuredClone(copy.channels);
    }

    /** The bytes that bring a module here from its power-on values. */
    bytes({ sysex = true, notes = true } = {}) {
        const out = [];
        if (sysex) for (const m of this.sysex.values()) out.push(...m);
        this.channels.forEach((ch, n) => {
            for (const key in ch.params) {
                const [kind, low, high] = key.split(',').map(Number);
                out.push(0xB0 | n, kind + 1, high, 0xB0 | n, kind, low);
                for (const c of [6, 38]) if (c in ch.params[key]) out.push(0xB0 | n, c, ch.params[key][c]);
            }
            if (ch.select) out.push(0xB0 | n, ch.select[0] + 1, ch.select[2], 0xB0 | n, ch.select[0], ch.select[1]);
            for (const c of [0, 32]) if (c in ch.cc) out.push(0xB0 | n, c, ch.cc[c]);
            if (ch.program >= 0) out.push(0xC0 | n, ch.program);
            for (const c in ch.cc) if (c !== '0' && c !== '32') out.push(0xB0 | n, +c, ch.cc[c]);
            if (ch.bend) out.push(0xE0 | n, ...ch.bend);
            if (ch.pressure >= 0) out.push(0xD0 | n, ch.pressure);
            if (notes) for (const k in ch.notes) out.push(0x90 | n, +k, ch.notes[k]);
        });
        return Uint8Array.from(out);
    }
}

/** Every channel: hold off, notes off, controllers and bend back to normal. */
export const SILENCE = Uint8Array.from(Array.from({ length: 16 }, (_, n) => [0xB0 | n, 64, 0, 0xB0 | n, 123, 0, 0xB0 | n, 121, 0, 0xE0 | n, 0, 64]).flat());
