// SPDX-License-Identifier: MIT
// =============================================================================
// Romaji input: letters typed as romaji become half-width katakana, as if the
// kana keys had been pressed. Voiced sounds are two characters (ｶ and ﾞ), as on
// the machine. From the unofficial WebM7 mod (core/romaji.js).
// =============================================================================

/** @type {Map<string, string>} romaji -> half-width katakana */
export const ROMAJI = new Map();

// Rows of syllables for the vowels a i u e o ('.' = none).
const VOWELS = 'aiueo';
const ROWS = `
    :ｱ ｲ ｳ ｴ ｵ    k:ｶ ｷ ｸ ｹ ｺ    s:ｻ ｼ ｽ ｾ ｿ    t:ﾀ ﾁ ﾂ ﾃ ﾄ    n:ﾅ ﾆ ﾇ ﾈ ﾉ
    h:ﾊ ﾋ ﾌ ﾍ ﾎ   m:ﾏ ﾐ ﾑ ﾒ ﾓ    y:ﾔ ｲ ﾕ ｲｪ ﾖ   r:ﾗ ﾘ ﾙ ﾚ ﾛ    w:ﾜ ｳｨ ｳ ｳｪ ｦ
    g:ｶﾞ ｷﾞ ｸﾞ ｹﾞ ｺﾞ   z:ｻﾞ ｼﾞ ｽﾞ ｾﾞ ｿﾞ   d:ﾀﾞ ﾁﾞ ﾂﾞ ﾃﾞ ﾄﾞ   b:ﾊﾞ ﾋﾞ ﾌﾞ ﾍﾞ ﾎﾞ   p:ﾊﾟ ﾋﾟ ﾌﾟ ﾍﾟ ﾎﾟ
    c:ｶ ｼ ｸ ｾ ｺ   q:ｸｧ ｸｨ ｸ ｸｪ ｸｫ   v:ｳﾞｧ ｳﾞｨ ｳﾞ ｳﾞｪ ｳﾞｫ
    f:ﾌｧ ﾌｨ ﾌ ﾌｪ ﾌｫ   j:ｼﾞｬ ｼﾞ ｼﾞｭ ｼﾞｪ ｼﾞｮ
    sh:ｼｬ ｼ ｼｭ ｼｪ ｼｮ   ch:ﾁｬ ﾁ ﾁｭ ﾁｪ ﾁｮ   ts:ﾂｧ ﾂｨ ﾂ ﾂｪ ﾂｫ
    th:ﾃｬ ﾃｨ ﾃｭ ﾃｪ ﾃｮ   dh:ﾃﾞｬ ﾃﾞｨ ﾃﾞｭ ﾃﾞｪ ﾃﾞｮ   tw:ﾄｧ ﾄｨ ﾄｩ ﾄｪ ﾄｫ   dw:ﾄﾞｧ ﾄﾞｨ ﾄﾞｩ ﾄﾞｪ ﾄﾞｫ
    x:ｧ ｨ ｩ ｪ ｫ   l:ｧ ｨ ｩ ｪ ｫ   xy:ｬ ｨ ｭ ｪ ｮ   ly:ｬ ｨ ｭ ｪ ｮ
`;
for (const [, head, body] of ROWS.matchAll(/([a-z]*):((?:[\uFF61-\uFF9F]+ ?){5})/g)) {
    body.trim().split(' ').forEach((kana, i) => ROMAJI.set(head + VOWELS[i], kana));
}
// ｷｬ, ｼﾞｭ ...: the i syllable and a small y syllable.
for (const head of ['k', 's', 't', 'c', 'n', 'h', 'm', 'r', 'g', 'z', 'd', 'b', 'p', 'j']) {
    const first = head === 'c' ? 'ﾁ' : ROMAJI.get(head + 'i');
    ['ｬ', 'ｨ', 'ｭ', 'ｪ', 'ｮ'].forEach((small, i) => ROMAJI.set(head + 'y' + VOWELS[i], first + small));
}
for (const small of ['xtu', 'xtsu', 'ltu', 'ltsu']) ROMAJI.set(small, 'ｯ');
ROMAJI.set('nn', 'ﾝ');
ROMAJI.set('xn', 'ﾝ');

const PREFIXES = new Set();
for (const key of ROMAJI.keys()) for (let n = 1; n < key.length; n++) PREFIXES.add(key.slice(0, n));

/** Symbol keys of a JIS keyboard that give the kana marks while romaji input is on. */
export const ROMAJI_MARKS = new Map([
    ['Minus', 'ｰ'], ['Comma', '､'], ['Period', '｡'], ['Slash', '･'], ['BracketRight', '｢'], ['Backslash', '｣'],
]);

export class RomajiInput {
    constructor() {
        /** Selected by the user; converts while the kana mode is also on. */
        this.enabled = false;
        /** Letters typed that do not make a syllable yet. */
        this.pending = '';
        /** Keys held that were taken here: their release sends nothing. */
        this.held = new Set();
        /** Called when `pending` changed. */
        this.onChange = null;
    }

    _set(pending) {
        if (pending === this.pending) return;
        this.pending = pending;
        if (this.onChange) this.onChange();
    }

    /** Take one letter (a-z); returns the kana it completes, or ''. */
    type(letter) {
        let out = '';
        let s = this.pending + letter;
        // ﾝ before a consonant, ｯ for a doubled one
        if (s.length === 2 && s[0] === 'n' && !'aiueoyn'.includes(letter)) { out = 'ﾝ'; s = letter; }
        else if ((s.length === 2 && s[0] === letter && !'aiueon'.includes(letter)) || s === 'tc') { out = 'ｯ'; s = letter; }
        if (ROMAJI.has(s)) { out += ROMAJI.get(s); s = ''; }
        else if (!PREFIXES.has(s)) {
            // No such syllable: start over from this letter.
            s = letter;
            if (ROMAJI.has(s)) { out += ROMAJI.get(s); s = ''; }
        }
        this._set(s);
        return out;
    }

    /** End the syllable: a single n becomes ﾝ, anything else is dropped. */
    flush() {
        const out = this.pending === 'n' ? 'ﾝ' : '';
        this._set('');
        return out;
    }

    /** BS: take back one letter. Returns false when there was none. */
    backspace() {
        if (!this.pending) return false;
        this._set(this.pending.slice(0, -1));
        return true;
    }

    clear() {
        this._set('');
        this.held.clear();
    }
}
