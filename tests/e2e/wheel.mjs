// wheel：色盤降彩度、扇形文字對比 ≥ 4.5
import assert from 'assert';
import { launchEdge, openPage } from './lib.mjs';
const browser = await launchEdge();
const { page, errors } = await openPage(browser, 'fun/wheel.html');
const r = await page.evaluate(() => WHEEL_COLORS.map(c => [c, contrast(c, textOn(c))]));
assert.strictEqual(r.length, 8);
for (const [c, k] of r) assert.ok(k >= 4.5, `${c} 對比 ${k.toFixed(2)}`);
assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
assert.deepStrictEqual(errors, []);
await browser.close();
console.log('wheel e2e ok');
