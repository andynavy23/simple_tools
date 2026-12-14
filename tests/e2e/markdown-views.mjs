// markdown-preview 桌機檢視：編輯 / 並排 / 預覽切換、拖曳分隔線調寬度、偏好記住、壞資料容錯
import assert from 'assert';
import { launchEdge, openPage } from './lib.mjs';
const browser = await launchEdge();
try {
    const { page, errors } = await openPage(browser, 'utils/markdown-preview.html');
    await page.setViewport({ width: 1280, height: 900 });
    const ev = (fn, ...a) => page.evaluate(fn, ...a);
    const vis = () => ev(() => ['#src', '#preview'].map(s => document.querySelector(s).getBoundingClientRect().width > 0));
    const widths = () => ev(() => ['#src', '#preview'].map(s => Math.round(document.querySelector(s).getBoundingClientRect().width)));
    await ev(() => document.querySelector('#tSplit').click());
    assert.deepEqual(await vis(), [true, true]);
    const w0 = await widths(); assert.ok(Math.abs(w0[0] - w0[1]) < 30, '預設約各半 ' + w0);
    await ev(() => document.querySelector('#tEdit').click()); assert.deepEqual(await vis(), [true, false]);
    await ev(() => document.querySelector('#tPrev').click()); assert.deepEqual(await vis(), [false, true]);
    await ev(() => document.querySelector('#tSplit').click());
    // 拖曳分隔線到約 30%
    const g = await ev(() => { const r = document.querySelector('#gutter').getBoundingClientRect(), t = document.querySelector('#two').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + 100, left: t.left, w: t.width }; });
    await page.mouse.move(g.x, g.y); await page.mouse.down(); await page.mouse.move(g.left + g.w * 0.3, g.y, { steps: 5 }); await page.mouse.up();
    const w1 = await widths(); assert.ok(w1[0] < w1[1] * 0.6, '拖曳後編輯區變窄 ' + w1);
    // 鍵盤與雙擊還原
    await ev(() => { const x = document.querySelector('#gutter'); x.focus(); x.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); });
    const w2 = await widths(); assert.ok(w2[0] > w1[0], '方向鍵加寬');
    await ev(() => document.querySelector('#gutter').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
    const w3 = await widths(); assert.ok(Math.abs(w3[0] - w3[1]) < 30, '雙擊還原');
    // 偏好記住 + 壞資料容錯
    await ev(() => document.querySelector('#tPrev').click());
    await page.reload({ waitUntil: 'load' }); assert.deepEqual(await vis(), [false, true], '重新載入後記住檢視');
    for (const bad of ['null', '"x"', '{"view":"zzz","split":"a"}', '{"view":"split","split":9999}', '[1]']) {
        await ev((b) => localStorage.setItem('md_layout', b), bad); await page.reload({ waitUntil: 'load' });
        const [a, b2] = await widths(); assert.ok(a > 0 && b2 > 0 || a > 0 || b2 > 0, '壞資料 ' + bad);
    }
    assert.deepEqual(errors, []);
} finally { await browser.close(); }
console.log('markdown-views OK');
