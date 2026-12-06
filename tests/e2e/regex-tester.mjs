// regex-tester：災難性回溯 (a+)+$ 不卡頁面、顯示逾時提示；換回 abc 恢復正常
import assert from 'assert';
import { launchEdge, openPage } from './lib.mjs';
const browser = await launchEdge();
const { page, errors } = await openPage(browser, 'utils/regex-tester.html', { mobile: false });
const set = (re, text) => page.evaluate((re, text) => { document.querySelector('#re').value = re; document.querySelector('#text').value = text; document.querySelector('#re').dispatchEvent(new Event('input')); }, re, text);
await set('(a+)+$', 'a'.repeat(34) + '!');
const t0 = Date.now();
await page.evaluate(() => 1); // 主執行緒仍可回應
assert.ok(Date.now() - t0 < 3000, '頁面卡住');
await page.waitForFunction(() => document.querySelector('#err').textContent.includes('太慢'), { timeout: 4000 });
await set('b', 'abc');
await page.waitForFunction(() => document.querySelector('#count').textContent.includes('1 個符合'), { timeout: 3000 });
assert.equal(await page.evaluate(() => document.querySelector('#err').textContent), '');
assert.deepEqual(errors, []);
await browser.close();
console.log('regex-tester OK');
