// SPDX-License-Identifier: MIT
// =============================================================================
// The backup window: choose what goes into a file, and what comes back from it.
// WebM7 and Web98 use the same module (core/ and pc98/js/ hold copies); what
// each of them keeps is told by its `host`.
// =============================================================================
import { packBackup, openBackup, BackupError } from './backup.js';

const el = (tag, text = '', props = {}) => Object.assign(document.createElement(tag), text ? { textContent: text } : {}, props);
const button = (text, onclick, className = '') => el('button', text, { type: 'button', onclick, className });
const sizeText = (n) => (n >= 1 << 20 ? `${(n / (1 << 20)).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);
const two = (n) => String(n).padStart(2, '0');
const LARGE = 200 << 20;        // chosen only by hand: a phone may not have the memory

const STYLE = `
.bk-row { display: flex; flex-wrap: wrap; gap: 8px; margin: 10px 0; }
.bk-row button { flex: 1 1 auto; min-height: 44px; padding: 6px 14px; }
.bk-main { font-weight: 700; }
.bk-note { margin: 10px 0; overflow-wrap: anywhere; }
.bk-group { border: 1px solid color-mix(in srgb, currentColor 30%, transparent); border-radius: 8px; margin: 8px 0; }
.bk-group > summary { display: flex; align-items: center; gap: 10px; min-height: 48px; padding: 0 10px; cursor: pointer; list-style: none; line-height: 1.3 !important; }
.bk-group > summary::-webkit-details-marker { display: none; }
.bk-group > summary b { flex: 1; min-width: 0; }
.bk-group > summary::after { content: '▼'; font-size: 11px; padding: 14px 4px; }
.bk-group[open] > summary::after { content: '▲'; }
.bk-item { display: flex !important; align-items: center; justify-content: flex-start !important; gap: 10px; min-height: 48px; padding: 4px 10px; border-top: 1px solid color-mix(in srgb, currentColor 15%, transparent); }
.bk-item img { width: 56px; height: 35px; flex: none; object-fit: contain; background: #000; border-radius: 4px; }
.bk-item span { flex: 1; min-width: 0; overflow-wrap: anywhere; line-height: 1.35; font-size: 14px; }
.bk-item small { display: block; opacity: .75; font-size: 12px; }
.bk-item em { font-style: normal; font-weight: 700; font-size: 12px; }
.bk-box input[type=checkbox] { width: 24px; height: 24px; flex: none; margin: 0; }
.bk-box[inert] { opacity: .6; }`;

/** Give a file to the person: the share sheet on a phone, a download elsewhere. */
async function share(file) {
    if (!matchMedia('(pointer: coarse)').matches || !navigator.canShare || !navigator.canShare({ files: [file] })) return 'no';
    try { await navigator.share({ files: [file] }); return 'done'; } catch (e) { return e.name === 'AbortError' ? 'stopped' : 'late'; }
}
function download(file) {
    const a = el('a', '', { href: URL.createObjectURL(file), download: file.name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

const ERRORS = {
    format: 'バックアップのファイルではありません。',
    broken: 'ファイルが壊れていて、読み込めませんでした。',
    app: 'ほかの機種の版で作ったバックアップです。FM版はFM版で、98版は98版で戻してください。',
    unzip: 'このブラウザは古いため、読み込めません。iPhoneは iOS 16.4 以降が必要です。',
};
const reasonOf = (e) => (e instanceof BackupError ? ERRORS[e.reason]
    : e && (e.name === 'QuotaExceededError' || /quota/i.test(e.message)) ? '端末の空き容量が足りません。' : '途中で失敗しました。');

/**
 * @param {HTMLElement} box   where to show it
 * @param {object} host
 *   app: string, name: string (for the file)
 *   groups: [[id, title]]    in the order in which they have to come back
 *   list(): items of this browser { group, id, title, note, shot, size, meta, read }
 *   look(items): prepares and returns (item) -> 'new' | 'same' | 'replace' | 'beside'
 *   restore(items, count, progress): puts them back and adds to { done, same, full, missing, later }
 *   finish(items, message)   after that; it may load the page again
 *   ask(text): Promise<boolean>
 */
export function backupPanel(box, host) {
    if (!document.getElementById('bk-style')) document.head.append(el('style', STYLE, { id: 'bk-style' }));
    box.classList.add('bk-box');
    const note = el('p', '', { className: 'bk-note' }), again = button('ここを押して保存', () => { const f = ready; ready = null; again.hidden = true; give(f, true); }, 'bk-main');
    const body = el('div'), input = el('input', '', { type: 'file', hidden: true });
    note.setAttribute('role', 'status');
    again.hidden = true;
    box.replaceChildren(input, body);
    let ready = null, working = false, turn = 0;

    const say = (text) => { note.textContent = text; if (text) (again.hidden ? note : again).scrollIntoView({ block: 'nearest' }); };
    /** One job at a time. What goes wrong is told, not thrown. */
    const work = async (text, job) => {
        if (working) return;
        working = true;
        box.inert = true;
        again.hidden = true;
        say(text);
        try { await job(); } catch (e) { console.error('Backup:', e); say(reasonOf(e)); } finally { working = false; box.inert = false; }
    };
    const give = async (file, second = false) => {
        const how = await share(file);
        if (how === 'late' && !second) {        // making it took too long for the share sheet: it wants a new tap
            ready = file;
            again.hidden = false;
            say(`ファイルの用意ができました（${sizeText(file.size)}）。`);
            return;
        }
        if (how === 'no' || how === 'late') download(file);
        say(how === 'stopped' ? '保存をやめました。' : how === 'done' ? `保存しました（${sizeText(file.size)}）。` : `ダウンロードしました（${sizeText(file.size)}）。`);
    };
    const pack = (items, name) => work('バックアップを作っています…', async () => {
        const blob = await packBackup(host.app, items, (n) => say(`バックアップを作っています… ${n} / ${items.length}`));
        const d = new Date();
        const time = `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}`;
        const safe = name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 80);
        await give(new File([blob], `${safe}_${time}.web78`, { type: 'application/octet-stream' }));
    });

    /** The list with its boxes. `chosen()` gives the items that are ticked. */
    const tree = (items, chosenAtFirst, textOf) => {
        const ticks = new Map(), heads = [], out = el('div'), all = el('input', '', { type: 'checkbox' }), sum = el('small');
        const fresh = () => {
            for (const [head, list] of [...heads, [all, items]]) {
                const n = list.filter((i) => ticks.get(i).checked).length;
                head.checked = n > 0 && n === list.length;
                head.indeterminate = n > 0 && n < list.length;
            }
            const on = items.filter((i) => ticks.get(i).checked), size = on.reduce((n, i) => n + (i.size || 0), 0);
            sum.textContent = `${on.length}個を選択中${size ? `（約${sizeText(size)}）` : ''}`;
        };
        const set = (head, list) => () => { const on = head.checked; for (const i of list) ticks.get(i).checked = on; fresh(); };
        const top = el('label', '', { className: 'bk-item' }), topText = el('span');
        topText.append(el('b', '全部'), sum);
        top.append(all, topText);
        all.onchange = set(all, items);
        out.append(top);
        for (const [id, title] of host.groups) {
            const list = items.filter((i) => i.group === id);
            if (!list.length) continue;
            const group = el('details', '', { className: 'bk-group' }), head = el('input', '', { type: 'checkbox' }), line = el('summary');
            head.setAttribute('aria-label', title);
            head.onclick = (e) => e.stopPropagation();
            head.onchange = set(head, list);
            heads.push([head, list]);
            line.append(head, el('b', `${title}（${list.length}）`));
            group.append(line);
            for (const i of list) {
                const row = el('label', '', { className: 'bk-item' }), tick = el('input', '', { type: 'checkbox', checked: chosenAtFirst(i), onchange: fresh }), text = el('span', i.title);
                ticks.set(i, tick);
                const small = el('small', [i.note, i.size >= 1024 ? sizeText(i.size) : ''].filter(Boolean).join(' / '));
                const more = textOf ? textOf(i) : '';
                text.append(small);
                if (more) text.append(el('em', more));
                row.append(tick);
                if (/^data:image\/(png|jpeg);base64,[\w+/=]+$/.test(i.shot || '')) row.append(el('img', '', { src: i.shot, alt: '' }));
                row.append(text);
                group.append(row);
            }
            out.append(group);
        }
        fresh();
        return { out, chosen: () => items.filter((i) => ticks.get(i).checked) };
    };

    /** What this browser has. */
    async function show(message = '') {
        const now = ++turn;
        note.textContent = message;
        again.hidden = true;
        body.replaceChildren(note, el('p', '読み込んでいます…'));
        const items = await host.list();
        if (now !== turn) return;
        const { out, chosen } = tree(items, (i) => !(i.size > LARGE));
        const make = button('選んだものをバックアップ', () => {
            const list = chosen();
            if (!list.length) { say('バックアップするものを選んでください。'); return; }
            pack(list, list.length === 1 ? `${host.name}_${list[0].title}` : `${host.name}_バックアップ`);
        }, 'bk-main');
        const back = button('バックアップから戻す', () => input.click());
        const row = el('div', '', { className: 'bk-row' });
        row.append(make, back);
        make.disabled = !items.length;
        body.replaceChildren(row, note, again, items.length ? out : el('p', 'まだ保存しているものがありません。'),
            el('p', 'ファイルにはゲームのディスクやROMの中身が入ります。ほかの人に渡したり、公開したりしないでください。200 MBを超えるものは、はじめは選んでいません。', { className: host.hint }));
        if (message) say(message);
    }

    /** What a file has. */
    async function showFile(file) {
        await work('ファイルを調べています…', async () => {
            const backup = await openBackup(file);
            if (backup.app !== host.app) throw new BackupError('app');
            const known = new Set(host.groups.map(([id]) => id));
            const items = backup.items.filter((i) => known.has(i.group)).map((i) => ({ ...i, shot: i.meta && i.meta.shot }));
            const { stateOf, empty } = await host.look(items);
            const state = new Map(items.map((i) => [i, stateOf(i)]));
            // Nothing that is here now changes unless it is ticked by hand.
            const { out, chosen } = tree(items, (i) => state.get(i) === 'new' || (empty && state.get(i) === 'replace'),
                (i) => ({ same: 'もうあります', replace: '戻すと、今のものと入れ替わります', beside: '同じ名前のものがあります。中身が違う時は、別に追加します' })[state.get(i)] || '');
            turn++;
            const put = button('選んだものを戻す', async () => {
                const list = chosen();
                if (!list.length) { say('戻すものを選んでください。'); return; }
                const gone = list.filter((i) => state.get(i) === 'replace');
                if (gone.length && !empty && !await host.ask(`次のものは、今のものと入れ替わります。戻しますか？\n${gone.slice(0, 6).map((i) => `・${i.title}`).join('\n')}${gone.length > 6 ? `\nほか${gone.length - 6}個` : ''}`)) return;
                const order = host.groups.map(([id]) => id);
                list.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
                let message = '';
                await work('戻しています…', async () => {
                    const count = { done: 0, same: 0, full: 0, missing: 0, later: 0 };
                    let problem = '';
                    try { await host.restore(list, count, (n) => say(`戻しています… ${n} / ${list.length}`)); } catch (e) { console.error('Backup:', e); problem = reasonOf(e); }
                    message = [
                        count.done && `${count.done}個を戻しました。`,
                        count.same && `${count.same}個は、同じものがもうありました。`,
                        count.full && `${count.full}個は、空いているスロットがなく戻せませんでした。いらないセーブを削除してから、もう一度戻してください。`,
                        count.missing && `${count.missing}個は、元のディスクがないため戻せませんでした。ディスクも一緒に選んでください。`,
                        count.later && `戻したセーブのうち${count.later}個は、元のディスクを追加してからロードしてください。`,
                        problem,
                    ].filter(Boolean).join('');
                    if (host.finish) await host.finish(list, message);
                });
                if (message) await show(message);
            }, 'bk-main');
            const row = el('div', '', { className: 'bk-row' });
            row.append(put, button('やめる', () => show().catch(console.error)));
            note.textContent = '';
            body.replaceChildren(el('p', `${new Date(backup.made).toLocaleString('ja-JP')} のバックアップです。戻すものを選んでください。`), row, note, again, out);
            box.scrollIntoView({ block: 'start' });
        });
    }
    input.onchange = () => {
        const file = input.files[0];
        if (file) showFile(file).catch(console.error).finally(() => { input.value = ''; });
    };
    const failed = (e) => { console.error('Backup:', e); body.replaceChildren(el('p', '保存しているものを調べられませんでした。')); };
    return {
        show: (message) => show(message).catch(failed),
        get working() { return working; },
    };
}
