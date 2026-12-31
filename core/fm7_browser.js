// SPDX-License-Identifier: MIT
// Copyright (c) 2026 7032 / Naomitsu Tsugiiwa
// =============================================================================
// FM7Browser — the FM7 core bound to a browser page.
//
//   Browser APIs handled by this module:
//     - keyboard and focus events of the document / window
//     - the requestAnimationFrame frame loop (start / stop / _frame)
//     - Gamepad API polling
//     - BEEP tone generation on the PSG's AudioContext
//     - audio start / resume on user gesture, FDD sound synthesiser
//     - FDC log download
//   The emulation itself (memory map, I/O, scheduler, sound generation)
//   lives in the core FM7 class.
// =============================================================================
import { FM7, BUZZER_TONE_HZ } from './fm7.js';
import { WebPSG, WebOPN } from './audio_output.js';
import { MASTER_CLOCK_HZ } from './scheduler.js';
import { DriveNoiseSynth } from './fdd_sound.js';
import { renderToCanvas } from './display_canvas.js';
import { RewindBuffer } from './rewind.js';

export {
    MACHINE_FM7, MACHINE_FM77, MACHINE_FM77AV, MACHINE_FM77AV20,
    MACHINE_FM77AV20EX, MACHINE_FM77AV40, MACHINE_FM77AV40EX,
} from './fm7.js';

/** Selectable emulation speeds (1 = the real machine). */
export const SPEEDS = [0.5, 1, 1.5, 2, 2.5, 3, 4];

// Above x1 a frame is run in slices, so that a slow device drops to the speed
// it can reach instead of falling behind on frames.
const FAST_SLICE_US = 4000;
const FAST_BUDGET_MS = 12;

// Disk at top speed: the most machine time per frame, and how long after the
// last disk command the machine still counts as loading (in the machine's time).
const DISK_FAST_MAX = 32;
const DISK_GAP_SEC = 0.1;

// Rewind: a state every 200 ms, played back one per 50 ms (four times as fast).
const REWIND_TAKE_MS = 200;
const REWIND_STEP_MS = 50;
// A short press goes back at least this many states (2 seconds).
const REWIND_MIN_STEPS = 10;

export class FM7Browser extends FM7 {
    /**
     * @param {object} [parts] - see FM7. Defaults to WebPSG / WebOPN
     *   (Web Audio output) and a DriveNoiseSynth.
     */
    constructor(parts = {}) {
        super({
            psg:      parts.psg || new WebPSG(),
            opn:      parts.opn || new WebOPN(),
            driveNoise: (parts.driveNoise !== undefined) ? parts.driveNoise : new DriveNoiseSynth(),
        });

        // Buzzer tone (Web Audio nodes on the PSG's context)
        this._toneOsc = null;
        this._toneGain = null;

        // Frame loop state
        this._animFrameId = null;
        this._canvas      = null;
        this._fpsCounter  = 0;
        this._fpsTime     = 0;
        this._lastFrameTime = 0;

        // Emulation speed: the one asked for, and the one measured over the
        // last second (null until measured)
        this._speed         = 1;
        this._measuredSpeed = null;
        this._speedSimUs    = 0;

        // Rewind
        this.rewindBuffer = new RewindBuffer(this);
        this._rewinding   = false;
        this._rewindMs    = 0;      // since the last state taken or played
        this._rewindSteps = 0;      // states gone back since the button went down
        // Called with (seconds gone back, true at the oldest state), and null at the end.
        this.onRewind     = null;

        // Joystick lines of the on-screen pad (active low), added to connector 1
        this.touchPadLines = 0xFF;
        // The same for the external controller whose buttons the user assigned
        // (mappedPad: its Gamepad index, see core/pads.js). It acts on the
        // connector it is assigned to, or on connector 1.
        this.extPadLines  = 0xFF;
        this.mappedPad    = null;
        // Kept still by the page (a menu is open): start() waits for the end of it
        this._held = false;
        // Run as fast as the device can while the disk is at work
        this.diskTurbo = false;
        this._diskSeen = -Infinity; // clock of the machine when it last was
        this._diskFast = false;
        // Called with the machine's clock before every frame of the machine;
        // true when it has to be on time at more than x1 as well.
        this.onMachineFrame = null;
        // What wakeAudio() saw of each AudioContext the last time
        this._audioSeen   = new WeakMap();

        this._wireBrowserKeyboard();
        this._wireGamepad();
    }

