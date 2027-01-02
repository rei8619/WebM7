// CD-ROM images: the files that belong together, under names that the emulator finds.

export const CD_MAIN = /\.(cue|ccd|cdm|mds|nrg|iso)$/i;
const ext = (name) => (/\.(\w+)$/.exec(name) || ['', ''])[1].toLowerCase();
const base = (name) => name.replace(/^.*[\\/]/, '').replace(/\.\w+$/, '').toLowerCase();
const data = (f) => f.blob || f.bytes, sizeOf = (d) => d.size ?? d.length;
const leaf = (name) => name.replace(/^.*[\\/]/, '').toLowerCase();

const frames = (t) => { const [m, s, f] = t.split(':').map(Number); return (m * 60 + s) * 75 + f; };
const two = (n) => String(n).padStart(2, '0');
const msf = (n) => `${two(Math.floor(n / 4500))}:${two(Math.floor(n / 75) % 60)}:${two(n % 75)}`;

/** A cue sheet with its BIN files put into one. */
function cue(text, find) {
    const parts = [], out = ['FILE "cd.bin" BINARY'], names = [...text.matchAll(/^\s*FILE\s+(?:"([^"]*)"|(\S+))/gim)];
    let start = 0, now = 0, size = 2352;      // sectors before this BIN file, bytes of it
    for (const line of text.split(/\r?\n/)) {
        const file = /^\s*FILE\s+(?:"([^"]*)"|(\S+))\s+(\S+)/i.exec(line);
        if (file) {
            const name = file[1] ?? file[2];
            if (!/^(BINARY|MOTOROLA)$/i.test(file[3])) throw new Error(`${file[3]}形式の音声トラックには対応していません`);
            const f = find(leaf(name)) || (names.length === 1 && find(null));
            if (!f) throw new Error(`「${name}」も一緒に選んでください`);
            parts.push(data(f));
            start += Math.floor(now / size);
            now = sizeOf(data(f));
            continue;
        }
        const track = /^\s*TRACK\s+\d+\s+(\S+)/i.exec(line);
        if (track) size = /\/2048/.test(track[1]) ? 2048 : 2352;
        const index = /^(\s*INDEX\s+\d+\s+)(\d+:\d+:\d+)/i.exec(line);
        if (index && start) { out.push(index[1] + msf(frames(index[2]) + start)); continue; }
        if (/^\s*(TRACK|INDEX|PREGAP)\b/i.test(line)) out.push(line);
    }
    if (!parts.length) throw new Error('CUEシートを読めません');
    return [out.join('\r\n') + '\r\n', parts];
}

/**
 * Take the CDs out of `files` ({ name, bytes }, or { name, blob } for a big one).
 * Returns { cds: [{ name, file, parts: [{ name, bytes: [...] }] }], rest, errors }.
 */
export function takeCds(files) {
    const used = new Set(), cds = [], errors = [];
    for (const f of files) {
        const e = ext(f.name);
        if (!CD_MAIN.test(f.name) || used.has(f)) continue;
        used.add(f);
        const others = files.filter((o) => o !== f && !CD_MAIN.test(o.name));
        const beside = (kinds) => others.find((o) => base(o.name) === base(f.name) && kinds.includes(ext(o.name)));
        const need = (o, kind) => { if (!o) throw new Error(`同じ名前の.${kind}も一緒に選んでください`); used.add(o); return o; };
        try {
            const main = { name: `cd.${e}`, bytes: [data(f)] }, parts = [main];
            if (e === 'cue') {
                const [text, bins] = cue(new TextDecoder('shift_jis').decode(f.bytes), (name) => {
                    const o = name === null ? beside(['bin', 'img']) : others.find((x) => leaf(x.name) === name);
                    if (o) used.add(o);
                    return o;
                });
                main.bytes = [new TextEncoder().encode(text)];
                parts.push({ name: 'cd.bin', bytes: bins });
            } else if (e === 'ccd' || e === 'cdm') parts.push({ name: 'cd.img', bytes: [data(need(beside(['img']), 'img'))] });
            else if (e === 'mds') parts.push({ name: 'cd.mdf', bytes: [data(need(beside(['mdf']), 'mdf'))] });
            const sub = beside(['sub']);
            if (sub) used.add(sub);
            cds.push({ name: f.name, file: main.name, parts });
        } catch (err) { errors.push(`${f.name}：${err.message}`); for (const o of others) if (base(o.name) === base(f.name)) used.add(o); }
    }
    return { cds, rest: files.filter((f) => !used.has(f)), errors };
}
