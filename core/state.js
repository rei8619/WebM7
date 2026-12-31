// SPDX-License-Identifier: MIT
// =============================================================================
// Machine state: take the whole state of a running FM7 and put it back.
//
//   captureState(fm7) returns a value that structured clone (IndexedDB) can
//   store. restoreState(fm7, state) puts it back into any FM7 that has the
//   same ROMs loaded.
//
//   The state is the graph of objects reachable from the machine, except the
//   SKIP entries below: ROMs, user settings, host objects and tables that are
//   worked out from the rest. Two references to one array stay one array.
//   Machine parts (class instances) and memories are written in place, as
//   closures and page tables hold on to them; everything else is made anew.
// =============================================================================
import { FloppyImage } from './fdc.js';

export const STATE_VERSION = 1;

const words = (s) => new Set(s.trim().split(/\s+/));

// Properties of the machine that are not state.
const SKIP_MACHINE = words(`
    fbasicROM bootROM bootBasROM subROM cgROM initiateROM subROM_A subROM_B kanjiROM
    romLoaded _initiateROMSize _subROM_ASizeValue _subROM_BSizeValue
    _breakKeyCodes hwStrict onHwWarn joystickHostIndex driveNoise
    pcHook subPcHook onHalt halted _mainWatch _subWatch
    _dmacPorts _soundBusCodes _mainRamPages _basicRomPages _subViews
    _mainPagesReady _subPagesReady _busTicks _running _currentFPS
    _startupSystemChoice _startupSystemChosen
    _toneOsc _toneGain _animFrameId _canvas _fpsCounter _fpsTime _lastFrameTime
    _frameCallback _speed _measuredSpeed _speedSimUs _boundFrame
    rewindBuffer _rewinding _rewindMs _rewindSteps onRewind touchPadLines extPadLines mappedPad _audioSeen onMachineFrame
    _held diskTurbo _diskSeen _diskFast
`);

// The same for its parts, by the name the machine has for them.
const SKIP_PART = {
    mainCPU: words('readPages writePages longCycleMap'),
    subCPU: words('readPages writePages longCycleMap'),
    display: words('_frame _pixelBuf frameSink _fullDirty _dirtyBands _analogDirty _lastBlank frameCount'),
    fdc: words('trace fastReadMode'),
    keyboard: words('_customMap _jisLayout romaji'),
    psg: words('_audioCtx _workletNode _gainNode _muted _volume _playbackRate _sampleBuf _sampleLen'),
    opn: words('_audioCtx _workletNode _gainNode _muted _volume _playbackRate _sampleBuf _sampleLen _renderTmp _pendingSamples'),
    ex: words('kanji2Rom dictionaryRom extSubRom extSubRomBytes features'),
};

const TYPED = { Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Float64Array };

/** The properties of `obj` that belong to the state. */
function stateKeys(fm7, obj) {
    let skip = null;
    if (obj === fm7) skip = SKIP_MACHINE;
    else for (const part in SKIP_PART) if (fm7[part] === obj) { skip = SKIP_PART[part]; break; }
    return Object.keys(obj).filter((k) => typeof obj[k] !== 'function' && !(skip && skip.has(k)));
}

/** Fingerprints of the loaded ROMs (FNV-1a), to notice another ROM set. */
export function romSignature(fm7) {
    const roms = {
        fbasic: fm7.fbasicROM, boot: fm7.bootROM, bootBas: fm7.bootBasROM, sub: fm7.subROM,
        cg: fm7.cgROM, initiate: fm7.initiateROM, subA: fm7.subROM_A, subB: fm7.subROM_B,
    };
    const out = {};
    for (const name in roms) {
        if (!fm7.romLoaded[name]) { out[name] = 0; continue; }
        let h = 0x811C9DC5;
        for (const b of roms[name]) h = Math.imul(h ^ b, 0x01000193);
        out[name] = h >>> 0;
    }
    return out;
}

// Memories above this size are kept in pages by a StateShare.
const PAGE = 4096;

function sameBytes(a, b) {
    if (a.length !== b.length) return false;
    const n = a.length;
    if (((a.byteOffset | b.byteOffset | n) & 3) === 0) {
        const x = new Uint32Array(a.buffer, a.byteOffset, n >> 2), y = new Uint32Array(b.buffer, b.byteOffset, n >> 2);
        for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
        return true;
    }
    for (let i = 0; i < n; i++) if (a[i] !== b[i]) return false;
    return true;
}
const bytesOf = (v) => new Uint8Array(v.buffer, v.byteOffset, v.byteLength);

