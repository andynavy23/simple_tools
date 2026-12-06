/* 房主制 P2P 房間（PeerJS）
 *
 * 模型：一位房主 + 數位成員。成員只和房主連線；遊戲狀態與規則由各工具自己在房主端處理。
 * 本模組負責「連線層」：建房、加入、暱稱驗證、拒絕、名單、斷線、踢人、只信任房主、逾時、錯誤說明。
 * 工具之間傳的訊息（任意可序列化資料）原樣轉送，不做任何格式規定。
 *
 * 使用：<script src="../shared/js/p2p-room.js"></script>（PeerJS 由本檔自動載入 shared/js/vendor/peerjs.min.js，失敗才退回 unpkg）
 *
 * // 房主
 * const room = P2PRoom.host({
 *     nick, maxPlayers: 4, keepSlots: false,
 *     onReady(room) {},                  // 房間建立完成，room.id 即房號
 *     canJoin(nick, data) { return '遊戲已開始'; },  // 可選：回傳字串 = 拒絕理由
 *     onJoin(player, info) {},           // info.rejoined：同暱稱的離線者回到原槽位
 *     onLeave(player) {},
 *     onMessage(player, data) {},        // 成員送來的訊息（已確認是名單內的人）
 *     onError(err, message) {},
 * });
 * room.broadcast(data); room.sendTo(index, data); room.kick(index, reason); room.prune(); room.destroy();
 *
 * // 成員
 * const room = P2PRoom.join(roomId, {
 *     nick, data,                         // data：加入時附帶給房主的資料（例如偏好顏色）
 *     onJoined(room) {}, onRoster(players, myIndex) {}, onMessage(data) {},
 *     onRejected(reason) {}, onClose({ kicked, reason }) {}, onError(err, message) {},
 * });
 * room.send(data); room.destroy();
 *
 * room.peerId：自己的 peer id（成員端用來在名單 / 狀態中辨識自己）。
 * players：[{ index, nick, connected, peerId, data }]，index 0 永遠是房主。
 * keepSlots=false：成員離開就從名單移除（後面的人 index 會前移）；
 * keepSlots=true ：只標記 connected=false，槽位保留給同暱稱者或下一位加入者（index 不變）。
 */
