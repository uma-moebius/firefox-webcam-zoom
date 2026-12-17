<p align="center"><a href="../README.md">English</a> · 日本語</p>

<div align="center">
  <img src="../icons/icon-128.png" width="72" height="72" alt="Webcam Zoom アイコン" />
  <h1>Webcam Zoom</h1>
  <p>ビデオ通話のカメラ映像を、ページ内でズーム・切り抜きできる Firefox 拡張機能です。<br />映像処理はブラウザ内で完結し、外部へ送信しません。</p>
</div>

<p align="center">
  <img src="screenshot.png" alt="操作パネル" width="520" />
</p>

## 使い方

1. 通話サイトを開き、ツールバーの Webcam Zoom アイコンを押す
2. ページ右上に操作パネルが表示される（もう一度押すと表示／非表示）
3. プレビューの枠をドラッグして移動、四隅で拡大縮小
4. − / + でズーム（1〜5 倍、10 目盛り）、比率アイコンで出力比率、反転アイコンで左右反転、リセットで初期状態に戻す
5. パネルの外側をクリックするか Esc で隠す。そのサイトで使わないときは「このサイトで使わない」を押す

画角は全サイト共通で自動保存されます。カメラが動作中のまま有効にした場合と、通話中にサイトを無効化した場合は、次回のカメラ取得から反映されます。通話アプリでカメラを OFF→ON するかページを再読み込みしてください。

パネルの表示言語はブラウザの言語設定（英語／日本語）に追従します。

## インストール

デスクトップ版 Firefox 142 以上。AMO 未公開のため、一時的なアドオンとして読み込みます。

1. `about:debugging#/runtime/this-firefox` を開く
2. 「一時的なアドオンを読み込む…」で `manifest.json` を選ぶ
3. 通話ページを再読み込みする

## プライバシーと権限

カメラ映像はブラウザ内の canvas で処理し、保存も送信もしません。ネットワーク通信・解析・テレメトリはありません。保存するのは `browser.storage.local` の設定のみ（全サイト共通の画角と、サイトごとの ON/OFF・パネル表示）です。

権限は `storage` と `https://*/*`（`getUserMedia` の差し替えとパネル表示）のみです。`data_collection_permissions` は `none` です。

<details>
<summary>開発・ファイル構成・制限</summary>

### 開発

ビルド不要です。Node.js 22.19+ と Firefox が必要です。GitHub Actions でも同じチェックを実行します。

```sh
npm ci
npm test
npm run lint
npm run build
```

### ファイル構成

```
manifest.json
_locales/
  en/messages.json / ja/messages.json
src/
  background.js  ツールバーアイコンでサイト設定とパネル表示を切り替える
  settings.js    画角・サイト設定の既定値、正規化、切り抜き計算
  panel.js       操作パネルの UI、プレビュー描画、切り抜き操作
  content.js     設定の読み書き、ページ同期、パネルの表示制御
  page-patch.js  getUserMedia をラップし、canvas 経由で映像を差し替える
icons/
  icon.svg / icon-{16,32,48,96,128}.png
docs/
  screenshot.png / README.ja.md
test/
  *.test.mjs / fixtures/
.github/workflows/ci.yml
package.json / web-ext-config.mjs
```

### 制限

- トップレベルの HTTPS ページのみ対象（平文の HTTP ページや iframe 内は不可）
- 有効化より前に始まったカメラや、設定読み込み前に取得されたカメラ（約 1 秒以内）には割り込めない
- ブラウザ外のアプリや仮想カメラデバイスとしては使えない

</details>

リリース前に `version` と `browser_specific_settings.gecko.id` を確定し、`web-ext lint` と実機の Firefox で確認してください。
