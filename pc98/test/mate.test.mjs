// node test/mate.test.mjs <mate.xdf> [picture.ppm]: 256 colours, the Sound Blaster 16 and MIDI, with the settings of the quick choices
import fs from 'node:fs';
import assert from 'node:assert';
import { Machine } from '../js/machine.js';
import { MACHINE_DEFAULTS, PRESETS, configOf } from '../js/config.js';
const root = new URL('..', import.meta.url);
const files = { 'font.bmp': new Uint8Array(fs.readFileSync(new URL('wasm/font.bmp', root))) };
const { core, ...config } = configOf({ ...MACHINE_DEFAULTS, ...PRESETS.find((p) => p[0] === 'uw')[2] });
const factory = (await import(new URL(`wasm/${core}.js`, root))).default;
const m = await Machine.create(factory, { files, config, module: { printErr() {} } });
m.addDisk('d', 'mate.xdf', new Uint8Array(fs.readFileSync(process.argv[2]))); m.setFdd(0, 'd'); m.reset();
const results = () => { const s = Buffer.from(m._take()); let at = -1, w = null; while ((at = s.indexOf('WEB98 MATE:     ', at + 1)) >= 0) { const v = Array.from({ length: 10 }, (_, i) => s.readUInt16LE(at + 16 + i * 2)); if (!w || v.some(Boolean)) w = v; } return w; };
const midi = []; let peak = 0, r, n = 0;
for (; n < 900; n++) { m.frame(true); midi.push(...[...m.midi].map((v) => v & 255)); for (const v of m.pcm) peak = Math.max(peak, Math.abs(v)); if (n % 20 === 19 && (r = results()) && r[9]) break; }
for (let i = 0; i < 5; i++) m.frame(true);
const [opl20, opl28, reset, ver, irqs, frames, mpu, back, plane, done] = r;
console.log(core, { opl20: opl20.toString(16), opl28: opl28.toString(16), reset: reset.toString(16), ver: ver.toString(16), irqs, frames, mpu: mpu.toString(16), back, plane, done, n, peak, midi: midi.map((v) => v.toString(16)).join(' ') });
const pic = m.picture();
const at = (x, y) => [...pic.data.subarray((y * pic.stride + x) * 4, (y * pic.stride + x) * 4 + 3)];
console.log(pic.width, pic.height, 'x=0', at(0, 10), 'x=200', at(200, 10), 'x=500', at(500, 300));
const colours = new Set(); for (let x = 0; x < 640; x++) colours.add(at(x, 200).join());
console.log('colours', colours.size);
if (process.argv[3]) { const o = Buffer.alloc(pic.width * pic.height * 3); for (let i = 0; i < pic.width * pic.height; i++) for (let k = 0; k < 3; k++) o[i * 3 + k] = pic.data[i * 4 + k]; fs.writeFileSync(process.argv[3], Buffer.concat([Buffer.from(`P6 ${pic.width} ${pic.height} 255\n`), o])); }
for (const o of [opl20, opl28]) { assert.equal(o & 0xe0, 0); assert.equal((o >> 8) & 0xe0, 0xc0); }
assert.equal(reset, 0xaa); assert.equal(ver >> 8, 4);
assert.equal(irqs, 2, 'an interrupt at the end of each block'); assert(frames >= 12 && frames < 30, 'and at its time');
assert(peak > 12000 && peak < 20000, 'half of the full volume, not cut off');
assert.equal(plane, 1, 'the plane mode of the 256 colours');
const sent = midi.join(' ');
assert(sent.startsWith('144 60 100') && sent.endsWith('145 64 101'), 'MIDI by both ways');
assert(colours.size > 120, '256 colours');
const t0 = performance.now(); for (let i = 0; i < 300; i++) m.frame(true); console.log(`${((performance.now() - t0) / 300).toFixed(1)} ms a frame`);
console.log('ok');
