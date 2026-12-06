// IDEAS 205–232 的畫面行為：分帳權重 / 編輯、休息日、計算機記憶鍵、批次驗證、cron 時區、英呎吋、配速對照、股價檔位、
// 三個 CSV 匯入（預覽 / 確認 / 復原 / 壞列）、面額複製（頁名：fix3-ui）
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { launchEdge, openPage } from './lib.mjs';

const browser = await launchEdge();
const tmpFiles = [];
const csvFile = (text) => { const f = path.join(browser.downloadDir, '..', `imp-${tmpFiles.length}.csv`); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, '﻿' + text); tmpFiles.push(f); return f; };
try {
    const open = async (rel) => {
        const { page, errors } = await openPage(browser, rel);
        page.removeAllListeners('dialog'); page.on('dialog', d => d.accept().catch(() => { }));
        const h = {
            page, errors,
            txt: (s) => page.evaluate((s) => document.querySelector(s).textContent, s),
            count: (s) => page.evaluate((s) => document.querySelectorAll(s).length, s),
            set: (s, v) => page.evaluate((s, v) => { const e = document.querySelector(s); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, s, v),
            click: (s) => page.evaluate((s) => document.querySelector(s).click(), s),
            clickText: (sel, t) => page.evaluate((sel, t) => [...document.querySelectorAll(sel)].find(b => b.textContent.trim() === t).click(), sel, t),
            ls: (k) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), k),
            upload: async (btn, text) => { const [fc] = await Promise.all([page.waitForFileChooser(), h.click(btn)]); await fc.accept([csvFile(text)]); await new Promise(r => setTimeout(r, 300)); },
        };
        return h;
    };

    // 分帳：權重 + 編輯
    {
        const p = await open('utils/split-bill.html');
        await p.page.evaluate(() => localStorage.setItem('bill_state', JSON.stringify({ people: ['A', 'B', 'C'], expenses: [] })));
        await p.page.reload({ waitUntil: 'load' });
        assert.equal(await p.page.evaluate(() => getComputedStyle(document.querySelector('#ecancel')).display), 'none');
        await p.set('#amount', '300'); await p.set('#payer', 'A');
        await p.page.evaluate(() => { const l = [...document.querySelectorAll('#shares label')]; l[0].querySelector('input[type=checkbox]').checked = false; l[1].querySelector('.wt').value = '2'; });
        await p.click('#eadd');
        let s = await p.ls('bill_state'); assert.equal(s.expenses.length, 1); assert.deepEqual(s.expenses[0].shares, ['B', 'C']); assert.deepEqual(s.expenses[0].w, [2, 1]);
        let r = await p.txt('#result'); assert.ok(r.includes('應付 200') && r.includes('應付 100'), r);
        // 編輯：改金額 → 筆數不變、結算更新
        await p.clickText('#list button', '編輯'); assert.equal(await p.txt('#eadd'), '儲存修改');
        await p.set('#amount', '600'); await p.click('#eadd');
        s = await p.ls('bill_state'); assert.equal(s.expenses.length, 1); assert.equal(s.expenses[0].amount, 60000);
        r = await p.txt('#result'); assert.ok(r.includes('應付 400') && r.includes('應付 200'), r);
        assert.equal(await p.txt('#eadd'), '加入這筆支出');
        assert.deepEqual(p.errors, []);
    }
    // 薪資：休息日 1 小時 = 4 小時
    {
        const p = await open('utils/salary-calc.html');
        await p.set('#salary', '24000'); await p.set('#h-rest', '1'); await p.set('#d-rest', '1');
        const rate = 100; // 24000 / 240
        const expect4 = Math.round(2 * 1.34 * rate + 2 * 1.67 * rate), expect1 = Math.round(1.34 * rate);
        let t = await p.txt('#ot'); assert.ok(t.replace(/,/g, '').includes(String(expect4)), t);
        await p.click('#rest-fix'); t = await p.txt('#ot'); assert.ok(t.replace(/,/g, '').includes(String(expect1)) && !t.replace(/,/g, '').includes(String(expect4)), t);
        assert.deepEqual(p.errors, []);
    }
    // 計算機：記憶鍵、百分比、mod、全形
    {
        const p = await open('utils/calculator.html');
        await p.set('#expr', '5'); await p.click('[data-mem=M\\+]'); await p.set('#expr', '3'); await p.click('[data-mem=M\\+]');
        await p.set('#expr', ''); await p.click('[data-mem=MR]'); assert.equal(await p.page.evaluate(() => document.querySelector('#expr').value), '8');
        assert.equal(await p.ls('calc_mem'), 8);
        await p.page.reload({ waitUntil: 'load' }); assert.match(await p.txt('#memv'), /M = 8/);
        await p.click('[data-mem=MC]'); await p.set('#expr', ''); await p.click('[data-mem=MR]'); assert.equal(await p.page.evaluate(() => document.querySelector('#expr').value), '0');
        await p.page.evaluate(() => localStorage.setItem('calc_mem', '"壞"')); await p.page.reload({ waitUntil: 'load' }); assert.match(await p.txt('#memv'), /M 為 0/);
        await p.set('#expr', '100+10%'); assert.equal(await p.txt('#result'), '= 110');
        await p.set('#expr', '10 mod 3'); assert.equal(await p.txt('#result'), '= 1');
        await p.set('#expr', '１＋２×３'); assert.equal(await p.txt('#result'), '= 7');
        assert.deepEqual(p.errors, []);
    }
    // 號碼驗證批次
    {
        const p = await open('utils/id-validator.html');
        await p.click('[data-t=batch]'); await p.set('#batchIn', 'A123456789\nA123456788\n04595258');
        assert.equal(await p.count('#batchRes table tr'), 4); assert.equal(await p.page.evaluate(() => document.querySelector('#batchCopy').disabled), false);
        await p.set('#batchIn', ''); assert.equal(await p.page.evaluate(() => document.querySelector('#batchCopy').disabled), true);
        await p.click('[data-t=tw]'); await p.set('#twIn', 'Ａ１２３４５６７８９'); assert.match(await p.txt('#twRes'), /合法/);
        assert.deepEqual(p.errors, []);
    }
    // cn-number 批次
    {
        const p = await open('utils/cn-number.html');
        await p.click('[data-t=batch]'); await p.set('#bIn', '1000\n壹仟元整\nxyz');
        assert.equal(await p.count('#bOut .li'), 3); assert.equal(await p.count('#bOut .li.bad'), 1); assert.equal(await p.page.evaluate(() => document.querySelector('#bCopy').disabled), false);
        assert.deepEqual(p.errors, []);
    }
    // cron 時區
    {
        const p = await open('utils/cron-parser.html');
        await p.set('#expr', '0 9 * * *'); await p.set('#tz', 'UTC');
        const t = await p.txt('#runs'); assert.ok(t.includes('09:00') && t.includes('本機'), t);
        await p.set('#tz', 'custom'); await p.set('#tzCustom', 'Nope/Zone'); assert.match(await p.txt('#err'), /找不到時區/);
        await p.set('#tzCustom', 'Asia/Tokyo'); assert.equal(await p.txt('#err'), ''); assert.ok((await p.txt('#runs')).includes('09:00'));
        assert.deepEqual(p.errors, []);
    }
    // 單位：英呎吋
    {
        const p = await open('utils/unit-converter.html');
        await p.set('#ftin', `5'10"`);
        assert.equal(await p.page.evaluate(() => document.querySelector('#from').value), '公分'); assert.equal(await p.page.evaluate(() => document.querySelector('#val').value), '177.8');
        assert.ok((await p.txt('#out')).includes('5 ft 10 in'));
        await p.set('#val', '170'); assert.ok((await p.txt('#out')).includes('5 ft 6.9 in'));
        assert.deepEqual(p.errors, []);
    }
    // 配速對照
    {
        const p = await open('utils/pace-calc.html');
        await p.set('#ptV', '5:00'); const t = await p.txt('#ptOut');
        for (const x of ['25:00', '50:00', '1:45:29', '3:30:59']) assert.ok(t.includes(x), x);
        assert.equal(await p.count('#ptOut tbody tr'), 5);
        assert.deepEqual(p.errors, []);
    }
    // 股價檔位
    {
        const p = await open('utils/stock-cost.html');
        await p.set('#buy', '100.03'); const t = await p.txt('#tickMsg'); assert.ok(t.includes('100.00'), t);
        await p.set('#buy', '100.5'); assert.equal(await p.page.evaluate(() => document.querySelector('#tickMsg').hidden), true);
        assert.deepEqual(p.errors, []);
    }
    // 面額複製
    {
        const p = await open('utils/cash-count.html');
        assert.equal(await p.page.evaluate(() => document.querySelector('#copyRes').disabled), true);
        await p.set('#n_1000', '3'); assert.equal(await p.page.evaluate(() => document.querySelector('#copyRes').disabled), false);
        assert.deepEqual(p.errors, []);
    }
    // 記帳本匯入：預覽 → 確認 → 復原；壞列
    {
        const p = await open('utils/expense-tracker.html');
        const head = '日期,收支,分類,金額,備註\r\n';
        await p.upload('#import', head + '2024-05-01,支出,餐飲,100,a\r\n2024-05-02,支出,餐飲,abc,b\r\n2024-05-03,收入,薪資,500,c');
        let box = await p.txt('#impBox'); assert.ok(box.includes('可匯入 2 筆') && box.includes('第 3 列'), box);
        await p.clickText('#impBox button', '確認匯入');
        assert.equal((await p.ls('expenses')).length, 2);
        await p.upload('#import', head + '2024-05-01,支出,餐飲,100,a');                               // 再匯入同一筆：重複略過
        box = await p.txt('#impBox'); assert.ok(box.includes('可匯入 0 筆') && box.includes('重複略過 1'), box);
        assert.equal(await p.page.evaluate(() => [...document.querySelectorAll('#impBox button')].find(b => b.textContent === '確認匯入').disabled), true);
        await p.upload('#import', head + '2024-06-01,支出,餐飲,5,x');
        await p.clickText('#impBox button', '確認匯入'); assert.equal((await p.ls('expenses')).length, 3);
        await p.clickText('#impBox button', '復原匯入'); assert.equal((await p.ls('expenses')).length, 2);
        await p.upload('#import', 'foo,bar\r\n1,2'); assert.match(await p.txt('#impBox'), /找不到「日期」與「金額」欄/);
        assert.deepEqual(p.errors, []);
    }
    // 油耗匯入：里程倒退被拒
    {
        const p = await open('utils/fuel-log.html');
        await p.page.evaluate(() => localStorage.setItem('fuel_entries', JSON.stringify([{ id: 'x', d: '2024-01-10', odo: 1000, l: 30, p: 30, full: true }])));
        await p.page.reload({ waitUntil: 'load' });
        await p.upload('#import', '日期,里程,公升,單價,金額,加滿\r\n2024-01-20,500,30,30,900,是\r\n2024-01-20,1400,30,30,900,是');
        const box = await p.txt('#impBox'); assert.ok(box.includes('可匯入 1 筆') && box.includes('里程倒退'), box);
        await p.clickText('#impBox button', '確認匯入'); assert.equal((await p.ls('fuel_entries')).length, 2);
        await p.clickText('#impBox button', '復原匯入'); assert.equal((await p.ls('fuel_entries')).length, 1);
        assert.deepEqual(p.errors, []);
    }
    // 工時匯入：新專案、起訖顛倒被拒、復原
    {
        const p = await open('utils/time-tracker.html');
        await p.upload('#importCsv', '專案,日期,開始,結束,時數,金額,備註\r\n新專案,2024-05-01,09:00,10:30,1.50,,ok\r\n新專案,2024-05-01,10:00,09:00,,,壞');
        const box = await p.txt('#impBox'); assert.ok(box.includes('可匯入 1 筆') && box.includes('第 3 列') && box.includes('新專案'), box);
        await p.clickText('#impBox button', '確認匯入');
        assert.equal((await p.ls('tt_logs')).length, 1); assert.equal((await p.ls('tt_projects')).length, 1);
        await p.clickText('#impBox button', '復原匯入');
        assert.equal((await p.ls('tt_logs')).length, 0); assert.equal((await p.ls('tt_projects')).length, 0);
        assert.deepEqual(p.errors, []);
    }
    console.log('ok  fix3-ui');
} finally {
    await browser.close();
    for (const f of tmpFiles) try { fs.rmSync(f); } catch { /* 暫存 */ }
}