    // =========================================================================
    // Keyboard / focus events
    // =========================================================================

    /**
     * Bind keyboard / focus events of the page to the machine.
     * The core handles encoder wiring and exposes pressBreak() /
     * releaseBreak() for hosts without a physical BREAK key.
     */
    _wireBrowserKeyboard() {
        // Bind keyboard events to document
        // The configurable BREAK key is checked first; other keys go to the keyboard encoder.
        this._keyDownHandler = (e) => {
            if (this._breakKeyCodes.includes(e.code)) {
                e.preventDefault();
                if (e.repeat) {
                    // Auto-repeat: FIRQ only; the make code is sent once.
                    this._breakKey = true;
                    this.mainCPU.firq();
                } else {
                    this.pressBreak();
                }
                return;
            }
            this.keyboard.keyDown(e);
        };
        this._keyUpHandler = (e) => {
            if (this._breakKeyCodes.includes(e.code)) {
                e.preventDefault();
                this.releaseBreak();
                return;
            }
            this.keyboard.keyUp(e);
        };
        document.addEventListener('keydown', this._keyDownHandler);
        document.addEventListener('keyup', this._keyUpHandler);

        // Release held keys on focus loss; toggle states are preserved.
        this._blurHandler = () => {
            this.keyboard.releaseAllHeld();
            this._breakKey = false;
        };
        this._visHandler = () => {
            if (document.hidden) this._blurHandler();
        };
        window.addEventListener('blur', this._blurHandler);
        document.addEventListener('visibilitychange', this._visHandler);
    }

    // =========================================================================
    // Audio start
    // =========================================================================

    /**
     * Start or resume the sound. Phones allow it only inside a user gesture
     * (the end of a touch, a click, a key), so the host calls this from every
     * one: the power switch turns the machine on only after some waiting,
     * and the system can take the sound away at any time.
     *
     * @param {boolean} gesture - false when called outside a gesture
     */
    wakeAudio(gesture = true) {
        // iOS: sound also with the ring switch on silent
        if (navigator.audioSession && navigator.audioSession.type !== 'playback') {
            try { navigator.audioSession.type = 'playback'; } catch (e) { /* not supported */ }
        }
        if (!gesture && !this.psg._audioCtx) return;
        for (const chip of [this.psg, this.opn]) {
            if (gesture && this._audioIsStuck(chip._audioCtx)) {
                if (chip === this.psg) this._toneOff();
                chip.stopAudio();
            }
            if (!chip._audioCtx) chip.startAudio();
            chip.resumeAudio();
        }
        // The drive sound may have made a context of its own while the
        // machine was off: use one for all.
        this.driveNoise.useContext(this.psg._audioCtx);
    }

    /**
     * True for a context that has to be replaced: it stayed silent though an
     * earlier gesture resumed it, or it says it runs while its clock stands.
     */
    _audioIsStuck(ctx) {
        if (!ctx) return false;
        if (ctx.state === 'closed') return true;
        const now = performance.now();
        const running = ctx.state === 'running';
        const seen = this._audioSeen.get(ctx);
        if (!seen || seen.running !== running || seen.time !== ctx.currentTime) {
            this._audioSeen.set(ctx, { running, time: ctx.currentTime, at: now });
            return false;
        }
        return now - seen.at > 1000;
    }

    /** True while the machine runs but the browser holds the sound back. */
    get audioBlocked() {
        const ctx = this.psg._audioCtx;
        return this._running && (!ctx || ctx.state !== 'running');
    }

    // =========================================================================
    // Emulation Loop (requestAnimationFrame)
    // =========================================================================

    /**
     * Start the emulation loop.
     * @param {HTMLCanvasElement} canvas - Canvas element for display output
     */
    start(canvas) {
        if (this._running || this._held) return;

        this._canvas = canvas || this._canvas;
        this._running = true;
        this._fpsTime = performance.now();
        this._fpsCounter = 0;
        this._speedSimUs = 0;
        this._measuredSpeed = null;

        // Start audio on emulation start (user gesture context)
        if (!this.psg._audioCtx) {
            this.psg.startAudio();
        } else {
            this.psg.resumeAudio();
        }
        if (!this.opn._audioCtx) {
            this.opn.startAudio();
        } else {
            this.opn.resumeAudio();
        }
        this.driveNoise.init(this.psg._audioCtx);

        // Bind frame method
        this._boundFrame = () => this._frame();
        this._animFrameId = requestAnimationFrame(this._boundFrame);

        console.log('FM-7 emulation started');
    }