(function (root) {
    'use strict';

    const P2P_SRC = typeof document !== 'undefined' && document.currentScript ? document.currentScript.src : '';
    const PEERJS_URLS = [...(P2P_SRC ? [new URL('vendor/peerjs.min.js', P2P_SRC).href] : []), 'https://unpkg.com/peerjs@1.5.2/dist/peerjs.min.js'];   // 先本地，失敗才退回 CDN
    const ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];
    const JOIN_TIMEOUT_MS = 10000;
    const NICK_RE = /^[a-zA-Z0-9一-龥]+$/;

    const validNick = (n, max = 10) => typeof n === 'string' && n.length >= 1 && n.length <= max && NICK_RE.test(n);

    let peerLoader = null;
    function loadPeer() {
        if (root.Peer) return Promise.resolve(root.Peer);
        if (!peerLoader) {
            peerLoader = new Promise((resolve, reject) => {
                const tryLoad = (i) => {
                    const s = document.createElement('script');
                    s.src = PEERJS_URLS[i];
                    s.onload = () => resolve(root.Peer);
                    s.onerror = () => { s.remove(); if (i + 1 < PEERJS_URLS.length) tryLoad(i + 1); else { peerLoader = null; reject({ type: 'load-failed' }); } };
                    document.head.append(s);
                };
                tryLoad(0);
            });
        }
        return peerLoader;
    }

    function explain(err) {
        switch (err && err.type) {
            case 'peer-unavailable': return '找不到這個房號，請確認後再試';
            case 'timeout': return '連線逾時，請確認房號與網路後再試';
            case 'load-failed': return '無法載入連線元件（PeerJS），請確認網路後重新整理';
            case 'bad-nick': return '暱稱格式錯誤';
            case 'network': case 'server-error': case 'socket-error': case 'socket-closed':
                return '無法連上連線伺服器，請檢查網路';
            default: return `連線失敗（${(err && err.type) || 'unknown'}），請再試一次`;
        }
    }

    // 頁面離開時主動關閉連線，對方才能立刻偵測到斷線（否則要等 WebRTC 逾時，約數十秒）
    function closeOnLeave(getPeer) {
        if (typeof root.addEventListener !== 'function') return;
        root.addEventListener('pagehide', () => { try { const p = getPeer(); if (p) p.destroy(); } catch (e) { } });
    }

    const call = (fn, ...args) => { if (typeof fn === 'function') { try { fn(...args); } catch (e) { console.error('P2PRoom handler', e); } } };   // 成員送畸形資料造成處理函式丟例外時，不讓連線層壞掉
    const trySend = (conn, msg) => { try { if (conn && conn.open !== false) conn.send(msg); } catch (e) { /* 對方已斷線 */ } };
    const roster = (players) => players.map(p => ({ index: p.index, nick: p.nick, connected: p.connected }));

    // 網址 #房號 → 房號；沒有則回傳空字串
    function roomFromUrl() {
        return (root.location && root.location.hash || '').replace(/^#/, '');
    }
    function inviteLink(id) {
        const l = root.location;
        return `${l.origin}${l.pathname}#${id}`;
    }

    // ---------------- 房主 ----------------
    function host(opts) {
        const o = { maxPlayers: 8, maxNick: 10, keepSlots: false, ...opts };
        const players = [];
        const conns = new Map(); // peerId -> DataConnection
        let peer = null, destroyed = false;
        const byPeer = (id) => players.find(p => p.peerId === id);
        const reindex = () => players.forEach((p, i) => { p.index = i; });

        const room = {
            id: null, peerId: null, isHost: true, myIndex: 0, players, keepSlots: o.keepSlots,
            broadcast(data, except = -1) {
                players.forEach(p => { if (p.index !== 0 && p.connected && p.index !== except) trySend(conns.get(p.peerId), { _r: 'APP', d: data }); });
            },
            sendTo(index, data) {
                const p = players[index];
                if (p && index !== 0 && p.connected) trySend(conns.get(p.peerId), { _r: 'APP', d: data });
            },
            kick(index, reason = '你已被房主移出房間') {
                const p = players[index];
                if (!p || index === 0 || !p.connected) return;
                const c = conns.get(p.peerId);
                trySend(c, { _r: 'KICK', reason });
                setTimeout(() => { try { c.close(); } catch (e) { } }, 200);
            },
            // 移除已離線的成員並重新編號（keepSlots=true 時離線槽位會一直保留，需要時呼叫，例如重賽前）
            prune() {
                for (let i = players.length - 1; i > 0; i--) if (!players[i].connected) players.splice(i, 1);
                reindex();
                pushRoster();
            },
            destroy() { destroyed = true; if (peer) peer.destroy(); },
        };

        const pushRoster = () => {
            const r = roster(players);
            players.forEach(p => { if (p.index !== 0 && p.connected) trySend(conns.get(p.peerId), { _r: 'ROSTER', players: r, index: p.index }); });
        };

        function handleJoin(conn, msg) {
            if (byPeer(conn.peer) && byPeer(conn.peer).connected) return;
            const reject = (reason) => { trySend(conn, { _r: 'REJECT', reason }); setTimeout(() => { try { conn.close(); } catch (e) { } }, 300); };
            if (!validNick(msg.nick, o.maxNick)) return reject('暱稱格式錯誤');
            if (players.some(p => p.connected && p.nick === msg.nick)) return reject('暱稱已有人使用');

            // 同暱稱的離線者優先回到原槽位；其次（keepSlots）任何離線槽位；否則新增
            let slot = players.find(p => !p.connected && p.nick === msg.nick);
            const rejoined = !!slot;
            if (!slot && room.keepSlots) slot = players.find(p => !p.connected && p.index !== 0);
            if (!slot && players.length >= o.maxPlayers) return reject('房間已滿');
            const why = o.canJoin && o.canJoin(msg.nick, msg.data);
            if (typeof why === 'string' && why) return reject(why);

            if (slot) { slot.nick = msg.nick; slot.peerId = conn.peer; slot.connected = true; slot.data = msg.data; }
            else { slot = { index: players.length, nick: msg.nick, peerId: conn.peer, connected: true, data: msg.data }; players.push(slot); }
            conns.set(conn.peer, conn);
            trySend(conn, { _r: 'WELCOME', index: slot.index, players: roster(players) });
            call(o.onJoin, slot, { rejoined });
            pushRoster();
        }

        function handleClose(conn) {
            const p = byPeer(conn.peer);
            if (!p || !p.connected || conns.get(conn.peer) !== conn) return;
            conns.delete(conn.peer);
            if (room.keepSlots) p.connected = false;
            else { players.splice(p.index, 1); reindex(); p.connected = false; }
            call(o.onLeave, p);
            pushRoster();
        }

        const fail = (err) => { if (!destroyed) call(o.onError, err, explain(err)); };

        if (!validNick(o.nick, o.maxNick)) { setTimeout(() => fail({ type: 'bad-nick' }), 0); return room; }
        loadPeer().then((Peer) => {
            if (destroyed) return;
            peer = new Peer({ debug: 1, config: { iceServers: ICE } });
            closeOnLeave(() => peer);
            peer.on('open', (id) => {
                room.id = id; room.peerId = id; hostIdNow = id;
                players.push({ index: 0, nick: o.nick, peerId: id, connected: true, data: o.data });
                call(o.onReady, room);
            });
            peer.on('connection', (conn) => {
                conn.on('data', (msg) => {
                    if (!msg || typeof msg !== 'object') return;
                    if (msg._r === 'JOIN') return handleJoin(conn, msg);
                    const p = byPeer(conn.peer);
                    if (!p || !p.connected || conns.get(conn.peer) !== conn) return; // 未加入者不可送任何訊息
                    if (msg._r === 'APP') call(o.onMessage, p, msg.d);
                });
                conn.on('close', () => handleClose(conn));
            });
            peer.on('error', fail);
        }).catch(fail);
        return room;
    }

    // ---------------- 成員 ----------------
    function join(id, opts) {
        const o = { maxNick: 10, timeoutMs: JOIN_TIMEOUT_MS, ...opts };
        if (resumeOn) {      // 見 enhance({ resume })：記住房間讓重新整理後自動重連
            const { onJoined, onRejected, onError, onClose } = o;
            o.onJoined = (r) => { sess.set({ id, nick: o.nick }); try { if (root.location.hash !== '#' + id) root.history.replaceState(null, '', '#' + id); } catch (e) { } call(onJoined, r); };
            o.onRejected = (...a) => { sess.clear(); call(onRejected, ...a); };
            o.onError = (...a) => { sess.clear(); call(onError, ...a); };
            o.onClose = (info) => { if (info && info.kicked) sess.clear(); call(onClose, info); };
        }
        let peer = null, conn = null, timer = null, destroyed = false, kicked = null;
        const room = {
            id, isHost: false, myIndex: -1, players: [], joined: false, peerId: null,
            send(data) { if (room.joined) trySend(conn, { _r: 'APP', d: data }); },
            destroy() { destroyed = true; clearTimeout(timer); if (peer) peer.destroy(); },
        };
        const fail = (err) => {
            if (destroyed || room.joined) return;
            clearTimeout(timer);
            room.destroy();
            call(o.onError, err, explain(err));
        };

        if (!validNick(o.nick, o.maxNick)) { setTimeout(() => fail({ type: 'bad-nick' }), 0); return room; }
        if (!id) { setTimeout(() => fail({ type: 'peer-unavailable' }), 0); return room; }

        loadPeer().then((Peer) => {
            if (destroyed) return;
            peer = new Peer({ debug: 1, config: { iceServers: ICE } });
            closeOnLeave(() => peer);
            peer.on('error', fail);
            peer.on('open', () => {
                room.peerId = peer.id;
                conn = peer.connect(id, { reliable: true });
                conn.on('open', () => trySend(conn, { _r: 'JOIN', nick: o.nick, data: o.data }));
                conn.on('data', (msg) => {
                    // 只信任房主那條連線
                    if (conn.peer !== id || !msg || typeof msg !== 'object') return;
                    if (msg._r === 'WELCOME') {
                        if (room.joined) return;
                        clearTimeout(timer);
                        room.joined = true; room.myIndex = msg.index; room.players = msg.players;
                        call(o.onJoined, room);
                        call(o.onRoster, room.players, room.myIndex);
                    } else if (!room.joined) {
                        if (msg._r === 'REJECT') { clearTimeout(timer); destroyed = true; if (peer) peer.destroy(); call(o.onRejected, String(msg.reason || '無法加入').slice(0, 60)); }
                    } else if (msg._r === 'ROSTER') {
                        room.players = msg.players; room.myIndex = msg.index;
                        call(o.onRoster, room.players, room.myIndex);
                    } else if (msg._r === 'APP') {
                        call(o.onMessage, msg.d);
                    } else if (msg._r === 'KICK') {
                        kicked = String(msg.reason || '').slice(0, 60);
                    }
                });
                conn.on('close', () => {
                    if (destroyed && !room.joined) return;
                    if (room.joined && !destroyed) { destroyed = true; call(o.onClose, { kicked: kicked !== null, reason: kicked || '' }); }
                });
                timer = setTimeout(() => fail({ type: 'timeout' }), o.timeoutMs);
            });
        }).catch(fail);
        return room;
    }

    // ---------------- 連線頁共用：暱稱記住 / 邀請落地 / 系統分享 / 訪客自動重連 ----------------
    // 頁面載入時呼叫一次 P2PRoom.enhance({ resume: true })；靠固定 id：#nick #joinId #host|#hostBtn #join|#joinBtn #copy|#copyInvite #leave|#lobbyLeave。
    // 暱稱記在 localStorage st_nick（只存有效暱稱、不會成長；欄位清空後按連線鈕即移除）；頁面要在 st-keys 宣告 st_nick。
    // resume:true 的頁面：成員加入成功後把 {id, nick} 存 sessionStorage，重新整理（網址房號相符）時自動按「加入」；離開 / 被拒 / 被踢 / 錯誤時清除。
    const NICK_KEY = 'st_nick', CONN_KEY = 'p2p_conn';
    let resumeOn = false, hostIdNow = '';
    const nickStore = () => root.Util && root.Util.store;
    const savedNick = () => { const s = nickStore(), n = s ? s.get(NICK_KEY, '') : ''; return validNick(n) ? n : ''; };
    function rememberNick(raw) {
        const s = nickStore(), n = String(raw || '').trim();
        if (!s) return;
        if (!n) s.remove(NICK_KEY); else if (validNick(n) && n !== savedNick()) s.set(NICK_KEY, n);
    }
    const sess = {
        get() { try { const c = JSON.parse(root.sessionStorage.getItem(CONN_KEY)); return c && typeof c.id === 'string' && validNick(c.nick) ? c : null; } catch (e) { return null; } },
        set(c) { try { root.sessionStorage.setItem(CONN_KEY, JSON.stringify(c)); } catch (e) { } },
        clear() { try { root.sessionStorage.removeItem(CONN_KEY); } catch (e) { } },
    };

    function enhance(opts = {}) {
        if (typeof document === 'undefined') return;
        const run = () => {
            const $ = (...ids) => { for (const i of ids) { const el = document.getElementById(i); if (el) return el; } return null; };
            const nickEl = $('nick', 'nick-input'), idEl = $('joinId'), hostBtn = $('host', 'hostBtn'), joinBtn = $('join', 'joinBtn'), copyBtn = $('copy', 'copyInvite', 'btn-copy');
            if (nickEl) {
                if (!nickEl.value) nickEl.value = savedNick();
                [hostBtn, joinBtn].forEach(b => b && b.addEventListener('click', () => rememberNick(nickEl.value), true));
            }
            ['leave', 'lobbyLeave', 'btn-leave'].forEach(i => { const b = $(i); if (b) b.addEventListener('click', sess.clear, true); });
            const rid = roomFromUrl();
            const c = opts.resume && sess.get();
            if (c && c.id === rid && nickEl && idEl && joinBtn) { resumeOn = true; nickEl.value = c.nick; idEl.value = c.id; joinBtn.click(); }
            else if (rid && nickEl && nickEl.offsetParent) {      // 邀請連結落地：提示並把暱稱欄帶進視窗
                const row = nickEl.closest('.row') || nickEl, tip = document.createElement('p');
                tip.className = 'note'; tip.style.fontWeight = '700'; tip.textContent = '朋友邀你加入房間：輸入暱稱後按「加入」';
                row.before(tip);
                nickEl.focus({ preventScroll: true });
                tip.scrollIntoView({ block: 'start' });
            }
            if (opts.resume) resumeOn = true;
            if (copyBtn && root.navigator && typeof root.navigator.share === 'function') {
                const b = document.createElement('button');
                const sync = () => { b.className = copyBtn.className.replace(/hidden/, '').trim(); b.hidden = copyBtn.hidden || copyBtn.classList.contains('hidden'); };
                b.textContent = '分享'; sync();
                b.onclick = () => { if (hostIdNow) root.navigator.share({ title: opts.title || '來玩' + document.title.split(' - ').pop().trim(), url: inviteLink(hostIdNow) }).catch(() => { }); };
                copyBtn.after(b);
                new MutationObserver(sync).observe(copyBtn, { attributes: true, attributeFilter: ['hidden', 'class'] });
            }
        };
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
    }

    const P2PRoom = { host, join, validNick, NICK_RE, roomFromUrl, inviteLink, explain, ICE, loadPeer, enhance, savedNick, rememberNick, resumeConn: () => sess.get() };      // loadPeer：只需要 PeerJS 本身（例如視訊 / 螢幕分享的 peer.call）時用
    if (typeof module !== 'undefined' && module.exports) module.exports = P2PRoom;
    else root.P2PRoom = P2PRoom;
})(typeof window !== 'undefined' ? window : globalThis);
