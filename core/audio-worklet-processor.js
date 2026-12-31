// SPDX-License-Identifier: MIT
// Copyright (c) 2026 7032 / Naomitsu Tsugiiwa
/**
 * AudioWorkletProcessor for queued audio chunk playback.
 * Used by both PSG and OPN audio output.
 *
 * Communication via MessagePort:
 *   Main → Worklet: { type: 'samples', data: Float32Array }
 *   Main → Worklet: { type: 'rate', rate: number }  playback speed (1 = normal)
 *   Worklet → Main: (none needed)
 */
class RingBufferProcessor extends AudioWorkletProcessor {
    constructor() {
        super();
        this._queue = [];     // Queue of Float32Array chunks
        this._offset = 0;     // Current offset in first chunk

        // Cap queued chunks to bound output latency when producers run
        // faster than real-time.
        const MAX_CHUNKS = 8;

        // Playback speed. Below 1, _pos is the fractional read position
        // between _prev and _next; above 1 see _processAtRate.
        this._rate = 1;
        this._pos = 0;
        this._prev = 0;
        this._next = 0;

        this.port.onmessage = (ev) => {
            if (ev.data.type === 'rate') {
                this._rate = ev.data.rate;
                this._pos = 0;
                this._prev = this._next = 0;
            } else if (ev.data.type === 'samples') {
                this._queue.push(ev.data.data);
                while (this._queue.length > MAX_CHUNKS * Math.max(1, this._rate)) {
                    this._queue.shift();
                    this._offset = 0;
                }
            }
        };
    }

    /** Next queued sample, or null when the queue is empty. */
    _take() {
        if (this._queue.length === 0) return null;
        const chunk = this._queue[0];
        const v = chunk[this._offset++];
        if (this._offset >= chunk.length) {
            this._queue.shift();
            this._offset = 0;
        }
        return v;
    }

    /** Fill `buf` at a speed other than 1; the rest is silent on underrun. */
    _processAtRate(buf) {
        const rate = this._rate;
        let i = 0;
        fill: for (; i < buf.length; i++) {
            if (rate > 1) {
                // Faster: average the samples each output sample covers. At
                // x1.5 or x2.5 one sample is shared by two outputs: _next
                // is that sample and _pos the part of it still to be used.
                let sum = this._next * this._pos;
                let need = rate - this._pos;
                this._pos = 0;
                while (need > 0) {
                    const v = this._take();
                    if (v === null) break fill;
                    const part = Math.min(1, need);
                    sum += v * part;
                    need -= part;
                    if (part < 1) { this._next = v; this._pos = 1 - part; }
                }
                buf[i] = sum / rate;
            } else {
                // Slower: interpolate between neighbouring samples.
                buf[i] = this._prev + (this._next - this._prev) * this._pos;
                this._pos += rate;
                if (this._pos >= 1) {
                    const v = this._take();
                    if (v === null) { this._pos = 0; this._prev = this._next; i++; break; }
                    this._pos -= 1;
                    this._prev = this._next;
                    this._next = v;
                }
            }
        }
        buf.fill(0, i);
    }

    process(inputs, outputs) {
        const output = outputs[0];
        if (!output || !output[0]) return true;

        const buf = output[0];
        if (this._rate !== 1) {
            this._processAtRate(buf);
            return true;
        }
        let written = 0;

        while (written < buf.length && this._queue.length > 0) {
            const chunk = this._queue[0];
            const available = chunk.length - this._offset;
            const needed = buf.length - written;
            const toCopy = Math.min(available, needed);

            for (let i = 0; i < toCopy; i++) {
                buf[written + i] = chunk[this._offset + i];
            }

            written += toCopy;
            this._offset += toCopy;

            if (this._offset >= chunk.length) {
                this._queue.shift();
                this._offset = 0;
            }
        }

        // Fill remainder with silence
        for (let i = written; i < buf.length; i++) {
            buf[i] = 0;
        }

        return true;
    }
}

registerProcessor('ring-buffer-processor', RingBufferProcessor);
