# Web98（Neko Project II の非公式改造版）

ブラウザで動くPC-9801エミュレータです。公開ページ：<https://rei8619.github.io/WebM7/pc98/>

これは Neko Project II / Neko Project II kai をもとにした**非公式の改造版**で、原作者の方々とは関係がありません。
不具合を原作者へ問い合わせないでください。ゲーム、BIOS、音源のROMは入っていません。

## 入っているもの

| 場所 | 内容 | ライセンス |
| --- | --- | --- |
| `wasm/np2.*` | [np2-wasm](https://github.com/irori/np2-wasm)（Neko Project II 0.86）＋ `native/patches/np2.patch` | 3条項BSD（`licenses/NP2-BSD.txt`） |
| `wasm/np2kai.*` `wasm/np21kai.*` | [NP2kai](https://github.com/AZO234/NP2kai) ＋ `native/patches/np2kai.patch`。GPLの部分は含みません | MIT・3条項BSDなど（`licenses/NP2kai.txt`） |
| `wasm/mt32.*` | [Munt mt32emu](https://github.com/munt/munt)（変更なし）＋ `native/mt32.cpp` | LGPL 2.1以降（`licenses/Munt-LGPL.txt`） |
| `wasm/sc55.*` | [Nuked-SC55](https://github.com/jcmoyer/Nuked-SC55)（変更なし）＋ `native/sc55.cpp` | GPL 2以降（`licenses/Nuked-SC55-GPL.txt`） |
| `wasm/font.bmp` | np2-wasm の文字データ（東雲フォント） | パブリックドメイン |
| `js/romaji.js` `js/pads.js` の一部 | [WebM7](https://github.com/7032JP/WebM7) から | MIT（`licenses/WebM7-MIT.txt`） |
| そのほか | このフォルダーのために書いたもの | MIT。`native/sc55.cpp` はGPL 2以降、`native/mt32.cpp` はLGPL 2.1以降 |

各モジュールは独立したWebAssemblyファイルです。音源は別のWorkerで動き、本体とはMIDIのデータと音だけをやりとりします。

## 作り方

`native/build.sh`（emscripten 3.1.61、cmake、ninjaが必要）が、上の各ソースの決まった版を取得し、パッチを当てて `wasm/` を作ります。

## 試験

`test/` にあります。使い方は各ファイルの1行目です。起動ディスクは `test/*.asm` を nasm で作ります。
