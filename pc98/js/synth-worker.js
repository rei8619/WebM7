// A sound module (MT-32 / CM-32L or SC-55) away from the page's own thread.
//   identify { files: [{ name, bytes }] }           -> identified [{ core, text } | null]
//   open     { core, kind, roms, port }             -> opened { name }  ('' = not enough ROMs)
//   frame    { at, count, events, sent }            sound goes to the port of the worklet
//   restore  { reset, bytes }                       bring the module to what a state says
const RATE = 44100;
const cores = {
    mt32: async () => (await import('../wasm/mt32.js')).default(),
    sc55: async () => (await import('../wasm/sc55.js')).default(),
};
let core = '', mod = null, port = null, late = 0;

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
        for (const b of bytes.subarray(i, i + 512)) mod._synth_midi(b);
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
    async open({ core: name, kind, roms, port: to }) {
        if (port) port.close();
        mod = null;
        core = name;
        port = to;
        const m = await cores[name]();
        for (const rom of roms) give(m, rom);
        const text = m.ccall('synth_open', 'string', ['number'], [kind]);
        if (text) {
            mod = m;
            // the SC-55 plays nothing while it shows its opening message
            if (core === 'sc55') { skip(RATE * 4); mod._synth_reset(); skip(RATE * 0.4); }
        }
        postMessage({ type: 'opened', name: text });
    },
    frame({ at, count, events, sent, heard }) {
        if (!mod) return;
        if (!events.length && mod._synth_quiet()) return;
        const behind = Date.now() - sent > 200;
        if (behind) {
            for (const e of events) mod._synth_midi(e & 255);
            if (++late === 40) postMessage({ type: 'slow' });
            return;
        }
        if (late > 0) late -= 0.05;
        const out = new Int16Array(count * 2);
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
            mod._synth_midi(e & 255);
        }
        upTo(count);
        if (heard) port.postMessage({ midi: out, at }, [out.buffer]);
    },
    restore({ reset, bytes }) {
        if (!mod) return;
        if (reset) { mod._synth_reset(); if (core === 'sc55') skip(RATE * 0.4); }
        send(bytes);
    },
};
let queue = Promise.resolve();
onmessage = ({ data }) => {
    queue = queue.then(() => handlers[data.type](data)).catch((e) => postMessage({ type: 'error', text: String(e && e.message || e) }));
};
