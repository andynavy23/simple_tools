// 連線頁共用能力（shared/js/p2p-room.js 的 enhance）：暱稱記住、邀請落地、系統分享、訪客重新整理自動重連、
// 房主保留棋局（黑白棋 / 五子棋）、離開前確認、房主離開不 alert 不重載、五子棋被拒絕內嵌提示。假 PeerJS（BroadcastChannel）。
import assert from 'assert';
import { launchEdge, pageUrl } from './lib.mjs';

const FAKE = () => {
    const bc = new BroadcastChannel('fakepeer-enh'), peers = new Map();
    class Em { constructor() { this.h = {}; } on(e, f) { (this.h[e] = this.h[e] || []).push(f); return this; } emit(e, ...a) { (this.h[e] || []).slice().forEach(f => f(...a)); } }
    class Conn extends Em {
        constructor(owner, remote, cid) { super(); this.owner = owner; this.peer = remote; this.cid = cid; this.open = false; }
        send(d) { if (!this.open) throw new Error('closed'); bc.postMessage({ k: 'd', to: this.peer, from: this.owner.id, cid: this.cid, d: JSON.parse(JSON.stringify(d)) }); }
        close() { if (!this.open) return; this.open = false; bc.postMessage({ k: 'c', to: this.peer, from: this.owner.id, cid: this.cid }); this.emit('close'); }
    }
    class Peer extends Em {
        constructor() { super(); this.id = 'p' + Math.random().toString(36).slice(2, 9); this.conns = new Map(); peers.set(this.id, this); setTimeout(() => this.emit('open', this.id), 0); }
        connect(id) { const cid = Math.random().toString(36).slice(2), c = new Conn(this, id, cid); this.conns.set(cid, c); bc.postMessage({ k: 'conn', to: id, from: this.id, cid }); return c; }
        destroy() { this.conns.forEach(c => c.close()); peers.delete(this.id); }
    }
    bc.onmessage = (ev) => {
        const m = ev.data, p = peers.get(m.to); if (!p) return;
        if (m.k === 'conn') { const c = new Conn(p, m.from, m.cid); c.open = true; p.conns.set(m.cid, c); bc.postMessage({ k: 'ack', to: m.from, from: p.id, cid: m.cid }); p.emit('connection', c); setTimeout(() => c.emit('open'), 0); }
        else if (m.k === 'ack') { const c = p.conns.get(m.cid); if (c) { c.open = true; c.emit('open'); } }
        else if (m.k === 'd') { const c = p.conns.get(m.cid); if (c) c.emit('data', m.d); }
        else if (m.k === 'c') { const c = p.conns.get(m.cid); if (c && c.open) { c.open = false; c.emit('close'); } }
    };
    window.Peer = Peer;
    navigator.share = (d) => { window.__shared = d; return Promise.resolve(); };
};
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms, what) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return; await sleep(40); } throw new Error('逾時：' + what); };
const ev = (page, fn, ...a) => page.evaluate(fn, ...a);
const click = (page, sel) => ev(page, (s) => document.querySelector(s).click(), sel);
const fill = (page, sel, v) => ev(page, (s, v) => { document.querySelector(s).value = v; }, sel, v);

