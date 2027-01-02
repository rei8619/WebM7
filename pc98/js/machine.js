// One PC-98 (Neko Project II in WebAssembly): frames, input, disks, states.
// No use of the page here, so that the tests can run it.

import { romPaths } from './roms.js';

export const STATE_VERSION = 1;
export const RATE = 44100;
const PAGE = 4096;

const same = (a, b) => {
    if (a.length !== b.length) return false;
    if (((a.byteOffset | b.byteOffset | a.length) & 3) === 0) {
        const n = a.length >> 2;
        const x = new Uint32Array(a.buffer, a.byteOffset, n), y = new Uint32Array(b.buffer, b.byteOffset, n);
        for (let i = 0; i < n; i++) if (x[i] !== y[i]) return false;
        return true;
    }
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
};

/**
 * A disk image in the file system of the module. The whole image is there only
 * once (a hard disk can be large): kept apart are the pages that were written,
 * and what those pages were before.
 */
class Disk {
    constructor(id, name, size, file) {
        this.id = id;
        this.name = name;
        this.baseSize = this.size = size;
        this.file = file;
        this.pages = new Map();     // page number -> bytes; replaced, never changed
        this.originals = new Map(); // page number -> bytes of the user's file
        this.dirty = new Set();     // pages written since the last _syncDisk
    }
}

/**
 * The hard disks that the machine of a state really had open: [id or null, id or null], or null when
 * the list is not found. `slots` of an old state may name the disks of the next start instead.
 */
export function hddsOf(main) {
    const tag = [83, 88, 83, 73, 0];     // the section "SXSI": name, version and size, then the kinds of 4 + 8 drives and a path for each
    for (let at = main.indexOf(83); at >= 0; at = main.indexOf(83, at + 1)) {
        if (at & 3 || !tag.every((v, i) => main[at + i] === v)) continue;
        const size = new DataView(main.buffer, main.byteOffset + at + 12, 4).getUint32(0, true), from = at + 28, kinds = main.subarray(at + 16, from);
        const count = kinds.reduce((n, k) => n + (k ? 1 : 0), 0), one = (size - 12) / count, ids = [null, null];
        if (size < 12 || (count && (!Number.isInteger(one) || one < 8 || one > 8192)) || from + size - 12 > main.length) continue;
        let n = 0;
        kinds.forEach((kind, drive) => {
            if (!kind) return;
            const path = String.fromCharCode(...main.subarray(from + n * one, from + Math.min(++n * one, n * one - one + 64)));
            const hit = /^\/d\/([^/.\0]+)\.[^/\0]*\0/.exec(path), slot = drive < 4 ? drive : drive - 4;
            if (hit && slot < 2) ids[slot] = hit[1];
        });
        return ids;
    }
    return null;
}

export class Machine {
    /**
     * @param {Function} factory  the module of np2.js, np2kai.js or np21kai.js
     * @param {{ config?: object, files?: Record<string, Uint8Array>, module?: object }} options
     *   files: font.bmp, and ROMs by their names in small letters
     */
    static async create(factory, { config = {}, files = {}, module = {} } = {}) {
        const m = new Machine();
        const values = { fontfile: '/rom/font.bmp', biospath: '/rom/', SampleHz: RATE, ...config };
        const mod = { ...module,
            preRun: [() => {
                const { FS } = mod;
                FS.mkdir('/rom');
                FS.mkdir('/d');
                for (const name in files) for (const path of romPaths(name)) FS.writeFile('/rom/' + path, files[name]);
            }],
            getConfig: (pName, type, pValue, size) => m._config(values, mod.UTF8ToString(pName), type, pValue, size),
            onDiskChange: () => {},      // np2-wasm calls it; _touch() knows more
        };
        m.mod = mod;
        const made = await factory(mod);
        m.mod = made;
        m.config = values;
        m._heap();
        return m;
    }

    constructor() {
        this.disks = new Map();         // id -> Disk
        this.slots = { fdd: [null, null], hdd: [null, null], cd: [null] };
        this.held = new Set();          // key codes that are down
        this.onDiskChange = null;       // (disk) after the machine wrote to it
    }

    _heap() {
        const { mod } = this;
        if (this._buffer === mod.HEAPU8.buffer) return;
        this._buffer = mod.HEAPU8.buffer;
    }

