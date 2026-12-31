// SPDX-License-Identifier: MIT
// =============================================================================
// Rewind: a row of recent machine states that share what did not change.
// =============================================================================
import { captureState, restoreState, StateShare } from './state.js';

export class RewindBuffer {
    /**
     * @param {FM7} fm7
     * @param {{ maxStates?: number, maxBytes?: number }} [limits]
     */
    constructor(fm7, { maxStates = 300, maxBytes = 48 * 1024 * 1024 } = {}) {
        this._fm7 = fm7;
        this._maxStates = maxStates;
        this._maxBytes = maxBytes;
        this.clear();
    }

    clear() {
        this._share = new StateShare();
        this._states = [];     // { state, added }, oldest first
        this.bytes = 0;
        this._media = null;
    }

    get length() { return this._states.length; }

    _mediaNow() { return [...this._fm7.fdc.disks, this._fm7.cmt._pulses]; }

    /** Forget everything when a disk or tape was changed by the user. */
    _checkMedia() {
        const now = this._mediaNow();
        if (this._media && now.some((m, i) => m !== this._media[i])) this.clear();
        this._media = now;
    }

    /** Add the state of now. */
    push() {
        this._checkMedia();
        const state = captureState(this._fm7, this._share);
        const added = this._share.added;
        this._states.push({ state, added });
        this.bytes += added;
        while (this._states.length > this._maxStates || (this.bytes > this._maxBytes && this._states.length > 1)) {
            this._states.shift();
            // What the next state replaced belonged to the dropped one alone.
            this.bytes -= this._states[0].added;
        }
    }

    /**
     * Go back by one state. The oldest one is kept and used again.
     * @returns {boolean} false when there is nothing to go back to
     */
    stepBack() {
        this._checkMedia();
        if (this._states.length === 0) return false;
        const last = this._states[this._states.length - 1];
        if (this._states.length > 1) { this._states.pop(); this.bytes -= last.added; }
        restoreState(this._fm7, last.state, this._share);
        this._media = this._mediaNow();
        return true;
    }
}
