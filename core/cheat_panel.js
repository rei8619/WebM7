// SPDX-License-Identifier: MIT
// =============================================================================
// The "チート" window, and the bar under the screen that narrows a search while
// the game runs. The work is done by core/cheats.js.
// =============================================================================
import { Cheats, Search, MODES, KINDS, deathForce, topOf, readValue, writeValue } from './cheats.js';

const $ = (id) => document.getElementById(id);
const el = (tag, text = '', props = {}) => Object.assign(document.createElement(tag), text ? { textContent: text } : {}, props);
const button = (text, onclick) => el('button', text, { type: 'button', onclick });
const field = (text, input) => { const l = el('label', '', { className: 'pad-row' }); l.append(el('span', text), input); return l; };
const select = (options, value) => { const s = el('select'); s.append(...options.map(([v, t]) => new Option(t, v))); s.value = value; return s; };
const numberField = (value, step = '1') => el('input', '', { type: 'number', inputMode: step === '1' ? 'numeric' : 'decimal', min: '0', step, value });
const whole = (i) => (i.value !== '' && Number.isFinite(+i.value) && +i.value >= 0 ? Math.floor(+i.value) : null);
const MANY = 40;            // so few are listed
const LARGEST = 99999999;

/**
 * @param {object} host  fm7, say(text, ms), game() -> name of the game, powered() -> is it on,
 *                       load(key) / save(key, value) for the settings
 * @returns {{ cheats: Cheats, toggle: () => void, step: (now: number) => void }}
 */
