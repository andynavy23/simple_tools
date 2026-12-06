// cooldown-board：新增失敗提示（空白 / 秒數 / 30 上限）、刪除可復原（位置、localStorage）、Wake Lock（有倒數才持有、取消勾選釋放）
import assert from 'assert';
import { launchEdge, pageUrl } from './lib.mjs';
const browser = await launchEdge();
const page = await browser.newPage();
const errors = [];
page.on('pageerror', e => errors.push(String(e.message)));
page.on('dialog', d => { errors.push('dialog'); d.dismiss(); });
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await page.evaluateOnNewDocument(() => {
    window.__wl = { req: 0, rel: 0 };
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { __wl.req++; const l = new EventTarget(); l.release = async () => { __wl.rel++; }; return l; } } });
});
await page.goto(pageUrl('game-assist/cooldown-board.html') + '#a', { waitUntil: 'load' });
const ev = (fn, ...a) => page.evaluate(fn, ...a);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const toast = () => ev(() => { const t = document.querySelector('.st-toast'); return t && !t.hidden ? t.textContent : ''; });
const names = () => ev(() => [...document.querySelectorAll('.skill .name')].map(e => e.textContent));
const click = (sel) => ev((s) => document.querySelector(s).click(), sel);

// 新增失敗提示
await click('#add');
assert.ok((await toast()).includes('請輸入名稱'));
await ev(() => { document.querySelector('#name').value = 'A'; document.querySelector('#cd').value = '0'; document.querySelector('#add').click(); });
assert.ok((await toast()).includes('大於 0'));
assert.strictEqual(await ev(() => document.activeElement.id), 'cd');
for (let i = 0; i < 29; i++) await ev((i) => { document.querySelector('#name').value = 'S' + i; document.querySelector('#cd').value = '5'; document.querySelector('#add').click(); }, i);
assert.strictEqual((await names()).length, 30);
const before = await names();
await ev(() => { document.querySelector('#name').value = 'X'; document.querySelector('#cd').value = '5'; document.querySelector('#add').click(); });
assert.ok((await toast()).includes('30 個上限'));
assert.deepStrictEqual(await names(), before);

// 刪除可復原
const stored = await ev(() => localStorage.cd_skills);
await ev(() => document.querySelectorAll('.skill .del')[1].click());
assert.strictEqual((await names()).length, 29);
assert.ok((await toast()).includes('已刪除'));
await ev(() => document.querySelector('.st-toast button').click());
assert.deepStrictEqual(await names(), before, '復原後順序相同');
assert.strictEqual(await ev(() => localStorage.cd_skills), stored, 'localStorage 一併還原');

// Wake Lock：無倒數不持有；點技能後請求；取消勾選釋放
await sleep(300);
assert.strictEqual(await ev(() => window.__wl.req), 0);
await ev(() => document.querySelector('.skill').click());
await sleep(400);
assert.strictEqual(await ev(() => window.__wl.req), 1);
await ev(() => { const c = document.querySelector('#awake'); c.checked = false; c.dispatchEvent(new Event('change')); });
await sleep(400);
assert.strictEqual(await ev(() => window.__wl.rel), 1);
assert.deepStrictEqual(errors, []);
await browser.close();
console.log('cooldown-board e2e ok');
