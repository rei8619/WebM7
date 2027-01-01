// 東京トワイライトバスターズ plays its PCM on the SSG. During the opening and the ending it takes
// only every other sample, to leave the slow machines of its time more room; the rest of the game
// plays them all. While the user asks for clean PCM, its own switch for that stays at "all".
// Only the running memory is touched, never a disk.
const NAME = [...'MSC\\PCM.PDX\0'].map((c) => c.charCodeAt(0));
const HALF = 0x309F - 0x455, PLAYING = 0x30A8 - 0x455;      // from the name of the file with the samples
const CODE = 0xFB50 + 0x455 - 0x39BB, SIGN = [0xA2, 0x9F, 0x30, 0x2E, 0x80];   // the place that sets the switch

export class CleanPcm {
    constructor() { this._at = -1; this._wait = 0; }
    _is(ram, at) { return at >= CODE && NAME.every((c, i) => ram[at + i] === c) && SIGN.every((c, i) => ram[at - CODE + i] === c); }
    /** After every frame, while the setting is on. */
    apply(m) {
        const start = m.mod._w98_ram(), ram = m.mod.HEAPU8.subarray(start, start + 0xA0000);
        if (this._at < 0 || !this._is(ram, this._at)) {
            this._at = -1;
            if (this._wait-- > 0) return;
            this._wait = 30;
            for (let i = ram.indexOf(NAME[0]); i >= 0; i = ram.indexOf(NAME[0], i + 1)) if (this._is(ram, i)) { this._at = i; break; }
            if (this._at < 0) return;
        }
        // Not in the middle of a sound: its speed was set when it began.
        if (ram[this._at + HALF] === 1 && ram[this._at + PLAYING] === 0) ram[this._at + HALF] = 0;
    }
}
