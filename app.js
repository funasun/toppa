/* ============================================================
   Kiosk app.js  —  すべて端末内で完結。外部送信なし。
   編集ポイント:
     ・LINKS 配列 … 学習リンク集の中身
     ・PYODIDE_URL … Python実行エンジンの取得元（学校で許可が必要な場合あり）
   ============================================================ */

"use strict";

/* ---- 学習リンク集（自由に編集してください） ---- */
const LINKS = [
  { cat:"プログラミング", name:"Python公式チュートリアル(日本語)", url:"https://docs.python.org/ja/3/tutorial/", desc:"このハブのPythonと同じ文法。手元で動かしながら読める。" },
  { cat:"数学・理科", name:"NHK高校講座", url:"https://www.nhk.or.jp/kokokoza/", desc:"動画＋テキスト。軽くてブラウザだけで完結する。" },
  { cat:"辞書", name:"Weblio英和和英", url:"https://ejje.weblio.jp/", desc:"検索系は通信が軽い。共テ英語の語彙確認に。" },
  { cat:"資料", name:"国立国会図書館デジタルコレクション", url:"https://dl.ndl.go.jp/", desc:"一次資料にあたる練習。探究学習の出発点に。" },
  { cat:"計算", name:"Desmos グラフ計算機", url:"https://www.desmos.com/calculator?lang=ja", desc:"ブラウザ完結の関数グラフ。インストール不要。" },
  { cat:"作文・思考", name:"このハブのメモ", url:"#notes", desc:"オフラインで下書き→清書。通信が不安定な日でも止まらない。" },
];

/* ---- Python実行エンジン（Pyodide / WebAssembly） ---- */
const PYODIDE_VER = "v0.26.2";
const PYODIDE_URL = `https://cdn.jsdelivr.net/pyodide/${PYODIDE_VER}/full/pyodide.js`;

const EXAMPLES = {
  hello: `name = "ふな"\nprint("こんにちは、" + name + "さん")\nprint("ブラウザの中でPythonが動いています。")\n`,
  loop:  `total = 0\nfor i in range(1, 11):\n    total += i\n    print(f"{i} まで足すと {total}")\nprint("合計:", total)\n`,
  func:  `def is_prime(n):\n    if n < 2:\n        return False\n    for d in range(2, int(n ** 0.5) + 1):\n        if n % d == 0:\n            return False\n    return True\n\nprint([n for n in range(2, 30) if is_prime(n)])\n`,
};

/* ===================== 起動 ===================== */
document.addEventListener("DOMContentLoaded", () => {
  registerServiceWorker();
  initStatusRail();
  initTabs();
  initPython();
  initNotes();
  renderLinks();
  initInstall();
});

/* ---------- Service Worker（オフライン化の中核） ---------- */
function registerServiceWorker(){
  if (!("serviceWorker" in navigator)) {
    setCacheLabel("この端末はオフライン保存に未対応");
    return;
  }
  navigator.serviceWorker.register("./sw.js").then(reg => {
    if (reg.active) setCacheLabel("オフライン利用OK（保存済み）", true);
    else setCacheLabel("初回保存中… 次回からオフライン可");
    reg.addEventListener("updatefound", () => {
      const sw = reg.installing;
      sw && sw.addEventListener("statechange", () => {
        if (sw.state === "activated") setCacheLabel("オフライン利用OK（保存済み）", true);
      });
    });
  }).catch(() => setCacheLabel("オフライン保存に失敗（再読込で再試行）"));

  if (navigator.serviceWorker.controller) {
    setCacheLabel("オフライン利用OK（保存済み）", true);
  }
}

/* ---------- ステータスレール ---------- */
let netDot, netLabel, cacheLabel, footPulse;
function initStatusRail(){
  netDot = byId("netDot"); netLabel = byId("netLabel");
  cacheLabel = byId("cacheLabel"); footPulse = byId("footPulse");
  const update = () => {
    const online = navigator.onLine;
    netDot.classList.toggle("is-online", online);
    netDot.classList.toggle("is-offline", !online);
    netLabel.textContent = online ? "オンライン" : "オフライン（でも動きます）";
    footPulse.textContent = online ? "online" : "offline";
  };
  window.addEventListener("online", update);
  window.addEventListener("offline", update);
  update();
}
function setCacheLabel(text, ok){
  if (!cacheLabel) cacheLabel = byId("cacheLabel");
  cacheLabel.textContent = text;
  cacheLabel.style.color = ok ? "var(--term-ok)" : "";
}