const browser = await launchEdge();
const dialogs = [];
const open = async (rel, hash = 'a') => {
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    page.on('pageerror', e => { throw new Error('頁面例外：' + e.message); });
    page.on('dialog', d => { dialogs.push(d.message()); d.dismiss().catch(() => { }); });
    await page.evaluateOnNewDocument(`(${FAKE.toString()})()`);
    await page.goto(pageUrl(rel) + '#' + hash, { waitUntil: 'load' });
    return page;
};
try {
    // ---------- 黑白棋：暱稱記住 / 分享 / 邀請落地 / 自動重連 / 保留棋局 / 離開確認 / 房主離開 ----------
    const REL = 'mini-games/othello.html';
    const host = await open(REL);
    assert.strictEqual(await ev(host, () => document.querySelector('#nick').value), '', '全新環境暱稱欄應為空');
    await fill(host, '#nick', 'alice'); await click(host, '#host');
    await until(() => ev(host, () => !document.querySelector('#game').hidden && hostId), 5000, '房主建房');
    assert.strictEqual(await ev(host, () => localStorage.getItem('st_nick')), '"alice"');
    const hostId = await ev(host, () => hostId);

    // 分享鈕（有 navigator.share 才出現）：url 為邀請連結
    await until(() => ev(host, () => { const b = document.querySelector('#copy + button'); return b && !b.hidden && b.textContent === '分享'; }), 3000, '分享鈕');
    await ev(host, () => document.querySelector('#copy + button').click());
    const shared = await ev(host, () => ({ s: window.__shared, link: P2PRoom.inviteLink(hostId) }));
    assert.strictEqual(shared.s.url, shared.link); assert.ok(shared.s.title.includes('黑白棋'));

    // 暱稱預填 + 壞資料忽略
    const probe = await open(REL);
    assert.strictEqual(await ev(probe, () => document.querySelector('#nick').value), 'alice', '暱稱應自動帶入');
    for (const bad of ['123', '"a b"', '"' + 'x'.repeat(40) + '"', '{"a":1}', 'null']) {
        await ev(probe, (v) => localStorage.setItem('st_nick', v), bad);
        await probe.reload({ waitUntil: 'load' });
        assert.strictEqual(await ev(probe, () => document.querySelector('#nick').value), '', '壞暱稱資料應被忽略：' + bad);
    }
    // 清空暱稱欄後按連線鈕即移除該鍵
    await ev(probe, () => localStorage.setItem('st_nick', '"alice"'));
    await probe.reload({ waitUntil: 'load' });
    await fill(probe, '#nick', ''); await click(probe, '#join');
    assert.strictEqual(await ev(probe, () => localStorage.getItem('st_nick')), null, '清空後應移除 st_nick');
    await probe.close();

    // 邀請落地：390×844 帶 #房號 → 暱稱欄被聚焦、提示、加入鈕在視窗內
    const guest = await open(REL, hostId);
    const land = await ev(guest, () => ({ active: document.activeElement && document.activeElement.id, tip: document.body.textContent.includes('朋友邀你加入房間'), top: document.querySelector('#join').getBoundingClientRect().top }));
    assert.strictEqual(land.active, 'nick'); assert.ok(land.tip, '要有邀請提示'); assert.ok(land.top < 700, '加入鈕 top=' + land.top);
    await fill(guest, '#nick', 'bob'); await click(guest, '#join');
    await until(() => ev(guest, () => mode === 'guest' && S), 5000, '訪客加入');

    // 房主下一步，訪客同步
    await ev(host, () => document.querySelectorAll('#board > *')[2 * 8 + 3].click());
    const boardOf = (p) => ev(p, () => JSON.stringify(S.board));
    await until(async () => (await boardOf(guest)) === (await boardOf(host)) && (await ev(guest, () => S.turn)) === 2, 4000, '訪客收到盤面');
    const before = await boardOf(host);

    // 訪客重新整理：不點任何東西就回到同一房間，盤面相同；房主盤面步數不變
    await guest.reload({ waitUntil: 'load' });
    await until(() => ev(guest, () => mode === 'guest' && S), 6000, '自動重連');
    assert.strictEqual(await ev(guest, () => location.hash), '#' + hostId);
    assert.ok(await ev(guest, () => sessionStorage.getItem('p2p_conn')));
    await until(async () => (await boardOf(guest)) === before, 4000, '訪客盤面相同');
    assert.strictEqual(await boardOf(host), before, '房主盤面不應重置');

    // 對手斷線：房主顯示等待、保留盤面，且有「放棄等待」
    await ev(guest, () => room.destroy());
    await until(() => ev(host, () => document.querySelector('#status').textContent.includes('對手斷線')), 4000, '房主顯示斷線等待');
    assert.strictEqual(await boardOf(host), before);
    assert.strictEqual(await ev(host, () => document.querySelector('#again').hidden), false);
    assert.ok((await ev(host, () => document.querySelector('#again').textContent)).includes('放棄等待'));
    await guest.close();
    const guest2 = await open(REL, hostId);
    await fill(guest2, '#nick', 'bob'); await click(guest2, '#join');
    await until(() => ev(guest2, () => mode === 'guest' && S), 5000, '同暱稱回來');
    assert.strictEqual(await boardOf(host), before, '同暱稱回來應沿用盤面');
    await until(async () => (await boardOf(guest2)) === before, 4000, '回來者收到相同盤面');

    // 離開鈕：對局中先確認（取消仍在盤面），接受後回主選單且不再自動加入
    dialogs.length = 0;
    await click(guest2, '#leave'); await sleep(200);
    assert.ok(dialogs.length === 1 && dialogs[0].includes('結束這一局'), '應跳出離開確認');
    assert.strictEqual(await ev(guest2, () => document.querySelector('#game').hidden), false, '取消後盤面仍在');
    guest2.removeAllListeners('dialog'); guest2.on('dialog', d => d.accept());
    await Promise.all([guest2.waitForNavigation({ waitUntil: 'load' }), click(guest2, '#leave')]);
    await sleep(800);
    assert.strictEqual(await ev(guest2, () => [document.querySelector('#menu').hidden, String(sessionStorage.getItem('p2p_conn'))].join('|')), 'false|null', '離開後 reload 不應自動加入');

    // 房主離開：訪客不跳 alert、不重載、暱稱保留、netMsg 有字、回主選單
    guest2.removeAllListeners('dialog'); guest2.on('dialog', d => { dialogs.push(d.message()); d.dismiss().catch(() => { }); });
    await fill(guest2, '#nick', 'bob'); await click(guest2, '#join');
    await until(() => ev(guest2, () => mode === 'guest' && S), 5000, '再次加入');
    dialogs.length = 0; await ev(guest2, () => { window.__marker = 1; });
    await ev(host, () => room.destroy());
    await until(() => ev(guest2, () => mode === 'menu'), 4000, '回主選單');
    const gone = await ev(guest2, () => ({ marker: window.__marker, nick: document.querySelector('#nick').value, msg: document.querySelector('#netMsg').textContent, menu: !document.querySelector('#menu').hidden }));
    assert.deepStrictEqual([gone.marker, gone.nick, gone.menu, gone.msg.includes('房主已離開'), dialogs.length], [1, 'bob', true, true, 0]);
    await guest2.close(); await host.close();

    // ---------- 五子棋：被拒絕內嵌提示、房主保留棋局 ----------
    const GB = 'mini-games/gobang.html';
    await ev(await open(GB), () => localStorage.removeItem('st_nick'));
    const gh = await open(GB);
    await fill(gh, '#nick-input', 'alice'); await click(gh, '#btn-save-nick'); await click(gh, '#btn-host');
    await until(() => ev(gh, () => !!p2pId), 5000, '五子棋建房');
    const gid = await ev(gh, () => p2pId);
    assert.strictEqual(await ev(gh, () => localStorage.getItem('st_nick')), '"alice"');
    // 同暱稱第二次加入：被拒、不重載、欄位保留、出現提示
    const gdup = await open(GB, gid);
    assert.strictEqual(await ev(gdup, () => document.querySelector('#nick-input').value), 'alice');
    await ev(gdup, () => { window.__marker = 1; }); dialogs.length = 0;
    await click(gdup, '#btn-save-nick'); await click(gdup, '#btn-join');
    await until(() => ev(gdup, () => document.querySelector('#net-msg').textContent.includes('暱稱已有人使用')), 5000, '被拒提示');
    assert.deepStrictEqual(await ev(gdup, () => [window.__marker, document.querySelector('#join-id').value]), [1, gid]);
    assert.strictEqual(dialogs.length, 0, '不應有 alert');
    await gdup.close();
    // 正常加入、下一步、訪客重新整理後自動重連並同步棋局
    const gg = await open(GB, gid);
    await fill(gg, '#nick-input', 'bob'); await click(gg, '#btn-save-nick'); await click(gg, '#btn-join');
    await until(() => ev(gg, () => myColor === 'white'), 5000, '五子棋加入');
    await until(() => ev(gh, () => gameActive), 3000, '五子棋開局');
    await ev(gh, () => { handleCellClick(7, 7); if (pending) confirmPending(); });
    const gboard = (p) => ev(p, () => JSON.stringify(board));
    await until(async () => (await gboard(gg)) === (await gboard(gh)) && (await ev(gg, () => turn)) === 'white', 4000, '五子棋同步');
    const gb = await gboard(gh);
    await gg.reload({ waitUntil: 'load' });
    await until(() => ev(gg, () => myColor === 'white'), 6000, '五子棋自動重連');
    await until(async () => (await gboard(gg)) === gb, 4000, '五子棋重連後盤面相同');
    assert.strictEqual(await gboard(gh), gb, '房主棋局不重置');
    assert.deepStrictEqual(await ev(gg, () => [turn, gameActive]), ['white', true]);
    await gg.close(); await gh.close();
    console.log('p2p-enhance ok');
} finally {
    await browser.close();
}
