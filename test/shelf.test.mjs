// The list of disks: which ones are one game, in which order, and what starts it.
// Run: node test/shelf.test.mjs
import { readFileSync } from 'fs';
import assert from 'assert/strict';
import { gameOfName, keyOf, groupsOf, sortGroups, found, startOf, shelfState, mergeShelf, forget, single } from '../core/shelf.js';

const text = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
assert.equal(text('../pc98/js/shelf.js'), text('../core/shelf.js'), 'shelf.js: the two copies differ');
assert.equal(text('../pc98/css/shelf.css'), text('../css/shelf.css'), 'shelf.css: the two copies differ');

// names
for (const [name, game] of [
    ['【PC98】ドラゴンバスター.D88', 'ドラゴンバスター'], ['Ash..hdi', 'Ash'], ['Burning Dragon Plus.hdi', 'Burning Dragon Plus'],
    ['Dungeon Master II for PC-9821 (Japanese).cue', 'Dungeon Master II'], ['ダンジョンマスター2_起動用HDD_音ずれ修正.hdi', 'ダンジョンマスター2'],
    ['ダンジョンマスター2_起動用HDD.hdi', 'ダンジョンマスター2'], ['ポリスノーツ_インストール済み.hdi', 'ポリスノーツ'], ['トワイライト_新規インストール.hdi', 'トワイライト'],
    ['トワイライトバスター_EMS修正2.TFD', 'トワイライトバスター'], ['ウルティマUW1_全部SoundBlaster.hdi', 'ウルティマUW1'], ['ウルティマUW1_音楽MIDI.hdi', 'ウルティマUW1'],
    ['ザース_PSG試験版.d88', 'ザース'], ['Death Force FM77AV Disk A (階段修正版).d77', 'Death Force FM77AV'], ['Minerva_SYS.d88', 'Minerva'], ['Minerva_SC1.d88', 'Minerva'],
    ['Game (Disk 2 of 3).d88', 'Game'], ['Game - Disk B.d88', 'Game'], ['Game_A.d88', 'Game'], ['ゲームディスク1.d88', 'ゲーム'], ['イースシステムディスク.d88', 'イース'],
    ['Ys 2.d88', 'Ys 2'], ['Hydlide 3.d88', 'Hydlide 3'], ['Ys II.d88', 'Ys II'], ['User Disk.d88', 'User'], ['Disk 1.d88', 'Disk 1'], ['(1).d88', '(1)'], ['Demoncry.d88', 'Demoncry'], ['Rainbow Gems.d88', 'Rainbow Gems'], ['The Game.d88', 'The Game'],
]) assert.equal(gameOfName(name), game, name);

const disk = (id, name, kind = 'fdd', more = {}) => ({ id, name, kind, added: 0, played: 0, size: 1, ...more });
const titles = (list) => list.map((g) => g.title);
const items = [
    disk('a', 'ゲーム Disk B.d88', 'fdd', { added: 5 }), disk('b', 'ゲーム Disk A.d88', 'fdd', { added: 1 }), disk('u', 'ゲーム User Disk.d88'),
    disk('h1', '迷宮_起動用HDD.hdi', 'hdd', { added: 2 }), disk('h2', '迷宮_起動用HDD_修正.hdi', 'hdd', { added: 3 }), disk('c', 'Maze (Japanese).cue', 'cd', { with: 'h1', size: 9 }),
    disk('z', 'Zeta.d88', 'fdd', { added: 9, played: 1 }), disk('k', 'あかね.d88', 'fdd', { added: 4, played: 7 }),
];
const state = shelfState(null), now = () => groupsOf(items, state), of = (id) => now().find((g) => g.items.some((i) => i.id === id));
assert.deepEqual(titles(sortGroups(now(), 'new')), ['Zeta', 'ゲーム', 'あかね', '迷宮']);
assert.deepEqual(titles(sortGroups(now(), 'played')), ['あかね', 'Zeta', 'ゲーム', '迷宮']);
assert.deepEqual(titles(sortGroups(now(), 'kana')), ['あかね', 'ゲーム', '迷宮', 'Zeta']);
assert.deepEqual(titles(sortGroups(now(), 'abc')), ['Zeta', 'あかね', 'ゲーム', '迷宮']);
assert.equal(sortGroups(now(), 'size')[0].title, '迷宮');
assert.equal(single(items, state).length, items.length);
// what starts: disk A with B in drive 2, the newest hard disk with its CD; copies are not a second disk
const start = (g) => { const { main, next, cd } = startOf(g); return [main, next, cd].map((i) => i && i.id); };
assert.deepEqual(start(of('a')), ['b', 'a', null]);
assert.deepEqual(start(of('c')), ['h2', null, 'c']);
items[3].played = 5;
assert.deepEqual(start(of('c')), ['h1', null, 'c']);
assert.deepEqual(start({ items: [disk('1', 'X_修正.d88', 'fdd', { added: 1 }), disk('2', 'X.d88')] }), ['1', null, null]);
// search: width, kana and the names inside
for (const t of ['げーむ', 'ｹﾞｰﾑ', 'ゲーム user']) assert.deepEqual(titles(now().filter((g) => found(g, t))), ['ゲーム'], t);
assert.equal(now().filter((g) => found(g, '')).length, 4);
// by hand: together, apart, another name; a favourite comes first in any order
state.group.k = of('z').key;
assert.deepEqual(of('k').items.map((i) => i.id).sort(), ['k', 'z']);
state.group.a = '#a';
assert.equal(of('a').items.length, 1);
assert.equal(of('b').items.length, 2);
state.names[of('b').key] = '別名';
assert.equal(of('u').title, '別名');
state.fav.h1 = 1;
assert.equal(sortGroups(now(), 'kana')[0].title, '迷宮');
// kept and put back
const back = mergeShelf({ sort: 'abc', fav: { q: 1 }, played: { z: 9 } }, JSON.parse(JSON.stringify({ ...state, played: { z: 3 } })));
assert.deepEqual([back.sort, back.fav, back.played.z, back.group.a], ['new', { q: 1, h1: 1 }, 9, '#a']);
forget(back, ['a', 'h1']);
assert.deepEqual([back.fav, back.group.a], [{ q: 1 }, undefined]);
assert.deepEqual(shelfState({ sort: 'x', fav: [] }), shelfState(undefined));
assert.equal(keyOf('A・B c'), 'abc');
console.log('shelf: ok');