/* ---------- タブ切替 ---------- */
function initTabs(){
  const links = $all("[data-tab]");
  const show = (tab) => {
    $all(".panel").forEach(p => { p.hidden = p.dataset.panel !== tab; p.classList.toggle("is-active", p.dataset.panel === tab); });
    $all(".nav__link").forEach(l => l.classList.toggle("is-active", l.dataset.tab === tab));
    window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
  };
  links.forEach(l => l.addEventListener("click", e => {
    const tab = l.dataset.tab; if (!tab) return;
    e.preventDefault(); history.replaceState(null, "", "#" + tab); show(tab);
  }));
  const initial = (location.hash || "#home").slice(1);
  show(["home","python","notes","links"].includes(initial) ? initial : "home");
}

/* ---------- Python（Pyodide 遅延読込） ---------- */
let pyodide = null, pyLoading = null;
function initPython(){
  const runBtn = byId("runBtn");
  const code = byId("code");
  const out = byId("output");
  const clearOut = byId("clearOutBtn");
  const sel = byId("exampleSel");

  runBtn.addEventListener("click", run);
  code.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); run(); }
    if (e.key === "Tab") { e.preventDefault(); insertAtCursor(code, "    "); }
  });
  clearOut.addEventListener("click", () => { out.textContent = "▶ 実行を押すと、ここに結果が出ます。"; });
  sel.addEventListener("change", () => {
    if (EXAMPLES[sel.value]) code.value = EXAMPLES[sel.value];
    sel.value = "";
  });

  async function run(){
    setPyStatus("loading", "エンジン準備中…");
    out.textContent = "";
    try {
      const py = await ensurePyodide(line => append(out, line));
      setPyStatus("ready", "準備OK");
      py.setStdout({ batched: s => append(out, s) });
      py.setStderr({ batched: s => append(out, s, "err") });
      await py.runPythonAsync(code.value);
      append(out, "\n— 実行おわり —", "ok");
    } catch (err) {
      const msg = String(err && err.message ? err.message : err);
      append(out, "\n" + msg, "err");
      if (/pyodide|fetch|network|Failed/i.test(msg) && !pyodide) {
        append(out, "\n\nエンジンを取得できませんでした。学校のネットワークで cdn.jsdelivr.net が許可されていない可能性があります（先生に相談 or 自己ホスト）。", "err");
        setPyStatus("error", "取得に失敗");
      }
    }
  }
}
function ensurePyodide(onProgress){
  if (pyodide) return Promise.resolve(pyodide);
  if (pyLoading) return pyLoading;
  onProgress && onProgress("実行エンジン(Pyodide)を取得しています…（初回のみ通信）\n");
  pyLoading = injectScript(PYODIDE_URL)
    .then(() => loadPyodide({ indexURL: `https://cdn.jsdelivr.net/pyodide/${PYODIDE_VER}/full/` }))
    .then(py => { pyodide = py; return py; })
    .catch(err => { pyLoading = null; throw err; });
  return pyLoading;
}
function setPyStatus(state, text){
  const el = byId("pyStatus"); if (!el) return;
  el.className = "py__status " + (state ? "is-" + state : "");
  el.textContent = text;
}

