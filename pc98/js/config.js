// What the machine is made of: CPU, clock, sound boards, and which emulator can do it.

import { soundConfig, BOARDS_WITH } from './soundset.js';

/** id (SNDboard), name, only in Neko Project II kai */
export const BOARDS = [
    [0x00, 'なし（BEEPだけ）'],
    [0x01, 'PC-9801-14'],
    [0x02, 'PC-9801-26K'],
    [0x04, 'PC-9801-86'],
    [0x06, '26K＋86'],
    [0x14, 'ちびおと（86＋ADPCM）'],
    [0x08, 'PC-9801-118'],
    [0x68, '86＋118', true],
    [0x80, 'AMD-98'],
    [0x20, 'スピークボード'],
    [0x24, '86＋スピークボード', true],
    [0x40, 'スパークボード'],
    [0x32, 'サウンドオーケストラ'],
    [0x82, 'サウンドオーケストラV'],
    [0x22, 'リトルオーケストラL', true],
    [0x83, 'マルチメディアオーケストラ', true],
    [0x41, 'Sound Blaster 16', true],
    [0x44, '86＋Sound Blaster 16', true],
    [0x45, '118＋Sound Blaster 16', true],
    [0x46, '86＋118＋Sound Blaster 16', true],
    [0x60, 'Mate-X PCM', true],
    [0x64, '86＋Mate-X PCM', true],
    [0x43, 'Mate-X PCM＋Sound Blaster 16', true],
    [0x42, '86＋Mate-X PCM＋Sound Blaster 16', true],
    [0x70, 'WaveStar', true],
    [0x30, 'PX1', true],
    [0x50, 'PX2', true],
];
const KAI_BOARDS = new Set(BOARDS.filter((b) => b[2]).map((b) => b[0]));

export const CPUS = [
    ['v30', 'V30 / 8086（初代PC-9801、VMなど）'],
    ['286', '80286（VXなど）'],
    ['386', '80386（RA、DAなど）'],
    ['486sx', 'i486SX'],
    ['486dx', 'i486DX（FPUあり）'],
];
const IA32 = { 386: [3, 0, 8, 0], '486sx': [4, 2, 3, 0], '486dx': [4, 1, 3, 1] };
export const isIa32 = (cpu) => cpu in IA32;

/** Clocks of real machines, in MHz */
export const CLOCKS = [
    [5, '5 MHz（初代PC-9801、E/F/M）'], [8, '8 MHz（VM・V30）'], [10, '10 MHz（VM・VX）'], [12, '12 MHz（RX・EX）'],
    [16, '16 MHz（RA2・DX）'], [20, '20 MHz（RA21・DA）'], [25, '25 MHz（FA）'], [33, '33 MHz（BA・BX2など）'],
    [40, '40 MHz'], [50, '50 MHz（486DX2）'], [66, '66 MHz（486DX2・BX2）'], [100, '100 MHz（486DX4）'],
];
export const CLOCK_MIN = 1, CLOCK_MAX = 200;
const LINE25 = 2457600, LINE20 = 1996800;

/**
 * The machine runs at a multiple of its base clock (2.5 or 2 MHz line). For what lies between,
 * the CPU of the next multiple waits for a part of the time.
 */
export function clockOf(mhz) {
    const hz = mhz * 1e6;
    let best = null;
    for (const line of [LINE25, LINE20]) {
        const n = Math.max(1, Math.round(hz / line));
        if (Math.abs(line * n / hz - 1) < 0.02 && !best) best = [line, n];
    }
    if (best) return { clk_base: best[0], clk_mult: best[1], clk_hold: 0 };
    const n = Math.ceil(hz / LINE25);
    return { clk_base: LINE25, clk_mult: n, clk_hold: Math.min(65535, Math.round((1 - hz / (LINE25 * n)) * 65536)) };
}

const KAI_IMAGES = /\.(nfd|dcp|dcu|fdd|dip|fim|hdn|hds|slh|vhd|cue|ccd|cdm|mds|nrg|iso)$/i;
/** Images that only Neko Project II kai reads */
export const needsKai = (file) => KAI_IMAGES.test(file);
export const isCd = (file) => /\.(cue|ccd|cdm|mds|nrg|iso)$/i.test(file);

export const MACHINE_DEFAULTS = { emulator: 'np2', cpu: '286', mhz: 10, memory: 3, board: 4, gdc: 25, quickload: false, soundRom: true, realBios: true, opening: 'auto' };

