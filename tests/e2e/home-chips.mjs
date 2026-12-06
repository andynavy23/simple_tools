// 首頁：分類 chip 的「新」改小圓點且首頁 chip 不顯示；標題 text-wrap:balance；桌機「工具」狀態 + 主題併同一列
import assert from 'assert';
import { launchEdge, openPage } from './lib.mjs';
const browser = await launchEdge();
{
    const { page, errors } = await openPage(browser, 'index.html');
    const t = await page.evaluate(() => {
        const bs = [...document.querySelectorAll('#tabs button')];
        const af = (b) => getComputedStyle(b, '::after').content;
        return { home: bs[0].classList.contains('hasnew'), dot: bs.filter(b => b.classList.contains('hasnew')).map(b => af(b)), balance: getComputedStyle(document.querySelector('.tx b')).textWrap };
    });
    assert.strictEqual(t.home, false, '首頁 chip 不掛新');
    assert.ok(t.dot.every(c => c === '""' || c === 'none' || c === '""'), '徽章不帶文字：' + t.dot);
    assert.ok(/balance/.test(t.balance), 'text-wrap: ' + t.balance);
    assert.deepStrictEqual(errors, []);
}
{
    const { page, errors } = await openPage(browser, 'index.html', { mobile: false });
    await page.setViewport({ width: 1280, height: 800 });
    await page.evaluate(() => [...document.querySelectorAll('#tabs button')].find(b => b.textContent.startsWith('工具')).click());
    const r = await page.evaluate(() => {
        const j = document.querySelector('.chips.jump'), fl = document.querySelector('.chips.fl');
        const first = document.querySelector('#view .item');
        return { merged: !!j && !!j.querySelector('button[aria-pressed]') && !fl, y: first ? first.getBoundingClientRect().top : -1 };
    });
    assert.ok(r.merged, '狀態與主題併成同一列');
    assert.ok(r.y > 0 && r.y <= 520, '第一張卡頂端 y=' + r.y);
    assert.deepStrictEqual(errors, []);
}
await browser.close();
console.log('home-chips e2e ok');