    _config(values, name, type, at, size) {
        if (name === 'DIPswtch') this._dip = at;
        if (name === 'MEMswtch') this._msw = at;
        const v = values[name];
        if (v === undefined) return;
        const { mod } = this;
        // the types of s_settings in w98.c
        if (type === 0) mod.stringToUTF8(v, at, size);
        else if (type === 1) mod.HEAPU8.set(v, at);
        else if (type === 2) mod.HEAPU8[at] = v;
        else if (type === 3) mod.HEAPU16[at >> 1] = v;
        else if (type === 4) mod.HEAPU32[at >> 2] = v;
        else mod.HEAPU8[at] = v ? 1 : 0;
    }

    // ---- running

    get frameSeconds() { return this.mod._w98_frame_seconds(); }
    frame(draw) {
        const { mod, opening: o } = this, usual = this.config.clk_hold || 0;
        if (o && o.left === undefined && mod._w98_has_sounded()) { o.left = o.seconds; mod._w98_wait(o.hold, usual); }
        else if (o && o.left !== undefined && (o.left -= this.frameSeconds) <= 0) this._openingEnds();
        mod._w98_frame(draw ? 1 : 0);
    }
    _openingEnds() {
        const usual = this.config.clk_hold || 0;
        if (this.opening && this.opening.left !== undefined) this.mod._w98_wait(usual, usual);
        this.opening = null;
    }
    /** Samples of the last frame, left and right in turn. Valid until the next frame. */
    get pcm() {
        const p = this.mod._w98_pcm() >> 1;
        return this.mod.HEAP16.subarray(p, p + this.mod._w98_pcm_count() * 2);
    }
    /** MIDI bytes of the last frame: sample << 8 | byte. */
    get midi() {
        const p = this.mod._w98_midi() >> 2;
        return this.mod.HEAPU32.slice(p, p + this.mod._w98_midi_count());
    }
    /** { width, height, data } when the picture changed since the last call. */
    picture() {
        const p = this.mod._w98_picture();
        if (!p) return null;
        const width = this.mod._w98_width(), height = this.mod._w98_height();
        return { width, height, stride: 640, data: new Uint8ClampedArray(this.mod.HEAPU8.buffer, p, 640 * height * 4) };
    }
    /**
     * opening: { seconds, hold } or null. From the first note on, the CPU waits for a part of the
     * time (hold / 65536) until the seconds are over: for tunes that a fast machine cuts short.
     */
    /** Percent for each source, in the order of SOURCES in soundset.js. It works at once and is no part of a state. */
    setMix(percents) {
        percents.forEach((v, i) => this.mod._w98_volume(i, v));
        this.mod._w98_volumes();
    }
    /** PCM that games play on the SSG: smooth, and with the volume of the PCM. No part of a state. */
    setClean(on) { this.mod._w98_clean(on ? 1 : 0); }
    /** 0 = find out by what the game writes, 1 = always 8 colours, 2 = as the game says. No part of a state. */
    setColours(want) { this.mod._w98_colours(want); }
    /** A game for 8 colours runs on a machine that has the 16 turned on: BASIC in the ROM then loses some of its changes. */
    get wantsEight() { return !!this.mod._w98_colours_found(); }
    /** How bright the lines are that games of 200 lines leave out: 255 = filled, 0 = black. No part of a state either. */
    setLines(light) { this.mod._w98_lines(light); }
    reset(opening = null) {
        this.jumps = (this.jumps || 0) + 1;      // what was in the memory is another now
        this._openingEnds();
        this.held.clear();
        this.mod._w98_reset();
        this.ran = [...this.slots.hdd];
        this.opening = opening;
    }
    /** The text on the screen, line by line; two-byte characters as their codes in <>. */
    text() {
        const p = this.mod._w98_text(), t = new Uint16Array(this.mod.HEAPU8.buffer, p, 2000), rows = [];
        for (let y = 0; y < 25; y++) {
            let s = '';
            for (const v of t.subarray(y * 80, y * 80 + 80)) s += v > 255 ? `<${v.toString(16)}>` : v < 32 ? ' ' : String.fromCharCode(v);
            rows.push(s.trimEnd());
        }
        return rows;
    }
    /** The DIP switches and the memory switches, as the machine's setup menu left them. */
    switches() {
        this.mod._w98_switches();
        const { HEAPU8 } = this.mod;
        return { dip: [...HEAPU8.subarray(this._dip, this._dip + 3)], msw: [...HEAPU8.subarray(this._msw, this._msw + 8)] };
    }
    poweredOff() { return !!this.mod._w98_poweroff(); }
    lamps() { return this.mod._w98_lamps(); }
    /** A tune of the CD or a stream of PCM is playing. */
    get streaming() { return !!this.mod._w98_streaming(); }

