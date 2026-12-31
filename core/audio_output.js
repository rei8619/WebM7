// SPDX-License-Identifier: MIT
// Copyright (c) 2026 7032 / Naomitsu Tsugiiwa
// =============================================================================
// Web Audio output for the PSG and OPN sound generators.
//
//   WebPSG / WebOPN add the Web Audio setup and lifecycle (startAudio /
//   resumeAudio / stopAudio) on top of the core PSG / OPN classes.
// =============================================================================
import { PSG } from './psg.js';
import { OPN } from './opn.js';

const SAMPLE_RATE = 44100;   // must match the core's sample rate (psg.js / opn.js)

/**
 * Resume a context that does not run. Besides 'suspended', iOS has
 * 'interrupted': after a call, or when the page comes back from behind.
 */
function resumeContext(ctx) {
    if (!ctx || ctx.state === 'running' || ctx.state === 'closed') return;
    const done = ctx.resume();
    if (done) done.catch(() => {});     // refused outside a user gesture
}

export class WebPSG extends PSG {
    /** Silence the output for a while; the volume set stays. */
    mute(on) {
        this._muted = on;
        this.setGain(this._volume);
    }

    setGain(v) {
        super.setGain(v);
        if (this._muted && this._gainNode) this._gainNode.gain.value = 0;
    }

    /**
     * Initialise the AudioContext.  Must be called from a user-gesture
     * handler (click / keydown) to satisfy browser autoplay policy.
     */
    startAudio() {
        if (this._audioCtx) return;

        try {
            const AC = window.AudioContext || window.webkitAudioContext;
            this._audioCtx = new AC({ sampleRate: SAMPLE_RATE });

            // GainNode for volume control
            this._gainNode = this._audioCtx.createGain();
            this._gainNode.gain.value = this._volume;
            this._gainNode.connect(this._audioCtx.destination);

            // Connect the audio output once the worklet module has loaded.
            this._audioCtx.audioWorklet
                .addModule(new URL('./audio-worklet-processor.js', import.meta.url))
                .then(() => {
                    this._workletNode = new AudioWorkletNode(
                        this._audioCtx,
                        'ring-buffer-processor',
                        {
                            numberOfInputs: 0,
                            numberOfOutputs: 1,
                            outputChannelCount: [1],
                        },
                    );
                    this._workletNode.connect(this._gainNode);
                    this.setPlaybackRate(this._playbackRate || 1);
                    console.log('PSG: AudioWorklet ready (' + this._audioCtx.sampleRate + ' Hz)');
                })
                .catch((e) => {
                    console.warn('PSG: AudioWorklet load failed:', e);
                });

            console.log('PSG: AudioContext created (' + this._audioCtx.sampleRate + ' Hz)');
        } catch (e) {
            console.warn('PSG: audio init failed:', e);
        }
    }

    /** Play the samples at `rate` times the real speed (see the worklet). */
    setPlaybackRate(rate) {
        this._playbackRate = rate;
        if (this._workletNode) this._workletNode.port.postMessage({ type: 'rate', rate });
    }

    /** Resume a suspended AudioContext (call from user gesture). */
    resumeAudio() {
        resumeContext(this._audioCtx);
    }

    stopAudio() {
        if (this._workletNode) {
            this._workletNode.disconnect();
            this._workletNode = null;
        }
        if (this._gainNode) {
            this._gainNode.disconnect();
            this._gainNode = null;
        }
        if (this._audioCtx) {
            this._audioCtx.close().catch(() => {});
            this._audioCtx = null;
        }
    }
}

export class WebOPN extends OPN {
    /** Silence the output for a while; the volume set stays. */
    mute(on) {
        this._muted = on;
        this.setGain(this._volume);
    }

    setGain(v) {
        super.setGain(v);
        if (this._muted && this._gainNode) this._gainNode.gain.value = 0;
    }

    startAudio() {
        if (this._audioCtx) return;

        try {
            const AC = window.AudioContext || window.webkitAudioContext;
            this._audioCtx = new AC({ sampleRate: SAMPLE_RATE });

            this._gainNode = this._audioCtx.createGain();
            this._gainNode.gain.value = this._volume;
            this._gainNode.connect(this._audioCtx.destination);

            // Connect the audio output once the worklet module has loaded
            // (same pattern as WebPSG.startAudio above).
            this._audioCtx.audioWorklet
                .addModule(new URL('./audio-worklet-processor.js', import.meta.url))
                .then(() => {
                    this._workletNode = new AudioWorkletNode(
                        this._audioCtx,
                        'ring-buffer-processor',
                        {
                            numberOfInputs: 0,
                            numberOfOutputs: 1,
                            outputChannelCount: [1],
                        },
                    );
                    this._workletNode.connect(this._gainNode);
                    this.setPlaybackRate(this._playbackRate || 1);
                    console.log('OPN: AudioWorklet ready (' + this._audioCtx.sampleRate + ' Hz)');
                })
                .catch((e) => {
                    console.warn('OPN: AudioWorklet load failed:', e);
                });

            console.log('OPN: AudioContext created (' + this._audioCtx.sampleRate + ' Hz)');
        } catch (e) {
            console.warn('OPN: audio init failed:', e);
        }
    }

    /** Play the samples at `rate` times the real speed (see the worklet). */
    setPlaybackRate(rate) {
        this._playbackRate = rate;
        if (this._workletNode) this._workletNode.port.postMessage({ type: 'rate', rate });
    }

    resumeAudio() {
        resumeContext(this._audioCtx);
    }

    stopAudio() {
        if (this._workletNode) {
            this._workletNode.disconnect();
            this._workletNode = null;
        }
        if (this._gainNode) {
            this._gainNode.disconnect();
            this._gainNode = null;
        }
        if (this._audioCtx) {
            this._audioCtx.close().catch(() => {});
            this._audioCtx = null;
        }
    }
}
