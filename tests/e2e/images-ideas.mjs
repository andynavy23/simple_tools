// image-fx / image-mark / media-kit 整頁拖放；image-fx / image-edit 下載沿用原檔名與 JPEG；image-edit 手機繪製列版面
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { launchEdge, openPage } from './lib.mjs';
const browser = await launchEdge();
try {
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const dlFiles = () => (fs.existsSync(browser.downloadDir) ? fs.readdirSync(browser.downloadDir) : []).filter(f => !f.endsWith('.crdownload'));
    const waitDl = async (n) => { for (let i = 0; i < 50 && dlFiles().length < n; i++) await wait(100); assert.ok(dlFiles().length >= n, '沒有下載檔案'); await wait(200); };
    const sizeOf = (name) => fs.statSync(path.join(browser.downloadDir, name)).size;
    // 在頁面內產生（有雜訊的）圖片檔，派發帶檔案的 drop；回傳 drop 是否被 preventDefault
    const drop = (page, name, type) => page.evaluate(async (name, type) => {
        const c = document.createElement('canvas'); c.width = 600; c.height = 400; const x = c.getContext('2d');
        const id = x.createImageData(600, 400); for (let i = 0; i < id.data.length; i += 4) { id.data[i] = Math.random() * 255; id.data[i + 1] = Math.random() * 255; id.data[i + 2] = Math.random() * 255; id.data[i + 3] = 255; }
        x.putImageData(id, 0, 0);
        const b = await new Promise(r => c.toBlob(r, type)), dt = new DataTransfer(); dt.items.add(new File([b], name, { type }));
        const ev = new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }); window.dispatchEvent(ev); return ev.defaultPrevented;
    }, name, type);

    // image-fx：拖放 → 資訊列更新；下載檔名帶原檔名，JPEG 比 PNG 小
    {
        const { page, errors } = await openPage(browser, 'utils/image-fx.html', { mobile: false });
        const url0 = page.url();
        assert.ok(await drop(page, 'big photo 照片.jpg', 'image/jpeg'));
        await page.waitForFunction(() => document.querySelector('#info').textContent.includes('big photo 照片.jpg'), { timeout: 5000 });
        assert.equal(page.url(), url0);
        await page.evaluate(() => document.querySelector('#save').click()); await waitDl(1);
        const jpg = dlFiles().find(f => f.startsWith('big photo 照片-') && f.endsWith('.jpg')); assert.ok(jpg, dlFiles().join());
        await page.evaluate(() => { const s = document.querySelector('#fmt'); s.value = 'png'; s.dispatchEvent(new Event('change')); document.querySelector('#save').click(); }); await waitDl(2);
        const png = dlFiles().find(f => f.endsWith('.png')); assert.ok(png && sizeOf(jpg) < sizeOf(png), `JPEG ${sizeOf(jpg)} 應小於 PNG ${sizeOf(png)}`);
        assert.deepEqual(errors, []);
        await page.close();
    }
    // image-mark：拖放 → 檔案列表出現檔名
    {
        const { page, errors } = await openPage(browser, 'utils/image-mark.html', { mobile: false });
        const url0 = page.url();
        assert.ok(await drop(page, 'IMG_002.jpg', 'image/jpeg'));
        await page.waitForFunction(() => document.querySelector('#fileList').textContent.includes('IMG_002.jpg'), { timeout: 5000 });
        assert.equal(page.url(), url0); assert.deepEqual(errors, []);
        await page.close();
    }
    // media-kit：拖放不導航，檔案進入目前分頁的欄位
    {
        const { page } = await openPage(browser, 'utils/media-kit.html', { mobile: false });
        const url0 = page.url();
        const prevented = await page.evaluate(() => { const dt = new DataTransfer(); dt.items.add(new File(['x'], 'a.mp4', { type: 'video/mp4' })); const ev = new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }); window.dispatchEvent(ev); return ev.defaultPrevented; });
        assert.ok(prevented); assert.equal(page.url(), url0);
        await page.waitForFunction(() => document.querySelector('#v2aFile').files.length === 1 && document.querySelector('#v2aInfo').textContent.length > 0, { timeout: 5000 });
        await page.close();
    }
    // image-edit：下載檔名帶原檔名、JPEG 匯出；390 寬繪製列三顆按鈕
    {
        const { page, errors } = await openPage(browser, 'utils/image-edit.html');
        const before = dlFiles().length;
        await page.evaluate(async () => {
            const c = document.createElement('canvas'); c.width = 600; c.height = 400; const x = c.getContext('2d');
            const id = x.createImageData(600, 400); for (let i = 0; i < id.data.length; i += 4) { id.data[i] = Math.random() * 255; id.data[i + 1] = Math.random() * 255; id.data[i + 2] = Math.random() * 255; id.data[i + 3] = 255; }
            x.putImageData(id, 0, 0);
            const b = await new Promise(r => c.toBlob(r, 'image/jpeg')), dt = new DataTransfer(); dt.items.add(new File([b], 'IMG_001.jpg', { type: 'image/jpeg' }));
            const i = document.querySelector('#file'); i.files = dt.files; i.dispatchEvent(new Event('change'));
        });
        await page.waitForFunction(() => document.querySelector('#fileMsg').textContent.includes('已載入'), { timeout: 5000 });
        await page.evaluate(() => document.querySelector('#mkDl').click()); await waitDl(before + 1);
        await page.evaluate(() => document.querySelector('#mkJpg').click()); await waitDl(before + 2);
        const p = dlFiles().find(f => f.startsWith('IMG_001-edited') && f.endsWith('.png')), j = dlFiles().find(f => f.startsWith('IMG_001-edited') && f.endsWith('.jpg'));
        assert.ok(p && j && sizeOf(j) < sizeOf(p), dlFiles().join());
        const r = await page.evaluate(() => ['#mkScroll', '#mkUndo', '#mkClear'].map(s => { const b = document.querySelector(s), r = b.getBoundingClientRect(); return { w: r.width, h: r.height }; }));
        for (const b of r) assert.ok(b.w >= 140 && b.h < 70, JSON.stringify(r));
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        assert.deepEqual(errors, []);
        await page.close();
    }
} finally { await browser.close(); }
console.log('images-ideas OK');
