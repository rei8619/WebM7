// Sound of the machine and of a MIDI module, in time with each other.
import { MidiState, SILENCE } from './midistate.js';
export const RATE = 44100;
const TARGET = 2600;    // samples kept ahead, about 60 ms, unless the user chose another number

export class Sound {
    constructor(base) {
        this._base = base;
        this.context = null;
        this.node = null;
        this.level = 0;             // samples waiting in the worklet
        this.dry = 0;               // how often it had none
        this.lateMidi = this.midiBreaks = 0;    // the module came too late, and: while a game ran
        this.midiLoad = 0;          // percent of the time that the module needs, the worst of late
        this.midiAt = -1e9;         // when the game last sent something to it
        this.breaks = 0;            // the same, while a game ran
        this.idle = true;           // the page sends nothing now, and knows it
        this.extra = 0;             // more samples ahead than the target, after a break
        this._grown = 0;
        this.at = 0;                // number of the next sample
        this.midi = new MidiState();
        this.worker = null;
        this.module = '';           // name of the sound module in use
        this.onModule = null;       // (name | null while starting, error)
        this.onSlow = null;
        this.volumes = [1, 1];
        this.target = TARGET;
        this.tone = {};             // { cut: Hz of the low-pass or 0, width: 1 = as it is }
        this.moduleOptions = {};    // what synth-worker.js knows as options
        this._reports = this._seen = 0;     // of the player: it is alive
        this._still = 0;            // seconds without one
        this._rest = 0;             // samples until the module may rest
        this._phase = 0;
        this._last = [0, 0];
    }

    /** On every tap and key. An iPhone may leave the sound stopped, or running without going on: then make it anew. */
    tap() {
        const c = this.context;
        if (!c) return this.start();
        // Not while the player is still being loaded: every tap would start that again.
        if (this._still > (!this.node ? 10 : c.state === 'running' ? 1 : 3)) {
            this._still = 0;
            this.context = this.node = null;
            this.level = 0;
            c.close().catch(() => {});
            const started = this.start();
            if (this._choice) this.openModule(this._choice);    // its line to the old player is gone
            return started;
        }
        return this.running ? Promise.resolve() : this.start();
    }
    /**
     * On every picture, `dt` seconds after the last one: does the player still ask for more?
     * Time in which the page itself stood still does not count. false = it is silent.
     */
    watch(dt) {
        if (this._reports !== this._seen) { this._seen = this._reports; this._still = 0; return true; }
        const before = this._still;
        this._still += Math.min(dt, 0.1);
        // Without a tap a phone may refuse this, but after a call or a dialog it often does not.
        if (this.context && this.context.state !== 'running' && Math.floor(before) !== Math.floor(this._still)) this.context.resume().catch(() => {});
        return this._still < 1.5;
    }
    /** Wait until the sound really comes out, so that nothing of a first tune is lost, but not for long. */
    async ready(ms = 1500) {
        if (!this.context) return;
        const seen = this._reports, end = performance.now() + ms;
        while (this._reports === seen && performance.now() < end) await new Promise((r) => setTimeout(r, 20));
    }
    /** Call it from a tap or a key: phones allow sound only then. */
    async start() {
        if (!this.context) {
            if (navigator.audioSession) navigator.audioSession.type = 'playback';      // iPhone: also with the silent switch on
            const AC = window.AudioContext || window.webkitAudioContext;
            this.context = new AC({ sampleRate: RATE, latencyHint: 'interactive' });
            const { context } = this;
            this._ready = this._setUp().catch((e) => {
                if (context !== this.context) return;       // given up for a new one
                this.context = null;                        // the next tap tries again
                context.close().catch(() => {});
                throw e;
            });
        }
        const wake = this.running ? null : this.context.resume().catch(() => {});
        await this._ready;
        await wake;
    }
    async _setUp() {
        const { context } = this;
        await context.audioWorklet.addModule(new URL('audio-worklet.js?v=5', this._base));
        if (context !== this.context) return;
        this.node = new AudioWorkletNode(context, 'player98', { numberOfInputs: 0, outputChannelCount: [2] });
        this.dry = this.lateMidi = 0;
        this.node.port.onmessage = ({ data }) => this._report(data);
        this.node.connect(context.destination);
        this.setVolumes(...this.volumes);
        this.setQuality(this.target, this.tone);
        if (this._waiting) { this.node.port.postMessage({ port: this._waiting }, [this._waiting]); this._waiting = null; }
    }
    _report([level, dry, lateMidi]) {
        this.level = level;
        this._reports++;
        // Where the sound broke, keep more ahead for a while; go back in small steps.
        const now = performance.now(), broke = dry !== this.dry, late = lateMidi !== this.lateMidi;
        this.dry = dry;
        this.lateMidi = lateMidi;
        if (broke || late) {
            if (this.idle) return;
            if (broke) this.breaks++; else this.midiBreaks++;
            if (now - this._grown > 300) this._extend(Math.min(2600, this.extra + 900));
            this._grown = now;
        } else if (this.extra && now - this._grown > 60000) { this._extend(Math.max(0, this.extra - 450)); this._grown = now - 50000; }
    }
    _extend(extra) {
        this.extra = extra;
        if (this.node) this.node.port.postMessage({ target: this.target + extra });
    }
    get running() { return !!this.context && this.context.state === 'running' && !!this.node; }
    /** It played once on this page, and: it asked for more at the last picture. */
    get heard() { return this._reports > 0; }
    get alive() { return this._still === 0; }
    pause() { this._still = 0.001; this._seen = this._reports; if (this.context && this.context.state === 'running') this.context.suspend(); }
    setVolumes(main, midi) {
        this.volumes = [main, midi];
        if (this.node) this.node.port.postMessage({ gain: [main, midi] });
    }

