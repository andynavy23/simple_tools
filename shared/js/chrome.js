/* 頁面外框：套用使用者選的「風格 / 明暗」，並在右上角提供「說明」與「外觀」按鈕
 *
 * 使用：放在 <head>、theme.css 之後（要在畫面繪製前執行，才不會閃一下預設外觀）：
 *   <script src="../shared/js/chrome.js"></script>
 * 說明內容：頁面裡放一個 <template id="help">…</template>，內容用 <h3> 分段（這是什麼 / 什麼時候用 / 怎麼用 / 範例 / 小提醒），
 *   可用 <ul> <ol> <p> <kbd> 與 <div class="eg">（範例框）。有這個 template 才會出現「？」按鈕；不會自動彈出，使用者自己點開。
 * 設定存在 localStorage：st_style（apple / neon / paper / forest / pixel）、st_mode（auto / light / dark）、st_help_seen。
 * 資料備份：頁面若有寫入 localStorage，必須在 <head> 宣告 <meta name="st-keys" content="鍵1,鍵2,前綴_*">（動態鍵用 * 結尾的前綴；
 *   首頁用 content="*" 代表全站）。有宣告就會出現「💾」按鈕，可匯出 / 載入 JSON 備份（換瀏覽器、清除網站資料前先匯出）。
 *   載入時只會寫入符合宣告的鍵（首頁的全站備份例外），並會先讓使用者確認。
 * 切換風格 / 明暗（含系統明暗改變）後會在 window 派發 'st-themechange'；canvas 圖表監聽它即可用新顏色重畫。
 * 提示訊息：Chrome.toast(文字, 毫秒, 種類 '' | 'ok'（綠邊 + ✓，成功用）| 'bad'（錯誤）, {label, onClick}) 顯示非阻塞的小提示（最後一個參數選用，加一顆「復原」之類的按鈕）；Chrome.storageFailed() 是「儲存失敗」的標準提示
 *   （Util.store.set 失敗時會自動呼叫；不用 Util.store 而直接寫 localStorage 的頁面，要在 catch 裡自己呼叫）。
 * 沒有 JS 時退回蘋果風格並跟隨系統明暗（見 theme.css）。
 */