    /**
     * Stop the emulation loop.
     */
    stop() {
        if (!this._running) return;

        this._running = false;
        if (this._animFrameId !== null) {
            cancelAnimationFrame(this._animFrameId);
            this._animFrameId = null;
        }

        if (this._diskFast) this._setDiskFast(false);

        // Silence the buzzer while stopped; the next change of the buzzer
        // state starts it again.
        this._toneOff();
        this._buzzerSounding = false;

        // Final UI update
        if (this._frameCallback) this._frameCallback();

        console.log('FM-7 emulation stopped');
    }

    /** Set the emulation speed (one of SPEEDS). Takes effect immediately. */
    setSpeed(speed) {
        if (!SPEEDS.includes(speed)) return;
        this._speed = speed;
        this._speedSimUs = 0;
        this._measuredSpeed = null;
        this._fpsCounter = 0;
        this._fpsTime = performance.now();
        // The sound follows the speed, like a tape played faster or slower.
        this.psg.setPlaybackRate(speed);
        this.opn.setPlaybackRate(speed);
        if (this._toneOsc) this._toneOsc.frequency.value = BUZZER_TONE_HZ * speed;
    }

    get speed() { return this._speed; }

    /** Go back in time while on; the machine runs on from there when off. */
    setRewinding(on) {
        if (this._rewinding === !!on) return;
        this._rewinding = !!on;
        this._rewindMs = on ? REWIND_STEP_MS : 0;
        if (on) {
            this._rewindSteps = 0;
            this.buzzerOutput(false);
        } else {
            while (this._running && this._rewindSteps < REWIND_MIN_STEPS && this._rewindOnce());
            if (this.onRewind) this.onRewind(null);
            this.buzzerOutput(this._buzzerSounding);
            // Keys held at that time are not held now.
            this.keyboard.releaseAllHeld();
            this._breakKey = false;
        }
    }

    reset() {
        super.reset();
        if (this.rewindBuffer) this.rewindBuffer.clear();
    }

    /** One frame of going back. */
    _rewindFrame(elapsedMs) {
        this._rewindMs += elapsedMs;
        if (this._rewindMs < REWIND_STEP_MS) return;
        this._rewindMs = 0;
        this._rewindOnce();
        this.buzzerOutput(false);
    }

    /** Go back by one state; false when this was the oldest one. */
    _rewindOnce() {
        const more = this.rewindBuffer.length > 1;
        if (this.rewindBuffer.stepBack() && more) this._rewindSteps++;
        if (this.onRewind) this.onRewind(this._rewindSteps * REWIND_TAKE_MS / 1000, !more);
        return more;
    }

    /** Take a state for rewinding when it is time. */
    _takeForRewind(elapsedMs) {
        if (this.halted) return;
        this._rewindMs += elapsedMs;
        if (this._rewindMs < REWIND_TAKE_MS) return;
        this._rewindMs = 0;
        this.rewindBuffer.push();
    }

    /** Speed reached over the last second, or null while not measured. */
    get measuredSpeed() { return this._measuredSpeed; }

    /** Keep the machine still. The host calls start() again after the end. */
    setHeld(on) {
        this._held = on;
        if (on) this.stop();
    }

    /** True while the disk controller works on a command, and shortly after. */
    _diskAtWork() {
        const now = this.scheduler.elapsedTicks;
        if (this.fdc.busy) this._diskSeen = now;
        const since = now - this._diskSeen;
        return since >= 0 && since < DISK_GAP_SEC * MASTER_CLOCK_HZ;
    }

    /** The chips would only stutter while the machine rushes: keep them silent. */
    _setDiskFast(on) {
        this._diskFast = on;
        this.psg.mute(on);
        this.opn.mute(on);
    }

    /** One frame at top speed; back to the selected speed when the disk is done. */
    _runWhileDisk(simMs) {
        const base = Math.round(simMs * 1000);
        const normal = Math.round(base * this._speed);
        const deadline = performance.now() + FAST_BUDGET_MS;
        let done = 0;
        while (done < base * DISK_FAST_MAX && !this.halted) {
            if (done >= normal && !this._diskAtWork()) break;
            if (done >= Math.min(base, normal) && performance.now() >= deadline) break;
            if (this.onMachineFrame) this.onMachineFrame(this.scheduler.elapsedTicks);
            this._diskAtWork();
            this.scheduler.runFor(FAST_SLICE_US);
            done += FAST_SLICE_US;
        }
        // Not counted as more than asked for: the speed display is about the selected one.
        this._speedSimUs += Math.min(done, normal);
    }

