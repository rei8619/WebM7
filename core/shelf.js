// SPDX-License-Identifier: MIT
// =============================================================================
// The list of disks: its order, the games they belong to, favourites, search.
// WebM7 and Web98 use the same module (core/shelf.js and pc98/js/shelf.js are
// copies; so are css/shelf.css and pc98/css/shelf.css).
//
//   Nothing here touches a disk or its name. What the user chose is one plain
//   object, which the page keeps with its settings:
//     { sort, flat, fav: { id: 1 }, group: { id: key }, names: { key: title }, played: { id: time } }
//   A disk without an entry in `group` belongs where its name says.
//
//   An item: { id, name, kind: 'fdd' | 'hdd' | 'cd' | 'tape', added, played, size, inside, with }
//   `with`: the id of the disk that it is used together with (a CD and its hard disk).
// =============================================================================

export const SORTS = [['new', '追加が新しい順'], ['played', '最近遊んだ順'], ['kana', 'あいうえお順'], ['abc', 'アルファベット順'], ['size', '大きい順']];

const stem = (name) => name.normalize('NFKC').replace(/\.[a-z0-9]{1,4}$/i, '').replace(/[\s.]+$/, '').trim();
const WORD = '(?:system|sys|program|prog|user|data|game|scenario|scn|opening|ending|boot|start(?:up)?|install|システム|プログラム|ユーザー?|データ|ゲーム|シナリオ|オープニング|エンディング|起動)';
const NUMBER = '(?:\\d{1,2}|[a-h]|[ivx]+)(?![a-z0-9])';
/** What a changed copy of a disk is called: "_音ずれ修正", "_インストール済み" */
const VARIANT = /[\s_\-(（]+[^\s_\-(（]*(?:修正|改造|試験|インストール|起動用|コピー|バックアップ|日本語化|(?<![a-z])(?:soundblaster|midi|psg|ems)(?![a-z]))[^_\-]*$/i;
const PARTS = [
    /\s*[([【][^)\]】]*[)\]】]/g,               // (Disk 1 of 2), (Japanese), 【PC98】
    VARIANT,
    new RegExp(`[\\s_\\-.]+(?:${WORD}[\\s_\\-]*)?(?:dis[ck]|ディスク|side|fd|hdd?|cd)[\\s_\\-.#]*(?:${NUMBER})?(?:\\s*of\\s*\\d+)?$`, 'i'),
    new RegExp(`(?<=[^\\x00-\\x7f])(?:${WORD}[\\s_\\-]*)?ディスク[\\s_\\-.#]*(?:${NUMBER})?$`, 'i'),
    new RegExp(`[\\s_\\-.]+(?!(?:game|start)\\d*$)(?:${WORD}|sc|op|ed)[\\s_\\-]*\\d{0,2}$`, 'i'),
    /[\s_\-]+[a-h]$/i,
    /\s+for\s+(?:pc|fm)-?\s*\d+\w*$/i,
];
/** The name of the game in the name of a file. A number alone may be a sequel, so it stays. */
export function gameOfName(name) {
    const whole = stem(name);
    let t = whole, before;
    do {
        before = t;
        for (const p of PARTS) t = t.replace(p, '').replace(/^[\s_\-.]+|[\s_\-.]+$/g, '') || t;
    } while (t !== before);
    return t.replace(/_/g, ' ') || whole || name;
}
export const keyOf = (title) => title.normalize('NFKC').toLowerCase().replace(/[\s_\-.,・:：!?'’~]/g, '') || title;
/** For searching: wide or narrow, hiragana or katakana, all the same */
const plain = (text) => keyOf(text).replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
const natural = new Intl.Collator('ja', { numeric: true });
const has = (o, k) => !!o && Object.hasOwn(o, k);

/** The state as it was kept, with what is missing or odd put right. */
export function shelfState(kept) {
    const s = kept && typeof kept === 'object' ? kept : {};
    const map = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? { ...v } : {});
    return { sort: SORTS.some(([id]) => id === s.sort) ? s.sort : 'new', flat: !!s.flat, fav: map(s.fav), group: map(s.group), names: map(s.names), played: map(s.played) };
}
/** A backup put back: its choices, and those for what is not in it */
export function mergeShelf(now, got) {
    const a = shelfState(now), b = shelfState(got);
    const played = { ...a.played };
    for (const [id, t] of Object.entries(b.played)) played[id] = Math.max(t, played[id] || 0);
    return { ...b, fav: { ...a.fav, ...b.fav }, group: { ...a.group, ...b.group }, names: { ...a.names, ...b.names }, played };
}
/** Disks that are gone leave nothing behind. */
export function forget(state, ids) {
    for (const id of ids) for (const map of [state.fav, state.group, state.played]) delete map[id];
}

/** Disks in the order in which a game uses them: the one that starts it first. */
const firstRank = (i) => (/(?:^|[\s_\-(（【])(?:sys|system|boot|start|program)|システム|起動|プログラム/i.test(stem(i.name)) ? 0 : /user|data|ユーザ|データ/i.test(stem(i.name)) ? 2 : 1);
const inOrder = (a, b) => firstRank(a) - firstRank(b) || natural.compare(a.name, b.name);

/** @returns {{ key, title, items, fav, added, played, size, inside }[]}  one for each game */
export function groupsOf(items, state) {
    const ids = new Map(items.map((i) => [i.id, i])), groups = new Map();
    const where = (i) => {
        if (has(state.group, i.id)) return state.group[i.id];
        const mate = i.with !== undefined && i.with !== i.id && ids.get(i.with);
        if (mate) return has(state.group, mate.id) ? state.group[mate.id] : keyOf(gameOfName(mate.name));
        return keyOf(gameOfName(i.name));
    };
    for (const i of items) { const key = where(i); if (!groups.has(key)) groups.set(key, []); groups.get(key).push(i); }
    return [...groups].map(([key, list]) => groupOf(key, list, state));
}
function groupOf(key, list, state) {
    const items = [...list].sort(inOrder);
    const own = items.filter((i) => keyOf(gameOfName(i.name)) === key);
    const titles = (own.length ? own : items).map((i) => gameOfName(i.name)).sort((a, b) => a.length - b.length);
    const most = (f) => items.reduce((n, i) => Math.max(n, f(i) || 0), 0);
    return {
        key, items, title: has(state.names, key) ? state.names[key] : key.startsWith('#') ? stem((items.find((i) => `#${i.id}` === key) || items[0]).name) : titles[0],
        fav: items.some((i) => has(state.fav, i.id)), inside: items.some((i) => i.inside),
        added: most((i) => i.added), played: most((i) => i.played), size: items.reduce((n, i) => n + (i.size || 0), 0),
    };
}
/** Each disk for itself, as groups of one */
export const single = (items, state) => items.map((i) => ({ ...groupOf(`#${i.id}`, [i], { ...state, names: {} }), title: gameOfName(i.name) }));

// Letters before kana, or after; kanji by themselves, since nobody can tell how they are read
const script = (t) => (/^[\x00-\x7f]/.test(t) ? 0 : /^[\u3040-\u30ff]/.test(t) ? 1 : 2);
export function sortGroups(groups, sort) {
    const title = (g) => g.title.normalize('NFKC').replace(/^[^\p{L}\p{N}]+/u, '');
    const rank = (g) => { const s = script(title(g)); return sort === 'kana' ? [2, 0, 1][s] : s; };
    const byName = (a, b) => natural.compare(title(a), title(b)) || natural.compare(a.items[0].name, b.items[0].name);
    const orders = {
        new: (a, b) => b.added - a.added || byName(a, b),
        played: (a, b) => b.played - a.played || b.added - a.added || byName(a, b),
        size: (a, b) => b.size - a.size || byName(a, b),
        kana: (a, b) => rank(a) - rank(b) || byName(a, b),
        abc: (a, b) => rank(a) - rank(b) || byName(a, b),
    };
    return [...groups].sort((a, b) => b.fav - a.fav || orders[sort](a, b));
}
export function found(group, text) {
    const words = text.trim().split(/\s+/).filter(Boolean).map(plain);
    const all = plain([group.title, ...group.items.map((i) => i.name)].join('\n'));
    return words.every((w) => all.includes(w));
}
/** What starts this game: { main, next, cd }. `next` goes into the second drive. */
export function startOf(group) {
    const of = (kind) => group.items.filter((i) => i.kind === kind), fdd = of('fdd'), cds = of('cd');
    // Of several hard disks (copies with something changed) the one that was played last, or else the newest
    const hdd = of('hdd').sort((a, b) => (b.played || 0) - (a.played || 0) || (b.added || 0) - (a.added || 0))[0];
    const cd = cds.length === 1 ? cds[0] : null;
    if (hdd) return { main: hdd, next: null, cd };
    // Changed copies of one disk are not its second disk
    const copies = fdd.filter((i) => VARIANT.test(stem(i.name)));
    if (copies.length) return { main: [...fdd].sort((a, b) => (b.played || 0) - (a.played || 0) || (b.added || 0) - (a.added || 0))[0], next: null, cd };
    return { main: fdd[0] || null, next: fdd[1] || null, cd };
}

// ---- on the page

const KINDS = { fdd: 'FD', hdd: 'HDD', cd: 'CD', tape: 'テープ' };
/**
 * @param {{
 *   bar: HTMLElement, box: HTMLElement,
 *   state: () => object, save: () => void,        // the object above
 *   refresh: () => void,
 *   row: (item, tools: { star, more: HTMLElement[], when: string }) => HTMLElement,
 *   start: (group) => any, button: (text: string, run: () => any) => HTMLButtonElement,
 *   size: (bytes: number) => string, empty: string,
 * }} host
 */
export function shelfView(host) {
    const { bar, box, button } = host;
    const el = (tag, className = '', text = '', props = {}) => Object.assign(document.createElement(tag), { className, textContent: text }, props);
    const open = new Set();         // the groups that show their disks
    let last = [];

    const search = el('input', '', '', { type: 'search', placeholder: '名前で探す', enterKeyHint: 'search', autocomplete: 'off' });
    search.setAttribute('aria-label', 'ディスクを名前で探す');
    const sort = el('select');
    sort.append(...SORTS.map(([value, text]) => el('option', '', text, { value })));
    sort.setAttribute('aria-label', '並べ方');
    const together = el('input', '', '', { type: 'checkbox' }), label = el('label', 'shelf-together');
    label.append(together, 'ゲームごとにまとめる');
    bar.classList.add('shelf-bar');
    bar.replaceChildren(search, sort, label);
    const change = (f) => { const s = host.state(); f(s); host.save(); host.refresh(); };
    search.oninput = () => draw();
    sort.onchange = () => change((s) => { s.sort = sort.value; });
    together.onchange = () => change((s) => { s.flat = !together.checked; });

    const day = (t) => new Date(t).toLocaleDateString('ja-JP', new Date(t).getFullYear() === new Date().getFullYear() ? { month: 'numeric', day: 'numeric' } : { year: 'numeric', month: 'numeric', day: 'numeric' });
    const when = (g) => (host.state().sort === 'played' ? (g.played ? `${day(g.played)}に遊んだ` : 'まだ遊んでいない') : g.added ? `${day(g.added)}に追加` : '');
    function star(group) {
        const b = button(group.fav ? '★' : '☆', () => change((s) => { for (const i of group.items) if (group.fav) delete s.fav[i.id]; else s.fav[i.id] = 1; }));
        b.classList.add('shelf-star');
        b.classList.toggle('faved', group.fav);
        b.setAttribute('aria-label', `${group.title}：お気に入り`);
        b.setAttribute('aria-pressed', group.fav);
        return b;
    }
    /** Put these disks with another game */
    function joining(items, from) {
        const others = groupsOf(last, host.state()).filter((g) => g.key !== from && g.items.some((i) => !items.includes(i)));
        if (!others.length || host.state().flat) return [];
        const s = el('select', 'shelf-join');
        s.append(el('option', '', 'ほかのゲームとまとめる…', { value: '' }), ...sortGroups(others, 'kana').map((g) => el('option', '', g.title, { value: g.key })));
        s.onchange = () => { if (s.value) { open.add(s.value); change((state) => { for (const i of items) state.group[i.id] = s.value; }); } };
        return [s];
    }
    const alone = (state, i) => { state.group[i.id] = `#${i.id}`; };
    const row = (item, group) => {
        const own = groupOf(`#${item.id}`, [item], host.state()), lone = group.items.length === 1;
        return host.row(item, { star: lone ? star(own) : null, when: when(own),
            more: [...(lone || host.state().flat ? [] : [button('このまとまりから外す', () => change((s) => alone(s, item)))]), ...joining([item], group.key)] });
    };
    function game(group) {
        const shown = open.has(group.key), all = el('div', 'item shelf-group'), head = el('div', 'shelf-head');
        const title = el('button', 'shelf-title', '', { type: 'button' }), name = el('span', '', `${shown ? '▾' : '▸'} ${group.title}`);
        const count = Object.entries(KINDS).map(([kind, text]) => [text, group.items.filter((i) => i.kind === kind).length]).filter(([, n]) => n).map(([text, n]) => `${text} ${n}`).join('・');
        title.append(name, el('small', '', [count, host.size(group.size), when(group), group.inside && '使用中'].filter(Boolean).join('・')));
        title.setAttribute('aria-expanded', shown);
        title.onclick = () => { if (shown) open.delete(group.key); else open.add(group.key); draw(); };
        head.append(title, star(group));
        const buttons = el('div', 'buttons'), more = el('div', 'buttons shelf-more', '', { hidden: true });
        const { main } = startOf(group);
        if (main) buttons.append(button('▶ 起動', () => host.start(group)));
        const see = button(shown ? '閉じる' : `中を見る（${group.items.length}）`, () => title.onclick());
        buttons.append(see, button('その他', () => { more.hidden = !more.hidden; }));
        more.append(
            button('まとまりの名前を変える', () => { const t = prompt('まとまりの名前（ディスクの名前は変わりません）', group.title); if (t && t.trim()) change((s) => { s.names[group.key] = t.trim(); }); }),
            button('1つずつに分ける', () => change((s) => { for (const i of group.items) alone(s, i); })),
            ...joining(group.items, group.key));
        all.append(head, buttons, more);
        // Which one it is, where there is a choice
        if (main && group.items.filter((i) => i.kind === main.kind).length > 1) all.append(el('small', 'shelf-main', `「▶ 起動」で始まるもの：${main.name}`));
        if (shown) { const inner = el('div', 'shelf-inner'); inner.append(...group.items.map((i) => row(i, group))); all.append(inner); }
        return all;
    }
    const groups = () => { const s = host.state(); return sortGroups(s.flat ? single(last, s) : groupsOf(last, s), s.sort); };
    function draw() {
        const list = groups().filter((g) => found(g, search.value));
        box.replaceChildren(...list.map((g) => (g.items.length === 1 ? row(g.items[0], g) : game(g))));
        if (!list.length) box.append(el('p', 'shelf-none', last.length ? '見つかりません。' : host.empty));
    }
    function controls(items) {
        last = items;
        const s = host.state();
        sort.value = s.sort; together.checked = !s.flat;
        bar.hidden = !items.length;
    }
    return {
        show(items) { controls(items); label.hidden = false; search.oninput = () => draw(); draw(); },
        /** For a list that the page draws itself: each disk alone, in the same order. What is in `keep` is never hidden. */
        flat(items, keep, show) {
            controls(items);
            label.hidden = true;
            const again = () => { const s = host.state(); show(sortGroups(single(last, s), s.sort).filter((g) => keep.has(g.items[0].id) || found(g, search.value)).map((g) => g.items[0])); };
            search.oninput = again;
            again();
        },
        /** New disks came: they must be seen. */
        clear() { search.value = ''; },
    };
}
