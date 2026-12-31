// Sound of the machine and of a MIDI module, in time with each other.
import { MidiState, SILENCE } from './midistate.js';
export const RATE = 44100;
const TARGET = 2600;    // samples kept ahead, about 60 ms

export class Sound {
    constructor(base) {
        this._base = base;
        this.context = null;
        this.node = null;
        this.level = 0;             // samples waiting in the worklet
        this.at = 0;                // number of the next sample
        this.midi = new MidiState();
        this.worker = null;
        this.module = '';           // name of the sound module in use
        this.onModule = null;       // (name | null while starting, error)
        this.onSlow = null;
        this.volumes = [1, 1];
        this._phase = 0;
        this._last = [0, 0];
    }

    /** On every tap and key. An iPhone may leave the sound stopped, or running without going on: then make it anew. */
    tap() {
        const c = this.context, now = performance.now();
        if (!c) return this.start();
        const m = this._mark;
        if (m && now - m.since > 1000 && c.currentTime === m.time) {
            this._mark = null;
            this.context = this.node = null;
            this.level = 0;
            c.close().catch(() => {});
            const started = this.start();
            if (this._choice) this.openModule(this._choice);    // its line to the old player is gone
            return started;
        }
        if (!m || c.currentTime !== m.time) this._mark = { since: now, time: c.currentTime };
        return this.running ? Promise.resolve() : this.start();
    }
    /** Call it from a tap or a key: phones allow sound only then. */
    async start() {
        if (!this.context) {
            if (navigator.audioSession) navigator.audioSession.type = 'playback';      // iPhone: also with the silent switch on
            const AC = window.AudioContext || window.webkitAudioContext;
            this.context = new AC({ sampleRate: RATE, latencyHint: 'interactive' });
            this._ready = this._setUp();
        }
        const wake = this.running ? null : this.context.resume();
        await this._ready;
        await wake;
    }
    async _setUp() {
        const { context } = this;
        await context.audioWorklet.addModule(new URL('audio-worklet.js?v=2', this._base));
        if (context !== this.context) return;
        this.node = new AudioWorkletNode(context, 'player98', { numberOfInputs: 0, outputChannelCount: [2] });
        this.node.port.onmessage = ({ data }) => { this.level = data; };
        this.node.connect(context.destination);
        this.setVolumes(...this.volumes);
        if (this._waiting) { this.node.port.postMessage({ port: this._waiting }, [this._waiting]); this._waiting = null; }
    }
    get running() { return !!this.context && this.context.state === 'running' && !!this.node; }
    pause() { this._mark = null; if (this.context && this.context.state === 'running') this.context.suspend(); }
    setVolumes(main, midi) {
        this.volumes = [main, midi];
        if (this.node) this.node.port.postMessage({ gain: [main, midi] });
    }

    /** How much faster to run to keep the sound going: about -0.02 .. 0.05. */
    get correction() {
        if (!this.running) return 0;
        const e = (TARGET - this.level) / TARGET;
        return Math.max(-0.03, Math.min(0.08, e * 0.05));
    }

    /** One frame of the machine at `speed`. */
    frame(pcm, midi, speed) {
        for (const e of midi) this.midi.feed(e & 255);
        const out = speed === 1 ? new Int16Array(pcm) : this._resample(pcm, speed);
        const count = out.length / 2;
        if (this.worker && this.module) {
            const events = speed === 1 ? midi : midi.map((e) => ((((e >>> 8) / speed) | 0) << 8) | (e & 255));
            this.worker.postMessage({ type: 'frame', at: this.at, count, events, sent: Date.now(), heard: this.running });
        }
        // Nothing may pile up in front of a player that stands still.
        if (this.running) this.node.port.postMessage({ pcm: out, at: this.at }, [out.buffer]);
        this.at += count;
    }
    _resample(pcm, speed) {
        const n = pcm.length / 2;
        const out = [];
        for (; this._phase < n; this._phase += speed) {
            const i = Math.floor(this._phase), f = this._phase - i;
            for (let c = 0; c < 2; c++) {
                const a = i ? pcm[(i - 1) * 2 + c] : this._last[c];
                out.push(a + (pcm[i * 2 + c] - a) * f);
            }
        }
        this._phase -= n;
        if (n) this._last = [pcm[n * 2 - 2], pcm[n * 2 - 1]];
        return Int16Array.from(out);
    }

    // ---- the sound module

    /** @param {{ core: string, kind: number, roms: object[] } | null} choice */
    openModule(choice) {
        if (this.worker) this.worker.terminate();
        this.worker = null;
        this.module = '';
        this._choice = choice;
        if (!choice) { if (this.onModule) this.onModule(''); return; }
        if (this.onModule) this.onModule(null);
        const worker = this.worker = new Worker(new URL('synth-worker.js?v=2', this._base), { type: 'module' });
        worker.onmessage = ({ data }) => {
            if (worker !== this.worker) return;
            if (data.type === 'opened') {
                this.module = data.name;
                if (data.name) this.restoreModule(true);
                if (this.onModule) this.onModule(data.name);
            } else if (data.type === 'slow') { if (this.onSlow) this.onSlow(); }
            else if (data.type === 'error') { this.module = ''; if (this.onModule) this.onModule('', data.text); }
        };
        worker.onerror = (e) => { if (worker === this.worker) { this.module = ''; if (this.onModule) this.onModule('', e.message || 'worker'); } };
        const { port1, port2 } = new MessageChannel();
        if (this.node) this.node.port.postMessage({ port: port1 }, [port1]); else this._waiting = port1;
        worker.postMessage({ type: 'open', ...choice, port: port2 }, [port2]);
        this._told = null;
    }
    /** Bring the module to what `this.midi` says. */
    restoreModule(fresh = false) {
        if (!this.worker || !this.module) return;
        const { sysex } = this.midi;
        const told = this._told;
        // The settings by SysEx only when they are others than before: it takes time.
        const reset = !fresh && (!told || told.size !== sysex.size || [...sysex].some(([k, v]) => told.get(k) !== v));
        const bytes = this.midi.bytes({ sysex: fresh || reset });
        const all = new Uint8Array(SILENCE.length + bytes.length);
        all.set(SILENCE);
        all.set(bytes, SILENCE.length);
        this.worker.postMessage({ type: 'restore', reset, bytes: all });
    }
    /** Before going back in time: what the module has now, then silence. */
    hushModule() {
        this._told = this.midi.sysex;
        if (this.worker && this.module) this.worker.postMessage({ type: 'restore', reset: false, bytes: SILENCE });
    }
    /** The machine was switched on again. The module keeps its settings, as a real one does. */
    machineReset() {
        this.hushModule();
        const { sysex, sysexBytes } = this.midi;
        this.midi.clear();
        this.midi.sysex = sysex;
        this.midi.sysexBytes = sysexBytes;
    }
}

/** What each file is: [{ core, text } | null]. */
export function identifyRoms(base, files) {
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('synth-worker.js?v=2', base), { type: 'module' });
        worker.onmessage = ({ data }) => { worker.terminate(); if (data.type === 'identified') resolve(data.result); else reject(new Error(data.text)); };
        worker.onerror = (e) => { worker.terminate(); reject(new Error(e.message || 'worker')); };
        worker.postMessage({ type: 'identify', files });
    });
}
