# LogicLab

LogicLab は論理回路シミュレータ [Logisim-evolution](https://github.com/logisim-evolution/logisim-evolution) の非公式のフォークである。
回路のシミュレーションと解析には、Logisim-evolution の処理をそのまま使う。
LogicLab はブラウザで操作する画面を追加している。
回路ファイル(`.circ`)は Logisim-evolution と共通で、どちらでも開ける。

本家の README は [`README.logisim-evolution.md`](README.logisim-evolution.md) に置いている。

## 本家からの変更

このフォークの元は 2026 年 11 月 26 日の Logisim-evolution である。
元のバージョンは 5.1.0dev で、コミットは `21f1e15` である。
主な変更を次の表に示す。

| 区分 | 変更 |
| --- | --- |
| ブラウザの画面 | `com.cburch.logisim.web` パッケージ(HTTP の API)と `src/main/resources/web/`(画面)を追加した |
| 回路の自動生成 | 論理式と真理値表から、入力ピンを左に置き、配線が交差しないレイアウトで回路を組む処理(`TidyBuilder`)を追加した |
| Swing の画面 | テーマ「見当(明・暗)」を追加して既定にした。タッチパッドの 2 本指スクロールでパンし、Ctrl とスクロールでズームするようにした |
| 日本語訳 | 属性の名前と選択肢の誤訳・未訳を直した。プロジェクトの一覧で日本語が「□」になる不具合を直した |
| 起動 | `java -jar` に `--web` を付けると、ブラウザの画面のサーバを起動するようにした |

## 主な機能

| 機能 | 内容 |
| --- | --- |
| 回路図の編集 | 部品の配置・端子からのドラッグでの配線・移動・回転・削除・元に戻す |
| 操作 | 入力ピンを押して 0 と 1 を切り替え、配線の色で信号の値を表示する |
| 部品の操作 | ボタン・ジョイスティック・キーボードなどの部品を、押す・ドラッグ・キー入力で操作する |
| クロック | 自動 tick の実行と停止、1 tick ずつの実行、tick の周波数(0.5〜4096 Hz)の指定 |
| 真理値表 | 回路を編集すると自動で更新する。表の行を押すと、入力ピンをその行の値にする |
| 式 | 回路の式・最簡積和形・最簡和積形を、KaTeX で描画する |
| 図 | カルノー図(4 入力まで)とベン図(3 入力まで)を表示する |
| 表と式からの回路 | 真理値表または TeX の式を入力し、回路を組む |
| 書き出し | 真理値表を TeX の表と CSV に書き出す |
| 表示 | 明るい表示と暗い表示、パネルの開閉と幅の変更 |

信号の値の色は色覚の型によらず区別できる Okabe-Ito の配色にしている。

| 値 | 色 |
| --- | --- |
| 1 | 青緑の太線 |
| 0 | 橙の細線 |
| 未定 | 灰色 |
| エラー(出力の衝突) | 赤紫の太線 |

## 動作環境

| 項目 | 条件 |
| --- | --- |
| Java | 21 以上 |
| ブラウザ | Google Chrome または Firefox |
| ネットワーク | 書体と KaTeX を CDN から読み込む。オフラインでは、式が TeX の文字のまま表示される |

## 起動

[Releases](../../releases) から `logiclab.jar` と起動用スクリプトを取得し、同じフォルダに置く。

| 環境 | 起動の方法 |
| --- | --- |
| Linux・macOS | `./logiclab [回路ファイル.circ]` |
| Windows | `logiclab.bat` をダブルクリックする。回路ファイルを `logiclab.bat` に重ねて開くこともできる |
| 共通 | `java -jar logiclab.jar --web [--port 8766] [回路ファイル.circ]` を実行し、ブラウザで `http://127.0.0.1:8766/` を開く |

サーバは 127.0.0.1 だけで待ち受ける。
API が利用者のファイルを読み書きするため、ほかの端末からは接続できないようにしている。

`--web` を付けずに `java -jar logiclab.jar` を実行すると、Logisim-evolution の Swing の画面が開く。

## 使い方

| 操作 | 方法 |
| --- | --- |
| 部品を置く | 左のパネルで部品を押し、回路図を押す。Shift を押しながら置くと続けて置ける |
| 配線 | 部品の端子からドラッグする |
| パンとズーム | 2 本指スクロールでパン、ピンチでズームする |
| ピンの名前 | 入力ピンは x・y・z、出力ピンは f・g・h の順に自動で付く。ピンをダブルクリックすると変えられる |
| 編集と操作の切り替え | Tab |
| クロック | 操作のときに Enter で実行と停止、`.` で 1 tick 進める |
| キーでボタンを押す | ボタンのラベルをキーの名前(`a`、`ArrowLeft`、`Space` など)にすると、操作のときにそのキーでボタンを押せる |
| 元に戻す・やり直す | Ctrl+Z・Ctrl+Shift+Z |
| 保存 | Ctrl+S |
| パネルの開閉 | Ctrl+B(左)・Ctrl+Alt+B(右)・Ctrl+J(真理値表) |

回路名は英字で始まり英数字と `_` だけで書く。
Logisim-evolution はファイルを開くときに、それ以外の回路名を自動で書き換える。

## ソースからのビルド

```sh
./gradlew shadowJar
java -jar build/libs/logisim-evolution-*-all.jar --web
```

画面のファイルを編集するときは、`-Dlogisim.web.dir=src/main/resources/web` を付けて起動する。
サーバが画面のファイルをソースのフォルダから配信するため、ブラウザの再読み込みで変更が反映される。

## ライセンス

Logisim-evolution と同じく、GNU General Public License v3.0 である。
条文は [`LICENSE.md`](LICENSE.md) にある。

| 部分 | ライセンス |
| --- | --- |
| Logisim-evolution と、このフォークで追加したコード | GPLv3 |
| `src/main/resources/web/ui/` | GPLv3。作者が個人で作った UI 部品を元にしている |
| `src/main/resources/web/ui/vendor/vanilla-colorful/` | MIT License。同じフォルダの `LICENSE` を参照 |
| KaTeX・書体(Zen Kaku Gothic New、JetBrains Mono、Material Symbols) | CDN から読み込み、リポジトリには含めない |
