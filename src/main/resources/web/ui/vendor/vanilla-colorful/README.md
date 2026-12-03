# vanilla-colorful 0.7.2（同梱）

<https://github.com/web-padawan/vanilla-colorful> の npm パッケージ 0.7.2 から、`<hex-color-picker>` と `<hex-alpha-color-picker>` に要るファイルだけを写した。ライセンスは MIT（`LICENSE`）。

`vtt/ui/kit.js` の `swatches` が、色の自由な選択の盤として使う。

## 元から変えたところ

| ファイル | 変更 |
| --- | --- |
| `lib/components/slider.js` | ドラッグ中の `mousemove` と `mouseup` を、グローバルの `document` ではなく要素の `ownerDocument` で受ける。位置の補正も要素の `ownerDocument.defaultView` で読む。本物の窓へ出した窓（`vtt/panels.js` の `popOut`）の中でもドラッグできるようにするため |
| 全ファイル | `sourceMappingURL` の行を消した（`.map` を同梱していない） |