/**
 * Lets a row of states of one machine share what did not change between
 * them (for rewinding). `added` counts the bytes the last capture added.
 */
export class StateShare {
    constructor() {
        this.ids = new WeakMap();      // object -> id, the same in every state
        this.memories = new WeakMap(); // typed array -> its last node
        this.disks = new WeakMap();    // FloppyImage -> { revision, dirty, nodes, objects }
        this.nextId = 0;
        this.added = 0;
    }

    idOf(obj) {
        let id = this.ids.get(obj);
        if (id === undefined) { id = this.nextId++; this.ids.set(obj, id); }
        return id;
    }

    memory(obj, type, path) {
        const old = this.memories.get(obj);
        const now = bytesOf(obj);
        let node;
        if (now.length <= PAGE) {
            if (old && sameBytes(bytesOf(old.data), now)) return old;
            this.added += now.length;
            node = { type, path, data: obj.slice() };
        } else {
            let changed = !old;
            const pages = [];
            for (let at = 0, i = 0; at < now.length; at += PAGE, i++) {
                const part = now.subarray(at, at + PAGE);
                if (old && sameBytes(old.pages[i], part)) { pages.push(old.pages[i]); continue; }
                changed = true;
                this.added += part.length;
                pages.push(part.slice());
            }
            if (!changed) return old;
            node = { type, path, length: obj.length, pages };
        }
        node.id = this.idOf(obj);
        this.memories.set(obj, node);
        return node;
    }
}

/**
 * Take the state. Call it between runs of the scheduler.
 * @param {FM7} fm7
 * @param {StateShare} [share]  to share memory with earlier states. Such a
 *   state is for restoreState() with the same share.
 */
export function captureState(fm7, share = null) {
    const groups = [];
    const walk = (root, rootPath) => {
        const ids = new Map();
        const queue = [], paths = [], nodes = [];
        const visit = (v, path) => {
            let id = ids.get(v);
            if (id === undefined) {
                id = share ? share.idOf(v) : queue.length;
                ids.set(v, id);
                queue.push(v);
                paths.push(path);
            }
            return id;
        };
        visit(root, rootPath);
        for (let at = 0; at < queue.length; at++) {
            const obj = queue[at], path = paths[at];
            const ref = (v, key) => (v === null || typeof v !== 'object') ? v : { ref: visit(v, [...path, key]) };
            const type = obj.constructor.name;
            let node;
            if (TYPED[type]) {
                if (obj.byteLength !== obj.buffer.byteLength) throw new Error(`State: view at ${path.join('.')}`);
                if (share) { nodes.push(share.memory(obj, type, path)); continue; }
                node = { type, path, data: obj.slice() };
            } else if (share && type === 'FloppyImage' && obj !== root) {
                // A disk is walked again only after a write to it.
                let kept = share.disks.get(obj);
                if (!kept || kept.revision !== obj.revision || kept.dirty !== obj.dirty) {
                    kept = { revision: obj.revision, dirty: obj.dirty, ...walk(obj, path) };
                    share.disks.set(obj, kept);
                }
                groups.push(kept.nodes);
                continue;
            } else if (Array.isArray(obj)) {
                node = { type, items: obj.map((v, i) => ref(v, i)) };
            } else if (obj instanceof Set) {
                node = { type, items: [...obj] };
            } else if (obj instanceof Map) {
                node = { type, items: [...obj].map(([k, v], i) => [k, ref(v, i)]) };
            } else {
                const props = {};
                for (const k of stateKeys(fm7, obj)) props[k] = ref(obj[k], k);
                node = { type, path, props };
            }
            node.id = ids.get(obj);
            nodes.push(node);
        }
        return { nodes, objects: queue };
    };
    if (share) share.added = 0;
    const { nodes } = walk(fm7, []);
    return { version: STATE_VERSION, model: fm7._model, nodes, groups };
}

/**
 * Put a state back. The machine is not changed when this throws.
 * @param {FM7} fm7   a machine with the ROMs of the state loaded
 * @param {object} state   from captureState()
 * @param {StateShare} [share]  the share the state was taken with
 */
