// Plays the machine and the MIDI module, both placed by the number of the sample.
const SIZE = 1 << 16, MASK = SIZE - 1;
class Player extends AudioWorkletProcessor {
    constructor() {
        super();
        this.main = new Float32Array(SIZE * 2);
        this.midi = new Float32Array(SIZE * 2);
        this.read = this.end = 0;
        this.playing = false;
        this.target = 2600;
        this.gain = [1, 1];
        this.last = [0, 0];
        this.soft = 0;                  // low-pass of the machine's sound: 0 = none
        this.width = 1;                 // of its stereo
        this.low = [0, 0, 0, 0];
        this.tick = 0;
        this.lateMidi = 0;
        this.dry = 0;               // how often nothing was left to play
        this.port.onmessage = ({ data }) => this.take(data);
    }
    take(d) {
        if (d.pcm) {
            if (d.at !== this.end) { this.read = this.end = d.at; this.playing = false; this.midi.fill(0); }
            this.write(this.main, d.pcm, d.at);
            this.end = d.at + d.pcm.length / 2;
            if (this.end - this.read > this.target + 4400) {       // more than 160 ms late: catch up
                for (; this.read < this.end - this.target; this.read++) this.midi[(this.read & MASK) * 2] = this.midi[(this.read & MASK) * 2 + 1] = 0;
            }
        } else if (d.midi) {
            // the module was too slow: this part should have been heard already
            if (d.at < this.read && this.playing && d.midi.some((v) => v > 8 || v < -8)) this.lateMidi++;
            this.write(this.midi, d.midi, d.at);
        }
        else if (d.port) d.port.onmessage = ({ data }) => this.take(data);
        else if (d.gain) this.gain = d.gain;
        else if (d.target) {
            this.target = d.target;
            if (!d.tone) return;
            this.soft = d.tone.cut ? 1 - Math.exp(-2 * Math.PI * d.tone.cut / sampleRate) : 0;
            this.width = d.tone.width ?? 1;
        }
    }
    write(ring, data, at) {
        for (let i = 0, n = data.length / 2; i < n; i++) {
            const p = at + i;
            if (p < this.read || p >= this.read + SIZE) continue;
            const o = (p & MASK) * 2;
            ring[o] = data[i * 2] / 32768;
            ring[o + 1] = data[i * 2 + 1] / 32768;
        }
    }
    process(_, [out]) {
        const l = out[0], r = out[1] || out[0];
        for (let i = 0; i < l.length; i++) {
            if (!this.playing && this.end - this.read >= this.target) this.playing = true;
            if (this.playing && this.read >= this.end) { this.playing = false; this.dry++; }
            if (this.playing) {
                const o = (this.read & MASK) * 2;
                let a = this.main[o], b = this.main[o + 1];
                if (this.width !== 1) { const m = (a + b) / 2, s = (a - b) / 2 * this.width; a = m + s; b = m - s; }
                if (this.soft) {        // two steps of 6 dB
                    const { low, soft } = this;
                    low[0] += (a - low[0]) * soft; low[1] += (b - low[1]) * soft;
                    a = low[2] += (low[0] - low[2]) * soft; b = low[3] += (low[1] - low[3]) * soft;
                }
                this.last[0] = a * this.gain[0] + this.midi[o] * this.gain[1];
                this.last[1] = b * this.gain[0] + this.midi[o + 1] * this.gain[1];
                this.midi[o] = this.midi[o + 1] = 0;
                this.read++;
            } else { this.last[0] *= 0.995; this.last[1] *= 0.995; }      // no click when it runs dry
            l[i] = this.last[0];
            r[i] = this.last[1];
        }
        if (++this.tick % 8 === 0) this.port.postMessage([this.end - this.read, this.dry, this.lateMidi]);
        return true;
    }
}
registerProcessor('player98', Player);