    // ---- input

    key(code, down) {
        if (down) this.held.add(code); else this.held.delete(code);
        this.mod._w98_key(code, down ? 1 : 0);
    }
    releaseKeys() { for (const code of [...this.held]) this.key(code, false); }
    get locks() { return this.mod._w98_locks(); }
    joy(lines) { this.mod._w98_joy(lines); }
    mouse(dx, dy, buttons) { this.mod._w98_mouse(dx, dy, buttons); }

    // ---- disks

    /**
     * Make an image known; `base` belongs to the machine after this.
     * `pages` and `size`: what was written to it before.
     */
    addDisk(id, name, base, pages = null, size = base.length) {
        const old = this.disks.get(id);
        if (old) return old;
        const ext = (/\.([a-z0-9]{1,4})$/i.exec(name) || [, 'xdf'])[1].toLowerCase();
        const disk = new Disk(id, name, base.length, `/d/${id}.${ext}`);
        const { FS } = this.mod;
        FS.writeFile(disk.file, base, { canOwn: true });
        const { node } = FS.lookupPath(disk.file);
        const { write } = node.stream_ops;
        node.stream_ops = { ...node.stream_ops, write: (stream, buffer, offset, length, position, canOwn) => {
            this._touch(disk, position, length);
            return write(stream, buffer, offset, length, position, canOwn);
        } };
        this.disks.set(id, disk);
        if (pages) this._putPages(disk, pages, size);
        return disk;
    }
    /** A CD-ROM: read only, made of one or more files ({ name, bytes }, or { name, reader }); the first one is opened. */
    addCd(id, name, parts) {
        const old = this.disks.get(id);
        if (old) return old;
        const { FS } = this.mod;
        FS.mkdir(`/d/${id}`);
        const files = parts.map(({ name: part, bytes, reader }) => {
            const file = `/d/${id}/${part}`;
            FS.writeFile(file, bytes || new Uint8Array(0), { canOwn: true });
            if (reader) {
                const { node } = FS.lookupPath(file);
                node.usedBytes = reader.size;
                node.stream_ops = { ...node.stream_ops, read: (stream, buffer, offset, length, position) => reader.read(buffer, offset, length, position) };
            }
            return file;
        });
        const disk = new Disk(id, name, 0, files[0]);
        disk.files = files;
        this.disks.set(id, disk);
        return disk;
    }
    /** Put a CD in the drive (np21kai only), or take it out. */
    setCd(id) {
        const old = this.slots.cd[0];
        this.slots.cd[0] = id || null;
        this.mod.ccall('w98_cd', null, ['string'], [id ? this.disks.get(id).file : null]);
        this._forget(old);
    }
    _contents(disk) {
        const { node } = this.mod.FS.lookupPath(disk.file);
        return node.contents.subarray(0, node.usedBytes);
    }
    _page(now, p) {
        const full = new Uint8Array(PAGE);
        full.set(now.subarray(p * PAGE, (p + 1) * PAGE));
        return full;
    }
    /** Keep what is in a page before it is written for the first time. */
    _keep(disk, now, p) {
        if (!disk.originals.has(p)) disk.originals.set(p, this._page(now, p));
    }
    _touch(disk, position, length) {
        if (!length) return;
        const now = this._contents(disk);
        for (let p = Math.floor(position / PAGE); p * PAGE < position + length; p++) {
            this._keep(disk, now, p);
            disk.dirty.add(p);
        }
        if (this.onDiskChange) this.onDiskChange(disk);
    }
    _putPages(disk, pages, size) {
        if (disk.files || (pages === disk.pages && size === disk.size)) return;
        const { FS } = this.mod;
        if (size !== disk.size) FS.truncate(disk.file, size);
        const now = this._contents(disk);
        for (const p of new Set([...disk.pages.keys(), ...pages.keys()])) {
            if (pages.get(p) === disk.pages.get(p) || p * PAGE >= size) continue;
            this._keep(disk, now, p);
            const part = pages.get(p) || disk.originals.get(p);
            now.set(part.subarray(0, Math.min(PAGE, size - p * PAGE)), p * PAGE);
        }
        disk.pages = pages;
        disk.size = size;
        disk.dirty.clear();
    }
    /** Bring `pages` of the disks up to date. */
    syncDisks() {
        this.mod._w98_flush();
        for (const disk of this.disks.values()) if (disk.dirty.size) this._syncDisk(disk);
    }
    _syncDisk(disk) {
        const now = this._contents(disk);
        let pages = null;
        for (const p of disk.dirty) {
            const part = this._page(now, p);
            if (same(part, disk.pages.get(p) || disk.originals.get(p))) continue;
            pages = pages || new Map(disk.pages);
            pages.set(p, part);
        }
        if (pages) disk.pages = pages;
        disk.size = now.length;
        disk.dirty.clear();
    }
    /** The whole image as it is now. */
    diskBytes(id) {
        this.syncDisks();
        return this._contents(this.disks.get(id)).slice();
    }
    _forget(id) {
        if (!id || Object.values(this.slots).flat().includes(id)) return;
        const disk = this.disks.get(id);
        if (!disk) return;
        this.disks.delete(id);
        for (const file of disk.files || [disk.file]) this.mod.FS.unlink(file);
        if (disk.files) this.mod.FS.rmdir(`/d/${id}`);
    }
    setFdd(drive, id) {
        const file = id ? this.disks.get(id).file : null;
        this.syncDisks();
        this.mod.ccall('w98_fdd', null, ['number', 'string'], [drive, file]);
        const old = this.slots.fdd[drive];
        this.slots.fdd[drive] = id || null;
        this._forget(old);
    }
    /** Takes effect with the next reset. */
    setHdd(drive, id) {
        this.syncDisks();
        const old = this.slots.hdd[drive];
        this.slots.hdd[drive] = id || null;
        this._bindHdd(drive);
        this._forget(old);
    }
    /**
     * Take hard disks out while the machine runs on. Only the load of a state closes and opens them,
     * and one whose file is gone stays out: so it is a state of now, without those disks.
     */
    ejectHdd(drives) {
        const out = drives.map((i) => this.slots.hdd[i]).filter(Boolean);
        if (!out.length) return;
        const state = this.save();
        state.slots.hdd = state.slots.hdd.map((id) => (out.includes(id) ? null : id));
        state.disks = state.disks.filter((d) => !out.includes(d.id));
        for (const id of out) { this.mod.FS.unlink(this.disks.get(id).file); this.disks.delete(id); }
        this.load(state);
    }
    /** .hdd (Virtual98) is a SCSI disk, the other kinds are SASI or IDE. */
    _bindHdd(drive) {
        const id = this.slots.hdd[drive];
        const file = id ? this.disks.get(id).file : null;
        const scsi = !!file && /\.(hdd|hdn|hds)$/.test(file);
        this.mod.ccall('w98_hdd', null, ['number', 'string'], [drive, scsi ? null : file]);
        this.mod.ccall('w98_hdd', null, ['number', 'string'], [0x20 + drive, scsi ? file : null]);
    }

