// rsvp-reader：空白鍵 / 點舞台暫停、範例與載入 .txt、播放中收起文字框、Wake Lock 取得與釋放
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { launchEdge, pageUrl } from './lib.mjs';
const browser = await launchEdge();
const page = await browser.newPage();
const errors = [];
page.on('pageerror', e => errors.push(String(e.message)));
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await page.evaluateOnNewDocument(() => {
    window.__wl = { req: 0, rel: 0 };
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { __wl.req++; const l = new EventTarget(); l.release = async () => { __wl.rel++; }; return l; } } });
});
await page.goto(pageUrl('reading/rsvp-reader.html') + '#a', { waitUntil: 'load' });
const ev = (fn, ...a) => page.evaluate(fn, ...a);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const key = (k) => page.keyboard.press(k);

assert.strictEqual(await ev(() => document.querySelector('#go').textContent), '開始');
await ev(() => document.querySelector('#sample').click());
assert.ok(/已載入，共 \d+ 詞/.test(await ev(() => document.querySelector('#msg').textContent)), '範例載入後顯示總詞數');
await key('Space');
assert.strictEqual(await ev(() => document.querySelector('#go').textContent), '暫停');
assert.strictEqual(await ev(() => document.querySelector('#src').hidden), true, '播放中收起文字框');
await sleep(100);
assert.strictEqual(await ev(() => window.__wl.req), 1, '開始時請求 wakeLock 一次');
await key('Space');
assert.strictEqual(await ev(() => document.querySelector('#go').textContent), '繼續');
assert.strictEqual(await ev(() => document.querySelector('#src').hidden), false);
await sleep(100);
assert.strictEqual(await ev(() => window.__wl.rel), 1, '暫停後釋放 wakeLock');
await key('Space');
assert.strictEqual(await ev(() => document.querySelector('#go').textContent), '暫停');
await ev(() => document.querySelector('#stage').click());
assert.strictEqual(await ev(() => document.querySelector('#go').textContent), '繼續', '點舞台暫停');
// 方向鍵
await ev(() => document.querySelector('#reset').click());
await key('ArrowRight');
assert.ok((await ev(() => document.querySelector('#msg').textContent)).startsWith('11 /'), '→ 前進 10 詞');
await key('ArrowLeft');
assert.ok((await ev(() => document.querySelector('#msg').textContent)).startsWith('1 /'), '← 倒退 10 詞');
// 載入 .txt：UTF-8 成功、非 UTF-8 提示
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rsvp-'));
fs.writeFileSync(path.join(dir, 'a.txt'), '你好，世界。Hello world again');
fs.writeFileSync(path.join(dir, 'b.txt'), Buffer.from([0xff, 0xfe, 0xc3, 0x28, 0xa0]));
const up = async (f) => { const [h] = await Promise.all([page.$('#file')]); await h.uploadFile(path.join(dir, f)); await sleep(200); };
await up('a.txt');
assert.ok(/已載入，共 \d+ 詞/.test(await ev(() => document.querySelector('#msg').textContent)));
assert.ok((await ev(() => document.querySelector('#src').value)).startsWith('你好'));
await up('b.txt');
assert.ok((await ev(() => document.querySelector('#msg').textContent)).includes('UTF-8'));
fs.rmSync(dir, { recursive: true, force: true });
assert.deepStrictEqual(errors, []);
await browser.close();
console.log('rsvp-reader e2e ok');
