# Muse Side Chat Highlighter

A Chrome extension for the [Muse](https://muse.ai) web app that makes it obvious which chat you are in.

When you work with many side chats, it is easy to type into the wrong one. This extension:

- Shows a **large banner with the current side chat's name** at the top of the main chat column
- **Highlights the selected chat** in the left chat list with the same color as the banner
- Gives each chat a **stable color** derived from its name — no configuration needed
- Prefixes the **browser tab title** with the chat name, so tabs are easy to tell apart
- Hides the banner in the main chat (where you usually know where you are)

Clicking the banner collapses it to a thin color line; click again to expand.

## Install (load unpacked)

1. Download or clone this repository
2. Open `chrome://extensions` in Chrome
3. Turn on **Developer mode** (top right)
4. Click **Load unpacked** and select this folder
5. Open (or reload) muse.ai

## Notes

- The extension works entirely inside the page. It sends no data anywhere.
- It relies on the current muse.ai page structure (element markers such as `data-hatch-pane-frame="chat"`). If Muse updates its UI, detection may need adjustment; the banner stays hidden rather than appearing in the wrong place.
- Main chat vs. side chat is detected from the page's own data, not guessed from the chat name.

## 日本語

Muse（muse.ai）のWeb画面で、今いるサイドチャットを分かりやすくするChrome拡張機能です。

- メインカラムの上部に、現在のサイドチャット名を大きな文字で表示
- 左のチャット一覧で選択中の行を、帯と同じ色でハイライト
- 色はチャット名から自動決定（設定不要）
- ブラウザのタブタイトルにもチャット名を付与
- メインチャットでは帯を非表示

帯をクリックすると細い色ラインに畳めます。データの送信は一切しません。

インストールは `chrome://extensions` でデベロッパーモードをオンにし、「パッケージ化されていない拡張機能を読み込む」からこのフォルダを選んでください。

## License

MIT
