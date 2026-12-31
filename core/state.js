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
`);

// The same for its parts, by the name the machine has for them.
const SKIP_PART = {
    mainCPU: words('readPages writePages longCycleMap'),
    subCPU: words('readPages writePages longCycleMap'),
    display: words('_frame _pixelBuf frameSink _fullDirty _dirtyBands _analogDirty _lastBlank frameCount'),
    fdc: words('trace fastReadMode'),
    keyboard: words('_customMap _jisLayout'),
    psg: words('_audioCtx _workletNode _gainNode _volume _playbackRate _sampleBuf _sampleLen'),
    opn: words('_audioCtx _workletNode _gainNode _volume _playbackRate _sampleBuf _sampleLen _renderTmp _pendingSamples'),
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

/** Take the state. Call it between runs of the scheduler. */
export function captureState(fm7) {
    const ids = new Map([[fm7, 0]]);
    const queue = [fm7];
    const paths = [[]];
    const nodes = [];
    for (let id = 0; id < queue.length; id++) {
        const obj = queue[id], path = paths[id];
        const ref = (v, key) => {
            if (v === null || typeof v !== 'object') return v;
            if (!ids.has(v)) { ids.set(v, queue.length); queue.push(v); paths.push([...path, key]); }
            return { ref: ids.get(v) };
        };
        const type = obj.constructor.name;
        if (TYPED[type]) {
            if (obj.byteLength !== obj.buffer.byteLength) throw new Error(`State: view at ${path.join('.')}`);
            nodes.push({ type, path, data: obj.slice() });
        } else if (Array.isArray(obj)) {
            nodes.push({ type, items: obj.map((v, i) => ref(v, i)) });
        } else if (obj instanceof Set) {
            nodes.push({ type, items: [...obj] });
        } else if (obj instanceof Map) {
            nodes.push({ type, items: [...obj].map(([k, v], i) => [k, ref(v, i)]) });
        } else {
            const props = {};
            for (const k of stateKeys(fm7, obj)) props[k] = ref(obj[k], k);
            nodes.push({ type, path, props });
        }
    }
    return { version: STATE_VERSION, model: fm7._model, nodes };
}

/**
 * Put a state back. The machine is not changed when this throws.
 * @param {FM7} fm7   a machine with the ROMs of the state loaded
 * @param {object} state   from captureState()
 */
export function restoreState(fm7, state) {
    if (!state || state.version !== STATE_VERSION) throw new Error('State: unknown version');
    const { nodes, model } = state;

    // Find or make the object of every node before anything is written.
    const at = (path) => {
        let v = fm7;
        for (const k of path) { if (v === null || typeof v !== 'object') return null; v = v[k]; }
        return v;
    };
    const taken = new Set();
    const objects = nodes.map(({ type, path, data }) => {
        if (type === 'Object') return {};
        if (type === 'Array') return [];
        if (type === 'Set') return new Set();
        if (type === 'Map') return new Map();
        if (type === 'FloppyImage') return new FloppyImage();
        const live = at(path);
        if (TYPED[type]) {
            const fits = live && live.constructor === TYPED[type] && live.length === data.length
                && live.byteLength === live.buffer.byteLength && path[1] !== 'disks' && !taken.has(live);
            if (fits) { taken.add(live); return live; }
            return new TYPED[type](data.length);
        }
        if (path.length === 0) return fm7;
        if (!live || live.constructor.name !== type || taken.has(live)) {
            throw new Error(`State: no ${type} at ${path.join('.')}`);
        }
        taken.add(live);
        return live;
    });

    if (fm7._model !== model) {
        fm7.setMachineType(model);   // replaces _physicalRam, which the state then sets
    }

    const val = (v) => (v !== null && typeof v === 'object') ? objects[v.ref] : v;
    nodes.forEach((node, id) => {
        const obj = objects[id];
        if (node.data) obj.set(node.data);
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
