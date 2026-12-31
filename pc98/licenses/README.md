# 98版で使っているもののライセンス

| もの | ライセンス |
| --- | --- |
| Neko Project II | [NP2-BSD.txt](NP2-BSD.txt) |
| Neko Project II kai と、含まれる ymfm・SoftFloat | [NP2kai.txt](NP2kai.txt) |
| fmgen（cisc 氏） | [fmgen-readme.txt](fmgen-readme.txt)（原文のまま、Shift_JIS） |
| Munt（mt32emu） | [Munt-LGPL.txt](Munt-LGPL.txt)、[Munt-GPL.txt](Munt-GPL.txt) |
| Nuked-SC55 | [Nuked-SC55-GPL.txt](Nuked-SC55-GPL.txt) |
| ゲームパッドとローマ字入力の処理（WebM7） | [WebM7-MIT.txt](WebM7-MIT.txt) |
| 東雲フォント | パブリックドメイン |

## fmgen

FM Sound Generator with OPN/OPM interface, Copyright (C) by cisc 1998, 2003.

「音」の「サウンドエンジン」で fmgen を選んだ時だけ使います。フリーソフトとして配布しています。原文の readme は一切変えていません。使っているのは改変された版です。

- Neko Project II kai での改変：ファイル名の先頭に `fmgen_` を付け、`SUPPORT_FMGEN` で使うかどうかを切り替えられるようにし、C から呼ぶための `fmgen_fmgwrap` と、状態の保存と読み込み、CPU から供給する ADPCM などを加えたもの。くわしくは [NP2kai の `sound/fmgen`](https://github.com/AZO234/NP2kai/tree/master/sound/fmgen) にあります。
- この 98 版での改変：fmgen のファイル自体は変えていません。呼び出す側（`sound/opna.c`）で、音量が効かなかった点と後始末の誤りを直し、音量の計算を振幅に比例するようにしました。ネコ2（np2-wasm）にも同じものを組み込みました。変更の全文は [`native/patches`](../native/patches) にあります。