    /** Run `us` microseconds, in steps when the pads want to be on time. */
    _runInFrames(us, whole) {
        let left = us;
        while (left > 0) {
            const steps = this.onMachineFrame && this.onMachineFrame(this.scheduler.elapsedTicks);
            const slice = steps && !whole ? Math.min(FAST_SLICE_US, left) : left;
            this.scheduler.runFor(slice);
            left -= slice;
        }
    }

    /**
     * Run one frame faster than the real machine. The part that keeps x1 is
     * always run; the rest stops when the frame's time budget is used up.
     * @returns {number} microseconds asked of the scheduler
     */
    _runFast(simMs, speed) {
        const base = Math.round(simMs * 1000);
        const goal = Math.round(base * speed);
        const deadline = performance.now() + FAST_BUDGET_MS;
        let done = 0;
        while (done < goal && !this.halted) {
            const slice = Math.min(FAST_SLICE_US, goal - done);
            if (this.onMachineFrame) this.onMachineFrame(this.scheduler.elapsedTicks);
            this.scheduler.runFor(slice);
            done += slice;
            if (done >= base && performance.now() >= deadline) break;
        }
        return done;
    }

    /**
     * Execute a single emulation frame.
     * Called by requestAnimationFrame. Paced by wall-clock time so the
     * emulation speed stays the same across display refresh rates.
     */
    _frame() {
        if (!this._running) return;

        const now = performance.now();
        const elapsed = now - this._lastFrameTime;
        if (elapsed < 15.5) {
            this._animFrameId = requestAnimationFrame(this._boundFrame);
            return;
        }
        // Clamp to avoid huge catch-up after tab suspension or pauses.
        const simMs = Math.min(elapsed, 50);
        this._lastFrameTime = now;

        // Poll gamepads for joystick input
        this._readPads();

        // Run scheduler for the clamped interval, accelerated while a tape
        // is loaded and its motor is on.
        const cmtTurbo = (this.cmt.motor && this.cmt.loaded) ? 50 : 1;
        try {
            const diskFast = this.diskTurbo && !this._rewinding && cmtTurbo === 1 && this._diskAtWork();
            if (diskFast !== this._diskFast) this._setDiskFast(diskFast);
            if (this._rewinding) {
                this._rewindFrame(simMs);
            } else if (diskFast) {
                this._runWhileDisk(simMs);
            } else if (cmtTurbo > 1 || this._speed <= 1) {
                // The tape speed-up does not add to the selected speed.
                const us = Math.round(simMs * 1000 * (cmtTurbo > 1 ? cmtTurbo : this._speed));
                this._runInFrames(us, cmtTurbo > 1);
                this._speedSimUs += us;
            } else {
                this._speedSimUs += this._runFast(simMs, this._speed);
            }
            if (!this._rewinding) this._takeForRewind(simMs);
        } catch (e) {
            console.error('Emulation error:', e);
            this.stop();
            return;
        }
        // Render display to canvas (through the canvas frame sink)
        if (this._canvas) {
            renderToCanvas(this.display, this._canvas);
        }

        // FPS calculation (reuse 'now' from frame limiter above)
        this._fpsCounter++;
        if (now - this._fpsTime >= 1000) {
            this._currentFPS = this._fpsCounter;
            this._fpsCounter = 0;
            this._measuredSpeed = this._speedSimUs / 1000 / (now - this._fpsTime);
            this._speedSimUs = 0;
            this._fpsTime = now;
        }

        // Per-frame callback (UI status update etc.)
        if (this._frameCallback) this._frameCallback();

        // Schedule next frame
        this._animFrameId = requestAnimationFrame(this._boundFrame);
    }

    // =========================================================================
    // Gamepad Polling
    // =========================================================================

    /** Set up gamepad connection event tracking. */
    _wireGamepad() {
        this._gamepadHandler = (e) => {
            console.log('Gamepad connected:', e.gamepad.id);
        };
        window.addEventListener('gamepadconnected', this._gamepadHandler);
    }