/** A quick choice: what a machine of that time was. */
export const PRESETS = [
    ['first', '初代PC-9801・E/F/M（V30・5MHz・音源なし）', { cpu: 'v30', mhz: 5, memory: 0, board: 0 }],
    ['vm', 'PC-9801VM（V30・10MHz）', { cpu: 'v30', mhz: 10, memory: 0, board: 2 }],
    ['vx', 'PC-9801VX（286・10MHz）', { cpu: '286', mhz: 10, memory: 3, board: 4 }],
    ['ra', 'PC-9801RA・DA（386・20MHz）', { cpu: '386', mhz: 20, memory: 7, board: 4 }],
    ['uw', 'PC-9821・486＋Sound Blaster 16（ウルティマUWなど）', { cpu: '486dx', mhz: 66, memory: 7, board: 0x41 }],
    ['bx', 'PC-9821・486（66MHz）', { cpu: '486dx', mhz: 66, memory: 13, board: 4 }],
];

/** The program that has all that is asked for: np2, np2kai or np21kai. */
export function coreFor(s, files = []) {
    if (isIa32(s.cpu) || files.some(isCd)) return 'np21kai';
    return s.emulator === 'kai' || KAI_BOARDS.has(s.board) || files.some(needsKai) || clockOf(s.mhz).clk_mult > 32 ? 'np2kai' : 'np2';
}
/** Settings as the program takes them. */
export function configOf(s, files = []) {
    const core = coreFor(s, files);
    if (core === 'np21kai' && !isIa32(s.cpu)) s = { ...s, cpu: '386' };     // a CD-ROM drive needs the later machines
    const dip = [...(s.dip || [0x3E, 0x73, 0x7B])];
    if (s.colours === 1) dip[0] |= 0x80;            // SW1-8 off: graphics as before the 16 colours
    const c = {
        core, pc_model: 'VX', ...clockOf(s.mhz), ExMemory: Math.min(s.memory, core === 'np21kai' ? 63 : 13), SNDboard: s.board, SNDnoROM: s.soundRom === false ? 1 : 0, optMPU98: 0x82,
        // SW2-8 off: GDC at 2.5 MHz; SW3-8 on: V30. The others as the machine's setup menu left them.
        DIPswtch: [dip[0], (dip[1] & 0x7F) | (s.gdc === 5 ? 0 : 0x80), (dip[2] & 0x7F) | (s.cpu === 'v30' ? 0x80 : 0)],
    };
    if (s.colours === 1) c.color16b = 0;            // and no board for them: BASIC in the ROM sees it and uses its 8
    Object.assign(c, soundConfig(s, core));
    if (s.realBios === false) c.noBios = 1;        // its ROM stays in the store
    if (s.msw) c.MEMswtch = s.msw;
    if (isIa32(s.cpu)) [c.cpu_fami, c.cpu_mode, c.cpu_step, c.cpu_feat] = IA32[s.cpu];
    if (core === 'np21kai') { c.cpu_f_ex = 0; c.ide_type = [1, 1, 2, 0]; }
    return c;
}

// ---- a state on a machine with other settings

/** The same clock on the base that a state has: its timers count from that one. */
export function clockOn(base, mhz) {
    const usual = clockOf(mhz), line = Math.round(mhz * 1e6 / base);
    if (usual.clk_base === base) return usual;
    if (line && Math.abs(base * line / (mhz * 1e6) - 1) < 0.02) return { clk_base: base, clk_mult: line, clk_hold: 0 };
    const n = Math.ceil(mhz * 1e6 / base);
    return { clk_base: base, clk_mult: n, clk_hold: Math.max(0, Math.min(65535, Math.round((1 - mhz * 1e6 / (base * n)) * 65536))) };
}
/** What decides which program it is: a state fits only the program that made it. */
const OF_PROGRAM = [['emulator', 'エミュレーター'], ['cpu', 'CPU'], ['board', '音源ボード'], ['mhz', 'クロック']];
/**
 * The settings of now for a state: { options, setup, back }. As few as possible go back to the value of
 * the state, so that its program runs it; `back` names those.
 */
