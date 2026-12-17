<div align="center">
  <img src="icons/icon-128.png" width="128" height="128" alt="Webcam Zoom アイコン" />
  <h1>Webcam Zoom</h1>
  <p><strong>ビデオ通話のカメラ映像を、ページ内でズーム・切り抜きできる Firefox 拡張機能</strong></p>
  <p>
    <img alt="Firefox 140+" src="https://img.shields.io/badge/Firefox-140%2B-FF7139?style=for-the-badge&labelColor=0d1117" />
    <img alt="Manifest V3" src="https://img.shields.io/badge/Manifest-V3-228BE6?style=for-the-badge&labelColor=0d1117" />
    <img alt="Data collection: none" src="https://img.shields.io/badge/Data%20collection-none-2B8A3E?style=for-the-badge&labelColor=0d1117" />
  </p>
</div>

---

## 概要

Webcam Zoom は、Meet や Zoom Web、Discord などのビデオ通話で使うカメラ映像を、ブラウザのページ内でズーム・切り抜きする拡張機能です。ツールバーのアイコンを押すとそのサイトで有効になり、ページ右上に操作パネルが表示されます。映像の処理はすべてブラウザ内で完結し、外部へ送信しません。

## 特徴

- ライブプレビュー上の枠をドラッグで移動、四隅で拡大縮小
- 1〜5 倍のズームを 10 目盛りのバーと − / + ボタンで調整
- 出力比率をアイコンで選択（元のまま / 16:9 / 4:3 / 1:1 / 9:16）
- 左右反転、画角のリセット
- 画角は全サイト共通で自動保存
- 映像だけを加工し、音声トラックはそのまま通す
- ライト／ダークテーマ対応

## 使い方

1. 通話サイトを開き、ツールバーの Webcam Zoom アイコンを押す
2. ページ右上に操作パネルが表示される（もう一度押すと表示／非表示）
3. カメラ起動後、プレビューの枠をドラッグして位置を調整し、四隅で大きさを変える
4. − / + でズーム、比率アイコンで出力比率、反転アイコンで左右反転、リセットで初期状態に戻す
5. パネルの外側をクリックするか Esc で隠す
6. そのサイトで使わないときは「このサイトで使わない」を押す

カメラがすでに動作中のまま有効にした場合は、パネルに案内が表示されます。通話アプリでカメラを OFF→ON するか、ページを再読み込みしてください。

## インストール

必要環境: Firefox 140 以上。AMO 未公開のため、一時的なアドオンとして読み込みます。

1. `about:debugging#/runtime/this-firefox` を開く
2. 「一時的なアドオンを読み込む…」で `manifest.json` を選ぶ
3. 通話ページを再読み込みする

## プライバシーと権限

- データ収集、ネットワーク通信、解析、テレメトリはありません
- `browser.storage.local` に保存するのは次の設定のみ
  - `framing:global`: 全サイト共通の画角（ズーム、切り抜き位置、ミラー、比率）
  - `site:<origin>`: サイトごとの ON/OFF とパネル表示
- `storage`: 設定の保存に使用
- `http://*/*` / `https://*/*`: `getUserMedia` の差し替えとパネル表示に使用
- マニフェストの `data_collection_permissions` は `required: ["none"]`

## ファイル構成

```
manifest.json
src/
  background.js  ツールバーアイコンでサイト設定とパネル表示を切り替える
  settings.js    画角・サイト設定の既定値、正規化、切り抜き計算
  panel.js       操作パネルの UI、プレビュー描画、切り抜き操作
  content.js     設定の読み書き、ページ同期、パネルの表示制御
  page-patch.js  getUserMedia をラップし、canvas 経由で映像を差し替える
icons/
  icon.svg / icon-{16,32,48,96,128}.png
```

## 制限

- トップレベルの http / https ページのみ対象（iframe 内は不可）
- 有効化より前に始まったカメラや、設定読み込み前に取得されたカメラ（約 1 秒以内）には割り込めない
- ブラウザ外のアプリや仮想カメラデバイスとしては使えない

## 開発

ビルド不要です。変更後は `about:debugging` で拡張機能を再読み込みし、ページも再読み込みしてください。自動テストはありません。

リリース前に `version`・`LICENSE`・`browser_specific_settings.gecko.id` を確定し、`web-ext lint` と実機の Firefox で確認してください。