    setQuality(target, tone) {
        this.target = target;
        this.tone = tone;
        if (this.node) this.node.port.postMessage({ target: target + this.extra, tone });
    }
    setModuleOptions(options) {
        const again = options.analog !== this.moduleOptions.analog;       // that one starts the module anew
        this.moduleOptions = options;
        if (this.worker) this.worker.postMessage({ type: 'options', options });
        if (again) this.restoreModule(true);
    }

    /** How much faster to run to keep the sound going: about -0.02 .. 0.05. */
    get correction() {
        if (!this.running) return 0;
        const want = this.target + this.extra, e = (want - this.level) / want;
        return Math.max(-0.03, Math.min(0.08, e * 0.05));
    }

    /** One frame of the machine at `speed`. */
    frame(pcm, midi, speed) {
        for (const e of midi) this.midi.feed(e & 255);
        const out = speed === 1 ? new Int16Array(pcm) : this._resample(pcm, speed);
        const count = out.length / 2;
        // A game without MIDI must not pay for the module.
        if (midi.length) { this._rest = Infinity; this.midiAt = performance.now(); }
        if (this.worker && this.module && this._rest > 0) {
            this._rest -= count;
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
        const worker = this.worker = new Worker(new URL('synth-worker.js?v=4', this._base), { type: 'module' });
        worker.onmessage = ({ data }) => {
            if (worker !== this.worker) return;
            if (data.type === 'opened') {
                this.module = data.name;
                if (data.name) this.restoreModule(true);
                if (this.onModule) this.onModule(data.name);
            } else if (data.type === 'missed') { if (!this.idle) this.midiBreaks++; }
            else if (data.type === 'load') this.midiLoad = data.percent;
            else if (data.type === 'slow') { if (this.onSlow) this.onSlow(); }
            else if (data.type === 'error') { this.module = ''; if (this.onModule) this.onModule('', data.text); }
        };
        worker.onerror = (e) => { if (worker === this.worker) { this.module = ''; if (this.onModule) this.onModule('', e.message || 'worker'); } };
        const { port1, port2 } = new MessageChannel();
        if (this.node) this.node.port.postMessage({ port: port1 }, [port1]); else this._waiting = port1;
        worker.postMessage({ type: 'open', ...choice, options: this.moduleOptions, port: port2 }, [port2]);
        this._told = null;
    }
    /** Bring the module to what `this.midi` says. */
    restoreModule(fresh = false) {
        if (!this.worker || !this.module) return;
        this._rest = Infinity;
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
        this._rest = RATE * 5;
        const { sysex, sysexBytes } = this.midi;
        this.midi.clear();
        this.midi.sysex = sysex;
        this.midi.sysexBytes = sysexBytes;
    }
}

/** What each file is: [{ core, text } | null]. */
export function identifyRoms(base, files) {
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('synth-worker.js?v=4', base), { type: 'module' });
        worker.onmessage = ({ data }) => { worker.terminate(); if (data.type === 'identified') resolve(data.result); else reject(new Error(data.text)); };
        worker.onerror = (e) => { worker.terminate(); reject(new Error(e.message || 'worker')); };
        worker.postMessage({ type: 'identify', files });
    });
}
