// 390 寬版面：git-helper 分頁同高單行、chart-maker 空資料不顯示設定卡、mind-map 工具列群組、color-tools 數值與 Tailwind 排版、periodic-table 橫向捲動淡出
import assert from 'assert';
import { launchEdge, openPage } from './lib.mjs';
const browser = await launchEdge();
try {
    const rect = (page, sels) => page.evaluate((sels) => sels.map(s => { const r = document.querySelector(s).getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top + scrollY) }; }), sels);
    const noOverflow = async (page, w) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), w + ' 橫向溢出');
    // git-helper
    {
        const { page, errors } = await openPage(browser, 'utils/git-helper.html');
        const r = await rect(page, ['#tabSc', '#tabGen', '#tabTxt']);
        assert.ok(r.every(x => x.h === r[0].h && x.h < 60), JSON.stringify(r));
        await noOverflow(page, 'git-helper'); assert.deepEqual(errors, []); await page.close();
    }
    // chart-maker：沒資料不出現設定卡，載入範例後出現
    {
        const { page, errors } = await openPage(browser, 'utils/chart-maker.html');
        const vis = () => page.evaluate(() => ({ card: !document.querySelector('#cfgCard').hidden, hint: !document.querySelector('#cfgHint').hidden }));
        assert.deepEqual(await vis(), { card: false, hint: true });
        await page.evaluate(() => document.querySelector('#sample').click());
        assert.deepEqual(await vis(), { card: true, hint: false });
        await page.evaluate(() => { const d = document.querySelector('#data'); d.value = ''; d.dispatchEvent(new Event('input')); });
        assert.deepEqual(await vis(), { card: false, hint: true });
        await noOverflow(page, 'chart-maker'); assert.deepEqual(errors, []); await page.close();
    }
    // mind-map：節點 + 畫布工具列 ≤ 3 列，刪除鈕顏色與一般鈕不同
    {
        const { page, errors } = await openPage(browser, 'utils/mind-map.html');
        const tops = await page.evaluate(() => new Set([...document.querySelectorAll('.grp:not([aria-label=圖檔]) button')].map(b => Math.round(b.getBoundingClientRect().top))).size);
        assert.ok(tops <= 3, '工具列列數 ' + tops);
        const col = await page.evaluate(() => [getComputedStyle(document.querySelector('#bDel')).color, getComputedStyle(document.querySelector('#bEdit')).color]);
        assert.notEqual(col[0], col[1]);
        await noOverflow(page, 'mind-map'); assert.deepEqual(errors, []); await page.close();
    }
    // color-tools：三個 class 同列等寬、每項 Tailwind 結果 ≤ 2 行（名稱列 + class 列）
    {
        const { page, errors } = await openPage(browser, 'utils/color-tools.html');
        const m = await page.evaluate(() => [...document.querySelectorAll('#twList .tw')].map(row => {
            const b = [...row.querySelectorAll('.tw3 button')].map(x => x.getBoundingClientRect()), i = row.querySelector('.twinfo').getBoundingClientRect();
            return { tops: new Set(b.map(x => Math.round(x.top))).size, ws: new Set(b.map(x => Math.round(x.width))).size, infoH: i.height };
        }));
        assert.equal(m.length, 5);
        for (const x of m) assert.ok(x.tops === 1 && x.ws === 1 && x.infoH < 40, JSON.stringify(x));
        assert.equal(await page.evaluate(() => document.querySelectorAll('#vals .vrow').length), 3);
        await noOverflow(page, 'color-tools'); assert.deepEqual(errors, []); await page.close();
    }
    // periodic-table：右緣淡出，捲到底消失；第一次捲動後提示文字隱藏
    {
        const { page, errors } = await openPage(browser, 'utils/periodic-table.html');
        await new Promise(r => setTimeout(r, 500));
        const st = () => page.evaluate(() => ({ fade: document.querySelector('.scroll').classList.contains('fade'), hint: getComputedStyle(document.querySelector('.hint')).display }));
        let s = await st(); assert.ok(s.fade && s.hint === 'block', JSON.stringify(s));
        await page.evaluate(() => { const sc = document.querySelector('.scroll'); sc.scrollLeft = sc.scrollWidth; });
        await new Promise(r => setTimeout(r, 300));
        s = await st(); assert.ok(!s.fade && s.hint === 'none', JSON.stringify(s));
        await noOverflow(page, 'periodic-table'); assert.deepEqual(errors, []); await page.close();
    }
} finally { await browser.close(); }
console.log('layout-ideas-a OK');
