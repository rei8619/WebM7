// A sound module (MT-32 / CM-32L or SC-55) away from the page's own thread.
//   identify { files: [{ name, bytes }] }           -> identified [{ core, text } | null]
//   open     { core, kind, roms, port }             -> opened { name }  ('' = not enough ROMs)
//   frame    { at, count, events, sent }            sound goes to the port of the worklet
//   options  { options }                            reverb and so on, while it plays
//   restore  { reset, bytes }                       bring the module to what a state says
const RATE = 44100;
const cores = {
    mt32: async () => (await import('../wasm/mt32.js')).default(),
    sc55: async () => (await import('../wasm/sc55.js')).default(),
};
let core = '', mod = null, port = null, late = 0;
// how much of the time the module needs: { spent ms, made samples } of about a second, and the worst of ten
let spent = 0, made = 0, loads = [];
function measure(ms, count) {
    spent += ms;
    made += count;
    if (made < RATE) return;
    loads.push(Math.round(spent / (made / RATE) / 10));
    if (loads.length > 10) loads.shift();
    spent = made = 0;
    postMessage({ type: 'load', percent: Math.max(...loads) });
}

// ---- options { reverb, chorus: percent; dac, analog, swap: for Munt }
// Munt has them itself. For an SC-55 the depth of each channel changes on its way (CC 91 and 93).
const USUAL = { reverb: 100, chorus: 100, dac: 0, analog: 2, swap: 0 };
let options = USUAL;
const depth = { 91: [], 93: [] };       // what the game set, by channel
let status = 0, first = -1, sysex = null, again = 0, told = false;
const forget = () => { depth[91] = Array(16).fill(40); depth[93] = Array(16).fill(0); };
forget();
const scaled = (cc, v) => Math.min(127, Math.round(v * (cc === 91 ? options.reverb : options.chorus) / 100));
const plain = () => options.reverb === 100 && options.chorus === 100;
function depths() {
    for (let n = 0; n < 16; n++) for (const cc of [91, 93]) for (const b of [0xB0 | n, cc, scaled(cc, depth[cc][n])]) mod._synth_midi(b);
    // the running status of the game goes on
    if (status) mod._synth_midi(status);
}
function midi(b) {
    if (core !== 'sc55' || b >= 0xF8) { mod._synth_midi(b); return; }
    if (b >= 0x80) {
        if (b === 0xF0) sysex = [];
        else if (b === 0xF7 && sysex) {
            const s = sysex;        // without F0 and F7
            if ((s[0] === 0x7E && s[2] === 0x09) || (s[0] === 0x41 && s[2] === 0x42 && s[4] === 0x40 && s[5] === 0 && s[6] === 0x7F)) { forget(); again = 6; }
            sysex = null;
        } else sysex = null;
        status = b < 0xF0 ? b : 0;
        first = -1;
    } else if (sysex) { if (sysex.length < 16) sysex.push(b); }
    else if ((status & 0xF0) === 0xB0) {
        if (first < 0) first = b;
        else {
            if (depth[first]) { depth[first][status & 15] = b; b = scaled(first, b); }
            first = -1;
        }
    }
    mod._synth_midi(b);
}
function takeOptions(o) {
    const before = options;
    options = { ...USUAL, ...o };
    if (!mod) return;
    if (core === 'mt32') ['reverb', 'dac', 'analog', 'swap'].forEach((k, i) => { if (options[k] !== before[k]) mod._synth_option(i, options[k]); });
    else if (options.reverb !== before.reverb || options.chorus !== before.chorus) again = 1;
}

function give(m, rom) {
    const at = m._synth_room(rom.bytes.length);
    m.HEAPU8.set(rom.bytes, at);
    return m.ccall('synth_identify', 'string', ['string'], [rom.name.toLowerCase()]);
}
function skip(samples) {
    for (; samples > 0; samples -= 4096) mod._synth_render(Math.min(samples, 4096));
}
function send(bytes) {
    // The SC-55 takes the bytes at the speed of a MIDI cable.
    for (let i = 0; i < bytes.length; i += 512) {
        for (const b of bytes.subarray(i, i + 512)) midi(b);
        if (core === 'sc55') skip(8192);
    }
}

const handlers = {
    async identify({ files }) {
        const result = files.map(() => null);
        for (const name in cores) {
            const m = await cores[name]();
            files.forEach((f, i) => { if (!result[i]) { const text = give(m, f); if (text) result[i] = { core: name, text }; } });
        }
        postMessage({ type: 'identified', result });
    },
    async open({ core: name, kind, roms, port: to, options: o }) {
        if (port) port.close();
        mod = null;
        core = name;
        port = to;
        const m = await cores[name]();
        for (const rom of roms) give(m, rom);
        options = { ...USUAL, ...o };
        forget();
        if (name === 'mt32') ['reverb', 'dac', 'analog', 'swap'].forEach((k, i) => m._synth_option(i, options[k]));
        const text = m.ccall('synth_open', 'string', ['number'], [kind]);
        if (text) {
            mod = m;
            // the SC-55 plays nothing while it shows its opening message
            if (core === 'sc55') { skip(RATE * 4); mod._synth_reset(); skip(RATE * 0.4); if (!plain()) again = 1; }
        }
        postMessage({ type: 'opened', name: text });
    },
    frame({ at, count, events, sent, heard }) {
        if (!mod) return;
        // after a reset of the module, or a new choice; never inside a message
        if (again && !sysex && first < 0 && --again === 0 && (!plain() || told)) { depths(); told = !plain(); }
        if (!events.length && mod._synth_quiet()) return;
        const behind = Date.now() - sent > 200;
        if (behind) {
            for (const e of events) midi(e & 255);
            postMessage({ type: 'missed' });
            if (++late === 40) postMessage({ type: 'slow' });
            return;
        }
        if (late > 0) late -= 0.05;
        const out = new Int16Array(count * 2), begin = performance.now();
        let done = 0;
        const upTo = (end) => {
            while (done < end) {
                const n = Math.min(end - done, 8192);
                mod._synth_render(n);
                const p = mod._synth_out() >> 1;
                out.set(mod.HEAP16.subarray(p, p + n * 2), done * 2);
                done += n;
            }
        };
        for (const e of events) {
            const place = Math.min(e >>> 8, count);
            if (place - done >= 32) upTo(place);
            midi(e & 255);
        }
        upTo(count);
        measure(performance.now() - begin, count);
        if (heard) port.postMessage({ midi: out, at }, [out.buffer]);
    },
    restore({ reset, bytes }) {
        if (!mod) return;
        if (reset) { mod._synth_reset(); if (core === 'sc55') { skip(RATE * 0.4); forget(); if (!plain()) again = 1; } }
        send(bytes);
    },
    options({ options: o }) { takeOptions(o); },
};
let queue = Promise.resolve();
onmessage = ({ data }) => {
    queue = queue.then(() => handlers[data.type](data)).catch((e) => postMessage({ type: 'error', text: String(e && e.message || e) }));
};