export function initCheatPanel({ fm7, say, game, powered, load, save }) {
    const cheats = new Cheats();
    let kept = { games: {}, force: {} };
    let listOf = null;          // the game whose list is in `cheats`
    let search = null, editing = null, timer = 0;
    const modal = $('cheatModal'), bar = $('cheatBar');
    const message = (text = '') => { $('cheatMsg').textContent = text; };

    /** Take the list of the game that is in the drives now. */
    const takeGame = () => {
        const key = game();
        if (key === listOf) return;
        listOf = key;
        search = null;
        cheats.set((kept.games[key] || []).map((c) => ({ ...c })));
    };
    const keep = () => {
        const games = { ...kept.games, [listOf]: cheats.list };
        if (!cheats.list.length) delete games[listOf];
        kept = { games, force: { ...cheats.force } };
        save('cheats', kept);
    };
    const ready = load('cheats').then((was) => {
        if (was) kept = { games: was.games || {}, force: was.force || {} };
        Object.assign(cheats.force, kept.force);
        listOf = null;
        takeGame();
    }).catch(console.error);

    // ---- the window

    const forceHere = () => (powered() && deathForce.present(fm7)) || deathForce.title.test(game().normalize('NFKC'));
    const number = (c) => (powered() ? Math.max(0, readValue(fm7, c)).toLocaleString() : '－');
    const freshValues = () => { for (const n of modal.querySelectorAll('.cheat-now')) n.textContent = n.before + number(n.cheat); };
    const nowText = (c, before) => Object.assign(el('small', '', { className: 'cheat-now' }), { cheat: c, before });

    function show() {
        takeGame();
        $('cheatGame').textContent = game() ? `今のゲーム：${game()}` : 'ディスクを入れて電源を入れると使えます。';
        $('cheatOn').checked = !cheats.off;
        $('cheatForce').hidden = !forceHere();
        $('cheatForceSafe').checked = cheats.force.safe;
        $('cheatForceAmmo').checked = cheats.force.ammo;
        $('cheatForceMove').checked = cheats.force.move;
        $('cheatForceGrow').value = cheats.force.grow;
        $('cheatForceNote').textContent = !powered() || deathForce.present(fm7) ? '' : 'ゲームが始まると効きます。';
        $('cheatAsleep').hidden = !powered() || cheats.awake || cheats.off || !cheats.list.some((c) => c.on);
        $('cheatList').replaceChildren(...cheats.list.map((c) => {
            const row = el('div', '', { className: 'cheat-row' });
            const on = el('input', '', { type: 'checkbox', checked: !!c.on });
            on.onchange = () => {
                c.on = on.checked;
                if (c.on) { cheats.off = false; if (powered()) cheats.awake = true; }
                keep();
                show();
            };
            const what = c.mode === 'times' ? `増えた分を${c.times}倍` : c.mode === 'hold' ? `${c.value.toLocaleString()} で固定` : MODES.floor;
            const acts = el('div', '', { className: 'state-actions' });
            acts.append(button('変える', () => edit(c, false)), button('消す', () => {
                if (!confirm(`「${c.name}」のチートを消しますか？`)) return;
                cheats.set(cheats.list.filter((x) => x !== c));
                keep();
                show();
            }));
            row.append(field(c.name, on), nowText(c, `${what}　今の値：`), acts);
            return row;
        }));
        showSearch();
    }

    function showSearch() {
        $('cheatStart').hidden = !!search || !!editing;
        $('cheatSearch').hidden = !search || !!editing;
        $('cheatEdit').hidden = !editing;
        bar.hidden = !search;
        if (search) {
            const n = search.count, few = search.list && n <= MANY;
            $('cheatCount').textContent = few ? `あと${n}か所` : search.list ? `${n.toLocaleString()}か所` : 'さがし中';
            $('cheatHelp').textContent = !search.list ? '今の様子を覚えました。この画面を閉じてゲームを進め、ゲージが減ったり増えたりしたら、ゲーム画面の下のボタンで教えてください。'
                : !n ? '見つかりませんでした。「1つ前に戻す」か、数を変えて探し直してください。見えている数と、中の数が違うゲームもあります。'
                    : few ? `あと${n}か所です。今の値がゲームの表示と合うものを選んでください。いくつもあるときは、もう少し絞るか、上から順に試してください。`
                        : `${n.toLocaleString()}か所あります。この画面を閉じてゲームを進め、数が変わったら教えてください。${MANY}か所以下になると、ここに一覧が出ます。`;
            $('cheatUndo').disabled = !search.before;
            $('cheatFound').replaceChildren(...(few ? search.some(MANY).map((c) => {
                const row = el('div', '', { className: 'cheat-row cheat-found' });
                row.append(nowText(c, '今の値：'), button('これを使う', () => edit(c, true)));
                return row;
            }) : []));
        }
        freshValues();
    }

    function open() {
        message();
        editing = null;
        show();
        modal.classList.add('open');
        clearInterval(timer);
        timer = setInterval(freshValues, 500);
    }
    function close() {
        modal.classList.remove('open');
        clearInterval(timer);
        editing = null;
    }

    // ---- search

    function start(n) {
        if (!powered()) { message('先に電源を入れて、ゲームを始めてください。'); return; }
        message();
        search = new Search(fm7, n);
        showSearch();
    }
    function narrow(op) {
        if (!search || !powered()) return;
        if (op === 'list' || op === 'number') {
            open();
            $('cheatSearch').scrollIntoView();
            if (op === 'number') $('cheatNext').focus();
            return;
        }
        search.byChange(fm7, op);
        showSearch();
        if (!search.list) say('覚えました。続けて、変わったら教えてください', 2000);
        else if (!search.count) say('見つかりませんでした。「一覧」から1つ前に戻せます', 3000);
        else if (search.count <= MANY) narrow('list');
        else say(`${search.count.toLocaleString()}か所に絞りました`, 1500);
    }
    /** The number in a field, or null with a word about what is wrong. */
    const given = (input) => {
        const n = whole(input);
        if (n === null || n > LARGEST) { message('0以上の数を入れてください。'); return null; }
        message();
        input.value = '';
        return n;
    };

    // ---- what to do with a place

    function edit(c, fresh) {
        editing = c;
        message();
        const now = powered() ? Math.max(0, readValue(fm7, c)) : c.value || 0;
        const le = c.kind.endsWith('le'), bcd = c.kind.startsWith('bcd');
        const limit = (n) => (bcd ? topOf(c.kind, n) : { 1: 255, 2: 32767, 4: 9999999 }[n]);
        // A number that grows needs more room than it shows now: take the next byte when nothing is in it
        const wide = fresh && !bcd && c.size === 1 && readValue(fm7, { ...c, size: 2 }) === now ? 2 : c.size;
        const name = el('input', '', { type: 'text', value: c.name || '', placeholder: '例 お金', maxLength: 30 });
        const mode = select([...Object.entries(MODES), ...(powered() ? [['once', '今だけ書き換える']] : [])], c.mode || 'floor');
        const value = numberField(c.value ?? now), times = numberField(c.times ?? 2, '0.5');
        const size = select((bcd ? [1, 2, 3, 4] : [1, 2, 4]).map((n) => [n, `${n}バイト（${topOf(c.kind, n).toLocaleString()}まで）`]), c.size);
        const top = numberField(c.top ?? Math.max(limit(wide), now));
        size.onchange = () => { top.value = limit(+size.value); };
        const rows = { value: field('数', value), times: field('倍率', times), top: field('ここまで増やす', top) };
        const look = () => {
            rows.value.hidden = !['hold', 'once'].includes(mode.value);
            rows.times.hidden = rows.top.hidden = mode.value !== 'times';
        };
        mode.onchange = () => { look(); if (fresh) size.value = mode.value === 'times' ? wide : c.size; };
        look();
        const more = el('details');
        more.append(el('summary', '詳しい設定'), field('数の大きさ', size), rows.top, el('p', `数の形：${KINDS[c.size === 1 && !le ? (bcd ? 'bcd' : 'int') : c.kind]}`, { className: 'md-fine' }));
        const form = el('form', '', { noValidate: true });
        const acts = el('div', '', { className: 'cheat-buttons' });
        acts.append(button('やめる', () => { editing = null; show(); }), el('button', fresh ? '使う' : '決定', { type: 'submit' }));
        form.append(el('p', fresh ? `この場所の今の値は ${now.toLocaleString()} です。どうしますか？` : `「${c.name}」を変える`),
            field('名前', name), field('すること', mode), rows.value, rows.times, more, acts);
        form.onsubmit = (e) => {
            e.preventDefault();
            const n = +size.value, v = whole(value), t = +times.value, most = topOf(c.kind, n);
            if (!rows.value.hidden && (v === null || v > most)) { message(`数は 0 から ${most.toLocaleString()} までです。`); return; }
            if (mode.value === 'times' && !(t > 0 && t <= 1000)) { message('倍率は 1000 までの数を入れてください。'); return; }
            const made = { at: c.at, kind: c.kind, size: n, name: name.value.trim() || c.name || '名前なし', mode: mode.value,
                value: v ?? now, times: t, top: Math.min(whole(top) ?? limit(n), most), on: fresh || c.on };
            editing = null;
            if (made.mode === 'once') {
                writeValue(fm7, made, made.value);
                show();
                message(`${made.value.toLocaleString()} に書き換えました。`);
                return;
            }
            if (fresh) { cheats.off = false; cheats.awake = true; }
            cheats.set(fresh ? [...cheats.list, made] : cheats.list.map((x) => (x === c ? made : x)));
            keep();
            show();
            message(fresh ? `「${made.name}」を入れました。「探すのをやめる」を押すと、別の数も探せます。` : '');
        };
        $('cheatEdit').replaceChildren(form);
        showSearch();
        $('cheatEdit').scrollIntoView({ block: 'nearest' });
    }

    /** Before every frame. now: the clock of the machine. */
    let told = false;
    function step(now) {
        takeGame();
        cheats.apply(fm7, now);
        const asleep = !cheats.awake && !cheats.off && cheats.list.some((c) => c.on);
        if (asleep && !told) say('探したチートは休ませています。ゲームが始まったら「チート」で効かせてください', 5000);
        told = asleep;
    }

    /** For a button of the pad. */
    function toggle() {
        takeGame();
        const force = forceHere() && (cheats.force.safe || cheats.force.ammo || cheats.force.move || cheats.force.grow > 1);
        if (!cheats.list.length && !force) { say('このゲームのチートは、まだ選ばれていません', 2500); return; }
        if (cheats.off || (cheats.list.some((c) => c.on) && !cheats.awake)) { cheats.off = false; cheats.awake = true; } else cheats.off = true;
        say(`チート ${cheats.off ? '切' : '入'}`, 1500);
    }

    $('cheatForceGrow').append(...deathForce.growths.map((n) => new Option(n === 1 ? '1倍（ふつう）' : `${n}倍`, n)));
    $('cheatForceSafe').onchange = () => { cheats.force.safe = $('cheatForceSafe').checked; cheats.off = false; keep(); show(); };
    $('cheatForceAmmo').onchange = () => { cheats.force.ammo = $('cheatForceAmmo').checked; cheats.off = false; keep(); show(); };
    $('cheatForceMove').onchange = () => { cheats.force.move = $('cheatForceMove').checked; cheats.off = false; keep(); show(); };
    $('cheatForceGrow').onchange = () => { cheats.force.grow = +$('cheatForceGrow').value; cheats.off = false; keep(); show(); };
    $('cheatOn').onchange = () => { cheats.off = !$('cheatOn').checked; show(); };
    $('cheatWake').onclick = () => { cheats.awake = true; show(); message('チートを効かせました。'); };
    $('cheatByNumber').onsubmit = (e) => { e.preventDefault(); const n = given($('cheatNumber')); if (n !== null) start(n); };
    $('cheatByGauge').onclick = () => start(null);
    $('cheatNarrow').onsubmit = (e) => {
        e.preventDefault();
        const n = given($('cheatNext'));
        if (n !== null && search && powered()) { search.byNumber(fm7, n); showSearch(); }
    };
    $('cheatUndo').onclick = () => { search.undo(); showSearch(); };
    $('cheatStop').onclick = () => { search = null; message(); showSearch(); };
    for (const b of bar.querySelectorAll('[data-narrow]')) b.onclick = () => narrow(b.dataset.narrow);
    $('cheatBtn').onclick = () => { ready.then(open); };
    $('cheatClose').onclick = close;
    modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
    return { cheats, toggle, step };
}
