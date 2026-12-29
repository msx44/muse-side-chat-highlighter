// Muse Side Chat Highlighter
//
// A Chrome extension for the Muse web app (muse.ai).
// Shows a large banner with the current side chat's name at the top of the
// main chat column, so you never lose track of which chat you are in.
// The selected chat in the left chat list is highlighted in the same color.
//
// Design notes:
// - The banner is inserted at the top of the chat pane
//   ([data-hatch-pane-frame="chat"]). It never overlays the side panels.
// - Main chat vs. side chat is detected from the page's own data
//   ([data-hatch-link-entry-point] JSON, "is primary thread").
//   The banner is hidden while you are in the main chat.
// - The current chat name is read from the selected row in the chat list
//   ([data-testid="hatch-thread-row"][aria-current="page"]); the row's
//   title attribute holds the full, untruncated name.
// - Once detected, a name is kept for the current URL: the app briefly
//   drops the row marker while re-rendering, and the banner must not
//   flicker back to a "loading" state.
// - The banner color is derived from a hash of the chat name, so new
//   chats get a stable color with zero configuration.
// - The tab title is prefixed with the chat name as well.
// - Clicking the banner collapses it to a thin color line.
// - If the chat pane cannot be identified, the banner stays hidden
//   rather than appearing in the wrong place.
// - The extension sends no data anywhere; it only reads and restyles
//   the page locally.
'use strict';

const BANNER_ID = 'muse-chat-banner';
const PANE_SELECTOR = '[data-hatch-pane-frame="chat"]';
const PANEL_SELECTOR = '[data-testid="hatch-side-chats-panel-shell"]';
const BAR_HEIGHT_MIN = 8;

let currentName = null;
let collapsed = false;
let lastUrl = location.href;
let lastTitle = '';
let renderedKey = null; // 最後に描画した「名前|畳み状態」。同じなら描き直さない

// ---------- ユーティリティ ----------

function hashHue(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) >>> 0;
  }
  return h % 360;
}

function firstLineText(el) {
  if (!el) return null;
  const t = (el.innerText || el.textContent || '').trim();
  if (!t) return null;
  const line = t.split('\n').map((s) => s.trim()).filter(Boolean)[0];
  return line ? line.slice(0, 80) : null;
}

let titlePrefix = ''; // 自分がタイトルに付けた接頭辞（剥がすときに使う）

function cleanTitle(raw) {
  if (!raw) return null;
  let t = raw;
  if (titlePrefix && t.startsWith(titlePrefix)) {
    t = t.slice(titlePrefix.length);
  }
  t = t.replace(/^【[^】]*】\s*/, '').trim();
  t = t.replace(/\s*[|｜\-–—]\s*Muse\s*$/i, '').trim();
  if (!t || /^muse$/i.test(t)) return null;
  // 「チャット — ○○」はMuse名入りの汎用タイトルなのでチャット名として採用しない
  if (/^チャット\s*[—\-–]/.test(t) || /^chat\s*[—\-–]/i.test(t)) return null;
  return t;
}

// ---------- 要素の特定 ----------

function findMainColumn() {
  // 実ソースで確認済みの目印。入力欄は固定レイヤー側にあるので起点にしない。
  const pane = document.querySelector(PANE_SELECTOR);
  if (pane) return pane;
  // 目印が変わった場合の控え：チャット本文の祖先のうち、本文より1段上の
  // flex-col コンテナ（本文そのものに入れるとスクロールと一緒に流れてしまう）
  const content = document.querySelector('[data-hatch-chat-content]');
  if (content && content.parentElement && content.parentElement.parentElement) {
    return content.parentElement.parentElement;
  }
  return null;
}

// ---------- チャット名の検出 ----------

// 行要素からチャット名を取り出す。
// 名前表示用の要素には title 属性に省略されていない正式名が入っている
// （本人の開発者ツール確認：title="日報 確認"）ので、それを最優先にする。
function nameFromRow(row) {
  if (!row) return null;
  const titled = row.querySelector('[title]');
  if (titled) {
    const t = (titled.getAttribute('title') || '').trim();
    if (t) return t.slice(0, 80);
  }
  return firstLineText(row);
}

