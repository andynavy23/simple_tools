// P2PRoom.enhance（暱稱記住 / 邀請落地 / 分享 / 訪客重連）：呼叫的頁面必須在 st-keys 宣告 st_nick、首頁卡片有 data-store、說明有小提醒；暱稱驗證與壞資料
const { ok, read } = require('./_load');
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const index = read('index.html'), tools = read('TOOLS.md');
let n = 0;
for (const f of fs.readdirSync(path.join(__dirname, '..', 'mini-games')).filter(x => x.endsWith('.html'))) {
    const h = read(`mini-games/${f}`);
    if (!/P2PRoom\.enhance\(/.test(h)) continue;
    n++;
    const m = h.match(/<meta name="st-keys" content="([^"]*)">/);
    assert.ok(m && m[1].split(',').includes('st_nick'), `${f} 呼叫 P2PRoom.enhance 但 st-keys 沒有 st_nick`);
    assert.ok(new RegExp(`href="mini-games/${f}"[^>]*data-store="1"`).test(index), `${f} 的首頁卡片缺 data-store="1"`);
    const row = tools.split('\n').find(l => l.includes(`](mini-games/${f})`));
    assert.ok(row && row.includes('`st_nick`'), `TOOLS.md 的 ${f} 列沒有 st_nick`);
    assert.ok(/st_nick/.test((/<template id="help">([\s\S]*?)<\/template>/.exec(h) || [])[1] || ''), `${f} 的說明小提醒沒寫 st_nick 怎麼清除`);
}
assert.ok(n >= 23, '至少 23 個連線頁接上 enhance，實際 ' + n);

// 只存有效暱稱；欄位清空 = 移除；壞資料（非字串、過長、含非法字元）忽略
const mem = {}, prevUtil = global.Util;
global.Util = { store: { get: (k, d) => (k in mem ? mem[k] : d), set: (k, v) => { mem[k] = v; return true; }, remove: (k) => { delete mem[k]; return true; } } };
const P2PRoom = require('../shared/js/p2p-room.js');
P2PRoom.rememberNick('小明'); assert.equal(P2PRoom.savedNick(), '小明');
P2PRoom.rememberNick('a b'); assert.equal(P2PRoom.savedNick(), '小明', '非法暱稱不覆蓋');
P2PRoom.rememberNick('x'.repeat(11)); assert.equal(P2PRoom.savedNick(), '小明', '過長暱稱不覆蓋');
for (const bad of [123, null, { a: 1 }, 'a b', 'x'.repeat(40), '']) { mem.st_nick = bad; assert.equal(P2PRoom.savedNick(), '', '壞資料應忽略：' + JSON.stringify(bad)); }
P2PRoom.rememberNick('abc'); P2PRoom.rememberNick('  '); assert.ok(!('st_nick' in mem), '清空應移除 st_nick');
if (prevUtil === undefined) delete global.Util; else global.Util = prevUtil;
ok('P2PRoom.enhance：st-keys / data-store / TOOLS / 說明一致，暱稱驗證容錯');