export function restoreState(fm7, state, share = null) {
    if (!state || state.version !== STATE_VERSION) throw new Error('State: unknown version');
    const { model } = state;
    // By id; a disk group may repeat a node of the main list.
    const byId = new Map();
    const objects = new Map();
    const groups = new Set(state.groups);
    // A disk that still is as it was in the state stays where it is.
    if (share) {
        for (const image of new Set([...fm7.fdc.disks, ...fm7.fdc.diskSlots.flat()])) {
            const kept = image && share.disks.get(image);
            if (!kept || !groups.has(kept.nodes) || kept.revision !== image.revision || kept.dirty !== image.dirty) continue;
            groups.delete(kept.nodes);
            kept.nodes.forEach((n, i) => objects.set(n.id, kept.objects[i]));
        }
    }
    for (const list of [state.nodes, ...groups]) {
        list.forEach((n, i) => {
            const id = n.id === undefined ? i : n.id;
            if (!byId.has(id) && !objects.has(id)) byId.set(id, n);
        });
    }

    // Find or make the object of every node before anything is written.
    const at = (path) => {
        let v = fm7;
        for (const k of path) { if (v === null || typeof v !== 'object') return null; v = v[k]; }
        return v;
    };
    const taken = new Set();
    const findObject = ({ type, path, data, length }) => {
        if (type === 'Object') return {};
        if (type === 'Array') return [];
        if (type === 'Set') return new Set();
        if (type === 'Map') return new Map();
        if (type === 'FloppyImage') return new FloppyImage();
        const live = at(path);
        if (TYPED[type]) {
            const size = data ? data.length : length;
            const fits = live && live.constructor === TYPED[type] && live.length === size
                && live.byteLength === live.buffer.byteLength && path[1] !== 'disks' && !taken.has(live);
            if (fits) { taken.add(live); return live; }
            return new TYPED[type](size);
        }
        if (path.length === 0) return fm7;
        if (!live || live.constructor.name !== type || taken.has(live)) {
            throw new Error(`State: no ${type} at ${path.join('.')}`);
        }
        taken.add(live);
        return live;
    };
    for (const [id, node] of byId) objects.set(id, findObject(node));

    if (fm7._model !== model) {
        fm7.setMachineType(model);   // replaces _physicalRam, which the state then sets
    }

    const val = (v) => (v !== null && typeof v === 'object') ? objects.get(v.ref) : v;
    byId.forEach((node, id) => {
        const obj = objects.get(id);
        if (share) {
            share.ids.set(obj, id);
            if (TYPED[node.type]) share.memories.set(obj, node);
        }
        if (node.data) obj.set(node.data);
        else if (node.pages) node.pages.forEach((p, i) => bytesOf(obj).set(p, i * PAGE));
        else if (node.type === 'Array') for (const v of node.items) obj.push(val(v));
        else if (node.type === 'Set') for (const v of node.items) obj.add(v);
        else if (node.type === 'Map') for (const [k, v] of node.items) obj.set(k, val(v));
        else {
            if (node.type !== 'Object') {
                for (const k of stateKeys(fm7, obj)) if (!(k in node.props)) obj[k] = undefined;
            }
            for (const k in node.props) {
                if (typeof obj[k] !== 'function') obj[k] = val(node.props[k]);   // keep host callbacks
            }
        }
    });

    if (share) {
        for (const group of groups) {
            const image = objects.get(group[0].id);
            share.disks.set(image, { revision: image.revision, dirty: image.dirty, nodes: group,
                objects: group.map((n) => objects.get(n.id)) });
        }
    }

    // Work out again what follows from the state.
    fm7._selectBusCycleLengths();
    fm7._refreshMainPages();
    fm7._refreshSubPages();
    const d = fm7.display;
    d._fullDirty = true;
    d._analogDirty = true;
    d._lastBlank = false;
    fm7.psg._sampleLen = 0;
    fm7.opn._sampleLen = 0;
    fm7.opn._pendingSamples = 0;
    // Hand the buzzer to the host again.
    const sounding = fm7._buzzerSounding;
    fm7.buzzerOutput(false);
    if (sounding) fm7.buzzerOutput(true);
}