// 検出結果は { name, prio } で返す。prio が高い検出ほど確実。
// 一度取れた名前は、同じURLの間は手放さない（v0.6：アプリ側の再描画で
// 現在行の印が一瞬消えると検出が null に戻り、帯が「取得中」に
// ちらつくため。タブタイトルに名前が残り続けるのがその証拠だった）。
function detectChatName() {
  // 戦略-1（v0.12で追加）：ツールバーのチャット切替ボタン。
  // サイドカラムを閉じると一覧の現在行がDOMから消えて検出が空振りするが、
  // このボタンはカラムの開閉に関係なく常駐し、配下の span[title] に
  // 現在のチャット名（正式名）を持つ（2026-12-29 本人のDevToolsで確認）。
  const trigger = document.querySelector(
    '[data-testid="hatch-chat-switcher-trigger"]'
  );
  const fromTrigger = nameFromRow(trigger);
  if (fromTrigger) return { name: fromTrigger, prio: 3 };
  // 戦略0（v0.5で追加）：現在行をドキュメント全体から直接探す。
  // 一覧パネルはアニメーション用の複製が存在しうるため、パネル先頭の
  // querySelector が複製側を掴むと現在行に辿り着けない。行の目印は
  // 実DOMで確認済み：data-testid="hatch-thread-row" ＋ aria-current="page"。
  const currentRow = document.querySelector(
    '[data-testid="hatch-thread-row"][aria-current="page"],' +
      '[data-testid="hatch-thread-row"][aria-current="true"]'
  );
  const fromRow = nameFromRow(currentRow);
  if (fromRow) return { name: fromRow, prio: 3 };
  // 戦略0b：選択ハイライト（背景色）が付いた行
  const rows = Array.from(document.querySelectorAll('[data-testid="hatch-thread-row"]'));
  if (rows.length > 1) {
    const bgs = rows.map((r) => getComputedStyle(r).backgroundColor);
    const counts = {};
    for (const b of bgs) counts[b] = (counts[b] || 0) + 1;
    const majority = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
    const idx = bgs.findIndex(
      (b) => b !== majority && b !== 'rgba(0, 0, 0, 0)' && b !== 'transparent'
    );
    if (idx >= 0) {
      const name = nameFromRow(rows[idx]);
      if (name) return { name, prio: 1 };
    }
  }
  const panel = document.querySelector(PANEL_SELECTOR);
  if (panel) {
    const path = location.pathname;
    const threadId = (path.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i) || [])[0];
    // 戦略1: URLのパスと一致するリンク（一覧の項目がリンクで描画される場合）
    if (path && path !== '/') {
      for (const a of panel.querySelectorAll('a[href]')) {
        let hrefPath = null;
        try {
          hrefPath = new URL(a.href).pathname;
        } catch (e) {
          continue;
        }
        if (hrefPath === path) {
          const name = firstLineText(a);
          if (name) return { name, prio: 2 };
        }
      }
    }
    // 戦略2: スレッドIDを含む属性（data-* / id / href等）を持つ項目。
    // 一番内側（テキストが短い方）を優先し、項目全体の文字列を拾わないようにする。
    if (threadId) {
      let best = null;
      for (const el of panel.querySelectorAll('*')) {
        for (const attr of el.attributes || []) {
          if (attr.value && attr.value.includes(threadId)) {
            const name = firstLineText(el);
            if (name && (!best || name.length < best.length)) best = name;
            break;
          }
        }
      }
      if (best) return { name: best, prio: 2 };
    }
    // 戦略3: 現在地を示す属性が付いた項目
    const markers = [
      '[aria-current="page"]',
      '[aria-current="true"]',
      '[aria-selected="true"]',
      '[aria-pressed="true"]',
      '[data-active="true"]',
      '[data-selected="true"]',
      '[data-current="true"]',
    ];
    for (const sel of markers) {
      const name = firstLineText(panel.querySelector(sel));
      if (name) return { name, prio: 3 };
    }
  }
  // 戦略4: タブタイトル（汎用タイトルは cleanTitle で除外済み）
  const fromTitle = cleanTitle(document.title);
  if (fromTitle) return { name: fromTitle, prio: 1 };
  return null;
}

// ---------- メイン／サイドの別 ----------

// ページ内のデータ属性JSON（"is primary thread"）が最も確実。
// 取れない場合は名前からの推定にフォールバックする。
function detectKind(name) {
  const el = document.querySelector('[data-hatch-link-entry-point]');
  if (el) {
    try {
      const data = JSON.parse(el.getAttribute('data-hatch-link-entry-point'));
      if (typeof data['is primary thread'] === 'boolean') {
        return data['is primary thread'] ? 'main' : 'side';
      }
    } catch (e) {
      /* JSONでなければ推定へ */
    }
  }
  if (name && /main chat|メインチャット|^メイン/i.test(name)) return 'main';
  if (name) return 'side';
  return null;
}

// ---------- 帯の描画 ----------

function isMainChat(name) {
  if (!name) return false;
  return /main chat|メインチャット|^メイン/i.test(name);
}

function bannerColors(name) {
  if (isMainChat(name)) {
    return { bg: '#1f2a5a', fg: '#ffffff', sub: '#b9c4ff' };
  }
  const hue = hashHue(name || 'unknown');
  return {
    bg: `hsl(${hue}, 55%, 30%)`,
    fg: '#ffffff',
    sub: `hsl(${hue}, 80%, 82%)`,
  };
}

function makeBanner() {
  const banner = document.createElement('div');
  banner.id = BANNER_ID;
  banner.title = 'クリックで畳む／広げる';
  banner.addEventListener('click', () => {
    collapsed = !collapsed;
    renderBanner(banner);
  });
  return banner;
}