    /** Read a single gamepad into an FM-7 joystick state byte (active low). */
    _readGamepadState(gp) {
        let state = 0xFF;
        const deadzone = 0.3;
        const ax0 = gp.axes[0] || 0;
        const ax1 = gp.axes[1] || 0;
        if (ax1 < -deadzone || (gp.buttons[12] && gp.buttons[12].pressed)) state &= ~0x01;
        if (ax1 >  deadzone || (gp.buttons[13] && gp.buttons[13].pressed)) state &= ~0x02;
        if (ax0 < -deadzone || (gp.buttons[14] && gp.buttons[14].pressed)) state &= ~0x04;
        if (ax0 >  deadzone || (gp.buttons[15] && gp.buttons[15].pressed)) state &= ~0x08;
        if ((gp.buttons[0] && gp.buttons[0].pressed) ||
            (gp.buttons[2] && gp.buttons[2].pressed)) state &= ~0x10;
        if ((gp.buttons[1] && gp.buttons[1].pressed) ||
            (gp.buttons[3] && gp.buttons[3].pressed)) state &= ~0x20;
        return state;
    }

    /** Poll the Gamepad API into the joystick on each connector. */
    _readPads() {
        const gamepads = navigator.getGamepads ? navigator.getGamepads() : [];
        const mapped = this.mappedPad;
        const mappedPort = mapped !== null && this.joystickHostIndex[1] === mapped
            && this.joystickHostIndex[0] !== mapped ? 1 : 0;
        for (let fmPort = 0; fmPort < 2; fmPort++) {
            const idx = this.joystickHostIndex[fmPort];
            const gp = idx == null || idx === mapped ? null : gamepads[idx];
            let lines = (gp && gp.connected) ? this._readGamepadState(gp) : 0xFF;
            if (fmPort === 0) lines &= this.touchPadLines;
            if (fmPort === mappedPort) lines &= this.extPadLines;
            this.setJoystickState(fmPort, lines);
        }
    }

    // =========================================================================
    // Buzzer tone (Web Audio)
    // =========================================================================

    /** The core switches the buzzer on and off; make or stop the tone. */
    buzzerOutput(on) {
        if (on) this._toneOn();
        else this._toneOff();
    }

    _toneOn() {
        const ctx = this.psg._audioCtx;
        if (!ctx || this._toneOsc) return;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'square';
        osc.frequency.value = BUZZER_TONE_HZ * this._speed;
        // Short ramps keep the edges from clicking.
        gain.gain.setValueAtTime(0, now);
        gain.gain.linearRampToValueAtTime(0.15, now + 0.003);
        osc.connect(gain);
        // Through the PSG volume so the volume slider applies.
        gain.connect(this.psg._gainNode || ctx.destination);
        osc.start(now);
        this._toneOsc = osc;
        this._toneGain = gain;
    }

    _toneOff() {
        const osc = this._toneOsc, gain = this._toneGain;
        this._toneOsc = null;
        this._toneGain = null;
        if (!osc) return;
        const ctx = this.psg._audioCtx;
        if (ctx && gain) {
            const now = ctx.currentTime;
            gain.gain.cancelScheduledValues(now);
            gain.gain.setValueAtTime(gain.gain.value, now);
            gain.gain.linearRampToValueAtTime(0, now + 0.003);
            try { osc.stop(now + 0.005); } catch (e) { /* already stopped */ }
            setTimeout(() => { try { gain.disconnect(); } catch (e) { /* gone */ } }, 10);
        } else {
            try { osc.stop(); } catch (e) { /* already stopped */ }
            osc.disconnect();
        }
    }

    // =========================================================================
    // Debug helpers that need the page
    // =========================================================================

    /** Trigger browser download of the FDC log as a text file. */
    downloadFdcLog(filename = 'webm7_fdc.log') {
        const text = this.fdc.traceText();
        const blob = new Blob([text], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        console.log(`FDC log saved: ${filename} (${this.fdc.trace.length} records)`);
    }

    /**
     * Clean up event listeners.
     */
    destroy() {
        this.stop();
        this.psg.stopAudio();
        this.opn.stopAudio();
        document.removeEventListener('keydown', this._keyDownHandler);
        document.removeEventListener('keyup', this._keyUpHandler);
        if (this._blurHandler) window.removeEventListener('blur', this._blurHandler);
        if (this._visHandler) document.removeEventListener('visibilitychange', this._visHandler);
        if (this._gamepadHandler) {
            window.removeEventListener('gamepadconnected', this._gamepadHandler);
                }
    }
}