export function settingsForState(saved, from, now, files) {
    const old = { ...MACHINE_DEFAULTS, ...saved }, sets = Array.from({ length: 1 << OF_PROGRAM.length }, (_, n) => OF_PROGRAM.filter((_, i) => n >> i & 1));
    for (const set of sets.sort((a, b) => a.length - b.length)) {
        const options = { ...MACHINE_DEFAULTS, ...now };
        for (const [key] of set) options[key] = old[key];
        if (set.some(([key]) => key === 'board')) options.sound = old.sound;
        // Less memory takes away what the system and the game have in it: the machine would start over
        const less = options.memory < old.memory;
        if (less) options.memory = old.memory;
        // The system in the memory knows the addresses in its BIOS: with another one it jumps to nowhere
        const bios = (old.realBios === false) !== (options.realBios === false);
        if (bios) options.realBios = old.realBios;
        // BASIC in the memory goes on the way it found SW1-8
        const colours = !!(from.DIPswtch[0] & 0x80) !== (options.colours === 1);
        if (colours) options.colours = from.DIPswtch[0] & 0x80 ? 1 : undefined;
        const setup = { ...configOf(options, files) };
        if (setup.core !== from.core) continue;
        Object.assign(setup, clockOn(from.clk_base, options.mhz));
        if (from.core === 'np2' && setup.clk_mult > 32) continue;
        return { options, setup, back: set.filter(([key]) => options[key] !== now[key]).map(([, label]) => label).concat(less ? 'メモリ' : [], bios ? 'BIOS' : [], colours ? '色の数' : []) };
    }
    return { options: old, setup: from, back: ['本体'] };
}
const extra = (c) => (c.DIPswtch[2] & 0x80 ? 0 : c.ExMemory);      // a V30 has no more than 640 KB
/** Which parts of the machine are others: bits for w98_adapt() (native/include/w98adapt.h) */
export function partsChanged(from, to) {
    const other = (...keys) => keys.some((k) => JSON.stringify(from[k]) !== JSON.stringify(to[k]));
    const both = (bit, opt, ...kinds) => (kinds.some((k) => BOARDS_WITH[k].includes(from.SNDboard)) && kinds.some((k) => BOARDS_WITH[k].includes(to.SNDboard))
        && !other(...Object.keys({ ...from, ...to }).filter((k) => opt.test(k))) ? bit : 0);
    return (other('noBios') ? 1 : 0)
        | (other('SNDboard', 'SNDnoROM', ...Object.keys({ ...from, ...to }).filter((k) => /^opt(26|86|SP|118|wss|sb16)/.test(k))) ? 2 : 0)
        | (other('cpu_fami', 'cpu_mode', 'cpu_step', 'cpu_feat') || (from.DIPswtch[2] ^ to.DIPswtch[2]) & 0x80 ? 4 : 0)
        | (extra(from) < extra(to) ? 8 : 0) | (other('optMPU98', 'USEMPU98') ? 16 : 0) | (other('DIPswtch', 'MEMswtch') ? 32 : 0)
        | (other('SNDboard') ? both(64, /^opt86/, '86') | both(128, /^opt(118|wss)/, '118', 'wss') | both(256, /^optsb16/, 'sb16') : 0);
}

// ---- the first tune

/** Games whose first tune ends early on a fast machine, and how long it lasts in seconds. */
const OPENINGS = [{ seconds: 4.9, title: /メルヘン[・\s]*(ヴェ|ベ|ヴ)ー?ル|m[aä]rchen[\s_-]*ve[ir]l/i, boot: 0xb4e50799 }];      // boot: crc32 of the first sector
export const openingFor = (title, boot) => (OPENINGS.find((o) => (title && o.title.test(title.normalize('NFKC'))) || o.boot === boot) || { seconds: 0 }).seconds;
/** Games in BASIC for 8 colours. With SW1-8 on, a ROM of a later machine takes their COLOR for the 16 and loses it. */
const EIGHT = /ザース|(^|[^a-z])zarth([^a-z]|$)/i;
export const isEight = (title) => EIGHT.test((title || '').normalize('NFKC'));
/** What Machine.reset() takes: the CPU goes as slow as an early machine for this time. */
export function openingOf(s, known) {
    const seconds = s.opening === 'auto' || s.opening === undefined ? known : s.opening;
    const { clk_base, clk_mult, clk_hold } = clockOf(s.mhz), slow = 1e6 * (s.cpu === 'v30' ? 3 : s.cpu === '286' ? 1.5 : s.mhz > 25 ? 6 : 2);
    const hold = Math.round((1 - slow / (clk_base * clk_mult)) * 65536);
    return seconds && hold > clk_hold ? { seconds, hold } : null;
}
/** crc32 of the first sector of a floppy image, from its first 4 KB. */
export function bootSum(head, d88) {
    let at = 0, size = 1024;
    if (d88) {
        const v = new DataView(head.buffer, head.byteOffset, head.byteLength);
        at = v.getUint32(0x20, true) + 16;
        if (at + 1024 > head.length) return 0;
        size = v.getUint16(at - 2, true);
    }
    let c = -1;
    for (const b of head.subarray(at, at + size)) { c ^= b; for (let k = 0; k < 8; k++) c = c >>> 1 ^ (c & 1 ? 0xedb88320 : 0); }
    return (c ^ -1) >>> 0;
}
