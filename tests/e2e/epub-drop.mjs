// epub-reader：拖放開書 —— 整頁攔截 drop（不導航）、非 .epub 提示、.epub 走 load()
import assert from 'assert';
import { launchEdge, openPage } from './lib.mjs';
const browser = await launchEdge();
const { page, errors } = await openPage(browser, 'reading/epub-reader.html');
const drop = (name) => page.evaluate((name) => {
    const dt = new DataTransfer(); dt.items.add(new File(['x'], name));
    const e = new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }); document.body.dispatchEvent(e);
    return e.defaultPrevented;
}, name);
const msg = () => page.evaluate(() => document.querySelector('#msg').textContent);
assert.strictEqual(await drop('a.pdf'), true, 'drop 要 preventDefault');
assert.strictEqual(await msg(), '只支援 .epub');
assert.strictEqual(await drop('b.epub'), true);
await new Promise(r => setTimeout(r, 300));
assert.ok((await msg()).startsWith('無法開啟這個檔案'), '假 epub 走 load() 並顯示解析失敗：' + await msg());
assert.ok(page.url().includes('epub-reader.html'), '未導航');
assert.deepStrictEqual(errors, []);
await browser.close();
console.log('epub-drop e2e ok');
