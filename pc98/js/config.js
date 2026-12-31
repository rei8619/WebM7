// What the machine is made of: CPU, clock, sound boards, and which emulator can do it.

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

export const MACHINE_DEFAULTS = { emulator: 'np2', cpu: '286', mhz: 10, memory: 3, board: 4, gdc: 25, quickload: false, soundRom: true };

/** A quick choice: what a machine of that time was. */
export const PRESETS = [
    ['first', '初代PC-9801・E/F/M（V30・5MHz・音源なし）', { cpu: 'v30', mhz: 5, memory: 0, board: 0 }],
    ['vm', 'PC-9801VM（V30・10MHz）', { cpu: 'v30', mhz: 10, memory: 0, board: 2 }],
    ['vx', 'PC-9801VX（286・10MHz）', { cpu: '286', mhz: 10, memory: 3, board: 4 }],
    ['ra', 'PC-9801RA・DA（386・20MHz）', { cpu: '386', mhz: 20, memory: 7, board: 4 }],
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
    const dip = s.dip || [0x3E, 0x73, 0x7B];
    const c = {
        core, pc_model: 'VX', ...clockOf(s.mhz), ExMemory: Math.min(s.memory, core === 'np21kai' ? 63 : 13), SNDboard: s.board, SNDnoROM: s.soundRom === false ? 1 : 0, optMPU98: 0x82,
        // SW2-8 off: GDC at 2.5 MHz; SW3-8 on: V30. The others as the machine's setup menu left them.
        DIPswtch: [dip[0], (dip[1] & 0x7F) | (s.gdc === 5 ? 0 : 0x80), (dip[2] & 0x7F) | (s.cpu === 'v30' ? 0x80 : 0)],
    };
    if (s.msw) c.MEMswtch = s.msw;
    if (isIa32(s.cpu)) [c.cpu_fami, c.cpu_mode, c.cpu_step, c.cpu_feat] = IA32[s.cpu];
    if (core === 'np21kai') { c.cpu_f_ex = 0; c.ide_type = [1, 1, 2, 0]; }
    return c;
}