/* ---------- メモ（localStorage / オフライン） ---------- */
const NOTES_KEY = "kiosk.notes.v1";
function initNotes(){
  const area = byId("notes-area");
  const meta = byId("notesMeta");
  const saved = byId("savedTag");
  const preview = byId("preview");
  const previewBtn = byId("previewBtn");

  area.value = safeGet(NOTES_KEY) || "";
  updateMeta();

  let t;
  area.addEventListener("input", () => {
    updateMeta();
    clearTimeout(t);
    t = setTimeout(() => {
      const okStore = safeSet(NOTES_KEY, area.value);
      saved.hidden = false; saved.textContent = okStore ? "保存済み" : "保存できません";
      setTimeout(() => { saved.hidden = true; }, 1200);
      if (!preview.hidden) preview.innerHTML = renderMarkdown(area.value);
    }, 350);
  });

  previewBtn.addEventListener("click", () => {
    const showing = preview.hidden;
    preview.hidden = !showing; area.style.display = showing ? "none" : "";
    previewBtn.textContent = showing ? "編集に戻る" : "プレビュー表示";
    if (showing) preview.innerHTML = renderMarkdown(area.value);
  });

  byId("copyBtn").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(area.value); flash(byId("copyBtn"), "コピーしました"); }
    catch { area.select(); document.execCommand && document.execCommand("copy"); flash(byId("copyBtn"), "選択しました"); }
  });

  byId("downloadBtn").addEventListener("click", () => {
    const blob = new Blob([area.value], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "memo-" + new Date().toISOString().slice(0,10) + ".txt";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  byId("clearNotesBtn").addEventListener("click", () => {
    if (!confirm("メモを全消去します。よろしいですか？（取り消せません）")) return;
    area.value = ""; safeSet(NOTES_KEY, ""); updateMeta();
    if (!preview.hidden) preview.innerHTML = renderMarkdown("");
  });

  function updateMeta(){ meta.textContent = area.value.length + " 文字"; }
}

/* ---------- 学習リンク集 ---------- */
function renderLinks(){
  const wrap = byId("linksList"); if (!wrap) return;
  wrap.innerHTML = LINKS.map(l => {
    const external = /^https?:/.test(l.url);
    const ext = external ? `<span class="linkcard__ext">外部 ↗</span>` : "";
    const attrs = external ? `target="_blank" rel="noopener noreferrer"` : `data-tab="${l.url.slice(1)}"`;
    return `<a class="linkcard" href="${escapeAttr(l.url)}" ${attrs}>
      <p class="linkcard__cat">${escapeHtml(l.cat)}</p>
      <p class="linkcard__name">${escapeHtml(l.name)} ${ext}</p>
      <p class="linkcard__desc">${escapeHtml(l.desc)}</p>
    </a>`;
  }).join("");
  // 内部リンク(#notes 等)はタブ切替に委譲
  $all("#linksList .linkcard[data-tab]").forEach(a => a.addEventListener("click", e => {
    e.preventDefault();
    const tab = a.dataset.tab; history.replaceState(null, "", "#" + tab);
    document.querySelector(`.nav__link[data-tab="${tab}"]`)?.click();
  }));
}

/* ---------- インストール（PWA） ---------- */
function initInstall(){
  const btn = byId("installBtn"); let deferred = null;
  window.addEventListener("beforeinstallprompt", e => {
    e.preventDefault(); deferred = e; btn.hidden = false;
  });
  btn.addEventListener("click", async () => {
    if (!deferred) return;
    deferred.prompt(); await deferred.userChoice; deferred = null; btn.hidden = true;
  });
  window.addEventListener("appinstalled", () => { btn.hidden = true; });
}

/* ===================== 小道具 ===================== */
function byId(id){ return document.getElementById(id); }
function $all(sel){ return Array.from(document.querySelectorAll(sel)); }

function injectScript(src){
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src; s.async = true;
    s.onload = resolve; s.onerror = () => reject(new Error("script load failed: " + src));
    document.head.appendChild(s);
  });
}
function append(el, text, cls){
  const span = document.createElement("span");
  if (cls) span.className = cls;
  span.textContent = text;
  el.appendChild(span); el.scrollTop = el.scrollHeight;
}
function insertAtCursor(ta, str){
  const s = ta.selectionStart, e = ta.selectionEnd;
  ta.value = ta.value.slice(0, s) + str + ta.value.slice(e);
  ta.selectionStart = ta.selectionEnd = s + str.length;
}
function flash(btn, msg){
  const o = btn.textContent; btn.textContent = msg;
  setTimeout(() => { btn.textContent = o; }, 1100);
}
function safeGet(k){ try { return localStorage.getItem(k); } catch { return null; } }
function safeSet(k, v){ try { localStorage.setItem(k, v); return true; } catch { return false; } }

function escapeHtml(s){ return String(s).replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c])); }
function escapeAttr(s){ return escapeHtml(s); }

/* 最小Markdown（見出し/箇条書き/コード/太字/リンク）— 安全に自前で描画 */
function renderMarkdown(src){
  const esc = escapeHtml;
  const lines = src.replace(/\r\n/g, "\n").split("\n");
  let html = "", inUl = false, inCode = false, codeBuf = [];
  const closeUl = () => { if (inUl) { html += "</ul>"; inUl = false; } };
  const inline = (t) => esc(t)
    .replace(/`([^`]+)`/g, (_, c) => `<code>${c}</code>`)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  for (const raw of lines){
    if (/^```/.test(raw)){
      if (inCode){ html += `<pre><code>${esc(codeBuf.join("\n"))}</code></pre>`; codeBuf = []; inCode = false; }
      else { closeUl(); inCode = true; }
      continue;
    }
    if (inCode){ codeBuf.push(raw); continue; }
    const h = raw.match(/^(#{1,3})\s+(.*)$/);
    if (h){ closeUl(); const lvl = h[1].length; html += `<h${lvl}>${inline(h[2])}</h${lvl}>`; continue; }
    if (/^\s*[-*]\s+/.test(raw)){ if (!inUl){ html += "<ul>"; inUl = true; } html += `<li>${inline(raw.replace(/^\s*[-*]\s+/, ""))}</li>`; continue; }
    if (raw.trim() === ""){ closeUl(); continue; }
    closeUl(); html += `<p>${inline(raw)}</p>`;
  }
  if (inCode) html += `<pre><code>${esc(codeBuf.join("\n"))}</code></pre>`;
  closeUl();
  return html || "<p style='color:var(--ink-3)'>（まだ何もありません）</p>";
}
