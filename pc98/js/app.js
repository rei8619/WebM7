// The page: files, the run of the machine, sound, input, states and settings.
import { Machine, Rewind, STATE_VERSION, hddsOf } from './machine.js';
import { Sound, identifyRoms } from './audio.js';
import { Keys, KEY, softKeyboard } from './keys.js';
import { PadOutput, PAD_ACTIONS, RAPID, canRapid, PAD_DIRECTIONS, actionLabel, wireTouchPad, holdButton, TOUCH_BUTTONS, TOUCH_DEFAULTS, Controller, CONTROLLER_BUTTONS, CONTROLLER_DEFAULTS } from './pads.js';
import { BOARDS, CPUS, CLOCKS, CLOCK_MIN, CLOCK_MAX, PRESETS, MACHINE_DEFAULTS, coreFor, configOf, needsKai, isIa32, openingFor, openingOf, isEight, bootSum, settingsForState, partsChanged } from './config.js';
import { SOURCES, MIX_DEFAULTS, fieldsOf, valueOf } from './soundset.js';
import { takeCds } from './cd.js';
import { BIG, readerOf } from './bigfile.js';
import { CleanPcm } from './cleanpcm.js';
import { Cheats, Search, MODES, KINDS, knownCheats, topOf, readValue, writeValue } from './cheats.js';
import { sortRoms, SLOTS98 } from './roms.js';
import * as store from './store.js';
import { backupPanel } from './backup_panel.js';
import { Layouts } from './layout.js';
import { LAYOUT98 } from './layout98.js';
import { shelfState, mergeShelf, forget, shelfView, startOf } from './shelf.js';
import { endLostFingers, keepInPlace } from './touchfix.js';

const $ = (id) => document.getElementById(id);
const base = import.meta.url;
const el = (tag, text = '', props = {}) => Object.assign(document.createElement(tag), { textContent: text }, props);

// ---- settings

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4];
const settings = {
    machine: MACHINE_DEFAULTS, games: {},
    midi: 'off', midiOptions: {}, quality: {}, volume: 100, midiVolume: 100, mouse: 100, speed: 1, fast: 4, smooth: false, lines: 255, pad: matchMedia('(pointer: coarse)').matches, mousing: false, controls: {}, cheats: {},
    rapid: true, view: 'side', kbdFull: false, kbdPage: 'abc', touch: TOUCH_DEFAULTS, controller: CONTROLLER_DEFAULTS, drives: { fdd: [null, null], hdd: [null, null], cd: [null] }, cds: {},      // cds: the CD that goes with a hard disk, '' for none
};
try { Object.assign(settings, JSON.parse(localStorage.getItem('web98.settings') || '{}')); } catch { /* new ones */ }
// Settings from before the fifth small button: everything else stays as it was.
if (settings.touch.buttons.s5 === undefined) settings.touch = { ...settings.touch, buttons: { ...settings.touch.buttons, s5: TOUCH_DEFAULTS.buttons.s5 } };
settings.shelf = shelfState(settings.shelf);        // the list of disks: its order, groups and favourites (shelf.js)
let frozen = false;          // a backup was put back: nothing may write over it until the page is loaded again
const saveSettings = () => { if (frozen) return; try { localStorage.setItem('web98.settings', JSON.stringify(settings)); } catch { /* full or private */ } };

/** Of the page; the same number as in sw.js */
const VERSION = 60;

// ---- messages

