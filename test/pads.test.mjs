// Pads: the keys of the directions, and the pad of a game.
// Run: node test/pads.test.mjs
import assert from 'assert/strict';
import { PadOutput, GAME_PADS, TOUCH_DEFAULTS, gamePadSettings, actionLabel } from '../core/pads.js';

const log = [];
const keyboard = { pressKey: (c) => log.push(`+${c}`), releaseKey: (c) => log.push(`-${c}`) };
let lines = 0xFF;
const pad = new PadOutput({ keyboard }, (l) => { lines = l; }, () => {});
const sent = () => log.splice(0).join(' ');
const UP = 1, LEFT = 4;

pad.configure({ directions: 'tenkey4', buttons: {} });
pad.setDirection(UP); assert.equal(sent(), '+Numpad8');
pad.setDirection(UP | LEFT); assert.equal(sent(), '+Numpad4');     // 8 stays down
pad.setDirection(LEFT); assert.equal(sent(), '-Numpad8');
pad.setDirection(0); assert.equal(sent(), '-Numpad4');
assert.equal(lines, 0xFF);
pad.configure({ directions: 'both', buttons: {} });
pad.setDirection(UP | LEFT); assert.equal(sent(), '+Numpad7'); assert.equal(lines, 0xFF & ~5);
pad.setDirection(0); sent();
pad.configure({ directions: 'tenkey5', buttons: {} });
pad.setDirection(UP); pad.setDirection(0); assert.equal(sent(), '+Numpad8 -Numpad8 +Numpad5 -Numpad5');
pad.configure({ directions: 'cursor', buttons: {} });
pad.setDirection(UP | LEFT); pad.setDirection(UP); pad.setDirection(0); assert.equal(sent(), '+ArrowUp -ArrowUp');

// A game's pad: the user's own one, but for what the game needs
for (const game of GAME_PADS) {
    const own = { directions: 'both', buttons: { ...TOUCH_DEFAULTS.buttons, s2: 'key:KeyQ' }, rapid: { b: 'fast' } };
    const s = gamePadSettings(game, own);
    assert.equal(s.buttons.s2, 'key:KeyQ');
    assert.deepEqual(s.rapid, {});
    assert.equal(own.rapid.b, 'fast');
    for (const action in game.names) assert(Object.values(s.buttons).includes(action) && actionLabel(action));
}
console.log('OK');