    // ---- states

    /** The state in memory of the module, valid until the next call. */
    _take() {
        this.syncDisks();
        const size = this.mod._w98_state_save();
        if (!size) throw new Error('state: could not be taken');
        const at = this.mod._w98_state_data();
        return this.mod.HEAPU8.subarray(at, at + size);
    }
    _around() {
        const disks = [];
        for (const d of this.disks.values()) disks.push({ id: d.id, name: d.name, pages: d.pages, size: d.size });
        return { slots: { fdd: [...this.slots.fdd], hdd: [...this.slots.hdd], cd: [...this.slots.cd] }, disks, keys: [...this.held] };
    }
    save() {
        // the program in the memory goes with the hard disks it was started with
        if (this.ran && this.ran.join() !== this.slots.hdd.join()) throw new Error('state: the hard disks are changed');
        const main = this._take().slice();
        return { version: STATE_VERSION, main, ...this._around() };
    }
    /** Put a state back. All its disks must be known (addDisk). */
    load(state) {
        if (state.version !== STATE_VERSION) throw new Error('state: other version');
        this._openingEnds();
        this.jumps = (this.jumps || 0) + 1;
        for (const d of state.disks) if (!this.disks.has(d.id)) throw new Error('state: disk missing: ' + d.name);
        const { mod } = this;
        const put = () => {
            const size = state.main ? state.main.length : state.size;
            const at = mod._w98_state_room(size);
            if (!at) throw new Error('state: no memory');
            if (state.main) mod.HEAPU8.set(state.main, at);
            else state.parts.forEach((part, i) => mod.HEAPU8.set(part, at + i * PAGE));
        };
        put();
        if (state.main && mod._w98_state_check() !== 0) throw new Error('state: made by another version');
        this.releaseKeys();
        this.syncDisks();
        mod._w98_state_prepare();
        for (const d of state.disks) this._putPages(this.disks.get(d.id), d.pages, d.size);
        this.slots = { fdd: [...state.slots.fdd], hdd: [...state.slots.hdd], cd: [...(state.slots.cd || [null])] };
        for (let i = 0; i < 2; i++) this._bindHdd(i);
        this.ran = [...this.slots.hdd];
        if (mod._w98_state_load() < 0) throw new Error('state: could not be read');
        this.mod._w98_wait(this.config.clk_hold || 0, this.config.clk_hold || 0);     // it may be from the first tune
        for (const code of state.keys) mod._w98_key_break(code);
        for (const id of [...this.disks.keys()]) this._forget(id);
    }
    /**
     * Go on from a state that a machine with other settings made. This one was made with the settings `to`;
     * `parts`: see partsChanged() in config.js. A game may stop: it does not expect another machine.
     */
    adopt(state, from, to, parts) {
        const { mod } = this;
        mod._w98_keep();
        mod._w98_engine(from.USEFMGEN ? 1 : 0);     // a state has the data of its own engine
        this.load(state);
        mod._w98_adapt(parts);
        mod._w98_engine(to.USEFMGEN ? 1 : 0);
        mod._w98_clock(to.clk_mult);
        this.config = { ...this.config, clk_base: to.clk_base, clk_mult: to.clk_mult, clk_hold: to.clk_hold };
        this.load(this.save());                     // binds the ports and the sound of what is there now
        mod._w98_volumes();
    }
}