function renderBanner(banner) {
  const key = `${currentName || ''}|${collapsed ? 'min' : 'full'}`;
  if (key === renderedKey && banner.isConnected) return; // 変化なしなら触らない
  renderedKey = key;
  const name = currentName || '（チャット名を取得中…）';
  const colors = bannerColors(name);
  banner.style.cssText = [
    'position:relative',
    'z-index:30',
    'width:100%',
    'box-sizing:border-box',
    `background:${colors.bg}`,
    `color:${colors.fg}`,
    'cursor:pointer',
    'user-select:none',
    'flex:none',
    'pointer-events:auto',
    collapsed ? `height:${BAR_HEIGHT_MIN}px` : 'padding:12px 20px 14px',
    'overflow:hidden',
    'box-shadow:0 2px 8px rgba(0,0,0,0.25)',
  ].join(';');
  banner.innerHTML = '';
  if (collapsed) return;
  // 「今いるのは〜」の小見出しは本人の指示で廃止（v0.7）。名前だけを大きく出す。
  const main = document.createElement('div');
  main.textContent = name;
  main.style.cssText =
    'font-size:clamp(24px, 3vw, 38px);font-weight:800;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
  banner.appendChild(main);
}

// 左カラムの選択中行を、帯と同じ色で濃くする（v0.7、本人の指示）。
// 行はもともと角丸なので、背景色と文字色を差し替えるだけでよい。
const HIGHLIGHT_STYLE_ID = 'muse-chat-banner-highlight';
function updateRowHighlight(name, kind) {
  let style = document.getElementById(HIGHLIGHT_STYLE_ID);
  if (!name) {
    if (style) style.remove();
    return;
  }
  if (!style) {
    style = document.createElement('style');
    style.id = HIGHLIGHT_STYLE_ID;
    document.head.appendChild(style);
  }
  const bg = kind === 'main' ? '#1f2a5a' : bannerColors(name).bg;
  style.textContent = [
    '[data-testid="hatch-thread-row"][aria-current="page"],',
    '[data-testid="hatch-thread-row"][aria-current="true"] {',
    `  background-color: ${bg} !important;`,
    '}',
    '[data-testid="hatch-thread-row"][aria-current="page"] *,',
    '[data-testid="hatch-thread-row"][aria-current="true"] * {',
    '  color: #ffffff !important;',
    '}',
  ].join('\n');
}

let currentPrio = 0; // 現在保持している名前の検出の確かさ

function ensureBanner() {
  const detected = detectChatName();
  // 取れた名前は手放さない。同等以上の確かさで別名が取れたときだけ更新する
  // （チャットの改名に追随するため）。検出が null に戻っても表示は維持する。
  let nameChanged = false;
  if (
    detected &&
    detected.name !== currentName &&
    (currentName === null || detected.prio >= currentPrio)
  ) {
    currentName = detected.name;
    currentPrio = detected.prio;
    nameChanged = true;
  }
  const kind = detectKind(currentName);
  if (nameChanged && kind !== 'main') updateTabTitle(currentName);
  updateRowHighlight(currentName, kind);
  // メインチャットでは帯を出さない（v0.7、本人の指示）
  if (kind === 'main') {
    restoreDefaultTitle();
    const existing = document.getElementById(BANNER_ID);
    if (existing) existing.remove();
    return;
  }
  const col = findMainColumn();
  if (!col) return; // 特定できないうちは出さない
  let banner = document.getElementById(BANNER_ID);
  if (!banner) {
    banner = makeBanner();
    renderedKey = null;
  }
  // SPA遷移でカラムが差し替わっていたら、新しいカラムの先頭へ移す
  if (banner.parentElement !== col || col.firstElementChild !== banner) {
    col.insertBefore(banner, col.firstChild);
    renderedKey = null;
  }
  renderBanner(banner);
}

function updateTabTitle(name) {
  if (!name) return;
  const base = cleanTitle(document.title) || 'Muse';
  titlePrefix = `${name} | `;
  const next = `${titlePrefix}${base}`;
  if (document.title !== next) {
    lastTitle = next;
    document.title = next;
  }
}

function restoreDefaultTitle() {
  if (titlePrefix && document.title.startsWith(titlePrefix)) {
    document.title = document.title.slice(titlePrefix.length) || 'Muse';
    lastTitle = document.title;
  }
  titlePrefix = '';
}

// ---------- 監視 ----------

let scheduled = false;
function scheduleUpdate() {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(() => {
    scheduled = false;
    try {
      ensureBanner();
    } catch (e) {
      console.debug('[muse-chat-banner]', e);
    }
  });
}

const observer = new MutationObserver((mutations) => {
  // 帯自身の変更だけで起きた通知は無視する（再描画ループ防止）
  const banner = document.getElementById(BANNER_ID);
  const onlyBanner =
    banner &&
    mutations.every(
      (m) => m.target === banner || banner.contains(m.target)
    );
  if (onlyBanner) return;
  if (location.href !== lastUrl) {
    lastUrl = location.href;
    currentName = null;
    currentPrio = 0;
  }
  if (
    document.title !== lastTitle &&
    lastTitle &&
    currentName &&
    detectKind(currentName) !== 'main'
  ) {
    updateTabTitle(currentName);
  }
  scheduleUpdate();
});
observer.observe(document.documentElement, {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: ['aria-current', 'aria-selected', 'data-active', 'href'],
});
setInterval(scheduleUpdate, 2000);
scheduleUpdate();