let toastTimer = 0;
function toast(text, ms = 2500) {
    $('toast').textContent = text;
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, ms);
}
function failed(what, e, room = '') {
    console.error(what, e);
    const full = e && (e.name === 'QuotaExceededError' || /quota/i.test(e.message));
    toast(full ? `端末の空き容量が足りません。${room}` : `${what}（${(e && e.message) || e}）`, 6000);
}
/** A question on the page itself. confirm() stops the sound of some phones, and nothing starts it again. */
let asking = false;
/** `yes`: one button for each; the answer is which, from 1, or 0 for `no`. */
function ask(text, yes = ['はい'], no = 'やめる') {
    return new Promise((done) => {
        const box = el('dialog', '', { className: 'ask' }), b = el('div', '', { className: 'buttons' });
        asking = true;
        const end = (yes) => { asking = false; box.close(); box.remove(); if (yes) sound.start().catch(() => {}); done(yes); };
        if (yes.length > 1) b.style.flexDirection = 'column';
        b.append(el('button', no, { type: 'button', onclick: () => end(0) }), ...yes.map((t, i) => el('button', t, { type: 'button', className: 'on', onclick: () => end(i + 1) })));
        box.append(el('p', text), b);
        box.oncancel = (e) => { e.preventDefault(); end(0); };
        document.body.append(box);
        box.showModal();
    });
}
const time = (t) => new Date(t).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const bytesText = (n) => (n >= 2 ** 30 ? `${(n / 2 ** 30).toFixed(2)} GB` : n >= 1 << 20 ? `${(n / (1 << 20)).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);

// ---- the machine

const keys = new Keys();
const sound = new Sound(base);
let layouts = null;          // the arrangements that the user makes (layout.js)
let machine = null, rewind = null, running = false, paused = false, wanted = '';
let fastBy = new Set(), rewindBy = new Set();
const context = $('canvas').getContext('2d', { alpha: false });
const factories = {
    np2: async () => (await import('../wasm/np2.js')).default,
    np2kai: async () => (await import('../wasm/np2kai.js')).default,
    np21kai: async () => (await import('../wasm/np21kai.js')).default,
};

// ---- what the machine is made of: kept for each game

let options = { ...settings.machine };      // of the machine now
let game = null;                            // { id, title } of the disk that it starts from

/** The name without what tells one disk of a game from another. */
const plainTitle = (name) => name.normalize('NFKC').toLowerCase().replace(/\.\w+$/, '')
    .replace(/[\s_\-(\[（【]*(disk|disc|ディスク|fd|side)?[\s_\-.]*([0-9]{1,2}|[a-h])?[\s)\]）】]*(of\s*\d+)?[)\]）】\s]*$/u, '').trim();
/** The same for the states. A number alone may be a sequel, so it stays: other games never share their places. */
function setTitle(name) {
    let t = name.normalize('NFKC').toLowerCase().replace(/\.\w+$/, '').replace(/_/g, ' ').trim(), before;
    do {
        before = t;
        t = t.replace(/\s*[([【](?:[^)\]】]*(?:disk|disc|ディスク)[^)\]】]*|(?:side|fd)?\s*(?:\d{1,2}|[a-h])(?:\s*of\s*\d+)?)[)\]】]/g, '')
            .replace(/[\s-]*(?:(?:user|system|game|data|ユーザー?|システム|ゲーム|データ)[\s-]*)?(?:disk|disc|ディスク)[\s.-]*(?:\d{1,2}|[a-h])?(?:\s*of\s*\d+)?$/, '')
            .replace(/[\s-]+(?:(?:side|fd)[\s.-]*(?:\d{1,2}|[a-h])|[a-h])$/, '').trim();
    } while (t !== before);
    return t;
}
/** Take the settings that belong to the disks in the drives. */
const mainDisk = ({ fdd, hdd, cd }) => fdd[0] || hdd[0] || cd[0] || fdd[1] || hdd[1];
async function findGame(known) {
    const id = mainDisk(settings.drives);
    const info = !known && id && await store.get('disks', id);
    const before = game;
    game = known ? { ...known } : info ? { id, title: info.name.replace(/\.\w+$/, ''), plain: plainTitle(info.name), set: setTitle(info.name) } : null;
    if (before && game && (before.id === game.id || (before.plain && before.plain === game.plain))) { game.known = before.known; return; }
    let own = game && settings.games[game.id];
    if (game && !own && game.plain) own = Object.values(settings.games).find((g) => g.plain === game.plain);
    options = { ...MACHINE_DEFAULTS, ...(own ? own.machine : settings.machine) };
    if (game) game.known = !!own;
    // The pad or the mouse, as it was used with this game
    const mode = game && settings.controls[game.plain || game.id];
    if (mode !== undefined && mode !== null) { setMode(mode); look(); }
    if (layouts) layouts.update();
}
/** Volume of each source for the machine, with what the game's own settings say */
const mixNow = () => SOURCES.map(([key]) => ({ ...MIX_DEFAULTS, ...options.mix })[key]);
const applyMix = () => { if (machine) { machine.setMix(mixNow()); machine.setClean(options.cleanPcm); } };
const applyLines = () => { if (machine) { machine.setLines(settings.lines); if (!running || stopped()) { machine.frame(true); draw(); } } };
/** The user chose something: remember it for this game, or for all when there is no disk. */
function setOptions(change) {
    options = { ...options, ...change };
    if (game) { settings.games = { ...settings.games, [game.id]: { plain: game.plain, title: game.title, machine: options } }; game.known = true; }
    else settings.machine = options;
    saveSettings();
}
async function filesInDrives() {
    const ids = Object.values(settings.drives).flat().filter(Boolean);
    return (await Promise.all(ids.map((id) => store.get('disks', id)))).filter(Boolean).map((d) => d.file);
}
async function romFiles() {
    const files = {};
    for (const [, f] of await store.all('files')) if (f.kind === '98') files[f.name] = f.bytes;
    if (!files['font.bmp'] && !files['font.rom']) {
        const r = await fetch(new URL('../wasm/font.bmp', base));
        if (!r.ok) throw new Error('文字データを取得できません');
        files['font.bmp'] = new Uint8Array(await r.arrayBuffer());
    }
    return files;
}
let fileStamp = 0;
/** A machine with this configuration: the one that is there, or a new one. */
async function machineFor(config) {
    const id = JSON.stringify([config, fileStamp]);
    if (machine && machine.id === id) { machine.setColours(options.colours || 0); return machine; }
    if (rewind) rewind.clear();          // a phone has little memory: not two machines and the past of one
    const files = await romFiles();
    const { core, noBios, ...values } = config;
    if (noBios) for (const name of Object.keys(files)) if (/^(bios|itf)/i.test(name)) delete files[name];
    if (files['font.rom']) values.fontfile = '/rom/font.rom';
    const m = await Machine.create(await factories[core](), { config: values, files, module: { print() {}, printErr(t) { console.debug(t); } } });
    await dropMachine();
    m.id = id;
    m.setup = config;
    m.stamp = fileStamp;
    m.onDiskChange = diskChanged;
    m.setMix(mixNow());
    m.setClean(options.cleanPcm);
    m.setLines(settings.lines);
    m.setColours(options.colours || 0);
    machine = m;
    keys.machine = m;
    played = undefined;
    rewind = new Rewind(m, { maxBytes: 128 << 20, maxStates: 260 });
    return m;
}
async function dropMachine() {
    if (!machine) return;
    await keepDisks();
    keys.releaseAll();
    machine = keys.machine = rewind = null;
}
/** Put an image from the store into the machine. */
async function loadDisk(m, id, pages, size) {
    if (m.disks.has(id)) return m.disks.get(id);
    const [info, image] = await Promise.all([store.get('disks', id), store.get('images', id)]);
    if (!info || !image) throw new Error('ディスクのファイルがありません');
    if (info.kind === 'cd') {
        let at = 0;
        const parts = await Promise.all(info.parts.map(async (p) => {
            const blob = image.slice(at, at += p.size), reader = p.size >= BIG ? await readerOf(blob) : null;
            return reader ? { name: p.name, reader } : { name: p.name, bytes: new Uint8Array(await blob.arrayBuffer()) };
        }));
        return m.disks.get(id) || m.addCd(id, info.name, parts);
    }
    const bytes = new Uint8Array(await image.arrayBuffer());
    const stored = new Map((await store.all('pages', store.pageRange(id))).map(([[, p], v]) => [p, v]));
    if (m.disks.has(id)) return m.disks.get(id);
    kept.set(id, { pages: stored, size: info.size });
    return m.addDisk(id, info.file, bytes, pages || stored, size || info.size);
}
const putIn = (m, kind, drive, id) => { if (kind === 'fdd') m.setFdd(drive, id); else if (kind === 'hdd') m.setHdd(drive, id); else m.setCd(id); };
/** How long the first tune of this game needs a slow machine: 0 for nearly all. */
async function firstDisk() {
    const id = settings.drives.fdd[0], d = id && await store.get('disks', id);
    if (!d) return null;
    const image = await store.get('images', id);
    return { name: d.name, sum: image ? bootSum(new Uint8Array(await image.slice(0, 4096).arrayBuffer()), /\.(d88|88d|d98|98d)$/i.test(d.file)) : 0 };
}
async function knownOpening() { const d = await firstDisk(); return d ? openingFor(d.name, d.sum) : 0; }
let cdLess = false;             // started from a hard disk without a CD
/** Switching on and putting a state back take a while, and each builds its machine: the later one waits, or its game is reset by the other. */
let turns = Promise.resolve();
const inTurn = (work) => { const done = turns.then(work); turns = done.catch(() => {}); return done; };
/** Switch on with what is in the drives. */
const boot = (help = false) => inTurn(() => bootNow(help));
async function bootNow(help) {
    if (loadedOther) loadedOther.frames = 0;
    await findGame();
    await cdBios();
    if (game && options.colours === undefined && isEight(game.title)) setOptions({ colours: 1 });
    const m = await machineFor(configOf(options, await filesInDrives())), other = playedBefore !== stateGame(game);
    played = undefined;
    const bad = (kind, i, e) => { settings.drives[kind][i] = null; failed('ディスクを入れられませんでした', e); }, kinds = ['hdd', 'cd', 'fdd'];
    for (const kind of kinds) for (let i = 0; i < m.slots[kind].length; i++) {
        const id = settings.drives[kind][i];
        if (id && m.slots[kind][i] !== id) try { await loadDisk(m, id); } catch (e) { bad(kind, i, e); }
    }
    const opening = await knownOpening();
    await sound.ready();
    // No waiting from here to the reset: the game from before must not run on with the disks of the next one
    for (const kind of kinds) for (let i = 0; i < m.slots[kind].length; i++) {
        const id = settings.drives[kind][i];
        if (m.slots[kind][i] !== id) try { putIn(m, kind, i, id); } catch (e) { bad(kind, i, e); }
    }
    saveSettings();
    sound.machineReset();
    applyMix();
    m.reset(openingOf(options, opening));
    cdLess = !m.slots.cd[0] && !m.slots.fdd[0] && !!m.slots.hdd[0];
    played = game;
    playedBefore = stateGame(game);
    await gameCheats(false);
    keepLastAuto(other);
    since = Date.now();
    setupMenu(help ? m : null);
    noTrouble();
    rewind.clear();
    setPaused(false);
    play();
    notePlayed();
    if (opening && options.board !== 128 && !help) await showTrouble('このゲームの曲は、音源ボードが「AMD-98」の時だけ鳴ります。', [['AMD-98にして起動', { board: 128 }]]);
}

// ---- the machine's own setup menu: HELP held down over a reset

// The menu looks for the key some way into the start: hold it for 3 seconds.
const HELP_KEY = 0x3F, HELP_FRAMES = 180;
let setup = null;               // { machine, frames, before } while the menu may be open
function setupMenu(m) {
    setup = m && { machine: m, frames: HELP_FRAMES, before: JSON.stringify(m.switches()) };
    touchOut.menu = m && { a: 'key:Enter', b: 'key:Escape' };
    controllerOut.menu = m && { 0: 'key:Enter', 1: 'key:Escape' };
    if (m) m.key(HELP_KEY, true);
}
function setupFrame() {
    if (setup.machine !== machine) { setupMenu(null); return; }
    if (setup.frames > 0) { if (--setup.frames === 0) machine.key(HELP_KEY, false); return; }
    if (machine.lamps() || trouble) endSetup();
}
/** The menu is over, a disk is read or asked for: keep what was chosen there. */
function endSetup() {
    const now = machine.switches(), changed = JSON.stringify(now) !== setup.before;
    setupMenu(null);
    if (!changed) return;
    const o = { dip: now.dip, msw: now.msw, gdc: now.dip[1] & 0x80 ? 25 : 5 };
    if (!isIa32(options.cpu)) o.cpu = now.dip[2] & 0x80 ? 'v30' : '286';
    setOptions(o);
    fillSettings();
    toast('設定メニューの変更を記憶しました');
}
async function resetNow(help) {
    sound.start().catch(() => {});
    if (running && !trouble && !await ask(help ? 'リセットして、本体の設定メニューを開きますか？ セーブしていない続きは消えます。' : 'リセットしますか？ セーブしていない続きは消えます。')) return;
    takeChosen();
    try { await boot(help); closeSheet(); } catch (e) { failed('起動できませんでした', e); return; }
    if (help) toast('設定メニュー：十字キーで選ぶ、Aで決定、Bで戻る');
}

// ---- when a disk does not start

const media = async (id, d) => {
    const ext = (/\.(\w+)$/.exec(d.file) || [, '?'])[1].toUpperCase();
    if (d.kind !== 'fdd') return ext;
    if (!/^(D88|88D|D98|98D)$/.test(ext)) return `${ext} ${bytesText(d.size)}`;
    const image = await store.get('images', id), head = new Uint8Array(await image.slice(0, 32).arrayBuffer());
    return `${ext}・${{ 0: '2D', 0x10: '2DD', 0x20: '2HD', 0x30: '1D', 0x40: '1DD' }[head[27]] || '不明'}`;
};
/** What runs now, in one line: for a picture of the screen when something is wrong. */
async function describe() {
    const parts = [];
    for (const [label, id] of [['FD1', settings.drives.fdd[0]], ['HD1', settings.drives.hdd[0]]]) {
        const d = id && await store.get('disks', id);
        if (d) parts.push(`${label}：${await media(id, d)}`);
    }
    const roms = new Set((await store.all('files')).filter(([, f]) => f.kind === '98').map(([key]) => key));
    const c = machine ? machine.setup.core : coreFor(options, await filesInDrives());
    parts.push({ np2: 'ネコ2', np2kai: 'ネコ2kai', np21kai: 'ネコ2kai(386)' }[c], `${options.cpu.toUpperCase()} ${options.mhz}MHz`, `BIOS：${!roms.has('bios.rom') ? '内蔵' : options.realBios === false ? '内蔵（実機のものは休み）' : '実機'}`,
        `音源：${(BOARDS.find(([v]) => v === options.board) || [, '?'])[1]}${options.board ? `・ROM${options.soundRom === false ? 'なし' : [...roms].some((r) => /^sound/.test(r)) ? 'あり' : '内蔵'}` : ''}`);
    if (options.engine === 'fmgen') parts.push('fmgen');
    if (Object.keys(options.sound || {}).length) parts.push('ボードの設定を変更');
    if (options.quickload) parts.push('高速読み込み');
    const sends = performance.now() - sound.midiAt < 10000;
    if (sends || settings.midi !== 'off') parts.push(`MIDI：${settings.midi === 'off' ? '使わない' : settings.midi}・${!sends ? '信号なし' : sound.module ? `信号あり・負荷${sound.midiLoad}%・遅れ${Math.max(0, sound.midiBreaks - (paceBefore || pace || { midi: 0 }).midi)}回` : '信号あり'}`);
    parts.push(`音の出口：${!sound.context ? 'まだ' : silent || !sound.running ? '停止' : '動作中'}`);
    if (paceText()) parts.push(paceText());
    return parts.join('／');
}
const TROUBLE = [
    ['disk', /<3705> <3905> <4605> <6005> <4705>/, 'このディスクからは起動できませんでした。ゲームの1枚目（システムディスク）か確かめてください。'],
    ['disk', /^How many files/i, 'BASICが答えを待っています。リターンキーで進むことがあります。進まない時は、ゲームの1枚目のディスクか確かめてください。'],
    ['basic', /^Out of (string space|memory)/i, 'BASICがメモリー不足などで止まっているようです。音源をなくすと動くことがあります。'],
    ['basic', /^(Disk I\/O error|Syntax error|Illegal function call|Type mismatch|File not found|Device I\/O error)/i, 'BASICのプログラムがエラーで止まっているようです。設定を変えると動くことがあります。'],
];
let trouble = '', sinceLook = 0, looks = 0;
/** Look at the text now and then in the first minutes after a start. */
function lookForTrouble() {
    if (trouble || looks > 180 || ++sinceLook < 60) return;
    sinceLook = 0;
    looks++;
    if (!options.colours && machine.wantsEight) {
        trouble = 'eight';
        showTrouble('8色用のゲームが、16色の設定で動いています。色が違う時や、色の変化が出ない時は、8色で最初から起動してください。', [['8色で起動', { colours: 1 }]]).catch((e) => console.error(e));
        return;
    }
    const rows = machine.text(), hit = TROUBLE.find(([, re]) => rows.some((r) => re.test(r)));
    if (!hit) return;
    trouble = hit[0];
    showTrouble(hit[2]).catch((e) => console.error(e));
}
function noTrouble() { trouble = ''; sinceLook = looks = 0; $('trouble').hidden = true; }
async function showTrouble(text, offers) {
    const p = el('p', text);
    p.append(el('small', await describe()));
    const b = el('div', '', { className: 'buttons' });
    const offer = (label, o) => { if (Object.keys(o).some((k) => options[k] !== o[k])) b.append(button(label, () => { sound.start().catch(() => {}); again(o); })); };
    if (offers) for (const o of offers) offer(...o);
    else if (trouble === 'disk') b.append(button('ディスクを選び直す', () => openSheet('disks')));
    else {
        offer('音源なしで起動', { board: 0 });
        offer('初代98の設定で起動', PRESETS[0][2]);
    }
    if (!offers) offer('ネコ2kaiで起動', { emulator: 'kai' });
    b.append(button('閉じる', () => { $('trouble').hidden = true; }));
    $('trouble').replaceChildren(p, b);
    $('trouble').hidden = false;
}
/** A game with a CD starts with the BIOS that is built in: with one from an older machine, the music of a CD game was too fast. Only until it has settings of its own. */
async function cdBios() {
    if (game && !game.known && settings.drives.cd[0] && options.realBios !== false && await store.get('files', 'bios.rom')) setOptions({ realBios: false });
}
/** A game on a hard disk may need its CD as well: the one it had last time, or the one that the user picks. */
async function cdFor(id) {
    const { drives } = settings, every = (await store.all('disks')).filter(([, d]) => d.kind === 'cd').sort(([, a], [, b]) => (b.added || 0) - (a.added || 0)), cds = every.slice(0, 6);
    if (drives.cd[0] || !cds.length) return;
    const before = settings.cds[id];
    let cd = every.some(([i]) => i === before) ? before : null;
    if (!cd && before !== '') {
        const n = await ask(`「${((await store.get('disks', id)) || { name: 'このハードディスク' }).name.replace(/\.\w+$/, '')}」はCDも使うゲームですか？ 使わないゲームなら「CDなしで起動」を選んでください。次からは聞きません。`, cds.map(([, d]) => `「${d.name.replace(/\.\w+$/, '')}」を入れて起動`), 'CDなしで起動');
        cd = n ? cds[n - 1][0] : '';
    }
    settings.cds = { ...settings.cds, [id]: cd || '' };
    if (!cd) return;
    drives.cd = [cd];
    await findGame();
    await cdBios();
    if (!isIa32(options.cpu)) { setOptions(PRESETS.find(([p]) => p === 'bx')[2]); fillSettings(); toast('CDのゲームなので、本体を「PC-9821・486（66MHz）」にしました', 5000); }
}
const chosen = new Map();       // drive ('hdd0') -> the disk that goes in with the next start
const byHand = new Set();       // the drives that were filled by hand since the sheet was opened
const cdBelongs = (hdd, cd) => { if (hdd) settings.cds = { ...settings.cds, [hdd]: cd }; };
/** The machine starts anew: now the disks that were chosen for it go in. */
function takeChosen() {
    const { drives } = settings;
    for (const [slot, id] of chosen) {
        const kind = slot.slice(0, -1);
        drives[kind] = drives[kind].map((v, i) => (i === +slot.slice(-1) ? id : v === id ? null : v));
    }
    if (chosen.has('cd0')) cdBelongs(drives.hdd[0], drives.cd[0]);
    chosen.clear();
    saveSettings();
}
/** Start with the drives just as they are. */
async function startDrives() {
    sound.start().catch(() => {});
    if (running && !trouble && !await ask('今のゲームを終わって、選んだディスクで起動しますか？')) return;
    takeChosen();
    const { fdd, hdd } = settings.drives;
    if (!fdd[0] && hdd[0]) await cdFor(hdd[0]);
    saveSettings();
    try { await boot(); closeSheet(); } catch (e) { failed('起動できませんでした', e); }
}
/** Start this disk: the first of a game in drive 1, and the next one in drive 2. What was just put in by hand stays.
 * `group`: what startOf() says of a game: { next, cd }, the disk for drive 2 and the CD. */
async function startDisk(kind, id, group = null) {
    sound.start().catch(() => {});
    if (running && !trouble && !await ask('今のゲームを終わって、このディスクで起動しますか？')) return;
    const newCd = byHand.has('cd0') || chosen.has('cd0');
    takeChosen();
    const { drives } = settings, cd = group && group.cd && !newCd ? group.cd.id : null;
    if (cd && settings.cds[id] === undefined) settings.cds = { ...settings.cds, [id]: cd };
    if (kind === 'hdd') {
        const together = drives.hdd[0] === id;
        if (!together && !newCd) drives.cd = [null];     // the CD of the game from before
        drives.hdd = [id, drives.hdd[1] === id ? null : drives.hdd[1]];
        drives.fdd = drives.fdd.map((v, i) => (together && byHand.has(`fdd${i}`) ? v : null));
        if (!drives.fdd[0]) await cdFor(id);
    } else if (byHand.has('fdd1') && drives.fdd[1] && drives.fdd[1] !== id) drives.fdd = [id, drives.fdd[1]];
    else if (group) drives.fdd = [id, group.next ? group.next.id : null];
    else {
        const all = (await store.all('disks')).filter(([, d]) => d.kind === 'fdd').sort(([, a], [, b]) => a.name.localeCompare(b.name, 'ja', { numeric: true }));
        const plain = plainTitle(all.find(([i]) => i === id)[1].name), set = plain ? all.filter(([, d]) => plainTitle(d.name) === plain).map(([i]) => i) : [];
        drives.fdd = [id, set[set.indexOf(id) + 1] || (set.includes(drives.fdd[1]) && drives.fdd[1] !== id ? drives.fdd[1] : null)];
    }
    if (kind === 'fdd' && cd) { drives.cd = [null]; await cdFor(id); }
    saveSettings();
    try { await boot(); closeSheet(); } catch (e) { failed('起動できませんでした', e); }
}

// ---- running

let last = 0, owed = 0, sinceRewind = 0, backAt = 0, backState = null, sinceAuto = 0, frames = 0;
const speedNow = () => (fastBy.size ? settings.fast : settings.speed);
// Quick loading: while the game reads a disk, and for some frames after, so that
// a load made of many small reads is one.
const LOAD_SPEED = 8, LOAD_FRAMES = 20;
let loading = 0;

/**
 * The picture is made larger by a whole number, more than the screen shows, and the browser brings it to size.
 * Straight to a size like 2.55 times, some dots were wider than others: stripes in every shaded area.
 */
const plain = document.createElement('canvas'), plainContext = plain.getContext('2d', { alpha: false });
let times = 1;
function draw() {
    const p = machine.picture();
    if (p) {
        plain.width = p.stride; plain.height = p.height;
        plainContext.putImageData(new ImageData(p.data, p.stride, p.height), 0, 0);
        paint();
    }
}
function paint() {
    const c = $('canvas'), n = settings.smooth ? 1 : times, w = plain.width * n, h = plain.height * n;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    context.imageSmoothingEnabled = false;
    context.drawImage(plain, 0, 0, w, h);
}
new ResizeObserver(() => {
    const n = Math.max(1, Math.min(5, Math.ceil(Math.max($('canvas').clientWidth / 640, $('canvas').clientHeight / (plain.height || 400)) * devicePixelRatio - 0.01)));
    if (n !== times) { times = n; if (machine) paint(); }
}).observe($('canvas'));
function play() {
    $('start').hidden = true;
    if (running) return;
    running = true;
    alive(!document.hidden);
    last = performance.now();
    owed = 0;
    requestAnimationFrame(loop);
}
/** For the order of the list of disks */
function notePlayed() {
    for (const id of Object.values(machine.slots).flat()) if (id) settings.shelf.played[id] = Date.now();
    saveSettings();
}
let silent = false;             // the phone plays nothing of this page
let waking = false;             // back from sleep: the game stands still until the sound is there
let mute = false;               // the user goes on without it
let wakeTap = 0;
/** All that is pressed while this is up wakes the sound, and nothing of it reaches the game. */
function showWake(on) {
    const w = $('wake');
    if (on === !w.hidden) return;
    if (!on && performance.now() - wakeTap < 400) return;       // the rest of the same tap comes after it
    w.hidden = !on;
    controller.blocked = on ? wakeSound : null;
    if (on) { downNow.clear(); touchOut.releaseAll(); keys.releaseAll(); }
}
function wakeSound() {
    wakeTap = performance.now();
    sound.tap().catch((e) => failed('音を出せません', e));
}
/** Of the last 10 to 20 seconds: does this device keep up? made / asked, and how often the sound broke. */
let pace = null, paceBefore = null;
function keepPace(asked, made, work) {
    if (!pace || pace.asked > 10) { paceBefore = pace; pace = { asked: 0, made: 0, work: 0, dry: sound.breaks, midi: sound.midiBreaks }; }
    pace.asked += asked;
    pace.made += made;
    pace.work = Math.max(pace.work, work);
}
function paceText() {
    if (!pace) return '';
    const p = paceBefore || pace, asked = pace.asked + (paceBefore ? p.asked : 0), made = pace.made + (paceBefore ? p.made : 0);
    if (asked < 2) return '';
    return `速さ${Math.round(made / asked * 100)}%・音切れ${Math.max(0, sound.breaks - p.dry)}回・処理は最大${Math.round(Math.max(p.work, pace.work))}ms`;
}
/**
 * The game stands until the player is ready: 'lost' = the controller went away, 'ready' = a state came back.
 * Any button, key or touch for the game ends it.
 */
let standing = '';
function stand(why) { if (running && !paused) { standing = why; pauseLooks(); } }
/** A press goes on with the game. eat: the game does not hear of it, nor of what else the same press does. */
let eating = false;
function begin(eat) {
    if (!standing) return eating && !!eat;
    goOn();
    if (eat) { eating = true; queueMicrotask(() => { eating = false; }); }
    return !!eat;
}
function goOn() { if (standing) { standing = ''; pauseLooks(); } }
/** The game waits while a menu is open. Not behind the page of the sound: that is set by ear. */
const inMenu = () => !$('sheet').hidden && sheetPage !== 'midi';
const stopped = () => !!(paused || standing || inMenu() || busy || asking || (layouts && layouts.busy));
function loop(now) {
    if (!running || !machine) { running = false; return; }
    requestAnimationFrame(loop);
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    if (silent === sound.watch(dt)) { silent = !silent; banner(); }
    if (sound.alive) waking = mute = false;
    const held = sound.heard && !mute && !stopped();
    showWake(held && silent);
    if (held && (waking || !$('wake').hidden)) { sound.idle = true; return; }
    sound.idle = !!(rewindBy.size || stopped());
    if (rewindBy.size) { stepBack(now); return; }
    if (stopped()) return;
    try {
        const speed = loading > 0 ? Math.max(LOAD_SPEED, speedNow()) : speedNow(), one = machine.frameSeconds;
        moveMouse(dt);
        keys.tick(now, speed);
        owed += dt * speed * (1 + sound.correction);
        const begin = performance.now();
        let made = 0;
        while (owed >= one) {
            owed -= one;
            const late = performance.now() - begin > 30;
            const lastOne = owed < one || late;
            machine.frame(lastOne);
            cheats.apply(machine);
            if (options.cleanPcm) cleanPcm.apply(machine);
            if (setup) setupFrame();
            if (loadedOther && loadedOther.frames) watchLoaded();
            loading--;
            const sounds = loading > 0 && machine.streaming;       // it reads for what is heard: back to the usual speed
            keys.frame();
            touchOut.frame();
            controllerOut.frame();
            sound.frame(machine.pcm, machine.midi, speed);
            sinceRewind += one / speed;
            made += one;
            clickEnds();
            if (sounds) loading = 0;
            if (late || sounds) { owed = 0; break; }
        }
        draw();
        if (sinceRewind >= 0.25) { sinceRewind = 0; rewind.push(sound.midi.take()); }
        if (loading <= 0) keepPace(dt * speed, made, performance.now() - begin);
        showLamps();
        if (machine.poweredOff()) { toast('ゲームが電源を切りました'); setPaused(true); }
    } catch (e) {
        running = false;
        failed('エミュレータが止まりました。「ディスク」のリセットを押してください', e);
        machine = keys.machine = null;
        return;
    }
    sinceAuto += dt;
    if (sinceAuto > 30) { sinceAuto = 0; autoSave(true); }
    lookForTrouble();
    if (++frames % 20 === 0) kbd.lamps(machine.locks);
}
function showLamps() {
    const bits = machine.lamps();
    if (bits && options.quickload && !machine.streaming) loading = LOAD_FRAMES;
    for (const i of $('lamps').children) i.classList.toggle('on', !!(bits & i.dataset.lamp));
}
function setPaused(on) {
    paused = on;
    standing = '';
    pauseLooks();
    if (on) keys.releaseAll();
}
function pauseButton() { if (standing) goOn(); else setPaused(!paused); }
function pauseLooks() {
    const on = !!(paused || standing);
    $('pause').textContent = $('pause-tap').textContent = on ? '再開' : '一時停止';
    $('pause-tap').setAttribute('aria-pressed', on);
    banner();
}
function banner() {
    const s = speedNow();
    const text = rewindBy.size ? `◀◀ 巻き戻し（残り${Math.round(rewind ? rewind.length / 4 : 0)}秒）` : paused ? '一時停止' : running && inMenu() ? 'メニューを閉じると続きから動きます' : standing === 'lost' ? 'コントローラーが切れました（ボタンか画面で再開）' : standing ? 'ボタンか画面を押すと動きます' : silent && mute ? '音なし（タップすると鳴ります）' : s !== 1 ? `▶ ${s}倍` : '';
    $('banner').textContent = text;
    $('banner').hidden = !text;
}

// ---- rewind

function stepBack(now) {
    if (now < backAt || !rewind) return;
    backAt = now + 80;
    const s = rewind.back();
    if (!s) return;
    backState = s;
    machine.frame(true);
    draw();
    banner();
}
function holdRewind(source, on) {
    if (on === rewindBy.has(source)) return;
    if (on) {
        if (!machine || !running || busy) return;
        if (!rewindBy.size) { sound.hushModule(); backAt = 0; backState = null; }
        rewindBy.add(source);
    } else {
        rewindBy.delete(source);
        if (!rewindBy.size && machine && backState) {
            // the picture took a frame: back to the state itself
            keys.releaseAll();
            machine.load(backState);
            sound.midi.put(backState.extra);
            sound.restoreModule();
            for (const d of machine.disks.values()) diskChanged(d);
            backState = null;
            sinceRewind = 0;
            if (settings.standAfter) stand('ready');
        }
    }
    banner();
}

// ---- disks: what the machine writes stays on the device

const kept = new Map();     // id -> { pages, size } as in the store
let keepTimer = 0, keeping = Promise.resolve();
function diskChanged() { if (!keepTimer) keepTimer = setTimeout(keepDisks, 1000); }
function keepDisks() {
    clearTimeout(keepTimer);
    keepTimer = 0;
    if (!machine || frozen) return keeping;
    machine.syncDisks();
    const list = [], after = [];
    for (const d of machine.disks.values()) {
        const before = kept.get(d.id);
        if (!before || (before.pages === d.pages && before.size === d.size)) continue;
        for (const [p, v] of d.pages) if (before.pages.get(p) !== v) list.push(['pages', [d.id, p], v]);
        for (const p of before.pages.keys()) if (!d.pages.has(p)) list.push(['pages', [d.id, p]]);
        after.push([d.id, { pages: d.pages, size: d.size }, before.size !== d.size]);
    }
    if (!after.length) return keeping;
    for (const [id, now] of after) kept.set(id, now);
    keeping = keeping.then(async () => {
        for (const [id, now, resized] of after) {
            if (!resized) continue;
            const info = await store.get('disks', id);
            if (info) list.push(['disks', id, { ...info, size: now.size }]);
        }
        await store.write(list);
    }).catch((e) => failed('ディスクへの書き込みを端末に残せませんでした', e));
    return keeping;
}

const FLOPPY = /\.(d88|88d|d98|98d|fdi|xdf|hdm|tfd|dup|2hd|2dd|hdb|flp|ima|img|bin|dsk|fdd|nfd|dcp|dcu|dip|fim)$/i;
const HARD = /\.(hdi|nhd|thd|hdd|slh|vhd|hdn|hds)$/i;
const FLOPPY_KAI = /\.(nfd|dcp|dcu|fdd|dip|fim)$/i;
const RAW = [1228800, 1261568, 1474560];

/** A D88 file may hold several disks one after another. */
function splitD88(name, bytes) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length), parts = [];
    for (let at = 0; at + 688 <= bytes.length;) {
        const size = v.getUint32(at + 28, true);
        if (size < 688 || at + size > bytes.length + 16) break;
        parts.push(bytes.slice(at, at + size));
        at += size;
    }
    if (parts.length < 2) return [{ name, bytes }];
    return parts.map((b, i) => ({ name: name.replace(/(\.\w+)$/, ` (${i + 1})$1`), bytes: b }));
}
/** Plain images of 2DD disks (640 and 720 KB) as D88. */
function wrap2dd(name, bytes) {
    const sectors = bytes.length / 160 / 512, track = sectors * 528;
    const out = new Uint8Array(688 + 160 * track), v = new DataView(out.buffer);
    out[27] = 0x10;
    v.setUint32(28, out.length, true);
    for (let t = 0; t < 160; t++) {
        const start = 688 + t * track;
        v.setUint32(32 + t * 4, start, true);
        for (let s = 0; s < sectors; s++) {
            const at = start + s * 528;
            out.set([t >> 1, t & 1, s + 1, 2], at);
            v.setUint16(at + 4, sectors, true);
            v.setUint16(at + 14, 512, true);
            out.set(bytes.subarray((t * sectors + s) * 512, (t * sectors + s + 1) * 512), at + 16);
        }
    }
    return { name: name.replace(/(\.\w+)?$/, '.d88'), bytes: out };
}
async function addDiskFile(name, bytes, kind) {
    const id = await store.hash(bytes);
    const old = await store.get('disks', id);
    if (old) { await store.write([['disks', id, { ...old, added: Date.now() }]]); return id; }      // to the top of the list
    await store.write([
        ['disks', id, { name, file: name, kind, size: bytes.length, base: bytes.length, added: Date.now() }],
        ['images', id, new Blob([bytes])],
    ]);
    return id;
}
const percent = (what) => { let last = -1; return (x) => { const n = Math.round(x * 100); if (n !== last) { last = n; busyWith(`${what}… ${n}%`); } }; };
async function addCdFiles(cd) {
    const blob = new Blob(cd.parts.flatMap((p) => p.bytes));
    const id = await store.hashBlob(blob, percent('確認中'));
    const old = await store.get('disks', id);
    if (old) { await store.write([['disks', id, { ...old, added: Date.now() }]]); return; }
    const parts = cd.parts.map((p) => ({ name: p.name, size: p.bytes.reduce((n, b) => n + (b.size ?? b.length), 0) }));
    await store.write([['disks', id, { name: cd.name, file: cd.file, kind: 'cd', size: blob.size, base: blob.size, parts, added: Date.now() }], ['images', id, blob]]);
}
/** Put the machine's own ROMs where they belong. Returns the other files. */
let romReport = null;                       // lines about the last files: [name, what became of it, ok]
async function addRoms(files) {
    const { found, spare, doubt, wrong, rest } = sortRoms(files);
    const has = (id) => found.some(({ slot }) => slot.id === id);
    if (has('font.rom') && has('font.bmp')) spare.push(found.splice(found.findIndex(({ slot }) => slot.id === 'font.bmp'), 1)[0].file);
    for (const { slot, file } of found) {
        const list = [['files', slot.id, { name: slot.id, kind: '98', text: slot.text, file: file.name, bytes: file.bytes }]];
        if (slot.group === '文字') list.push(['files', slot.id === 'font.rom' ? 'font.bmp' : 'font.rom']);
        await store.write(list);
    }
    if (found.length) fileStamp++;
    const lines = [
        ...found.map(({ slot, file }) => [file.name, `${slot.text}として入れました`, true]),
        ...doubt.map(({ slot, files: f }) => [f.map((x) => x.name).join('、'), `どれも「${slot.text}」に見えて、決められません。使うものを1つだけ選んで追加してください`, false]),
        ...wrong.map(({ slot, file }) => [file.name, `使えません。中身か大きさが違います（必要なもの：${slot.need}）`, false]),
        ...spare.map((f) => [f.name, '使わないので入れていません（なくて大丈夫です）', true]),
    ];
    return { found: found.length, lines, rest };
}
/** Sort the user's files into disks and ROMs. */
async function addFiles(list) {
    let files = [];
    const bad = [];
    let disks = 0, roms = 0, modules = 0, report = [];
    busyWith('読み込み中…');
    try {
        for (const f of list) {
            const head = new Uint8Array(await f.slice(0, 4).arrayBuffer());
            if (/\.zip$/i.test(f.name) || (head[0] === 0x50 && head[1] === 0x4B && head[2] === 3 && head[3] === 4)) {
                try { files.push(...await store.unzip(f, percent('ZIPを開いています'))); } catch (e) { bad.push(`${f.name}：${e.message}`); }
            } else files.push(f.size < BIG ? { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) } : { name: f.name, blob: f });
        }
        busyWith('読み込み中…');
        const { cds, rest, errors } = takeCds(files);
        for (const f of rest) if (f.blob) f.bytes = new Uint8Array(await f.blob.arrayBuffer());
        bad.push(...errors);
        for (const cd of cds) { await addCdFiles(cd); disks++; }
        const own = await addRoms(rest);
        roms = own.found;
        report = own.lines;
        files = own.rest;
        const unknown = [];
        for (const f of files) {
            const name = f.name.toLowerCase();
            if (HARD.test(name)) { await addDiskFile(f.name, f.bytes, 'hdd'); disks++; continue; }
            if (/\.(d88|88d|d98|98d)$/.test(name)) { for (const d of splitD88(f.name, f.bytes)) { await addDiskFile(d.name, d.bytes, 'fdd'); disks++; } continue; }
            if (/\.fdi$/.test(name) || FLOPPY_KAI.test(name) || RAW.includes(f.bytes.length)) { await addDiskFile(f.name, f.bytes, 'fdd'); disks++; continue; }
            if (f.bytes.length === 655360 || f.bytes.length === 737280) { const d = wrap2dd(f.name, f.bytes); await addDiskFile(d.name, d.bytes, 'fdd'); disks++; continue; }
            unknown.push(f);
        }
        const maybe = unknown.filter((f) => f.bytes.length >= 4096 && f.bytes.length <= 8 << 20);
        const found = maybe.length ? await identifyRoms(base, maybe) : [];
        for (const f of unknown) {
            const r = found[maybe.indexOf(f)];
            if (r) { await store.write([['files', `midi/${await store.hash(f.bytes)}`, { name: f.name, kind: r.core, text: r.text, bytes: f.bytes }]]); modules++; }
            else bad.push(FLOPPY.test(f.name) ? `${f.name}：この大きさのフロッピーには対応していません` : f.name);
        }
    } catch (e) { failed('ファイルを追加できませんでした', e); return; } finally { busyWith(''); store.dropPieces().catch(() => {}); }
    const parts = [disks && `ディスク${disks}枚`, roms && `本体のROM${roms}個`, modules && `音源のROM${modules}個`].filter(Boolean);
    if (disks) shelf.clear();
    if (parts.length) toast(`${parts.join('、')}を追加しました`);
    if (bad.length) toast(`読めないファイル：${bad.slice(0, 4).join('、')}${bad.length > 4 ? ` ほか${bad.length - 4}個` : ''}`, 7000);
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    if (modules) await midiAdded();
    const romsOnly = report.length || (sheetPage === 'machine' && !$('sheet').hidden);
    if (romsOnly) romReport = [...report, ...bad.map((t) => [t, '種類が分からないので、入れていません', false])];
    if (report.length && !disks && !modules) { openSheet('machine'); await pages.machine(); $('rom-head').scrollIntoView(); } else refresh();
}
async function showRoms() {
    const have = new Map((await store.all('files')).filter(([, f]) => f.kind === '98').map(([key, f]) => [key, f]));
    const line = (mark, name, text) => { const p = el('p', `${mark} ${name} `); p.append(el('small', text)); return p; };
    const result = $('rom-result');
    result.hidden = !romReport || !romReport.length;
    if (!result.hidden) {
        result.replaceChildren(el('h3', '今回追加したファイル'), ...romReport.map(([name, text, ok]) => line(ok ? '✓' : '×', name, text)));
        if (running && machine && machine.stamp !== fileStamp) result.append(el('p', '入れたROMは、本体をリセットすると使われます。先にセーブしてください。', { className: 'hint' }), button('リセットして使う', () => $('reset').onclick()));
    }
    const groups = new Map();
    for (const s of SLOTS98) { if (!groups.has(s.group)) groups.set(s.group, []); groups.get(s.group).push(s); }
    const rows = [];
    for (const [group, slots] of groups) {
        const here = slots.filter((s) => have.has(s.id));
        if (!here.length) { if (group !== 'SCSIのROM') rows.push(line('－', group, 'まだありません。内蔵の代わりのもので動きます' + (group === 'リズム音' ? '（リズム音だけは鳴りません）' : ''))); continue; }
        if (group === 'リズム音') rows.push(line(here.length === 6 ? '✓' : '△', group, here.length === 6 ? '6個そろっています' : `あと ${slots.filter((s) => !have.has(s.id)).map((s) => s.id).join('、')}`));
        for (const s of here) {
            const f = have.get(s.id), item = el('div', '', { className: 'item rom' });
            item.append(line('✓', s.text, f.file && f.file !== s.id ? f.file : s.id), button('削除', async () => {
                if (!await ask(`「${s.text}」を端末から削除しますか？`)) return;
                await store.write([['files', s.id]]);
                fileStamp++; romReport = null; refresh();
            }));
            rows.push(item);
        }
    }
    $('rom-list').replaceChildren(...rows);
}

/** Does this disk go into the machine as it runs? A hard disk does not, and some images need the other emulator. */
async function goesIn(kind, id) {
    const { core } = machine.setup;
    if (kind === 'cd') return core === 'np21kai';
    return kind === 'fdd' && (core !== 'np2' || !needsKai((await store.get('disks', id)).file));
}
/** Put a disk in a drive. It never starts the machine: what does not go in now is kept for the next start. */
async function insert(kind, drive, id) {
    const slot = kind + drive, live = machine && running, { name } = await store.get('disks', id), label = DRIVES.find(([, k, i]) => k === kind && i === drive)[0];
    // one image, one drive
    for (const [k, v] of chosen) if (v === id) chosen.delete(k);
    byHand.add(slot);
    if (live && !await goesIn(kind, id)) {
        chosen.set(slot, id);
        toast(`${label}に選びました：${name}。次に起動する時から使います。「▶ 起動」を押すと始まります`, 5000);
        refresh();
        return;
    }
    chosen.delete(slot);
    settings.drives[kind] = settings.drives[kind].map((v, i) => (i === drive ? id : v === id ? null : v));
    if (kind === 'cd') cdBelongs(chosen.get('hdd0') || settings.drives.hdd[0], id);
    saveSettings();
    if (!live) {
        $('again').hidden = true;       // it names what was there before
        toast(`${label}に入れました：${name}。「▶ 起動」を押すと始まります`, 4000);
        refresh();
        return;
    }
    await keepDisks();          // what was written last to a disk that goes out now
    await loadDisk(machine, id);
    if (kind === 'cd') {
        machine.setCd(id);
        toast(`CDを入れました：${name}`);
        refresh();
        if (cdLess) {
            cdLess = false;
            if (await ask('CDを入れました。起動する時にCDが要るゲームは、起動し直すと動きます。', ['起動し直す'], 'このまま続ける')) { takeChosen(); await boot(); closeSheet(); }
        }
        return;
    }
    for (let i = 0; i < 2; i++) if (machine.slots.fdd[i] !== settings.drives.fdd[i] && settings.drives.fdd[i] === null) machine.setFdd(i, null);
    machine.setFdd(drive, id);
    toast(`${label}に入れました：${name}${drive === 0 ? '。このディスクで始める時は「▶ 起動」を押してください' : ''}`);
    refresh();
}
const DRIVES = [['FD1', 'fdd', 0], ['FD2', 'fdd', 1], ['HD1', 'hdd', 0], ['HD2', 'hdd', 1], ['CD', 'cd', 0]];
/** Take out what is in these drives (rows of DRIVES). The machine runs on, without a reset. */
async function eject(drives) {
    if (busy) return;
    const dropped = drives.filter(([, kind, i]) => chosen.delete(kind + i));
    const full = drives.filter(([, kind, i]) => settings.drives[kind][i]), live = machine && running;
    if (!full.length) { if (dropped.length) refresh(); return; }
    const hdds = full.filter(([, kind]) => kind === 'hdd').map(([, , i]) => i);
    if (live && hdds.length && !await ask('ハードディスクも取り出しますか？ ハードディスクで動いているゲームは、続きが動かなくなります。')) return;
    if (live) {
        await keepDisks();
        keys.releaseAll();
        if (hdds.length) { undo = snapshot(); undoText = '取り出す前に戻る'; }
        for (const [, kind, i] of full) {
            if (kind === 'fdd' && machine.slots.fdd[i]) machine.setFdd(i, null);
            if (kind === 'cd' && machine.slots.cd[i]) machine.setCd(null);
        }
        machine.ejectHdd(hdds);
    }
    if (full.some(([, kind]) => kind === 'cd') && settings.drives.hdd[0]) { const { [settings.drives.hdd[0]]: gone, ...others } = settings.cds; settings.cds = others; }
    for (const [, kind, i] of full) settings.drives[kind][i] = null;
    saveSettings();
    if (!mainDisk(settings.drives)) $('again').hidden = true;
    toast(`${full.map(([label]) => label).join('、')}から取り出しました${live && hdds.length ? '。「セーブ」の「取り出す前に戻る」で戻せます' : ''}`, live && hdds.length ? 5000 : 2500);
    refresh();
}

// ---- a folder of the user, where the browser can keep one (not on the iPhone)

const LISTED = (name) => HARD.test(name) || FLOPPY.test(name) || /\.(zip|cue|ccd|cdm|mds|nrg|iso|rom)$/i.test(name);
let folder = null, folderFiles = [];
async function openFolder(handle) {
    if (await handle.queryPermission({ mode: 'read' }) !== 'granted' && await handle.requestPermission({ mode: 'read' }) !== 'granted') { toast('フォルダーを読む許可がありません'); return; }
    const found = [];
    const walk = async (dir, path, depth) => {
        const here = [];
        for await (const h of dir.values()) {
            if (found.length > 3000) return;
            if (h.kind === 'file') here.push({ name: h.name, path, handle: h, here });
            else if (depth < 4) await walk(h, `${path}${h.name}/`, depth + 1);
        }
        found.push(...here);
    };
    await walk(handle, '', 0);
    folderFiles = found.filter((f) => LISTED(f.name)).sort((a, b) => (a.path + a.name).localeCompare(b.path + b.name, 'ja', { numeric: true }));
    showFolder();
}
/** A CD-ROM comes with the files beside it. */
async function addFromFolder(f) {
    const files = [await f.handle.getFile()], stem = (n) => n.replace(/\.\w+$/, '').toLowerCase();
    if (/\.(cue|ccd|cdm|mds)$/i.test(f.name)) {
        const text = /\.cue$/i.test(f.name) ? new TextDecoder('shift_jis').decode(await files[0].arrayBuffer()).toLowerCase() : '';
        for (const o of f.here) {
            if (o !== f && /\.(bin|img|mdf)$/i.test(o.name) && (stem(o.name) === stem(f.name) || text.includes(o.name.toLowerCase()))) files.push(await o.handle.getFile());
        }
    }
    await addFiles(files);
}
function showFolder() {
    $('folder').hidden = !window.showDirectoryPicker;
    $('folder-open').hidden = !folder;
    if (folder) $('folder-open').textContent = `「${folder.name}」を開く`;
    $('folder-pick').textContent = folder ? '別のフォルダーを選ぶ' : 'フォルダーを選ぶ';
    $('folder-list').replaceChildren(...folderFiles.map((f) => {
        const item = el('div', '', { className: 'item' }), p = el('p', f.name + ' '), b = el('div', '', { className: 'buttons' });
        p.append(el('small', f.path));
        b.append(button('追加', () => addFromFolder(f)));
        item.append(p, b);
        return item;
    }));
}
$('folder-pick').onclick = async () => {
    try {
        folder = await window.showDirectoryPicker({ id: 'web98', mode: 'read' });
        await store.write([['files', 'folder', { kind: 'folder', handle: folder }]]);
        await openFolder(folder);
    } catch (e) { if (e.name !== 'AbortError') failed('フォルダーを開けませんでした', e); }
};
$('folder-open').onclick = () => openFolder(folder).catch((e) => failed('フォルダーを開けませんでした。選び直してください', e));

// ---- states: every game has its own, under [game, slot]. Slots: 'auto', 'last' (the 'auto' from before the
// machine was switched on again), 'quick' and 's1' to 's8'. A key without a game is from before that.

const SLOTS = [['quick', 'クイック'], ...Array.from({ length: 8 }, (_, i) => [`s${i + 1}`, `スロット${i + 1}`])];
const OLD = '\n';               // the group of states that belong to no game we know
const stateGame = (g) => (g ? g.set || g.id : '');
let played, playedBefore;       // the game that the machine runs; undefined while disks and machine are changed
let since = 0;                  // when it was switched on; 0: it goes on from a state
const nowPlayed = () => (played === undefined ? game : played);
/** Sort the states from before into their games. What has no title, or no free place, stays where it is. */
async function sortOldStates() {
    for (const [slot, info] of await store.all('stateinfo')) {
        if (typeof slot !== 'string' || !info.title) continue;
        const s = await store.get('states', slot);
        if (!s) continue;
        const g = { id: s.slots && mainDisk(s.slots), title: info.title, plain: plainTitle(`${info.title}.x`), set: setTitle(`${info.title}.x`) }, key = [stateGame(g), slot];
        if (!key[0] || await store.get('stateinfo', key)) continue;
        // All of it or nothing: with no room for a copy it stays among the old ones.
        await store.write([['states', key, { ...s, game: g }], ['stateinfo', key, info], ['states', slot], ['stateinfo', slot]]).catch((e) => console.warn(e));
    }
}
/** Switched on again: what was played before is not lost to the next automatic save. */
async function keepLastAuto(tell) {
    try {
        const g = stateGame(played), info = await store.get('stateinfo', [g, 'auto']);
        if (!info) return;
        const short = info.since && info.time - info.since < 120000;
        if (!short || !await store.get('stateinfo', [g, 'last'])) await store.write([['states', [g, 'last'], await store.get('states', [g, 'auto'])], ['stateinfo', [g, 'last'], info]]);
        if (tell) toast('前回の続きは「メニュー」の「セーブ」から選べます', 4000);
    } catch (e) { console.error(e); }
}

let busy = false, undo = null, undoText = '';
function busyWith(text) { busy = !!text; if (text) toast(text, 60000); else $('toast').hidden = true; }

function snapshot() {
    const s = machine.save();
    return { ...s, game: nowPlayed(), setup: machine.setup, options, midi: sound.midi.take(), cheating: cheats.awake, time: Date.now() };
}
async function writeState(slot, quickly) {
    const s = snapshot(), key = [stateGame(s.game), slot], from = since;
    const shot = await new Promise((resolve) => {
        const c = el('canvas', '', { width: 320, height: 200 });
        c.getContext('2d').drawImage($('canvas'), 0, 0, 320, 200);
        resolve(c.toDataURL('image/jpeg', 0.7));
    });
    const main = quickly ? { bytes: s.main } : await store.pack(s.main);
    await store.write([['states', key, { ...s, main }], ['stateinfo', key, { time: s.time, title: s.game ? s.game.title : '', shot, since: from }]]);
}
async function saveState(key, label) {
    if (!machine || busy || played === undefined) return;
    try {
        await writeState(key);
        toast(startsOver() ? `${label}にセーブしました。今は本体が起動する途中なので、ゲームの続きは入っていません` : `${label}にセーブしました`, startsOver() ? 6000 : 2500);
        if (sheetPage === 'states') showStates();
    } catch (e) { failed('セーブできませんでした', e, 'いらないセーブかディスクを消してから、もう一度セーブしてください'); }
}
let autoRunning = false, autoAt = 0;
async function autoSave(soft) {
    if (!machine || frozen || played === undefined || autoRunning || rewindBy.size || busy) return;
    if (!soft && Date.now() - autoAt < 1000) return;
    autoRunning = true;
    autoAt = Date.now();
    try { await writeState('auto', !soft); } catch (e) { if (soft) failed('続きの記録を残せませんでした', e); } finally { autoRunning = false; }
}
/** own: with the settings that it was saved with. Else with those of now, as far as its program can. Returns what went back and if the machine is another. */
const putState = (s, own = true) => inTurn(() => putStateNow(s, own));
async function putStateNow(s, own) {
    if (loadedOther) loadedOther.frames = 0;
    if (s.version !== STATE_VERSION) throw new Error('古い形式のセーブです');
    // A state from before may name the hard disk of another game: that which its machine had is in its memory
    const had = hddsOf(s.main), wrong = [0, 1].filter((i) => had && had[i] && s.slots.hdd[i] && had[i] !== s.slots.hdd[i]), swapped = [];
    if (wrong.length) {
        const slots = { ...s.slots, hdd: s.slots.hdd.map((id, i) => (wrong.includes(i) ? had[i] : id)) }, out = s.slots.hdd.filter((id) => id && !slots.hdd.includes(id));
        for (const i of wrong) {
            const info = await store.get('disks', had[i]);
            if (!info) throw new Error('このセーブのゲームが入っていたハードディスクが、端末にありません');
            swapped.push(info.name);
        }
        s = { ...s, slots, disks: s.disks.filter((d) => !out.includes(d.id)) };
        for (const i of wrong) if (!s.disks.some((d) => d.id === had[i])) s.disks.push({ id: had[i], name: swapped[wrong.indexOf(i)] });
    }
    const now = own ? null : optionsNow(s.game), files = now && (await Promise.all(s.disks.map((d) => store.get('disks', d.id)))).filter(Boolean).map((d) => d.file);
    const use = now ? settingsForState(s.options, s.setup, now, files) : { options: s.options, setup: s.setup, back: [] };
    const parts = partsChanged(s.setup, use.setup), other = parts || ['clk_mult', 'clk_hold', 'USEFMGEN'].some((k) => (s.setup[k] || 0) !== (use.setup[k] || 0));
    const m = await machineFor(use.setup);
    played = undefined;
    for (const d of s.disks) {
        const disk = await loadDisk(m, d.id, d.pages, d.size);
        if (!d.pages) Object.assign(d, { pages: disk.pages, size: disk.size });     // not in the state: as it is now
    }
    keys.releaseAll();
    sound.hushModule();
    setupMenu(null);
    if (other) m.adopt(s, s.setup, use.setup, parts); else m.load(s);
    sound.midi.put(s.midi);
    sound.restoreModule();
    chosen.clear();
    settings.drives = { fdd: [...m.slots.fdd], hdd: [...m.slots.hdd], cd: [...m.slots.cd] };
    await findGame(s.game);
    played = game;
    playedBefore = stateGame(game);
    since = 0;
    options = { ...MACHINE_DEFAULTS, ...use.options };
    applyMix();
    await gameCheats(s.cheating !== false);
    saveSettings();
    rewind.clear();
    diskChanged();
    noTrouble();
    draw();
    return { back: use.back, other, swapped };
}
/** The settings chosen for the game of a state: those of now, or what was kept for it. */
function optionsNow(g) {
    if (stateGame(g) === stateGame(nowPlayed())) return options;
    const own = g && (settings.games[g.id] || Object.values(settings.games).find((x) => g.plain && x.plain === g.plain));
    return own ? own.machine : null;
}
let loadedOther = null;         // { key, label, frames } of a state that was loaded with other settings than its own; frames: how long it is watched
/** The machine counts its memory: it has just been started, or has started over by itself. */
const startsOver = () => machine.text().slice(0, 8).some((r) => /MEMORY\s*\d+\s*KB/i.test(r));
/** A game that did not bear the other settings and started over goes on with its own ones. */
function watchLoaded() {
    if (--loadedOther.frames % 20 || !startsOver()) return;
    noteLoad({ end: `${900 - loadedOther.frames}コマで続きが再起動した（画面：${machine.text().filter(Boolean).slice(0, 3).join(' ')}）` });
    if (!loadedOther.other) { loadedOther.frames = 0; toast(`${loadedOther.label}は、セーブした時の設定でも再起動します。セーブの中身が壊れているようです。「ロードする前に戻る」で元に戻れます`, 10000); return; }
    const { key, label } = loadedOther;
    loadedOther = null;
    loadState(key, label, true, '今の設定では再起動したので、セーブした時の設定でロードし直しました');
}
/** What the last load did, for a picture of the screen when something is wrong. It outlives the page. */
let lastLoad = null;
try { lastLoad = JSON.parse(localStorage.getItem('web98.load')); } catch { /* none */ }
function noteLoad(change) {
    lastLoad = { ...lastLoad, ...change };
    try { localStorage.setItem('web98.load', JSON.stringify(lastLoad)); } catch { /* full or private */ }
    showLoad();
}
const partsText = (o) => { const c = { ...MACHINE_DEFAULTS, ...o }; return `${c.cpu.toUpperCase()} ${c.mhz}MHz・メモリ${c.memory}MB・音源${(BOARDS.find(([v]) => v === c.board) || [, '?'])[1]}・BIOS${c.realBios === false ? '内蔵' : '実機（あれば）'}`; };
function showLoad() {
    const l = lastLoad;
    $('load-note').textContent = `98版 ${VERSION}` + (l ? `　前回のロード：${time(l.at)} ${l.label}／版${l.version}／結果：${l.end}／セーブした時：${l.saved || '?'}／今の設定：${l.now || '?'}／使った設定：${l.used || '?'}${l.open ? `／動いていたHDD：${l.open}` : ''}${l.swapped ? `／元に戻したHDD：${l.swapped}` : ''}` : '');
}
/** Set while the page is seen and a game runs. Still there at the next start: the browser threw the page away. */
function alive(on) { try { if (on) localStorage.setItem('web98.alive', '1'); else localStorage.removeItem('web98.alive'); } catch { /* private */ } }
function afterCrash() {
    let died = false;
    try { died = !!localStorage.getItem('web98.alive'); } catch { /* private */ }
    alive(false);
    if (!died) return;
    const loading = lastLoad && (lastLoad.end === 'ロード中' || Date.now() - lastLoad.at < 60000);
    if (loading) noteLoad({ end: `ページが読み込み直された（${lastLoad.end}の時）` });
    toast(loading ? `${lastLoad.label}のロードの途中で、ブラウザーがページを読み込み直しました。もう一度ロードしてみてください` : 'ブラウザーがページを読み込み直しました。「続きから」で戻れます', 12000);
}
async function loadState(key, label, own = !!settings.stateOwn, why = '') {
    if (busy) return;
    sound.start().catch(() => {});
    let before = null;
    try {
        const s = await store.get('states', key);
        if (!s) { toast(`${label}はまだ空です`); return; }
        busyWith('ロード中…');
        alive(true);
        lastLoad = null;
        noteLoad({ at: Date.now(), label, version: VERSION, end: 'ロード中', saved: `${s.time ? time(s.time) : '?'}・${partsText(s.options)}・実際のメモリ${s.setup.ExMemory}MB・${DRIVES.map(([text, kind, i]) => [text, s.disks.find((d) => d.id && d.id === (s.slots[kind] || [])[i])]).filter(([, d]) => d).map(([text, d]) => `${text}「${d.name}」`).join('')}`, now: partsText(optionsNow(s.game) || s.options) });
        before = machine && running && played !== undefined ? snapshot() : null;
        // With other settings the game may stop, and the automatic save would be all that is left of it
        if (!own && key[1] === 'auto') await store.write([['states', [key[0], 'last'], s], ['stateinfo', [key[0], 'last'], await store.get('stateinfo', key)]]);
        const whole = { ...s, main: await store.unpack(s.main) };
        const open = await Promise.all((hddsOf(whole.main) || []).filter(Boolean).map(async (id) => ((await store.get('disks', id)) || { name: '端末にないHDD' }).name));
        noteLoad({ open: open.join('と') || 'なし' });
        let done;
        try { done = await putState(whole, own); } catch (e) {
            if (own) throw e;
            console.error(e);
            done = await putState(whole);
            done.back = ['本体の設定'];
        }
        const starting = startsOver();
        loadedOther = { key: key[1] === 'auto' && !own ? [key[0], 'last'] : key, label, other: done.other, frames: starting ? 0 : 900 };
        noteLoad({ end: starting ? 'できた（起動の途中のセーブ）' : 'できた', used: partsText(options), ...(done.swapped.length ? { swapped: done.swapped.join('・') } : {}) });
        if (before && !why) { undo = before; undoText = 'ロードする前に戻る'; }
        busyWith('');
        const said = /^自動/.test(label) ? '続きから始めます' : `${label}をロードしました`;
        if (why) toast(why, 6000);
        else if (done.swapped.length) toast(`${said}。このセーブには別のゲームのハードディスクが記録されていたので、元の「${done.swapped.join('・')}」に戻しました。ゲームが動いたら、セーブし直してください`, 12000);
        else if (starting) toast(`${said}。このセーブは、本体が起動する途中の画面で作られています`, 8000);
        else if (done.back.length) toast(`${said}。${done.back.join('・')}は、替えると続きが動かないので、セーブした時のままです`, 5000);
        else if (done.other) toast(`${said}（今の設定）。止まったら「セーブ」の「セーブした時の設定でロードし直す」へ`, 5000);
        else toast(said);
        noTrouble();
        setPaused(false);
        play();
        notePlayed();
        if (settings.standAfter) stand('ready');
        closeSheet();
    } catch (e) {
        // Half a load must not go on, or be saved, as the game from before
        if (before && played === undefined) await putState(before).catch((x) => console.error(x));
        busyWith('');
        noteLoad({ end: `失敗：${(e && e.message) || e}` });
        failed('ロードできませんでした', e);
    }
}

// ---- input

const mouse = { x: 0, y: 0, buttons: 0, ends: [] };
function mouseButton(n, on) {
    if (on && begin(true)) return;
    mouse.buttons = on ? mouse.buttons | n : mouse.buttons & ~n;
    sendMouse(0, 0);
}
function sendMouse(dx, dy) {
    mouse.x += dx; mouse.y += dy;
    const x = Math.trunc(mouse.x), y = Math.trunc(mouse.y);
    mouse.x -= x; mouse.y -= y;
    if (machine) machine.mouse(x, y, mouse.buttons);
}
/** A tap is over before the game looks: hold the button for some frames. */
/** Nothing to do while the button is held already. */
function click(n) { if (mouse.buttons & n) return; mouseButton(n, true); mouse.ends.push([n, n === 2 ? 8 : 5]); }
function clickEnds() {
    for (const e of mouse.ends) if (--e[1] === 0) mouseButton(e[0], false);
    mouse.ends = mouse.ends.filter((e) => e[1] > 0);
}
function moveMouse(dt) {
    const v = 560 * dt * settings.mouse / 100;
    let [x, y] = controller.stick;
    for (const out of [touchOut, controllerOut]) {
        const b = out.mouseBits;
        x += (b & 8 ? 0.45 : 0) - (b & 4 ? 0.45 : 0);
        y += (b & 2 ? 0.45 : 0) - (b & 1 ? 0.45 : 0);
    }
    if (x || y) sendMouse(x * v, y * v);
}

// ---- cheats

const cheats = new Cheats();
const cleanPcm = new CleanPcm();
let search = null, cheatOf = null, cheatTimer = 0;       // cheatOf: the game whose cheats are loaded
const cheatKey = () => (game ? game.plain || game.id : '');
/** The cheats of the game in the drives. awake: false after a start, true after a state, undefined = as it is. */
async function gameCheats(awake) {
    const key = cheatKey(), own = settings.cheats[key] || { on: [], list: [] };
    if (key !== cheatOf || awake !== undefined) {
        const d = await firstDisk(), known = knownCheats(d ? d.name : '', d ? d.sum : 0);
        cheats.set([...known.map((c) => ({ ...c, on: own.on.includes(c.id) })), ...own.list.map((c) => ({ ...c }))]);
        if (key !== cheatOf || awake === false) endSearch();
        cheatOf = key;
    }
    if (awake !== undefined) {
        cheats.awake = awake || !cheats.list.some((c) => !c.max);
        if (!awake && cheats.list.some((c) => !c.max && c.on)) toast('探したチートは休ませています。ゲームが始まったら「チート」で効かせてください', 5000);
        if (!$('sheet').hidden && sheetPage === 'cheat') showCheats();
    }
}
function keepCheats() {
    settings.cheats = { ...settings.cheats, [cheatKey()]: { on: cheats.list.filter((c) => c.max && c.on).map((c) => c.id), list: cheats.list.filter((c) => !c.max) } };
    saveSettings();
}
function switchCheats() {
    if (!cheats.list.length) { toast('このゲームのチートは、まだありません'); return; }
    if (cheats.off || !cheats.awake) { cheats.off = false; cheats.awake = true; } else cheats.off = true;
    toast(cheats.off ? 'チート 切' : 'チート 入');
    refresh();
}
const shown = (c) => (machine && running ? Math.max(0, readValue(machine, c)).toLocaleString() : '－');
function showCheats() {
    $('cheat-game').textContent = game ? `「${game.title}」のチートです。` : 'ディスクを入れて起動すると使えます。';
    $('cheat-on').checked = !cheats.off;
    $('cheat-asleep').hidden = cheats.awake || cheats.off || !cheats.list.some((c) => !c.max && c.on);
    $('cheat-list').replaceChildren(...cheats.list.map((c) => {
        const row = el('div', '', { className: 'item cheat' }), label = el('label'), box = el('input', '', { type: 'checkbox', checked: !!c.on });
        box.onchange = () => {
            c.on = box.checked;
            if (c.on) { cheats.off = false; if (!c.max && running) cheats.awake = true; }
            keepCheats();
            showCheats();
        };
        label.append(box, el('span', c.name));
        row.append(label);
        if (c.max) return row;
        const p = el('p'), now = el('small', '', { className: 'cheat-now' });
        now.cheat = c;
        now.before = `${c.mode === 'times' ? `増えた分を${c.times}倍` : c.mode === 'hold' ? `${c.value.toLocaleString()} で固定` : MODES.floor}　今の値：`;
        p.append(now);
        const b = el('div', '', { className: 'buttons' });
        b.append(button('変える', () => editCheat(c, false)), button('消す', async () => {
            if (!await ask(`「${c.name}」のチートを消しますか？`)) return;
            cheats.set(cheats.list.filter((x) => x !== c));
            keepCheats();
            showCheats();
        }));
        row.append(p, b);
        return row;
    }));
    showSearch();
    freshValues();
    clearInterval(cheatTimer);
    cheatTimer = setInterval(() => { if ($('sheet').hidden || sheetPage !== 'cheat') { clearInterval(cheatTimer); return; } freshValues(); }, 500);
}
function freshValues() { for (const n of document.querySelectorAll('.cheat-now')) n.textContent = n.before + shown(n.cheat); }

function showSearch() {
    $('cheat-start').hidden = !!search;
    $('cheat-search').hidden = $('cheat-bar').hidden = !search;
    if (!search) return;
    const n = search.count, few = search.list && n <= 40;
    $('cheat-count').textContent = few ? `あと${n}か所` : search.list ? `${n.toLocaleString()}か所` : 'さがし中';
    $('cheat-help').textContent = !search.list ? '今の様子を覚えました。メニューを閉じてゲームを進め、ゲージが減ったり増えたりしたら、画面のすぐ下のボタンで教えてください。'
        : !n ? '見つかりませんでした。「1つ前に戻す」か、数を変えて探し直してください。見えている数と、中の数が違うゲームもあります。'
            : few ? '少なくなりました。今の値がゲームの表示と合うものを選んでください。いくつもある時は、もう少し絞るか、上から順に試してください。'
                : 'メニューを閉じてゲームを進め、数が変わったら、画面のすぐ下のボタンで教えてください。40か所以下になると、ここに一覧が出ます。';
    $('cheat-undo').disabled = !search.before;
    $('cheat-found').replaceChildren(...(few ? search.some().map((c) => {
        const row = el('div', '', { className: 'item found' }), now = el('span', '', { className: 'cheat-now' });
        now.cheat = c;
        now.before = '今の値：';
        row.append(now, button('これを使う', () => editCheat(c, true)));
        return row;
    }) : []));
    freshValues();
}
async function showFound() { openSheet('cheat'); await pages.cheat(); $('cheat-search').scrollIntoView(); }
function endSearch() { search = null; showSearch(); }
async function startSearch(number) {
    if (!running || !machine) { toast('先にゲームを起動してください'); return; }
    search = new Search(machine, number);
    search.machine = machine;
    showSearch();
    if (!search.count) return;
    if (!search.list || search.count > 40) { closeSheet(); toast('ゲームを進めて、数が変わったら下のボタンで教えてください', 4000); }
}
async function narrow(op) {
    if (op === 'list') { showFound(); return; }
    if (!search || !machine) return;
    if (op === 'number') {
        const n = await askNumber('今、画面に出ている数を入れてください');
        if (n === null || !search) return;
        search.byNumber(machine, n);
    } else search.byChange(machine, op);
    showSearch();
    if (search.list && search.count <= 40 && $('sheet').hidden) { if (search.count) showFound(); else toast('見つかりませんでした。「一覧」から1つ前に戻せます', 4000); }
}
/** A form over the page. `fill` puts the fields in and returns what gives the answer, or a text that says what is wrong. */
function form(title, yes, fill) {
    return new Promise((done) => {
        asking = true;
        const box = el('dialog', '', { className: 'ask' }), f = el('form', '', { noValidate: true }), b = el('div', '', { className: 'buttons' });
        const end = (v) => { asking = false; box.close(); box.remove(); sound.start().catch(() => {}); done(v); };
        f.append(el('p', title));
        const answer = fill(f);
        const wrong = el('p', '', { className: 'wrong', hidden: true });
        b.append(el('button', 'やめる', { type: 'button', onclick: () => end(null) }), el('button', yes, { className: 'on' }));
        f.append(wrong, b);
        f.onsubmit = (e) => { e.preventDefault(); const v = answer(); if (typeof v === 'string') { wrong.textContent = v; wrong.hidden = false; } else end(v); };
        box.append(f);
        box.oncancel = (e) => { e.preventDefault(); end(null); };
        document.body.append(box);
        box.showModal();
    });
}
const numberField = (value, step = '1') => el('input', '', { type: 'number', inputMode: step === '1' ? 'numeric' : 'decimal', min: '0', step, value });
const field = (text, input) => { const l = el('label', text); l.append(input); return l; };
const whole = (i) => (i.value !== '' && +i.value >= 0 && Number.isFinite(+i.value) ? Math.floor(+i.value) : null);
const askNumber = (text) => form(text, '絞る', (f) => { const i = numberField(''); f.append(field('数', i)); return () => { const v = whole(i); return v === null || v > 99999999 ? '0以上の数を入れてください' : v; }; });
/** What to do with a place that was found, or with a cheat there is. */
async function editCheat(c, fresh) {
    const now = machine ? Math.max(0, readValue(machine, c)) : c.value || 0;
    const made = await form(fresh ? `この場所の今の値は ${now.toLocaleString()} です。どうしますか？` : `「${c.name}」を変える`, fresh ? '使う' : '決定', (f) => {
        const list = el('datalist', '', { id: 'cheat-names' });
        list.append(...['HP', 'MP', 'お金', '経験値', '残り人数', '時間'].map((value) => el('option', '', { value })));
        const name = el('input', '', { type: 'text', value: c.name || '', placeholder: '例 お金', maxLength: 30 });
        name.setAttribute('list', 'cheat-names');
        const mode = el('select'), value = numberField(c.value ?? now), times = numberField(c.times ?? 2, '0.5');
        mode.append(...Object.entries(MODES).map(([v, t]) => el('option', t, { value: v })), ...(fresh || running ? [el('option', '今だけ書き換える', { value: 'once' })] : []));
        mode.value = c.mode || 'floor';
        const size = el('select'), kind = c.kind || 'int';
        for (const n of kind === 'int' ? [1, 2, 4] : [1, 2, 3, 4]) size.append(el('option', `${n}バイト（${topOf(kind, n).toLocaleString()}まで）`, { value: n }));
        const limit = (n) => (kind !== 'int' ? topOf(kind, n) : { 1: 255, 2: 32767, 4: 9999999 }[n]);
        // A number that grows needs more room than it shows now: take the next byte when nothing is in it.
        const wide = fresh && kind === 'int' && c.size === 1 && readValue(machine, { ...c, size: 2 }) === now ? 2 : c.size;
        size.value = wide;
        const top = numberField(c.top ?? Math.max(limit(wide), now));
        size.onchange = () => { top.value = limit(+size.value); };
        const rows = { value: field('数', value), times: field('倍率', times), top: field('ここまで増やす', top) };
        const more = el('details');
        more.append(el('summary', '詳しい設定'), field('数の大きさ', size), rows.top, el('p', `数の形：${KINDS[kind]}`, { className: 'hint' }));
        const look = () => { rows.value.hidden = !['hold', 'once'].includes(mode.value); rows.times.hidden = rows.top.hidden = mode.value !== 'times'; };
        mode.onchange = () => { look(); if (fresh && mode.value !== 'times') size.value = c.size; else if (fresh) size.value = wide; };
        look();
        if (mode.value !== 'times' && fresh) size.value = c.size;
        f.append(field('名前', name), list, field('すること', mode), rows.value, rows.times, more);
        return () => {
            const n = +size.value, v = whole(value), t = +times.value;
            if (!rows.value.hidden && (v === null || v > topOf(kind, n))) return `数は 0 から ${topOf(kind, n).toLocaleString()} までです`;
            if (mode.value === 'times' && !(t > 0 && t <= 1000)) return '倍率は 1000 までの数を入れてください';
            return { at: c.at, kind, size: n, name: name.value.trim() || c.name || '名前なし', mode: mode.value, value: v ?? now, times: t, top: Math.min(whole(top) ?? limit(n), topOf(kind, n)) };
        };
    });
    if (!made) return;
    if (made.mode === 'once') { writeValue(machine, made, made.value); toast(`${made.value.toLocaleString()} に書き換えました`); freshValues(); return; }
    if (fresh) { made.on = true; cheats.set([...cheats.list, made]); cheats.off = false; cheats.awake = true; toast(`「${made.name}」を入れました。続けて別の数も探せます`, 4000); } else cheats.set(cheats.list.map((x) => (x === c ? { ...made, on: c.on } : x)));
    keepCheats();
    showCheats();
}
$('cheat-on').onchange = () => { cheats.off = !$('cheat-on').checked; showCheats(); };
$('cheat-wake').onclick = () => { cheats.awake = true; showCheats(); toast('チートを効かせました'); };
$('cheat-by-number').onclick = () => { const v = whole($('cheat-number')); if (v === null || v > 99999999) { toast('数を入れてください'); return; } $('cheat-number').value = ''; startSearch(v); };
$('cheat-by-gauge').onclick = () => startSearch(null);
$('cheat-undo').onclick = () => { search.undo(); showSearch(); };
$('cheat-stop').onclick = endSearch;
for (const b of document.querySelectorAll('[data-narrow]')) b.onclick = () => narrow(b.dataset.narrow).catch((e) => failed('絞れませんでした', e));

function command(name, on, source) {
    if (name === 'rewind') { holdRewind(source, on); return; }
    if (name === 'fast') { if (on) fastBy.add(source); else fastBy.delete(source); banner(); return; }
    if (!on) return;
    if (name === 'quicksave') saveState('quick', 'クイック');
    else if (name === 'quickload') loadState([stateGame(nowPlayed()), 'quick'], 'クイックセーブ');
    else if (name === 'states') toggleSheet('states');
    else if (name === 'disks') toggleSheet('disks');
    else if (name === 'menu') toggleSheet(sheetPage || 'play');
    else if (name === 'keyboard') showKeyboard($('keyboard').hidden);
    else if (name === 'pause') pauseButton();
    else if (name === 'cheat') switchCheats();
    else if (name === 'reset') resetNow(false);
    else if (name === 'full') layouts.setFull(!layouts.full);
    else if (name === 'mouse') {
        setMode(settings.mousing ? beforeMouse ?? (matchMedia('(pointer: coarse)').matches ? 'pad' : '') : 'mouse');
        rememberMode(); look(); fillSettings();
        toast(settings.mousing ? 'マウス（スティックで動かす、A 左クリック、B 右クリック）' : 'パッド');
    }
    else if (name === 'rapid') {
        if (rapidButtons()) { setRapid(!settings.rapid); toast(`連射 ${settings.rapid ? '入' : '切'}`); return; }
        // Nothing to fire yet: start with the A button of the pad in use.
        const [which, id, out] = source === controllerOut ? ['controller', 0, controllerOut] : ['touch', 'a', touchOut];
        if (!canRapid(settings[which].buttons[id] || '')) { toast('設定で、連射にするボタンを選んでください'); return; }
        settings[which] = { ...settings[which], rapid: { ...settings[which].rapid, [id]: 4 } };
        out.configure(settings[which]);
        setRapid(true);
        assignTouch(); controllerRows();
        toast('連射 入（Aボタン）');
    }
    else if (name.startsWith('speed')) {
        const at = SPEEDS.indexOf(settings.speed), end = SPEEDS.length - 1;
        settings.speed = { speed: SPEEDS[(at + 1) % SPEEDS.length], speedup: SPEEDS[Math.min(at + 1, end)], speeddown: SPEEDS[Math.max(at - 1, 0)], speednormal: 1 }[name];
        saveSettings(); fillSettings(); banner(); toast(`速度 ${settings.speed}倍`);
    }
}
let lines = [0xFF, 0xFF, 0xFF], pressed = [0xFF, 0xFF, 0xFF], unheard = [0, 0, 0];      // unheard: triggers that only went on with the game
const joystick = (n) => (v) => {
    const fresh = ~v & pressed[n] & 0xFF;
    if (fresh && begin(fresh & 0x30)) unheard[n] |= fresh & 0x30;
    pressed[n] = v;
    unheard[n] &= ~v;
    lines[n] = v | unheard[n];
    if (machine) machine.joy(lines[0] & lines[1] & lines[2]);
};
const touchOut = new PadOutput(keys, joystick(0), command, mouseButton);
const controllerOut = new PadOutput(keys, joystick(1), command, mouseButton);
const deckOut = new PadOutput(keys, joystick(2), command, mouseButton);       // keys of the user's own arrangement
deckOut.configure({ directions: 'joystick', buttons: Object.fromEntries(LAYOUT98.actions.flatMap(([, items]) => items.map(([a]) => [a, a]))) });
const controller = new Controller(controllerOut);
touchOut.configure(settings.touch);
controllerOut.configure(settings.controller);
const rapidButtons = () => [settings.touch, settings.controller].some((s) => Object.entries(s.rapid || {}).some(([id, n]) => n && canRapid(s.buttons[id] || '')));
function setRapid(on) {
    settings.rapid = touchOut.rapid = controllerOut.rapid = $('rapid').checked = on;
    $('rapid-tap').textContent = `連射 ${on && rapidButtons() ? '入' : '切'}`;
    $('rapid-tap').setAttribute('aria-pressed', on && rapidButtons());
    saveSettings();
}
setRapid(settings.rapid);
$('rapid').onchange = () => setRapid($('rapid').checked);
const padButtons = Object.fromEntries(TOUCH_BUTTONS.map(([id]) => [id, document.querySelector(`[data-pad="${id}"]`)]));
wireTouchPad(touchOut, $('pad'), padButtons);
for (const b of document.querySelectorAll('[data-hold]')) {
    const name = b.dataset.hold;
    holdButton(b, () => { b.classList.add('active'); command(name, true, b); }, () => { b.classList.remove('active'); command(name, false, b); });
}
for (const b of document.querySelectorAll('[data-tap]')) b.onclick = () => command(b.dataset.tap, true, b);

const kbd = softKeyboard($('keyboard'), keys, { settings, save: saveSettings, onHide: () => showKeyboard(false), toPad: () => useControls('pad'), toFull: () => layouts.setFull(true), toReset: () => resetNow(false) });
function showKeyboard(on) {
    if (!on) kbd.release();
    $('keyboard').hidden = !on;
    document.body.classList.toggle('typing', on);
    if (layouts) layouts.setAway(on);
    $('show-keyboard').textContent = on ? 'キーボードを閉じる' : 'キーボードを出す';
    if (on) closeSheet();
    showSwitch();
}
const mode = () => (settings.mousing ? 'mouse' : settings.pad ? 'pad' : '');
let beforeMouse = null;
function setMode(name) {
    if (name === 'mouse' && !settings.mousing) beforeMouse = mode();
    settings.mousing = name === 'mouse'; settings.pad = name === 'pad';
}
const MOUSE_BUTTONS = { 0: 'mouse:1', 1: 'mouse:2' };       // A and B of a controller
function rememberMode() { if (game) settings.controls = { ...settings.controls, [game.plain || game.id]: mode() }; saveSettings(); }
function showSwitch() {
    const now = $('keyboard').hidden ? mode() : 'keyboard';
    for (const name of ['pad', 'mouse', 'keyboard']) $(`use-${name}`).setAttribute('aria-pressed', now === name);
}
/** The pad, the mouse or the keyboard; the one that is there already goes away. */
function useControls(which) {
    const now = $('keyboard').hidden ? mode() : 'keyboard';
    const next = now === which ? '' : which;
    touchOut.releaseAll();
    if (next !== 'keyboard' && now !== 'keyboard' || next && next !== 'keyboard') { setMode(next); rememberMode(); }
    look();
    showKeyboard(next === 'keyboard');
    fillSettings();
}
new ResizeObserver(() => $('app').style.setProperty('--extra-h', `${$('pad-extra').offsetHeight}px`)).observe($('pad-extra'));      // the mouse pad begins under it
$('use-pad').onclick = () => useControls('pad');
$('use-mouse').onclick = () => useControls('mouse');
$('use-keyboard').onclick = () => useControls('keyboard');
$('reset-tap').onclick = () => resetNow(false);
$('help-reset').onclick = () => resetNow(true);
holdButton($('help-tap'), () => { $('help-tap').classList.add('active'); keys.press('End'); }, () => { $('help-tap').classList.remove('active'); keys.release('End'); });

const typing = (e) => e.target instanceof HTMLElement && e.target.closest('#sheet, .dk-sheet') && !e.target.closest('button');
const downNow = new Set();
for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel', 'pointerdown', 'pointermove', 'pointerup', 'mousedown', 'mouseup', 'click', 'contextmenu']) {
    $('wake').addEventListener(type, (e) => {
        e.stopPropagation();
        if (e.cancelable) e.preventDefault();
        if (type !== 'touchend' && type !== 'pointerup' && type !== 'click') return;
        if (e.target === $('wake-mute')) { wakeTap = performance.now(); mute = true; banner(); } else wakeSound();
    }, { passive: false });
}
addEventListener('keydown', (e) => {
    if ($('wake').hidden || e.metaKey) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) wakeSound();
}, true);
addEventListener('keydown', (e) => {
    if (typing(e) || !(e.code in KEY) || !running || e.metaKey) return;
    e.preventDefault();
    if (e.repeat || downNow.has(e.code)) return;
    downNow.add(e.code);
    keys.press(e.code);
});
addEventListener('keyup', (e) => { if (downNow.delete(e.code)) { e.preventDefault(); keys.release(e.code); } });
addEventListener('blur', () => { downNow.clear(); keys.releaseAll(); });

/** Fingers on `area` move the mouse. `free`: not on a button in it. `scale`: dots of the machine for a pixel. */
function trackpad(area, free, scale) {
    const c = $('canvas'), touches = new Map();
    let moved = 0, began = 0, most = 0, drag = false, tapped = 0, right = false, timer = 0;
    const letGo = () => {
        clearTimeout(timer);
        if (drag) mouseButton(1, false);
        if (right) mouseButton(2, false);
        drag = right = false;
    };
    area.addEventListener('pointerdown', (e) => {
        if (document.pointerLockElement === c || !free(e)) return;
        e.preventDefault();
        const now = performance.now();
        area.setPointerCapture(e.pointerId);
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY, far: 0 });
        clearTimeout(timer);
        if (touches.size === 1) {
            moved = 0; most = 1; began = now;
            if (e.pointerType === 'mouse' && e.button === 2) { right = true; mouseButton(2, true); }
            else if (now - tapped < 280) { drag = true; mouseButton(1, true); }
            // One finger that stays where it is: the right button, until it is lifted.
            else if (e.pointerType !== 'mouse') timer = setTimeout(() => { if (moved <= 6 && !mouse.buttons) { right = true; mouseButton(2, true); } }, 500);
        } else {
            most = Math.max(most, touches.size);
            if (drag) letGo();
        }
        if (e.pointerType === 'mouse' && area.contains(c) && c.requestPointerLock) { const p = c.requestPointerLock(); if (p && p.catch) p.catch(() => {}); }
    });
    area.addEventListener('pointermove', (e) => {
        if (document.pointerLockElement === c) { if (area.contains(c)) sendMouse(e.movementX * scale(), e.movementY * scale()); return; }
        const t = touches.get(e.pointerId);
        if (!t) return;
        const dx = e.clientX - t.x, dy = e.clientY - t.y;
        t.x = e.clientX; t.y = e.clientY;
        t.far += Math.hypot(dx, dy);
        if (most > 1) return;           // two fingers do not move the mouse
        moved = t.far;
        if (moved > 6) clearTimeout(timer);
        if (moved > 6 || drag) sendMouse(dx * scale(), dy * scale());
    });
    const end = (e) => {
        const t = touches.get(e.pointerId);
        if (!t) return;
        touches.delete(e.pointerId);
        if (most > 1) moved = Math.max(moved, t.far > 30 ? Infinity : 0);     // fingers of a two-finger tap slip a little
        if (touches.size) return;
        const held = drag || right, was = drag;
        letGo();
        if (e.type !== 'pointerup' || (held && !was)) return;
        const time = performance.now() - began;
        if (most > 1) { if (moved <= 30 && time < 700) click(2); tapped = 0; }
        else if (moved <= 6 && time < 500) { click(1); tapped = performance.now(); }
    };
    for (const type of ['pointerup', 'pointercancel']) area.addEventListener(type, end);
    for (const type of ['touchstart', 'touchmove']) area.addEventListener(type, (e) => { if (free(e) && e.cancelable) e.preventDefault(); }, { passive: false });
    area.addEventListener('contextmenu', (e) => { if (free(e)) e.preventDefault(); });
}
{
    // The second finger may land beside the picture: listen on all of the screen area.
    const c = $('canvas');
    trackpad($('screen'), (e) => e.target === c || e.target === $('screen'), () => 640 / c.getBoundingClientRect().width * settings.mouse / 100);
    trackpad($('mouse-area'), () => true, () => 1.6 * settings.mouse / 100);
    for (const b of document.querySelectorAll('[data-mouse]')) {
        const press = (on) => () => { b.classList.toggle('active', on); mouseButton(+b.dataset.mouse, on); };
        holdButton(b, press(true), press(false));
    }
    const locked = (on) => (e) => {
        if (document.pointerLockElement !== c || e.button === 1) return;
        mouseButton(e.button === 2 ? 2 : 1, on);
    };
    addEventListener('mousedown', locked(true));
    addEventListener('mouseup', locked(false));
}

// ---- the sheet

let sheetPage = '';
const pages = {
    disks: showDisks, states: showStates, play: fillSettings,
    machine: async () => { if (!running) await findGame(); fillSettings(); await showMachine(); await showRoms(); },
    midi: async () => { fillSettings(); await showFiles('midi-list', (f) => f.kind === 'mt32' || f.kind === 'sc55'); },
    cheat: async () => { if (!running) await findGame(); await gameCheats(); showCheats(); },
    backup: () => { if (!backup.working) backup.show(backupNote); backupNote = ''; },
    about: async () => {
        $('storage').textContent = await storageText();
    },
};
async function storageText() {
    if (!navigator.storage || !navigator.storage.estimate) return '';
    const { usage, quota } = await navigator.storage.estimate();
    return `このサイト全体の使用量：${bytesText(usage)}（上限の目安 ${bytesText(quota)}）`;
}
function openSheet(page) {
    sheetPage = page;
    picked = null;
    $('sheet').hidden = false;
    if (!$('keyboard').hidden) showKeyboard(false);
    for (const p of document.querySelectorAll('[data-page]')) p.hidden = p.dataset.page !== page;
    for (const t of document.querySelectorAll('[data-tab]')) t.toggleAttribute('aria-current', t.dataset.tab === page);
    $('sheet').scrollTop = 0;
    if (inMenu()) keys.releaseAll();
    banner();
    refresh();
}
function closeSheet() { shownGame = null; byHand.clear(); $('sheet').hidden = true; controller.capture = null; banner(); }
function toggleSheet(page) { if (!$('sheet').hidden && sheetPage === page) closeSheet(); else openSheet(page); }
function refresh() { if (!$('sheet').hidden && pages[sheetPage]) Promise.resolve(pages[sheetPage]()).catch((e) => failed('表示できませんでした', e)); }
for (const t of document.querySelectorAll('[data-tab]')) t.onclick = () => openSheet(t.dataset.tab);
for (const t of document.querySelectorAll('[data-open]')) t.onclick = () => openSheet(t.dataset.open);
$('sheet-close').onclick = closeSheet;

const button = (text, action, on = false) => {
    const b = el('button', text, { type: 'button', className: on ? 'on' : '' });
    b.onclick = async () => { b.disabled = true; try { await action(); } catch (e) { failed(`「${text}」ができませんでした`, e); } b.disabled = false; };
    return b;
};
async function showDisks() {
    describe().then((t) => { $('now').textContent = `今の設定　${t}`; });
    showFolder();
    storageText().then((t) => { $('disk-storage').textContent = t; }).catch(() => {});
    const list = await store.all('disks'), changed = await writtenPages();
    if (machine) for (const d of machine.disks.values()) if (d.pages.size) changed.set(d.id, d.pages.size);
    const names = new Map(list.map(([id, d]) => [id, d.name]));
    $('drives').replaceChildren(...DRIVES.flatMap((drive) => {
        const [label, kind, i] = drive, id = settings.drives[kind][i], next = chosen.get(kind + i), rows = [];
        if (next) {
            const p = el('p', '', { className: 'next' }), text = el('span', names.get(next));
            text.append(el('small', '次に起動する時から'));
            p.append(el('b', label), text, button('取り消す', () => { chosen.delete(kind + i); refresh(); }));
            rows.push(p);
        }
        if (!id && (next || kind !== 'fdd')) return rows;
        const p = el('p');
        p.append(el('b', label), el('span', (id && names.get(id)) || '（空）'));
        if (id) p.append(button('⏏ イジェクト', () => eject([drive])));
        return [p, ...rows];
    }));
    if (Object.values(settings.drives).flat().filter(Boolean).length > 1) $('drives').append(button('⏏ まとめてイジェクト', () => eject(DRIVES)));
    if (chosen.size || mainDisk(settings.drives)) {
        const b = button(running ? '▶ この内容で起動し直す' : '▶ この内容で起動', startDrives);
        if (chosen.size || !running) b.classList.add('primary');
        $('drives').append(b);
    }
    const byId = new Map(list), now = Object.values(settings.drives).flat(), lastSave = new Map();
    // When a game was played before this was noted: as its states say
    for (const [key, info] of await store.all('stateinfo')) if (key[0].length > 1) lastSave.set(key[0], Math.max(info.time, lastSave.get(key[0]) || 0));
    const mates = new Map(Object.entries(settings.cds).filter(([id, cd]) => cd && byId.has(id)).map(([id, cd]) => [cd, id]));
    const items = list.map(([id, d]) => ({ id, name: d.name, kind: d.kind, size: d.size, added: d.added || 0, inside: now.includes(id), with: mates.get(id),
        played: settings.shelf.played[id] || lastSave.get(setTitle(d.name)) || lastSave.get(id) || 0 }));
    const box = $('disk-list');
    $('pick-disks').hidden = !!picked || !list.length;
    $('pick-bar').hidden = !picked;
    if (picked) { shelf.flat(items, picked, (order) => showPicking(box, order.map(({ id }) => [id, byId.get(id)]), changed)); return; }
    diskRow = ({ id }, tools) => {
        const d = byId.get(id);
        const item = el('div', '', { className: 'item' });
        const p = el('p', d.name + ' ');
        p.append(el('small', `${{ hdd: 'HDD', fdd: 'FD', cd: 'CD-ROM' }[d.kind]}・${bytesText(d.size)}${changed.has(id) ? '・書き込みあり' : ''}${tools.when ? `・${tools.when}` : ''}`));
        const b = el('div', '', { className: 'buttons' });
        if (d.kind !== 'cd') b.append(button('▶ 起動', () => startDisk(d.kind, id)));
        for (let i = 0; i < (d.kind === 'cd' ? 1 : 2); i++) {
            const inside = settings.drives[d.kind][i] === id, next = chosen.get(d.kind + i) === id;
            if (next) { b.append(Object.assign(button(`${d.kind === 'cd' ? 'CD' : `${d.kind === 'hdd' ? 'HD' : 'FD'}${i + 1}`}（次）`, () => { chosen.delete(d.kind + i); refresh(); }), { className: 'next' })); continue; }
            b.append(button(d.kind === 'cd' ? 'CD' : `${d.kind === 'hdd' ? 'HD' : 'FD'}${i + 1}`, () => { sound.start().catch(() => {}); return inside ? eject(DRIVES.filter(([, kind, n]) => kind === d.kind && n === i)) : insert(d.kind, i, id); }, inside));
        }
        b.append(button('その他', () => { more.hidden = !more.hidden; }));
        const more = el('div', '', { className: 'buttons', hidden: true });
        more.style.marginTop = '8px';
        more.append(
            ...(d.kind === 'cd' ? [] : [button('書き出す', () => exportDisk(id, d))]),
            button('名前を変える', async () => { const name = prompt('新しい名前', d.name); if (name) { await store.write([['disks', id, { ...await store.get('disks', id), name }]]); refresh(); } }),
            ...(d.kind === 'cd' ? [] : [button('書き込みを消して最初に戻す', async () => {
                if (inUse(id)) { toast('使用中です。先にドライブから出してください'); return; }
                if (!await ask(`「${d.name}」に書き込まれたセーブなどを消して、追加した時の状態に戻しますか？`)) return;
                await clearPages(id); await store.write([['disks', id, { ...await store.get('disks', id), size: d.base }]]); kept.delete(id); refresh();
            })]),
            button('削除', async () => {
                if (inUse(id)) { toast('使用中です。先にドライブから出してください'); return; }
                if (!await ask(`「${d.name}」を端末から削除しますか？ このディスクを使うステートセーブも読めなくなります。`)) return;
                await removeDisks([id]);
                refresh();
            }), ...tools.more);
        const head = el('div', '', { className: 'shelf-head' });
        head.append(p, ...(tools.star ? [tools.star] : []));
        item.append(head, b, more);
        return item;
    };
    shelf.show(items);
}
let diskRow = null;             // one disk of the list, as showDisks() knows them
const shelf = shelfView({
    bar: $('disk-bar'), box: $('disk-list'), button, refresh, size: bytesText, empty: 'まだディスクがありません。',
    state: () => settings.shelf, save: saveSettings, row: (item, tools) => diskRow(item, tools),
    start: (group) => { const s = startOf(group); return startDisk(s.main.kind, s.main.id, s); },
});
/** How many pages were written to each disk: id -> number. */
async function writtenPages() {
    const n = new Map();
    for (const [id] of await store.keysOf('pages')) n.set(id, (n.get(id) || 0) + 1);
    return n;
}
async function removeDisks(ids) {
    await keepDisks();
    const list = [];
    for (const id of ids) list.push(...(await store.keysOf('pages', store.pageRange(id))).map((key) => ['pages', key]), ['disks', id], ['images', id]);
    await store.write(list);
    const gone = new Set(ids);
    if (Object.values(settings.drives).flat().some((id) => gone.has(id))) $('again').hidden = true;
    for (const [slot, id] of chosen) if (gone.has(id)) chosen.delete(slot);
    for (const kind of ['fdd', 'hdd', 'cd']) settings.drives[kind] = settings.drives[kind].map((v) => (gone.has(v) ? null : v));
    settings.games = Object.fromEntries(Object.entries(settings.games).filter(([id]) => !gone.has(id)));
    for (const id of ids) kept.delete(id);
    forget(settings.shelf, ids);
    saveSettings();
}

// ---- choose the disks that are not needed any more, and delete them together

let picked = null;              // the ids that are chosen; null: the list is as usual
const stateDisks = new Map();   // key and time of a state -> the ids of its disks
/** How many states need each disk: id -> number. The states are big: one after another, and each only once. */
async function statesOfDisks() {
    const n = new Map();
    for (const [key, info] of await store.all('stateinfo')) {
        const name = JSON.stringify([key, info.time]);
        if (!stateDisks.has(name)) { const s = await store.get('states', key); stateDisks.set(name, s ? s.disks.map((d) => d.id) : []); }
        for (const id of stateDisks.get(name)) n.set(id, (n.get(id) || 0) + 1);
    }
    return n;
}
let pickedNow = null;           // { list, room } as they are shown
function showPicking(box, list, changed) {
    const room = new Map(list.map(([id, d]) => [id, d.base + (changed.get(id) || 0) * 4096]));
    pickedNow = { list, room, changed };
    for (const id of picked) if (!room.has(id) || inUse(id)) picked.delete(id);
    const notes = new Map();
    box.replaceChildren(...list.map(([id, d]) => {
        const item = el('label', '', { className: 'item pick' }), tick = el('input', '', { type: 'checkbox', checked: picked.has(id), disabled: inUse(id) });
        const text = el('span', d.name + ' '), note = el('small', `${{ hdd: 'HDD', fdd: 'FD', cd: 'CD-ROM' }[d.kind]}・${bytesText(room.get(id))}${changed.has(id) ? '・書き込みあり' : ''}${inUse(id) ? '・使用中（消せません）' : ''}`);
        tick.onchange = () => { if (tick.checked) picked.add(id); else picked.delete(id); pickedSum(); };
        text.append(note);
        notes.set(id, note);
        item.append(tick, text);
        return item;
    }));
    pickedSum();
    statesOfDisks().then((n) => { for (const [id, note] of notes) if (n.has(id)) note.textContent += `・ステートセーブ${n.get(id)}個が使用`; }).catch((e) => console.error(e));
}
function pickedSum() {
    const sum = [...picked].reduce((n, id) => n + pickedNow.room.get(id), 0);
    $('pick-sum').textContent = picked.size ? `${picked.size}個を選択中・約${bytesText(sum)}空きます` : '消すものを選んでください';
    $('pick-delete').disabled = !picked.size;
}
async function deletePicked() {
    const ids = [...picked], { list, room, changed } = pickedNow;
    const names = list.filter(([id]) => picked.has(id)).map(([, d]) => `・${d.name}`);
    const states = await statesOfDisks(), written = ids.filter((id) => changed.has(id)).length, used = ids.filter((id) => states.has(id)).length;
    const text = [`${ids.length}個を端末から削除しますか？（約${bytesText(ids.reduce((n, id) => n + room.get(id), 0))}）`,
        ...names.slice(0, 6), ...(names.length > 6 ? [`ほか${names.length - 6}個`] : []), '',
        ...(written ? [`${written}個には、ゲームの中のセーブなどの書き込みがあります。一緒に消えます。`] : []),
        ...(used ? [`${used}個は、ステートセーブが使っています。そのステートセーブは読めなくなります。`] : []),
        '消すと元に戻せません。'];
    if (!await ask(text.join('\n'))) return;
    if (ids.some(inUse)) { toast('使用中のディスクがあります。先にドライブから出してください'); refresh(); return; }
    await removeDisks(ids);
    picked = null;
    toast(`${ids.length}個を削除しました`);
    refresh();
}
$('pick-disks').onclick = () => { picked = new Set(); refresh(); };
$('pick-cancel').onclick = () => { picked = null; refresh(); };
$('pick-delete').onclick = () => deletePicked().catch((e) => failed('削除できませんでした', e));
const inUse = (id) => !!machine && running && Object.values(machine.slots).flat().includes(id);
async function clearPages(id) { await keepDisks(); await store.write((await store.all('pages', store.pageRange(id))).map(([key]) => ['pages', key])); }
async function exportDisk(id, d) {
    await keepDisks();
    const info = await store.get('disks', id);
    const image = new Uint8Array(await (await store.get('images', id)).arrayBuffer());
    const out = new Uint8Array(info.size);
    out.set(image.subarray(0, info.size));
    for (const [[, p], v] of await store.all('pages', store.pageRange(id))) if (p * 4096 < out.length) out.set(v.subarray(0, Math.min(4096, out.length - p * 4096)), p * 4096);
    const ext = /\.\w+$/.exec(d.file)[0];
    const file = new File([out], /\.\w+$/.test(d.name) ? d.name : d.name + ext, { type: 'application/octet-stream' });
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = el('a', '', { href: URL.createObjectURL(file), download: file.name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
let shownGame = null;           // the game whose states are listed; null: the one now
async function showStates() {
    $('undo-load').hidden = !undo;
    $('undo-load').textContent = undoText;
    showLoad();
    $('load-own').hidden = !(loadedOther && loadedOther.other);
    $('state-own').value = settings.stateOwn ? 'own' : 'now';
    const now = stateGame(nowPlayed()), games = new Map([[now, { title: nowPlayed() ? nowPlayed().title : 'ディスクなし', slots: new Map(), time: Infinity }]]);
    for (const [key, info] of await store.all('stateinfo')) {
        const [g, slot] = typeof key === 'string' ? [OLD, key] : key;
        const e = games.get(g) || { title: '', slots: new Map(), time: 0 };
        if (info.time > e.time) { e.time = info.time; e.title = g === OLD ? '以前のセーブ' : info.title || 'ディスクなし'; }
        e.slots.set(slot, [key, info]);
        games.set(g, e);
    }
    if (!games.has(shownGame)) shownGame = null;
    const shown = shownGame ?? now, { slots } = games.get(shown);
    $('state-game').replaceChildren(...[...games].sort(([, a], [, b]) => b.time - a.time).map(([g, e]) => el('option', `${e.title}（${g === now ? '今のゲーム・' : ''}${e.slots.size}個）`, { value: g })));
    $('state-game').value = shown;
    const list = [['auto', '自動（続きから）'], ['last', '自動（前回の続き）'], ...SLOTS].filter(([slot]) => slots.has(slot) || (shown === now && slot !== 'last'));
    $('state-list').replaceChildren(...list.map(([slot, label]) => {
        const [key, info] = slots.get(slot) || [];
        const card = el('div', '', { className: 'state' });
        const shot = el('div', info ? '' : '空き', { className: 'shot' });
        if (info) shot.style.backgroundImage = `url(${info.shot})`;
        const p = el('p', label);
        if (info) p.append(el('br'), `${info.title} ${time(info.time)}`);
        const b = el('div', '', { className: 'buttons' });
        const load = button('ロード', () => loadState(key, label));
        load.disabled = !info;
        if (shown === now && slot !== 'auto' && slot !== 'last') {
            const save = button('セーブ', async () => { if (info && !await ask(`${label}に上書きしますか？`)) return; await saveState(slot, label); });
            save.disabled = !machine;
            b.append(save);
        }
        b.append(load);
        if (info) b.append(button('削除', async () => {
            if (!await ask(`「${info.title}」の${label}を削除しますか？`)) return;
            try { await store.write([['states', key], ['stateinfo', key]]); } catch (e) { failed('削除できませんでした', e); }
            showStates();
        }));
        card.append(shot, p, b);
        return card;
    }));
}
$('state-game').onchange = () => { shownGame = $('state-game').value; showStates(); };
async function showFiles(box, which) {
    const list = (await store.all('files')).filter(([, f]) => which(f));
    $(box).replaceChildren(...list.map(([key, f]) => {
        const item = el('div', '', { className: 'item' });
        const p = el('p', f.name + ' ');
        p.append(el('small', f.text));
        const b = el('div', '', { className: 'buttons' });
        b.append(button('削除', async () => { if (!await ask(`「${f.name}」を端末から削除しますか？`)) return; await store.write([['files', key]]); refresh(); }));
        item.append(p, b);
        return item;
    }));
}

// ---- settings on the sheet

function option(select, list) { select.replaceChildren(...list.map(([value, text]) => el('option', text, { value }))); }
option($('speed'), SPEEDS.map((s) => [s, `${s}倍`]));
option($('fast-speed'), [1.5, 2, 2.5, 3, 4, 6, 8].map((s) => [s, `${s}倍`]));
option($('cpu'), CPUS);
option($('board'), BOARDS.map(([id, name]) => [id, name]));
option($('clock'), [...CLOCKS, ['free', '数字で決める…']]);
option($('preset'), [['', '自分で決めた設定'], ...PRESETS.map(([id, name]) => [id, name])]);
Object.assign($('mhz'), { min: CLOCK_MIN, max: CLOCK_MAX });
let freeClock = false;
const CORE_NAMES = { np2: 'ネコ2（表示の互換重視）', np2kai: 'ネコ2kai', np21kai: 'ネコ2kai（386以上）' };
async function showMachine() {
    $('game-line').textContent = game ? `「${game.title}」${game.known ? 'の設定です。' : 'は標準の設定です。変えると、このゲームの設定として覚えます。'}` : 'ディスクが入っていない時の、標準の設定です。';
    $('game-reset').hidden = !(game && game.known);
    $('core-line').textContent = `使うエミュレータ：${CORE_NAMES[coreFor(options, await filesInDrives())]}`;
}
function fillSettings() {
    const listed = CLOCKS.some(([mhz]) => mhz === options.mhz);
    const preset = PRESETS.find(([, , o]) => Object.keys(o).every((k) => o[k] === options[k]));
    const values = {
        speed: settings.speed, 'fast-speed': settings.fast, volume: settings.volume, 'midi-volume': settings.midiVolume, 'mouse-speed': settings.mouse,
        preset: preset ? preset[0] : '', emulator: options.emulator, cpu: options.cpu, clock: listed ? options.mhz : 'free', mhz: options.mhz,
        memory: options.memory, board: options.board, gdc: options.gdc, 'midi-module': settings.midi,
    };
    for (const id in values) $(id).value = String(values[id]);
    $('mhz-row').hidden = listed && !freeClock;
    if (freeClock) $('clock').value = 'free';
    $('show-pad').checked = settings.pad;
    $('smooth').checked = settings.smooth;
    $('lines').value = String(settings.lines);
    $('stand-after').checked = !!settings.standAfter;
    $('quickload').checked = !!options.quickload;
    $('opening').value = String(options.opening ?? 'auto');
    $('real-bios').checked = options.realBios !== false;
    $('colours').value = options.colours || 0;
    store.get('files', 'bios.rom').then((f) => { $('real-bios-row').hidden = $('real-bios-hint').hidden = !f; });
    $('sound-rom').checked = options.soundRom !== false;
    $('sound-rom').disabled = !options.board;
    $('setup-line').hidden = !options.dip;
    fillSound();
}
const change = (id, take, after) => { $(id).addEventListener($(id).type === 'range' ? 'input' : 'change', () => { take($(id)); saveSettings(); if (after) after(); }); };
change('lines', (e) => { settings.lines = +e.value; }, applyLines);
change('stand-after', (e) => { settings.standAfter = e.checked; });
change('speed', (e) => { settings.speed = +e.value; }, banner);
change('fast-speed', (e) => { settings.fast = +e.value; });
const volumes = () => sound.setVolumes((settings.volume / 100) ** 1.5, (settings.midiVolume / 100) ** 1.5);
change('volume', (e) => { settings.volume = +e.value; }, volumes);
change('midi-volume', (e) => { settings.midiVolume = +e.value; }, volumes);
change('mouse-speed', (e) => { settings.mouse = +e.value; });
const look = () => { showSwitch(); document.body.dataset.view = layouts && !layouts.root.hidden ? 'deck' : settings.view; document.body.classList.toggle('no-pad', !settings.pad && !settings.mousing); document.body.classList.toggle('mousing', settings.mousing); controller.mousing = settings.mousing; controllerOut.over = settings.mousing ? MOUSE_BUTTONS : null; $('canvas').classList.toggle('smooth', settings.smooth); };
change('show-pad', (e) => { setMode(e.checked ? 'pad' : ''); rememberMode(); }, look);
// Where the buttons are when the phone lies on its side (css: body[data-view])
const VIEWS = { side: '標準', big: '大きく', picture: '画面だけ' };
if (!(settings.view in VIEWS)) settings.view = 'side';
const viewed = () => { touchOut.releaseAll(); look(); };
$('view-tap').onclick = () => layouts.open();
$('view-open').onclick = () => { closeSheet(); layouts.open(); };
layouts = new Layouts({
    ...LAYOUT98, screen: $('screen'),
    load: () => settings.layouts, save: (s) => { settings.layouts = s; saveSettings(); },
    game: () => (game ? game.plain || game.id : ''),
    press: (a, on) => deckOut.setButton(a, on),
    lit: (a) => (a === 'key:CapsLock' ? !!(machine && machine.locks & 1) : a === 'key:KanaMode' ? !!(machine && machine.locks & 2) : undefined),
    padLabel: (n) => padText(settings.touch.buttons[n]),
    wirePad: (pad, buttons) => wireTouchPad(touchOut, pad, buttons),
    wireMouse: (area) => trackpad(area, () => true, () => 1.6 * settings.mouse / 100),
    hold: holdButton,
    letGo: () => { deckOut.releaseAll(); touchOut.releaseAll(); },
    views: Object.entries(VIEWS), view: () => settings.view, setView: (v) => { settings.view = v; saveSettings(); viewed(); },
    start: () => (settings.mousing ? 'mouse' : 'pad'),
    back: () => showKeyboard(false),
    keyboard: () => showKeyboard(true),
    dots: () => plain.width / plain.height,
    wide: (on) => { if (on !== !!document.fullscreenElement && document.fullscreenEnabled) Promise.resolve(on ? document.documentElement.requestFullscreen() : document.exitFullscreen()).catch(() => {}); },
    show: () => viewed(),
    pause: (on) => { if (on) { closeSheet(); keys.releaseAll(); } banner(); },
    menu: () => command('menu', true, null),
    reset: () => resetNow(false),
});
change('smooth', (e) => { settings.smooth = e.checked; }, () => { look(); if (machine) paint(); });
const BEFORE_CHANGE = '設定を変える前に戻る';
/** The machine starts over with its new settings; the game can be had back as it was. */
function bootChanged() {
    if (!running) return;
    // Some settings changed one after the other: back to the game, not to a machine that had just started
    if (played !== undefined && !trouble && !(undo && undoText === BEFORE_CHANGE && Date.now() - since < 60000)) { undo = snapshot(); undoText = BEFORE_CHANGE; }
    boot().then(() => { if (undo && undoText === BEFORE_CHANGE) toast(`新しい設定で起動し直しました。「セーブ」の「${BEFORE_CHANGE}」で続きに戻せます`, 5000); })
        .catch((e) => failed('起動できませんでした', e));
}
const again = (o) => {
    if (busy) { fillSettings(); return; }       // a state is being put back, with its own settings
    setOptions(o);
    fillSettings();
    showMachine();
    bootChanged();
};
$('preset').onchange = () => { const p = PRESETS.find(([id]) => id === $('preset').value); freeClock = false; if (p) again(p[2]); };
$('emulator').onchange = () => again({ emulator: $('emulator').value });
$('cpu').onchange = () => again({ cpu: $('cpu').value });
$('clock').onchange = () => { freeClock = $('clock').value === 'free'; if (freeClock) { fillSettings(); $('mhz').focus(); } else again({ mhz: +$('clock').value }); };
$('mhz').onchange = () => {
    const v = parseFloat($('mhz').value.normalize('NFKC'));
    if (!(v >= CLOCK_MIN && v <= CLOCK_MAX)) { toast(`${CLOCK_MIN}〜${CLOCK_MAX} の数字を入れてください`); fillSettings(); return; }
    again({ mhz: Math.round(v * 1000) / 1000 });
};
$('quickload').onchange = () => { setOptions({ quickload: $('quickload').checked }); loading = 0; showMachine(); };
$('opening').onchange = () => { const v = $('opening').value; setOptions({ opening: v === 'auto' ? v : +v }); showMachine(); toast('次のリセットから効きます'); };
$('memory').onchange = () => again({ memory: +$('memory').value });
$('board').onchange = () => again({ board: +$('board').value });
$('real-bios').onchange = () => again({ realBios: $('real-bios').checked });
$('sound-rom').onchange = () => again({ soundRom: $('sound-rom').checked });
$('colours').onchange = () => again({ colours: +$('colours').value });
$('gdc').onchange = () => again({ gdc: +$('gdc').value });
$('setup-clear').onclick = () => again({ dip: undefined, msw: undefined });
$('game-reset').onclick = () => {
    const plain = game.plain;
    settings.games = Object.fromEntries(Object.entries(settings.games).filter(([id, g]) => id !== game.id && !(plain && g.plain === plain)));
    options = { ...settings.machine };
    game.known = false;
    freeClock = false;
    saveSettings(); fillSettings(); showMachine();
    bootChanged();
};

// ---- pads

function padText(action) { return actionLabel(action).replace('（押す間）', '').replace(/^マウス(.)ボタン$/, '$1クリック').replace('＋', '＋\n'); }
function padLabels() {
    // The mouse mode has its own, bigger ones.
    for (const [id] of TOUCH_BUTTONS) padButtons[id].classList.toggle('mouse-button', /^mouse:/.test(settings.touch.buttons[id]));
    for (const [id] of TOUCH_BUTTONS) padButtons[id].textContent = padText(settings.touch.buttons[id]);
    layouts.labels();
}
function assignments(box, which, buttons, defaults, output) {
    const rows = [];
    const apply = () => { output.configure(settings[which]); setRapid(settings.rapid); padLabels(); };
    const pick = (label, value, groups, set) => {
        const l = el('label', '', { className: 'assign' });
        const s = el('select');
        for (const [name, items] of groups) { const g = el('optgroup', '', { label: name }); g.append(...items.map(([v, t]) => el('option', t, { value: v }))); s.append(g); }
        s.value = value;
        s.onchange = () => { set(s.value); apply(); };
        l.append(el('span', label), s);
        rows.push(l);
        return l;
    };
    const now = settings[which];
    pick('方向', now.directions, [['方向', PAD_DIRECTIONS]], (v) => { settings[which] = { ...settings[which], directions: v }; });
    const byButton = new Map(buttons.map(([id, name]) => {
        const l = pick(name, now.buttons[id] || '', PAD_ACTIONS, (v) => { settings[which] = { ...settings[which], buttons: { ...settings[which].buttons, [id]: v } }; r.disabled = !canRapid(v); });
        const r = el('select', '', { className: 'rapid', ariaLabel: `${name}の連射` });
        r.append(...RAPID.map(([v, t]) => el('option', t, { value: v })));
        r.value = (now.rapid || {})[id] || 0;
        r.disabled = !canRapid(now.buttons[id] || '');
        r.onchange = () => { settings[which] = { ...settings[which], rapid: { ...settings[which].rapid, [id]: +r.value } }; apply(); };
        l.append(r);
        return [id, l];
    }));
    const reset = button('最初の割り当てに戻す', () => { settings[which] = defaults; apply(); assignments(box, which, buttons, defaults, output); });
    $(box).replaceChildren(...rows, reset);
    return byButton;
}
const assignTouch = () => assignments('touch-settings', 'touch', TOUCH_BUTTONS.map(([id, name]) => [id, id.startsWith('s') ? `小ボタン${name}` : `${name}ボタン`]), TOUCH_DEFAULTS, touchOut);
assignTouch();
const controllerRows = () => assignments('controller-settings', 'controller', CONTROLLER_BUTTONS, CONTROLLER_DEFAULTS, controllerOut);
controllerRows();
{
    const press = keys.press.bind(keys);
    const ways = /^(Arrow(Up|Down|Left|Right)|Numpad[1-9])$/;
    keys.press = (name) => { if (!begin(!ways.test(name))) press(name); };
    // A touch on the picture only starts it: the game does not see it.
    for (const type of ['pointerdown', 'touchstart']) $('screen').addEventListener(type, (e) => {
        if (!standing || e.target.closest('button')) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (type === 'pointerdown') setTimeout(goOn);
    }, { capture: true, passive: false });
    for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => { controller.used = false; }, true);
}
let hadController = '';
controller.onChange = () => {
    if (hadController && !controller.name && controller.used) stand('lost');
    if (!!hadController !== !!controller.name) layouts.controller(!!controller.name);
    hadController = controller.name;
    $('controller-name').textContent = controller.name ? `接続中：${controller.name.replace(/\(.*/, '')}。右スティックはいつもマウスを動かします。「マウス」モードでは左スティックでも動き、Aが左クリック、Bが右クリックになります。` : 'コントローラーをBluetoothでつなぎ、ボタンを1つ押すと使えます。右スティックはマウスを動かします。';
    if (controller.name && running) toast('コントローラーがつながりました');
};
controller.onChange();
padLabels();

// ---- MIDI module

// ---- the page of the sound

/** A slider with its number: [the row, (value) => show it] */
function slider(label, max, usual, take) {
    const row = document.createElement('label'), input = document.createElement('input'), out = document.createElement('output');
    Object.assign(input, { type: 'range', min: 0, max, step: 5 });
    row.append(label, ' ', input, out);
    const show = (v) => { input.value = v; out.textContent = v; out.classList.toggle('changed', +v !== usual); };
    input.oninput = () => { show(input.value); take(+input.value); };
    return [row, show];
}
const choice = (label, choices, value, take) => {
    const row = document.createElement('label'), list = document.createElement('select');
    for (const [v, text] of choices) list.append(new Option(text, v));
    list.value = String(value);
    list.onchange = () => take(+list.value);
    row.append(label, ' ', list);
    return row;
};
const mixRows = SOURCES.map(([key, label, usual]) => {
    const [row, show] = slider(label, key === 'drive' ? 100 : 200, usual, (v) => { setOptions({ mix: { ...options.mix, [key]: v } }); applyMix(); });
    $('mix').append(row);
    return [key, usual, row, show];
});
const MIDI_USUAL = { reverb: 100, chorus: 100, analog: 2, dac: 0, swap: 0 }, QUALITY_USUAL = { buffer: 2600, cut: 0, width: 1 };
const setMidi = (o) => { settings.midiOptions = { ...settings.midiOptions, ...o }; saveSettings(); sound.setModuleOptions({ ...MIDI_USUAL, ...settings.midiOptions }); };
const setQuality = (o) => { settings.quality = { ...settings.quality, ...o }; saveSettings(); const { buffer, ...tone } = { ...QUALITY_USUAL, ...settings.quality }; sound.setQuality(buffer, tone); };
const midiRows = [['reverb', 'リバーブ（響き）'], ['chorus', 'コーラス（SC-55）']].map(([key, label]) => {
    const [row, show] = slider(label, 200, 100, (v) => setMidi({ [key]: v }));
    $('midi-mix').append(row);
    return [key, row, show];
});
let fillTurn = 0;
async function fillSound() {
    const turn = ++fillTurn, core = coreFor(options, await filesInDrives());
    if (turn !== fillTurn) return;
    for (const [key, usual, row, show] of mixRows) { show((options.mix || {})[key] ?? usual); if (key === 'cd') row.hidden = core !== 'np21kai'; }
    $('clean-pcm').checked = !!options.cleanPcm;
    $('engine').value = options.engine || 'np2';
    const board = BOARDS.find(([v]) => v === options.board);
    $('sound-line').textContent = `音源ボード：${board ? board[1] : '?'}（「本体」で選べます）`;
    $('board-fields').replaceChildren(...fieldsOf(options.board, core).map((f) => choice(f.label, f.choices.map(([v, text]) => [v, v === (f.usual & f.mask) ? `${text}（標準）` : text]), valueOf(f, options.sound), (v) => {
        const set = { ...options.sound, [f.id]: v };
        if (v === (f.usual & f.mask)) delete set[f.id];
        again({ sound: set });
    })));
    const midi = { ...MIDI_USUAL, ...settings.midiOptions }, quality = { ...QUALITY_USUAL, ...settings.quality };
    for (const [key, , show] of midiRows) show(midi[key]);
    $('munt-analog').value = midi.analog; $('munt-dac').value = midi.dac; $('munt-swap').checked = !!midi.swap;
    $('buffer').value = quality.buffer; $('lowpass').value = quality.cut; $('width').value = quality.width;
}
$('clean-pcm').onchange = () => { setOptions({ cleanPcm: $('clean-pcm').checked || undefined }); applyMix(); };
$('mix-reset').onclick = () => { setOptions({ mix: undefined }); applyMix(); fillSound(); };
$('engine').onchange = () => again({ engine: $('engine').value === 'fmgen' ? 'fmgen' : undefined });
$('fields-reset').onclick = () => { if (Object.keys(options.sound || {}).length) again({ sound: undefined }); };
$('munt-analog').onchange = () => setMidi({ analog: +$('munt-analog').value });
$('munt-dac').onchange = () => setMidi({ dac: +$('munt-dac').value });
$('munt-swap').onchange = () => setMidi({ swap: $('munt-swap').checked ? 1 : 0 });
$('midi-reset').onclick = () => { setMidi(MIDI_USUAL); fillSound(); };
$('buffer').onchange = () => setQuality({ buffer: +$('buffer').value });
$('lowpass').onchange = () => setQuality({ cut: +$('lowpass').value });
$('width').onchange = () => setQuality({ width: +$('width').value });
$('quality-reset').onclick = () => { setQuality(QUALITY_USUAL); fillSound(); };

const MODULES = { cm32l: ['mt32', 2], mt32: ['mt32', 1], sc55mk2: ['sc55', 2], sc55: ['sc55', 1] };
async function openModule() {
    const choice = MODULES[settings.midi];
    if (!choice) { sound.openModule(null); return; }
    const roms = (await store.all('files')).filter(([, f]) => f.kind === choice[0]).map(([, f]) => ({ name: f.name, bytes: f.bytes }));
    sound.openModule({ core: choice[0], kind: choice[1], roms });
}
/** ROMs came in: take the first module that they make, if none plays yet. */
async function midiAdded() {
    if (settings.midi !== 'off') { await openModule(); return; }
    const have = (await store.all('files')).map(([, f]) => [f.kind, f.text]);
    const has = (kind, re) => have.some(([k, t]) => k === kind && re.test(t));
    settings.midi = has('mt32', /CM-32L|LAPC/i) ? 'cm32l' : has('mt32', /./) ? 'mt32' : has('sc55', /mk2/i) ? 'sc55mk2' : 'sc55';
    saveSettings();
    fillSettings();
    await openModule();
}
sound.onModule = (name, error) => {
    const s = $('midi-status');
    s.classList.toggle('warn', settings.midi !== 'off' && name === '');
    s.textContent = settings.midi === 'off' ? '' : name === null ? '音源を起動しています…' : name ? `${name} が鳴る状態です。` : error ? `音源を動かせませんでした（${error}）` : 'この音源のROMがそろっていません。コントロールROMと波形ROMの両方を追加してください。';
    if (name && running) toast(`MIDI音源：${name}`);
};
sound.onSlow = () => toast('音源の計算が間に合っていません。速度を下げるか、CM-32Lを試してください', 6000);
change('midi-module', (e) => { settings.midi = e.value; }, () => openModule().catch((e) => failed('音源を起動できませんでした', e)));

// ---- buttons of the sheet and the start

let picking = () => {};
$('file').onchange = async () => { const list = [...$('file').files]; $('file').value = ''; if (list.length) await picking(list); };
$('add-files').onclick = $('add-midi').onclick = $('add-roms').onclick = () => { picking = addFiles; $('file').click(); };
$('blank-disk').onclick = async () => {
    const name = prompt('空のフロッピーの名前', 'ユーザーディスク');
    if (!name) return;
    const bytes = new Uint8Array(688);
    crypto.getRandomValues(bytes.subarray(17 + 1, 17 + 9));      // reserved bytes: two empty disks are two disks
    bytes[27] = 0x20;
    new DataView(bytes.buffer).setUint32(28, 688, true);
    try { await addDiskFile(`${name}.d88`, bytes, 'fdd'); toast('作りました。ゲームやDOSの中でフォーマットして使います'); refresh(); } catch (e) { failed('作れませんでした', e); }
};
$('reset').onclick = async () => { sound.start().catch(() => {}); takeChosen(); try { await boot(); closeSheet(); } catch (e) { failed('起動できませんでした', e); } };
$('load-own').onclick = () => loadState(loadedOther.key, loadedOther.label, true);
change('state-own', (e) => { settings.stateOwn = e.value === 'own'; });
$('undo-load').onclick = async () => {
    const s = undo;
    undo = null;
    try { await putState(s); setPaused(false); play(); toast('元に戻りました'); closeSheet(); } catch (e) { failed('戻せませんでした', e); }
};
$('pause').onclick = () => pauseButton();
$('show-keyboard').onclick = () => showKeyboard($('keyboard').hidden);
const root = document.documentElement;
$('full-tap').onclick = () => layouts.setFull(true);
if (!root.requestFullscreen) $('full').hidden = true;
$('full').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen()).catch(() => {});
$('boot').onclick = () => openSheet('disks');
$('again').onclick = () => $('reset').onclick();

addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer.files.length) addFiles([...e.dataTransfer.files]); });
for (const type of ['touchend', 'pointerup', 'keydown', 'click']) {
    addEventListener(type, () => { if (running && !document.hidden) sound.tap().catch((e) => failed('音を出せません', e)); }, { passive: true });
}
keepInPlace(endLostFingers());
// Phones may end a page in the background at any time: write everything now.
document.addEventListener('visibilitychange', () => {
    last = performance.now();
    alive(running && !document.hidden);
    if (document.hidden) { downNow.clear(); touchOut.releaseAll(); keys.releaseAll(); if (running) { keepDisks(); autoSave(false); } sound.pause(); }
    else if (running) { waking = true; sound.start().catch(() => {}); }
});
addEventListener('pagehide', () => { alive(false); if (running) { keepDisks(); autoSave(false); } });

// ---- backup: the window is backup_panel.js, here is what there is to keep

const KINDS98 = { fdd: 'フロッピー', hdd: 'ハードディスク', cd: 'CD-ROM' };
const SETTINGS98 = [['pads', 'パッドとコントローラーの割り当て、画面の配置', ['touch', 'controller', 'rapid', 'pad', 'mousing', 'layouts']], ['games', 'ゲームごとの本体・音の設定', ['games', 'controls']],
    ['shelf', 'ディスク一覧の並べ方・お気に入り・まとまり', ['shelf', 'cds']],
    ['other', '標準の本体・音・画面・速度など', ['machine', 'midi', 'midiOptions', 'quality', 'volume', 'midiVolume', 'mouse', 'speed', 'fast', 'smooth', 'lines', 'standAfter', 'stateOwn', 'view', 'kbdFull', 'kbdPage']]];
const stateSlot = (slot) => (slot === 'auto' ? '自動（続きから）' : slot === 'last' ? '自動（前回の続き）' : (SLOTS.find(([id]) => id === slot) || [0, slot])[1]);
const slotKey = (id) => JSON.parse(id);     // [game, slot], or a slot alone from before
const inPages = (id) => store.keysOf('pages', store.pageRange(id));
const backupHost = {
    app: 'web98', name: 'Web98', hint: 'hint', ask,
    groups: [['disks', 'ディスク（追加した時のまま）'], ['writes', 'ディスクに書き込まれた内容（ゲームの中のセーブ）'], ['states', 'セーブ'], ['roms', 'ROM・音源'], ['cheats', 'チート'], ['settings', '設定']],

    async list() {
        await sorted;
        await keepDisks();
        const items = [], disks = (await store.all('disks')).sort(([, a], [, b]) => a.name.localeCompare(b.name, 'ja', { numeric: true }));
        const written = new Map();
        for (const [id] of await store.keysOf('pages')) written.set(id, (written.get(id) || 0) + 1);
        for (const [id, d] of disks) {
            items.push({ group: 'disks', id, title: d.name, note: KINDS98[d.kind], size: d.base, meta: {},
                read: async function* () { yield ['info', await store.get('disks', id)]; yield ['image', await store.get('images', id)]; } });
            if (written.has(id)) items.push({ group: 'writes', id, title: d.name, size: written.get(id) * 4096, meta: {},
                read: async function* () { yield ['size', (await store.get('disks', id)).size]; yield ['pages', (await store.all('pages', store.pageRange(id))).map(([[, p], v]) => [p, v])]; } });
        }
        const states = (await store.all('stateinfo')).map(([key, info]) => ({ group: 'states', id: JSON.stringify(key), title: `${info.title || 'ディスクなし'}　${stateSlot(typeof key === 'string' ? key : key[1])}`, note: time(info.time), shot: info.shot,
            meta: { time: info.time, shot: info.shot }, read: async function* () { yield ['state', await store.get('states', key)]; yield ['info', info]; } }));
        // The automatic ones last: the numbered ones get their own places back first.
        const rank = (i) => (/"(auto|last)"\]?$/.test(i.id) ? 1 : 0);
        items.push(...states.sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title, 'ja', { numeric: true })));
        for (const [key, f] of (await store.all('files')).filter(([, f]) => f.bytes)) {
            items.push({ group: 'roms', id: key, title: f.name, note: f.kind === '98' ? '本体のROM' : f.text || 'MIDI音源', size: f.bytes.length, meta: {}, read: async function* () { yield ['file', f]; } });
        }
        for (const [key, c] of Object.entries(settings.cheats)) {
            if (!c.on.length && !c.list.length) continue;
            const name = Object.values(settings.games).find((g) => g.plain === key) || disks.map(([, d]) => d).filter((d) => plainTitle(d.name) === key).map((d) => ({ title: d.name }))[0];
            items.push({ group: 'cheats', id: key, title: name ? name.title : key, note: `${c.on.length + c.list.length}個`, meta: {}, read: async function* () { yield ['cheats', c]; } });
        }
        if (localStorage.getItem('web98.settings')) for (const [id, title, names] of SETTINGS98) {
            items.push({ group: 'settings', id, title, meta: {}, read: async function* () { yield ['settings', Object.fromEntries(names.filter((n) => settings[n] !== undefined).map((n) => [n, settings[n]]))]; } });
        }
        return items;
    },
    async look() {
        const now = await this.list(), has = new Set(now.map((i) => `${i.group}:${i.id}`));
        const times = new Set(now.filter((i) => i.group === 'states').map((i) => `${[slotKey(i.id)].flat()[0]}:${i.meta.time}`));
        return { empty: !now.some((i) => ['disks', 'states', 'roms'].includes(i.group)), stateOf: (i) => {
            if (i.group === 'states') return times.has(`${[slotKey(i.id)].flat()[0]}:${i.meta.time}`) ? 'same' : 'new';
            if (!has.has(`${i.group}:${i.id}`)) return 'new';
            return i.group === 'disks' || i.id.startsWith('midi/') ? 'same' : 'replace';
        } };
    },
    async put(item, count) {
        const got = {};
        if (item.group === 'disks' && await store.get('disks', item.id)) return 'same';
        if (item.group === 'writes' && !await store.get('disks', item.id)) return 'missing';
        for await (const [name, value] of item.read()) got[name] = value;
        if (item.group === 'disks') {
            if (!KINDS98[got.info.kind] || !(got.image instanceof Blob) || typeof got.info.name !== 'string' || !/\.\w+$/.test(got.info.file)) throw new Error('disk');
            await store.write([['disks', item.id, { ...got.info, size: got.info.base }], ['images', item.id, got.image]]);
        } else if (item.group === 'writes') {
            if (!(got.size > 0) || !got.pages.every(([p, v]) => Number.isInteger(p) && v instanceof Uint8Array)) throw new Error('pages');
            const info = await store.get('disks', item.id);
            await store.write([...(await inPages(item.id)).map((key) => ['pages', key]), ['disks', item.id, { ...info, size: got.size }], ...got.pages.map(([p, v]) => ['pages', [item.id, p], v])]);
        } else if (item.group === 'states') {
            if (got.state.version !== STATE_VERSION) throw new Error('state: other version');
            const key = slotKey(item.id), old = typeof key === 'string', [g, slot] = old ? ['', key] : key;
            const there = (await store.all('stateinfo')).filter(([k]) => (old ? typeof k === 'string' : k[0] === g));
            if (there.some(([, info]) => info.time === got.info.time)) return 'same';
            const numbers = SLOTS.map(([id]) => id).slice(1), taken = new Set(there.map(([k]) => (old ? k : k[1])));
            // The automatic places change while playing, so what was there goes to a number.
            const free = (/^(auto|last)$/.test(slot) ? numbers : [slot, ...numbers]).find((s) => !taken.has(s));
            if (!free) return 'full';
            const to = old ? free : [g, free];
            await store.write([['states', to, got.state], ['stateinfo', to, got.info]]);
            for (const d of got.state.disks) if (!await store.get('disks', d.id)) { count.later++; break; }
        } else if (item.group === 'roms') {
            if (!(got.file.bytes instanceof Uint8Array) || typeof got.file.name !== 'string' || !['98', 'mt32', 'sc55'].includes(got.file.kind)) throw new Error('rom');
            await store.write([['files', item.id, got.file]]);
        } else if (item.group === 'cheats') {
            if (!Array.isArray(got.cheats.on) || !Array.isArray(got.cheats.list)) throw new Error('cheats');
            settings.cheats = { ...settings.cheats, [item.id]: got.cheats };
        } else {
            const names = SETTINGS98.find(([id]) => id === item.id)[2];
            for (const n of names) if (got.settings[n] !== undefined) settings[n] = n === 'shelf' ? mergeShelf(settings.shelf, got.settings.shelf) : n === 'games' || n === 'controls' || n === 'cds' ? { ...settings[n], ...got.settings[n] } : got.settings[n];
        }
        return 'done';
    },
    async restore(items, count, progress) {
        if (items.some(anew)) { await keepDisks(); await autoSave(false); frozen = true; }
        let n = 0;
        try { for (const item of items) { count[await this.put(item, count)]++; progress(++n); } } finally {
            if (frozen) localStorage.setItem('web98.settings', JSON.stringify(settings));
        }
        if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    },
    async finish(items, message) {
        if (!items.some(anew)) return;
        sessionStorage.setItem('web98.backup.note', message);
        location.reload();
        await new Promise(() => {});
    },
};
/** What the page reads only when it is loaded. */
const anew = (i) => i.group !== 'states' && i.group !== 'disks';
let backupNote = sessionStorage.getItem('web98.backup.note') || '';
sessionStorage.removeItem('web98.backup.note');
const backup = backupPanel($('backup'), backupHost);

look();
volumes();
setMidi({});
setQuality({});
fillSettings();
openModule().catch((e) => failed('音源を起動できませんでした', e));
store.get('files', 'folder').then((f) => { if (f) folder = f.handle; }).catch(() => {});
store.dropPieces().catch(() => {});
const sorted = sortOldStates().catch((e) => failed('端末の保存領域を使えません。プライベートブラウズを切ってください', e));
findGame().then(async () => {
    fillSettings();
    await sorted;
    // To go on: with the game whose disk is in the drive, or else with the last one.
    const autos = (await store.all('stateinfo')).filter(([key]) => key === 'auto' || key[1] === 'auto').sort(([, a], [, b]) => b.time - a.time);
    const [key, info] = autos.find(([k]) => k[0] === stateGame(game)) || autos[0] || [];
    if (info) {
        $('resume').hidden = false;
        $('resume').textContent = `続きから${info.title ? `（${info.title}）` : ''}`;
        $('resume').onclick = () => loadState(key, '自動', true);
        $('boot').textContent = 'ディスクを選んで始める';
    }
    if (!game || running) return;
    $('again').hidden = false;
    $('again').textContent = `前回のディスクで起動（${game.title}）`;
    $('boot').textContent = 'ディスクを選んで始める';
}).catch(() => {});
if ('serviceWorker' in navigator) navigator.serviceWorker.register(new URL('../sw.js', base), { scope: new URL('../', base).pathname }).catch(() => {});
if (backupNote) openSheet('backup');
afterCrash();
wanted = new URLSearchParams(location.search).get('debug') || '';
if (wanted) window.web98 = { controller, command, cheats, get machine() { return machine; }, get rewind() { return rewind; }, sound, settings, get options() { return options; }, get game() { return game; }, insert, addFiles, keys, store, get running() { return running; } };