/** A row of recent states that share the pages that did not change. */
export class Rewind {
    constructor(machine, { maxBytes = 64 << 20, maxStates = 400 } = {}) {
        this.machine = machine;
        this.maxBytes = maxBytes;
        this.maxStates = maxStates;
        this.clear();
    }
    clear() { this.states = []; this.bytes = 0; this.media = ''; }
    get length() { return this.states.length; }

    /** Forget everything after a disk was changed by hand. */
    _media() {
        const media = Object.values(this.machine.slots).flat().join();
        if (media !== this.media) { this.clear(); this.media = media; }
    }
    push(extra) {
        this._media();
        const now = this.machine._take();
        const last = this.states[this.states.length - 1];
        const parts = [];
        let added = 0;
        for (let p = 0, i = 0; p < now.length; p += PAGE, i++) {
            const part = now.subarray(p, p + PAGE);
            const old = last && last.parts[i];
            if (old && same(old, part)) parts.push(old);
            else { parts.push(part.slice()); added += part.length; }
        }
        this.states.push({ version: STATE_VERSION, size: now.length, parts, added, extra, ...this.machine._around() });
        this.bytes += added;
        while (this.states.length > 1 && (this.bytes > this.maxBytes || this.states.length > this.maxStates)) {
            this.states.shift();
            this.bytes -= this.states[0].added;     // what it replaced is gone with the old one
        }
    }
    /** Go back by one state and return it; the oldest one stays. */
    back() {
        this._media();
        const n = this.states.length;
        if (!n) return null;
        const state = this.states[n - 1];
        if (n > 1) { this.states.pop(); this.bytes -= state.added; }
        this.machine.load(state);
        return state;
    }
}