(function () {
    'use strict';

    const CHROME_SRC = typeof document !== 'undefined' && document.currentScript ? document.currentScript.src : '';
    // ---------- 備份 / 還原（純函式，tests 會在 node 載入）----------
    const KEY_OK = /^[^\u0000-\u001f]{1,200}$/;
    // spec：鍵名清單；'*' = 全部；'前綴*' = 該前綴開頭的所有鍵。回傳 (key) => 是否屬於這個範圍
    function matcher(spec) {
        const exact = new Set(), prefixes = []; let all = false;
        for (const p of spec) { if (p === '*') all = true; else if (p.endsWith('*')) prefixes.push(p.slice(0, -1)); else if (p) exact.add(p); }
        return (k) => typeof k === 'string' && KEY_OK.test(k) && (all || exact.has(k) || prefixes.some(x => k.startsWith(x)));
    }
    function buildBackup(match, storage, scope, now = new Date()) {
        const data = {};
        for (let i = 0; i < storage.length; i++) { const k = storage.key(i); if (match(k)) data[k] = storage.getItem(k); }
        return { app: 'simple_tools', v: 1, scope, exportedAt: now.toISOString(), data };
    }
    // 讀備份檔文字：回傳 { ok:true, items:{鍵:字串值}, skipped, scope, exportedAt } 或 { ok:false, error }
    function parseBackup(text, match, maxTotal = 4500000) {
        if (typeof text !== 'string' || !text.trim()) return { ok: false, error: '檔案是空的' };
        if (text.length > 6000000) return { ok: false, error: '檔案太大（超過 6 MB），不像是這個工具箱的備份' };
        let o; try { o = JSON.parse(text); } catch (e) { return { ok: false, error: '這不是有效的備份檔（不是 JSON）' }; }
        if (!o || typeof o !== 'object' || o.app !== 'simple_tools') return { ok: false, error: '這不是 Simple Tools 的備份檔' };
        if (!o.data || typeof o.data !== 'object' || Array.isArray(o.data)) return { ok: false, error: '備份檔內容格式不對（缺少 data）' };
        const items = {}; let skipped = 0, total = 0;
        for (const [k, v] of Object.entries(o.data)) {
            if (typeof v !== 'string' || v.length > 2000000 || !match(k)) { skipped++; continue; }
            total += k.length + v.length; if (total > maxTotal) return { ok: false, error: '備份內容太大，瀏覽器放不下' };
            items[k] = v;
        }
        return { ok: true, items, skipped, scope: typeof o.scope === 'string' ? o.scope.slice(0, 80) : '', exportedAt: typeof o.exportedAt === 'string' ? o.exportedAt.slice(0, 40) : '' };
    }
    const fmtBytes = (n) => (n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB');
    // 載入備份前的差異：items 為 parseBackup 的 items。回傳 { add:[{k,size}], over:[{k,old,size}], same:[k] }（over = 同名但內容不同，會被覆蓋）
    function diffBackup(items, storage) {
        const add = [], over = [], same = [];
        for (const [k, v] of Object.entries(items)) {
            const cur = storage.getItem(k);
            if (cur === null || cur === undefined) add.push({ k, size: k.length + v.length });
            else if (cur === v) same.push(k);
            else over.push({ k, old: k.length + cur.length, size: k.length + v.length });
        }
        return { add, over, same };
    }
    // 是否該提醒備份：有資料、沒關掉、沒在延後期內、且從沒備份過或距上次備份超過 days 天。last / snoozeUntil 為 ISO 字串或毫秒，無則 null
    function backupDue({ now, last, snoozeUntil, off, dataCount, days = 14 }) {
        const ms = (x) => { const t = typeof x === 'number' ? x : Date.parse(x); return Number.isFinite(t) ? t : null; };
        if (off || !(dataCount > 0)) return false;
        const sn = ms(snoozeUntil); if (sn !== null && now < sn) return false;
        const l = ms(last); return l === null || now - l > days * 86400000;
    }
    // ---- 備份加密（可選）：密碼經 PBKDF2-SHA256 導出 AES-256-GCM 金鑰；輸出 { app, v:1, enc:{alg,kdf,iter,salt,iv}, ct }，ct 為 base64 的密文（含 GCM 驗證標籤）----
    const subtle = () => (typeof crypto !== 'undefined' && crypto.subtle) || require('crypto').webcrypto.subtle;
    const rnd = (n) => { const u = new Uint8Array(n); (typeof crypto !== 'undefined' && crypto.getRandomValues ? crypto : require('crypto').webcrypto).getRandomValues(u); return u; };
    const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return (typeof btoa === 'function' ? btoa(s) : Buffer.from(s, 'binary').toString('base64')); };
    const unb64 = (t) => { const s = typeof atob === 'function' ? atob(t) : Buffer.from(t, 'base64').toString('binary'); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
    const PBKDF2_ITER = 250000;
    async function deriveKey(password, salt, iter) {
        const base = await subtle().importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
        return subtle().deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    }
    async function encryptBackup(text, password) {
        if (typeof password !== 'string' || password.length < 4) throw new Error('密碼至少 4 個字');
        const salt = rnd(16), iv = rnd(12), key = await deriveKey(password, salt, PBKDF2_ITER);
        const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text)));
        return JSON.stringify({ app: 'simple_tools', v: 1, enc: { alg: 'AES-GCM', kdf: 'PBKDF2-SHA256', iter: PBKDF2_ITER, salt: b64(salt), iv: b64(iv) }, ct: b64(ct) });
    }
    // 是否為加密備份（只看外殼，不解密）
    const isEncryptedBackup = (text) => { try { const o = JSON.parse(text); return !!(o && o.app === 'simple_tools' && o.enc && typeof o.ct === 'string'); } catch (e) { return false; } };
    // 解密：成功回傳原本的備份文字；密碼錯或檔案被改過一律丟「密碼不對或檔案已損毀」
    async function decryptBackup(text, password) {
        let o; try { o = JSON.parse(text); } catch (e) { throw new Error('這不是有效的備份檔'); }
        const e = o && o.enc; if (!e || e.alg !== 'AES-GCM' || e.kdf !== 'PBKDF2-SHA256' || typeof o.ct !== 'string') throw new Error('不支援的加密格式');
        const iter = Number(e.iter); if (!Number.isInteger(iter) || iter < 10000 || iter > 5000000) throw new Error('不支援的加密格式');
        try {
            const key = await deriveKey(String(password), unb64(e.salt), iter);
            return new TextDecoder().decode(await subtle().decrypt({ name: 'AES-GCM', iv: unb64(e.iv) }, key, unb64(o.ct)));
        } catch (err) { throw new Error('密碼不對或檔案已損毀'); }
    }
    if (typeof document === 'undefined') { if (typeof module !== 'undefined') module.exports = { matcher, buildBackup, parseBackup, fmtBytes, diffBackup, backupDue, encryptBackup, decryptBackup, isEncryptedBackup }; return; }

    const STYLES = [
        ['apple', '墨線', '#c23d17', '#f3f0e8'],
        ['neon', '霓虹', '#00b7ff', '#12142a'],
        ['paper', '紙本', '#b5532b', '#f3ead7'],
        ['forest', '森林', '#2f8f4e', '#e6f0df'],
        ['pixel', '像素', '#e63946', '#f1e5c3'],
    ];
    const MODES = [['auto', '自動'], ['light', '淺色'], ['dark', '深色']];
    const FONTS = [['s', '小', .92], ['m', '中', 1], ['l', '大', 1.12], ['xl', '特大', 1.28]];            // 字級：用 body 的 zoom 等比放大（版面會跟著重排，像瀏覽器縮放）
    const CONTRASTS = [['std', '標準'], ['high', '高對比']];
    const root = document.documentElement;
    const get = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v === null ? d : v; } catch (e) { return d; } };
    const set = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 無痕或被封鎖：這次有效就好 */ } };
    const mq = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;

    let style = get('st_style', 'apple'); if (!STYLES.some(s => s[0] === style)) style = 'apple';
    let mode = get('st_mode', 'auto'); if (!MODES.some(m => m[0] === mode)) mode = 'auto';
    let font = get('st_font', 'm'); if (!FONTS.some(f => f[0] === font)) font = 'm';
    let contrast = get('st_contrast', 'std'); if (!CONTRASTS.some(c => c[0] === contrast)) contrast = 'std';
    const fontStyle = document.createElement('style');       // 一開始就注入，避免載入後才放大造成閃一下
    fontStyle.textContent = FONTS.filter(f => f[2] !== 1).map(f => `:root[data-ui-font=${f[0]}] body{zoom:${f[2]}}:root[data-ui-font=${f[0]}] .st-bar,:root[data-ui-font=${f[0]}] .st-panel,:root[data-ui-font=${f[0]}] .st-toast{zoom:${(1 / f[2]).toFixed(4)}}`).join('');       // 右上角按鈕列、外觀面板與提示訊息不跟著放大（用反向 zoom 抵銷）
    document.head.append(fontStyle);

    function apply(notify) {
        const dark = mode === 'dark' || (mode === 'auto' && mq && mq.matches);
        root.setAttribute('data-ui-style', style);
        root.setAttribute('data-ui-mode', dark ? 'dark' : 'light');
        root.setAttribute('data-ui-font', font);
        if (contrast === 'high') root.setAttribute('data-ui-contrast', 'high'); else root.removeAttribute('data-ui-contrast');
        let meta = document.querySelector('meta[name=theme-color]');
        if (!meta) { meta = document.createElement('meta'); meta.name = 'theme-color'; document.head.append(meta); }
        requestAnimationFrame(() => { meta.content = getComputedStyle(root).getPropertyValue('--bg').trim() || '#f5f5f7'; });
        if (notify) requestAnimationFrame(() => window.dispatchEvent(new Event('st-themechange')));
    }
    apply();
    if (mq) (mq.addEventListener ? mq.addEventListener('change', () => { if (mode === 'auto') apply(true); }) : mq.addListener(() => { if (mode === 'auto') apply(true); }));

    const CSS = `
.st-bar{position:fixed;top:max(8px,env(safe-area-inset-top));right:max(10px,env(safe-area-inset-right));z-index:60;display:flex;gap:6px}
.st-bar button{width:38px;height:38px;min-height:0;padding:0;display:grid;place-items:center;font-size:17px;line-height:1;border-radius:var(--btn-radius);background:var(--card);color:var(--text);border:var(--btn-border);box-shadow:0 1px 6px rgba(0,0,0,.18),var(--btn-shadow)}
.st-bar button[aria-expanded=true]{background:var(--text);color:var(--bg)}
.st-panel{position:fixed;top:calc(max(8px,env(safe-area-inset-top)) + 46px);right:max(10px,env(safe-area-inset-right));z-index:60;width:min(300px,calc(100vw - 20px));padding:14px;background:var(--card);color:var(--text);border:var(--card-border);border-radius:var(--radius);box-shadow:0 8px 30px rgba(0,0,0,.28),var(--card-shadow);font:14px/1.4 var(--font)}
.st-panel h4{margin:0 0 8px;font:var(--head-weight) 13px/1.3 var(--head-font);color:var(--muted)}
.st-panel .st-row{display:grid;grid-template-columns:repeat(5,1fr);gap:6px;margin-bottom:14px}
.st-panel .st-row.m{grid-template-columns:repeat(3,1fr);margin-bottom:0}
.st-panel .st-row.f{grid-template-columns:repeat(4,1fr);margin-bottom:0}
.st-panel .st-row.c{grid-template-columns:repeat(2,1fr)}
.st-sw{display:grid;gap:4px;justify-items:center;padding:6px 2px;min-height:0;font-size:12px;border-radius:var(--radius-sm);background:var(--fill);color:var(--text);border:2px solid transparent}
.st-sw i{display:block;width:26px;height:26px;border-radius:50%;border:2px solid var(--line);background:linear-gradient(135deg,var(--a) 50%,var(--b) 50%)}
.st-sw[aria-pressed=true]{background:var(--fill);color:var(--text);border-color:var(--blue)}
.st-md{min-height:0;padding:8px 4px;font-size:13px;border-radius:var(--radius-sm)}
.st-help{width:min(600px,94vw);max-height:86vh;max-height:86dvh;padding:0;border:var(--card-border);border-radius:var(--radius);background:var(--card);color:var(--text);box-shadow:0 12px 40px rgba(0,0,0,.4),var(--card-shadow);font:15px/1.65 var(--font)}
.st-help::backdrop{background:rgba(0,0,0,.5)}
.st-help header{position:sticky;top:0;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:14px 16px;background:var(--card);border-bottom:1px solid var(--line)}
.st-help header b{font:var(--head-weight) 17px/1.3 var(--head-font)}
.st-help header button{width:36px;height:36px;min-height:0;padding:0;font-size:16px}
.st-help .st-body{padding:4px 18px 10px;overflow-wrap:anywhere}
.st-help h3{margin:18px 0 6px;font:var(--head-weight) 15px/1.4 var(--head-font);color:var(--blue)}
.st-help p,.st-help ul,.st-help ol{margin:6px 0}
.st-help ul,.st-help ol{padding-left:22px}
.st-help li{margin:3px 0}
.st-help .eg{margin:8px 0;padding:10px 12px;border-radius:var(--radius-sm);background:var(--fill);font-size:14px;white-space:pre-wrap}
.st-help kbd{padding:1px 6px;border-radius:5px;border:1px solid var(--line);background:var(--fill);font:12px ui-monospace,Menlo,Consolas,monospace}
.st-help footer{position:sticky;bottom:0;display:flex;justify-content:space-between;align-items:center;gap:10px;padding:12px 16px;background:var(--card);border-top:1px solid var(--line)}
@media (pointer:coarse){input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]):not([type=file]):not([type=button]):not([type=submit]):not([type=reset]):not([type=image]),select,textarea{font-size:16px!important}}
.st-toast{position:fixed;left:50%;bottom:max(18px,calc(env(safe-area-inset-bottom) + 10px));transform:translateX(-50%);z-index:70;max-width:min(92vw,460px);padding:12px 16px;border-radius:var(--radius-sm);background:var(--text);color:var(--bg);border:1px solid var(--line);font:14px/1.5 var(--font);text-align:center;animation:st-toast-in .15s ease}
@keyframes st-toast-in{from{opacity:0;transform:translate(-50%,8px)}}
.st-toast.bad{background:var(--bad);color:#fff}
.st-toast.ok{border-left:3px solid var(--ok)}
.st-toast.ok::before{content:'';display:inline-block;width:1.1em;height:1.1em;margin-right:6px;vertical-align:-.2em;background:var(--ok);-webkit-mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M3 8.5l3.2 3.2L13 4.5' fill='none' stroke='%23000' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") center/contain no-repeat;mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M3 8.5l3.2 3.2L13 4.5' fill='none' stroke='%23000' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") center/contain no-repeat}
.st-toast button{margin-left:10px;padding:4px 12px;background:transparent;color:inherit;border:1px solid currentColor;font-weight:600}
.st-data p{margin:8px 0}
.st-data .st-btns{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}
.st-enc{display:flex;gap:8px;align-items:center;font-size:14px;margin:8px 0 4px}
.st-data input[type=password]{width:100%;margin:4px 0}
.st-prev{margin:8px 0}
.st-difflist{margin:6px 0;padding-left:20px;font-size:13px;max-height:200px;overflow:auto}
.st-difflist code{font:12px ui-monospace,Menlo,Consolas,monospace;overflow-wrap:anywhere}
.st-data .st-msg{min-height:1.4em;font-size:14px;margin:8px 0 0}
.st-data .st-msg.bad{color:var(--bad)}
.st-data .st-msg.ok{color:var(--ok)}
.st-help footer label{display:flex;gap:6px;align-items:center;font-size:13px;color:var(--muted)}
@media (max-width:600px){.st-help{width:100vw;max-width:100vw;max-height:92vh;max-height:92dvh;margin:auto auto 0;border-bottom-left-radius:0;border-bottom-right-radius:0}}
.st-bar button{width:auto;min-width:44px;min-height:44px;padding:0 10px;gap:6px;display:inline-flex;align-items:center;justify-content:center;font-size:13px}
.st-help header b{font-family:var(--head-font);font-size:18px}
.st-bar svg{width:19px;height:19px;flex:none;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.st-bar .st-lb{display:none}
@media (min-width:601px){.st-bar .st-lb{display:inline}}
.st-res{position:fixed;left:50%;bottom:max(16px,calc(env(safe-area-inset-bottom) + 10px));transform:translateX(-50%);z-index:45;padding:8px 16px;min-height:0;border-radius:999px;background:var(--text);color:var(--bg);border:0;font-size:14px;box-shadow:0 2px 10px rgba(0,0,0,.3)}
@media (max-width:600px){.st-scroll{position:relative;display:flex!important;flex-wrap:nowrap!important;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch;-webkit-mask-image:linear-gradient(to right,#000 calc(100% - 28px),transparent);mask-image:linear-gradient(to right,#000 calc(100% - 28px),transparent)}.st-scroll.st-end{-webkit-mask-image:none;mask-image:none}.st-scroll::-webkit-scrollbar{display:none}.st-scroll>button{flex:none!important;white-space:nowrap}}
`;

    function el(tag, attrs, ...kids) {
        const e = document.createElement(tag);
        for (const k in attrs || {}) { if (k === 'text') e.textContent = attrs[k]; else if (k.startsWith('on')) e[k] = attrs[k]; else e.setAttribute(k, attrs[k]); }
        e.append(...kids); return e;
    }

    let panel = null, bar = null, dlg = null;
    const tpl = () => document.getElementById('help');

    function renderPanel() {
        panel.replaceChildren(
            el('h4', { text: '風格' }),
            el('div', { class: 'st-row' }, ...STYLES.map(([id, name, a, b]) => {
                const sw = el('button', { class: 'st-sw', type: 'button', 'aria-pressed': String(id === style), style: `--a:${a};--b:${b}` }, el('i'), name);
                sw.onclick = () => { style = id; set('st_style', id); apply(true); renderPanel(); };
                return sw;
            })),
            el('h4', { text: '明暗' }),
            el('div', { class: 'st-row m' }, ...MODES.map(([id, name]) => {
                const b = el('button', { class: 'st-md', type: 'button', 'aria-pressed': String(id === mode), text: name });
                b.onclick = () => { mode = id; set('st_mode', id); apply(true); renderPanel(); };
                return b;
            })),
            el('h4', { text: '字級', style: 'margin-top:14px' }),
            el('div', { class: 'st-row f' }, ...FONTS.map(([id, name]) => {
                const b = el('button', { class: 'st-md', type: 'button', 'aria-pressed': String(id === font), text: name });
                b.onclick = () => { font = id; set('st_font', id); apply(true); renderPanel(); };
                return b;
            })),
            el('h4', { text: '對比', style: 'margin-top:14px' }),
            el('div', { class: 'st-row m c' }, ...CONTRASTS.map(([id, name]) => {
                const b = el('button', { class: 'st-md', type: 'button', 'aria-pressed': String(id === contrast), text: name });
                b.onclick = () => { contrast = id; set('st_contrast', id); apply(true); renderPanel(); };
                return b;
            })),
        );
    }
    function togglePanel(force) {
        const open = force !== undefined ? force : panel.hidden;
        panel.hidden = !open; bar.querySelector('.st-theme').setAttribute('aria-expanded', String(open));
        if (open) renderPanel();
    }

    function openHelp(auto) {
        const t = tpl(); if (!t) return;
        if (!dlg) {
            dlg = el('dialog', { class: 'st-help', 'aria-labelledby': 'st-help-title' });
            dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });       // 點背景關閉
            document.body.append(dlg);
        }
        const title = (document.querySelector('h1') || document.querySelector('title') || {}).textContent || document.title;
        const close = el('button', { type: 'button', 'aria-label': '關閉說明', text: '✕' }); close.onclick = () => dlg.close();
        dlg.replaceChildren(
            el('header', null, el('b', { id: 'st-help-title', text: title.trim() + ' 使用說明' }), close),
            el('div', { class: 'st-body' }, t.content.cloneNode(true)),
            el('footer', null, el('span', { class: 'muted', style: 'font-size:13px', text: '右上角「？」可以再次開啟' })),
        );
        const seen = get('st_help_seen', {}); seen[location.pathname] = 1; set('st_help_seen', seen);
        if (!dlg.open) dlg.showModal();
        dlg.querySelector('.st-body').scrollTop = 0;
    }

    // ---------- 提示訊息 ----------
    let toastEl = null, toastTimer = 0, failedAt = 0;
    // action（選用）：{ label, onClick }（fn 也可）→ 訊息旁多一顆按鈕（如「復原」），按下後呼叫並收起提示
    function toast(msg, ms = 4000, kind = '', action = null) {
        if (!toastEl) { toastEl = el('div', { class: 'st-toast', role: 'status', 'aria-live': 'polite' }); document.body.append(toastEl); }
        toastEl.textContent = msg; toastEl.className = 'st-toast ' + kind; toastEl.hidden = false;
        const fn = action && (action.onClick || action.fn);
        if (typeof fn === 'function') {
            const b = el('button', { type: 'button', text: String(action.label || '復原') });
            b.onclick = () => { clearTimeout(toastTimer); toastEl.hidden = true; fn(); };
            toastEl.append(b);
        }
        clearTimeout(toastTimer); toastTimer = setTimeout(() => { toastEl.hidden = true; }, ms);
    }
    // 儲存失敗的標準提示（5 秒內不重複顯示）
    function storageFailed() {
        const now = Date.now(); if (now - failedAt < 5000) return; failedAt = now;
        const run = () => toast('儲存失敗：瀏覽器的儲存空間不足或被封鎖，這次的變更重新整理後可能會消失。可以先匯出備份（右上角 💾）或清掉不用的資料。', 7000, 'bad');
        if (document.body) run(); else document.addEventListener('DOMContentLoaded', run);
    }

    // ---------- 資料備份 ----------
    const metaKeys = () => { const m = document.querySelector('meta[name="st-keys"]'); return m ? m.content.split(',').map(x => x.trim()).filter(Boolean) : null; };
    let ddlg = null;
    function openData() {
        const spec = metaKeys(); if (!spec) return;
        const match = matcher(spec), all = spec.includes('*'), scope = all ? 'all' : location.pathname.split('/').slice(-2).join('/');
        if (!ddlg) { ddlg = el('dialog', { class: 'st-help st-data', 'aria-labelledby': 'st-data-title' }); ddlg.addEventListener('click', (e) => { if (e.target === ddlg) ddlg.close(); }); document.body.append(ddlg); }
        const title = all ? '全站資料備份' : ((document.querySelector('h1') || {}).textContent || document.title).trim() + ' 的資料';
        const count = () => { const b = buildBackup(match, localStorage, scope); const keys = Object.keys(b.data); return { n: keys.length, bytes: keys.reduce((a, k) => a + k.length + b.data[k].length, 0) }; };
        const msg = el('div', { class: 'st-msg', role: 'status' }), info = el('p');
        const refresh = () => { const c = count(); info.textContent = c.n ? `目前有 ${c.n} 項資料（約 ${fmtBytes(c.bytes)}）存在這個瀏覽器。` : '目前這個瀏覽器裡還沒有資料。'; };
        const say = (t, cls) => { msg.textContent = t; msg.className = 'st-msg ' + (cls || ''); };
        const file = el('input', { type: 'file', accept: '.json,application/json', hidden: '', 'aria-label': '選擇備份檔' });
        const exp = el('button', { type: 'button', class: 'primary', text: '匯出備份' });
        const imp = el('button', { type: 'button', text: '載入備份' });
        const encChk = el('input', { type: 'checkbox', id: 'st-enc-chk' }), encPw = el('input', { type: 'password', id: 'st-enc-pw', placeholder: '密碼（至少 4 個字）', autocomplete: 'new-password', enterkeyhint: 'go', 'aria-label': '備份加密密碼', hidden: '' });
        encChk.onchange = () => { encPw.hidden = !encChk.checked; if (encChk.checked) encPw.focus(); };
        const save = (body, suffix) => {
            const d = new Date(), stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
            const a = el('a', { href: URL.createObjectURL(new Blob([body], { type: 'application/json' })), download: `simple-tools-${all ? 'all' : scope.replace(/\.html$/, '').replace(/\//g, '-')}-${stamp}${suffix}.json` });
            document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        };
        encPw.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); exp.click(); } };
        exp.onclick = async () => {
            const b = buildBackup(match, localStorage, scope);
            if (!Object.keys(b.data).length) { say('目前沒有資料可以匯出。', 'bad'); return; }
            let body = JSON.stringify(b, null, 1);
            if (encChk.checked) { try { body = await encryptBackup(body, encPw.value); } catch (e) { say(e.message, 'bad'); return; } }
            save(body, encChk.checked ? '-enc' : '');
            say(`已匯出 ${Object.keys(b.data).length} 項資料${encChk.checked ? '（已加密，忘記密碼就無法還原）' : ''}。請把檔案收好，之後在新的瀏覽器「載入備份」即可還原。`, 'ok');
            if (all) try { localStorage.setItem('st_last_backup', new Date().toISOString()); } catch (e) { /* 只是提醒用的時間戳 */ }
        };
        const prev = el('div', { class: 'st-prev' });
        imp.onclick = () => file.click();
        file.onchange = async () => {
            const f = file.files[0]; file.value = ''; if (!f) return;
            if (f.size > 6000000) { say('檔案太大，不像是備份檔。', 'bad'); return; }
            const text = await f.text();
            if (!isEncryptedBackup(text)) { restore(text); return; }
            // 加密備份：先要密碼，解密成功才進入同一套差異預覽流程
            const pw = el('input', { type: 'password', placeholder: '備份密碼', autocomplete: 'current-password', enterkeyhint: 'go', 'aria-label': '備份密碼' });
            pw.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); go.click(); } };
            const go = el('button', { type: 'button', class: 'primary', text: '解密' }), no = el('button', { type: 'button', text: '取消' });
            no.onclick = () => { prev.replaceChildren(); say('已取消。'); };
            go.onclick = async () => { try { const t = await decryptBackup(text, pw.value); prev.replaceChildren(); say(''); restore(t); } catch (e) { say(e.message, 'bad'); } };
            say(''); prev.replaceChildren(el('p', { text: '這個備份有加密，請輸入密碼：' }), pw, el('div', { class: 'st-btns' }, go, no)); pw.focus();
        };
        const restore = (text) => {
            const r = parseBackup(text, match);
            if (!r.ok) { say(r.error, 'bad'); return; }
            const n = Object.keys(r.items).length;
            if (!n) { say('這個備份裡沒有屬於這裡的資料' + (r.skipped ? `（略過 ${r.skipped} 項其他工具的資料）` : '') + '。', 'bad'); return; }
            // 先列出差異（新增 / 會覆蓋 / 內容相同），確認後才寫入
            const d = diffBackup(r.items, localStorage), when = r.exportedAt ? `備份時間 ${r.exportedAt.slice(0, 16).replace('T', ' ')}` : '';
            const row = (k, t) => el('li', null, el('code', { text: k }), el('span', { class: 'muted', text: ' ' + t }));
            const MAXROWS = 12, rows = [...d.over.map(x => row(x.k, `覆蓋（${fmtBytes(x.old)} → ${fmtBytes(x.size)}）`)), ...d.add.map(x => row(x.k, `新增（${fmtBytes(x.size)}）`))];
            const go = el('button', { type: 'button', class: 'primary', text: d.over.length ? `確認載入（覆蓋 ${d.over.length} 項）` : '確認載入' }), no = el('button', { type: 'button', text: '取消' });
            const writable = d.add.length + d.over.length;
            // 有會被覆蓋的資料：先下載目前資料，才能按「確認載入」
            const pre = d.over.length ? el('button', { type: 'button', class: 'st-before', text: '先下載目前資料再載入' }) : null;
            if (pre) { go.disabled = true; pre.onclick = () => { save(JSON.stringify(buildBackup(match, localStorage, scope), null, 1), '-before-restore'); go.disabled = false; pre.textContent = '已下載目前資料，可以載入了'; }; }
            no.onclick = () => { prev.replaceChildren(); say('已取消。'); };
            go.onclick = () => {
                try { for (const [k, v] of Object.entries(r.items)) if (localStorage.getItem(k) !== v) localStorage.setItem(k, v); }
                catch (e) { say('寫入失敗（瀏覽器儲存空間不足或被封鎖）：' + e.message, 'bad'); return; }
                prev.replaceChildren(); say(`已還原 ${writable} 項資料，即將重新載入…`, 'ok'); setTimeout(() => location.reload(), 900);
            };
            say('');
            prev.replaceChildren(
                el('p', { text: `備份裡有 ${n} 項屬於這裡的資料${when ? '（' + when + '）' : ''}：新增 ${d.add.length} 項、會覆蓋 ${d.over.length} 項、內容相同 ${d.same.length} 項（不會動）。覆蓋後無法復原${r.skipped ? `；另有 ${r.skipped} 項不屬於這裡，會略過` : ''}。` }),
                rows.length ? el('ul', { class: 'st-difflist' }, ...rows.slice(0, MAXROWS), ...(rows.length > MAXROWS ? [el('li', { class: 'muted', text: `…還有 ${rows.length - MAXROWS} 項` })] : [])) : el('p', { class: 'muted', text: '所有資料都和目前相同，不需要載入。' }),
                el('div', { class: 'st-btns' }, ...(pre ? [pre] : []), ...(writable ? [go] : []), no));
        };
        const close = el('button', { type: 'button', 'aria-label': '關閉', text: '✕' }); close.onclick = () => ddlg.close();
        const done = el('button', { type: 'button', class: 'primary', text: '關閉' }); done.onclick = () => ddlg.close();
        refresh();
        ddlg.replaceChildren(
            el('header', null, el('b', { id: 'st-data-title', text: title + '：備份與還原' }), close),
            el('div', { class: 'st-body' },
                el('p', { text: all ? '這個工具箱裡每個工具各自存了資料（記帳、待辦、日記、遊戲最佳紀錄、外觀設定、我的最愛……），都只留在這個瀏覽器。這裡可以把「全部工具」的資料一次存成一個檔案，換手機、換電腦或重灌前匯出一次就好，不用一個一個工具備份（每個工具右上角的 💾 則只備份那一個工具）。' : '這個工具的資料只存在這個瀏覽器。換瀏覽器、換手機或清除網站資料之前，請先匯出備份。' }),
                info,
                el('label', { class: 'st-enc' }, encChk, ' 匯出時用密碼加密（AES-256；忘記密碼無法還原）'), encPw,
                el('div', { class: 'st-btns' }, exp, imp, file),
                msg, prev,
                el('h3', { text: '怎麼搬到新的瀏覽器？' }),
                el('ol', null, el('li', { text: '在舊的瀏覽器按「匯出備份」，得到一個 .json 檔。' }), el('li', { text: '把檔案傳到新的裝置（雲端硬碟、通訊軟體、隨身碟都可以）。' }), el('li', { text: '在新的瀏覽器開同一個頁面，按「載入備份」選那個檔案。' })),
                el('p', { class: 'muted', style: 'font-size:13px', text: '備份檔是純文字，裡面可能有你的個人紀錄，請自己保管。載入時只會寫入屬於這裡的資料。' })),
            el('footer', null, el('span'), done));
        if (!ddlg.open) ddlg.showModal();
    }

    const DISCLAIMERS = {
        health: '僅供一般參考，不構成醫療或專業建議；本站不對使用結果負責，身體不適請就醫或諮詢專業人員。',
        food: '僅供一般參考，食品安全與營養請以官方公告與專業人員建議為準；本站不對使用結果負責。',
        pet: '僅供一般參考，不構成獸醫建議；本站不對使用結果負責，寵物不適請就醫。',
        finance: '僅供試算參考，不構成財務、稅務或投資建議；實際金額以官方與金融機構為準，本站不對使用結果負責。',
        travel: '規定與數值可能變動，僅供參考，請以官方公告為準；本站不對使用結果負責。',
        craft: '僅供一般參考，操作與配方請自行確認安全；本站不對使用結果負責。',
        general: '僅供一般參考，數值多為經驗值或粗估；本站不對使用結果負責。',
        life: '僅供一般參考，不構成醫療、獸醫或法律建議；緊急狀況請就醫、撥打 119，遇詐騙請撥 165；本站不對使用結果負責。',
    };
    const ICON = {
        save: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/></svg>',
        home: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11l8-7 8 7v9H4z"/><path d="M10 20v-6h4v6"/></svg>',
        help: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17h.01"/></svg>',
        theme: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18c1.2 0 1.8-.8 1.5-1.8-.3-1 .3-1.9 1.4-1.9H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7.5" r="1"/><circle cx="14.5" cy="7.5" r="1"/></svg>',
    };

    // 多分頁頁面：6 個以上的分頁鈕在手機改成單列橫向捲動，並把目前分頁捲到可見處；結果在螢幕下方時浮出「↓ 看結果」
    let rb = null, rh = null, tick = 0;
    function enhance() {
        tick = 0;
        document.querySelectorAll('.tabs,.chips,#tabs,[role=tablist]').forEach((t) => {
            const many = t.querySelectorAll(':scope>button').length >= 6;
            t.classList.toggle('st-scroll', many);
            if (many && !t._stEnd) { t._stEnd = () => t.classList.toggle('st-end', t.scrollLeft + t.clientWidth >= t.scrollWidth - 2); t.addEventListener('scroll', t._stEnd, { passive: true }); }
            const a = many && t.querySelector(':scope>button[aria-pressed=true],:scope>button[aria-selected=true],:scope>button.on,:scope>button.active,:scope>button.sel');
            if (a && a !== t._stA && t.scrollWidth > t.clientWidth) { t._stA = a; const want = a.offsetLeft - (t.clientWidth - a.offsetWidth) / 2; if (Math.abs(t.scrollLeft - want) > 8) t.scrollLeft = want; }
            if (!a) t._stA = null;
            if (t._stEnd) t._stEnd();
        });
        const h = matchMedia('(max-width:600px)').matches && [...document.querySelectorAll('h2')].find((x) => /^(計算)?結果$/.test(x.textContent.trim()) && x.offsetParent);
        if (h && !rb) { rb = el('button', { type: 'button', class: 'st-res', text: '↓ 看結果' }); rb.onclick = () => rh && rh.scrollIntoView({ behavior: 'smooth', block: 'start' }); document.body.append(rb); }
        rh = h || null;
        document.querySelectorAll('h2').forEach((x) => { if (/^(計算)?結果$/.test(x.textContent.trim())) { const c = x.closest('.card'); if (c) c.classList.add('st-result'); } });
        document.querySelectorAll('.wrap>.card#out').forEach((c) => c.classList.add('st-result'));       // 計算機的結果卡沒有「結果」標題時用 id=out
        if (rb) rb.hidden = !h || h.getBoundingClientRect().top < innerHeight - 140;
    }
    // 記住目前分頁（sessionStorage，只在這個瀏覽器分頁內有效；頁面自己已用 localStorage 還原到別的分頁時不覆蓋）：點分頁鈕記索引，重新載入時若目前是第 1 個分頁就點回去
    const TABSEL = '.tabs,#tabs,[role=tablist]', tabKey = 'st_tab:' + location.pathname;
    const tabsOf = () => [...document.querySelectorAll(TABSEL)];
    const tabMem = () => { try { const o = JSON.parse(sessionStorage.getItem(tabKey)); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch (e) { return {}; } };
    function restoreTabs() {
        const mem = tabMem(), ON = ':scope>button[aria-pressed=true],:scope>button[aria-selected=true],:scope>button.on,:scope>button.active,:scope>button.sel';
        tabsOf().forEach((t, ci) => {
            const bs = [...t.querySelectorAll(':scope>button')], i = mem[ci];
            if (!Number.isInteger(i) || i < 1 || i >= bs.length) return;
            const a = t.querySelector(ON);
            if (!a || a === bs[0]) bs[i].click();         // 頁面自己已還原到別的分頁（如 localStorage）就不動
        });
    }
    function trackTabs() {
        document.addEventListener('click', (e) => {
            const rb = e.target.closest && e.target.closest('button'); if (rb && /重設|重置|清除全部|全部清除|reset/i.test(rb.textContent + (rb.id || ''))) { try { sessionStorage.removeItem(tabKey); } catch (err) { /* ignore */ } }   // 「重設」會清資料並重載：要回到預設分頁，不要被記住的分頁拉回去
            const b = e.target.closest && e.target.closest('.tabs>button,#tabs>button,[role=tablist]>button'); if (!b) return;
            const t = b.parentElement, ci = tabsOf().indexOf(t), i = [...t.querySelectorAll(':scope>button')].indexOf(b);
            if (ci < 0 || i < 0) return;
            try { const m = tabMem(); m[ci] = i; sessionStorage.setItem(tabKey, JSON.stringify(m)); } catch (err) { /* 沒有也只是不記住 */ }
        }, true);
        const go = () => requestAnimationFrame(restoreTabs);
        if (document.readyState === 'complete') go(); else addEventListener('load', go);
    }
    const later = () => { if (!tick) tick = requestAnimationFrame(enhance); };

    function init() {
        const s = document.createElement('style'); s.textContent = CSS; document.head.append(s);
        const themed = !!getComputedStyle(root).getPropertyValue('--card').trim();      // 沒用 theme.css 的頁面（楓之谷風格等）只提供說明按鈕
        if (!themed) s.textContent += '.st-bar,.st-panel,.st-help{--card:#fff;--text:#1d1d1f;--muted:#6e6e73;--fill:rgba(118,118,128,.14);--line:rgba(0,0,0,.12);--blue:#0071e3;--on-blue:#fff;--bg:#f5f5f7;--radius:16px;--radius-sm:10px;--btn-radius:980px;--font:system-ui,sans-serif;--head-font:system-ui,sans-serif;--head-weight:700}.st-help .primary{background:var(--blue);color:#fff}';
        bar = el('div', { class: 'st-bar' });
        // 所有工具頁：固定在右上角按鈕列最前面的「工具箱」鈕（頁面內的「‹ 工具箱」連結會隨頁面捲走）；首頁自己不需要，偽裝用的頁面可加 <meta name="st-home" content="off"> 關掉
        if (CHROME_SRC && !document.querySelector('#q[type=search]') && !document.querySelector('meta[name=st-home][content=off]')) {
            const hb = el('button', { type: 'button', class: 'st-homebtn', 'aria-label': '回工具箱', title: '回工具箱' }); hb.innerHTML = ICON.home + '<span class="st-lb">工具箱</span>';
            hb.onclick = () => { location.href = new URL('../../index.html', CHROME_SRC).href; }; bar.append(hb);
            if (themed) root.classList.add('st-hashome');       // 頁內重複的「‹ 工具箱」連結改由 theme.css 收掉（只留固定的這一顆）
        }
        if (metaKeys()) { const d = el('button', { type: 'button', class: 'st-databtn', 'aria-label': '資料備份與還原', title: '資料備份與還原' }); d.innerHTML = ICON.save + '<span class="st-lb">備份</span>'; d.onclick = () => openData(); bar.append(d); }
        if (!root.lang) root.lang = 'zh-TW';
        // 圖示：頁面沒宣告就補上（全站同一組），不然瀏覽器分頁會是空白地球
        if (CHROME_SRC) {
            const has = (rel) => !!document.querySelector(`link[rel~="${rel}"]`), hasIcon = has('icon'), hasTouch = has('apple-touch-icon');    // 進來時各判斷一次（注入第一個之後不能再算「已經有」）
            const ic = (rel, file, extra) => { const l = document.createElement('link'); l.rel = rel; l.href = new URL('../../' + file, CHROME_SRC).href; Object.assign(l, extra || {}); document.head.append(l); };
            if (!hasIcon) { ic('icon', 'assets/icons/favicon.svg', { type: 'image/svg+xml' }); ic('icon', 'assets/icons/favicon-32.png', { type: 'image/png' }); }
            if (!hasTouch) ic('apple-touch-icon', 'assets/icons/apple-touch-icon.png');
        }
        // 免責聲明：頁面加 <meta name="st-disclaimer" content="health|food|pet|finance|travel|craft">，頁尾統一顯示「僅供參考、本站不負責」（health|food|pet|finance|travel|craft|general）
        const dm = document.querySelector('meta[name=st-disclaimer]'), dt = dm && DISCLAIMERS[dm.content.trim()];
        if (dt) document.querySelector('.wrap, main, body').append(el('p', { class: 'note st-disc', text: dt }));
        if (tpl()) { const h = el('button', { type: 'button', class: 'st-helpbtn', 'aria-label': '使用說明', title: '使用說明' }); h.innerHTML = ICON.help + '<span class="st-lb">說明</span>'; h.onclick = () => openHelp(false); bar.append(h); }
        const th = el('button', { type: 'button', class: 'st-theme', 'aria-label': '外觀：風格與明暗', title: '外觀', 'aria-expanded': 'false' }); th.innerHTML = ICON.theme + '<span class="st-lb">外觀</span>'; th.onclick = () => togglePanel();
        if (themed) bar.append(th);
        panel = el('div', { class: 'st-panel', hidden: '' });
        document.body.append(bar, panel);
        document.addEventListener('click', (e) => { if (!panel.hidden && !panel.contains(e.target) && !th.contains(e.target)) togglePanel(false); });
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) togglePanel(false); });
        // 快速搜尋：在工具頁按 Ctrl/Cmd+K 回到首頁並聚焦搜尋框（首頁自己處理這個快捷鍵）
        if (!document.querySelector('#q[type=search]') && CHROME_SRC) addEventListener('keydown', (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); try { sessionStorage.setItem('st_focus_search', '1'); } catch (err) { /* 沒有也只是不自動聚焦 */ } location.href = new URL('../../index.html', CHROME_SRC).href; }
        });
        if (!document.querySelector('#q[type=search]')) trackTabs();
        // 桌機欄寬只用 560 / 760 / 1040 三種（theme.css 的 --wrap-x），換頁時標題左緣只有 3 個位置
        const ww = parseFloat(getComputedStyle(root).getPropertyValue('--wrap-w')); if (ww > 0) root.style.setProperty('--wrap-x', (ww <= 600 ? 560 : ww <= 800 ? 760 : 1040) + 'px');
        // 勾選框變動時給一下短動效（theme.css 的 st-pop）
        document.addEventListener('change', (e) => { const t = e.target; if (t && t.matches && t.matches('input[type=checkbox]')) { t.classList.remove('st-pop'); void t.offsetWidth; t.classList.add('st-pop'); } });
        new MutationObserver(later).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-selected', 'class'] });
        addEventListener('scroll', later, { passive: true }); addEventListener('resize', later); later();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

    window.Chrome = { STYLES, MODES, openHelp, openData, backupDue, diffBackup, toast, storageFailed, matcher, buildBackup, parseBackup, get style() { return style; }, get mode() { return mode; }, setStyle(v) { style = v; set('st_style', v); apply(true); }, setMode(v) { mode = v; set('st_mode', v); apply(true); }, setFont(v) { if (FONTS.some(f => f[0] === v)) { font = v; set('st_font', v); apply(true); } }, setContrast(v) { if (CONTRASTS.some(c => c[0] === v)) { contrast = v; set('st_contrast', v); apply(true); } } };
})();
