// IDEAS 172/173/183/184/185/186/251：biz-calc / papulatus 全螢幕退路、snake / tetris 切走自動暫停、
// minesweeper / memory-match / sliding-puzzle / jigsaw / maze 切走停表、twenty-four / typing-test 鍵盤、tetris 盤面外框
import assert from 'assert';
import { launchEdge, pageUrl } from './lib.mjs';

const browser = await launchEdge();
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
// 假時鐘：Date.now 可加偏移；document.hidden 可切換
const stub = () => {
    const rn = Date.now.bind(Date); window.__off = 0; Date.now = () => rn() + window.__off;
    window.__H = false; Object.defineProperty(document, 'hidden', { get: () => window.__H, configurable: true });
};
const away = (page, ms) => page.evaluate((ms) => { window.__H = true; document.dispatchEvent(new Event('visibilitychange')); window.__off += ms; window.__H = false; document.dispatchEvent(new Event('visibilitychange')); }, ms);
const open = async (rel, pre = stub) => {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e.message).slice(0, 120)));
    page.on('dialog', d => { errors.push('dialog:' + d.message()); d.dismiss().catch(() => { }); });
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await page.evaluateOnNewDocument(pre);
    await page.goto(pageUrl(rel) + '#a', { waitUntil: 'load' });
    return { page, errors };
};
try {
    // 172 biz-calc：無全螢幕 API → CSS 全版、無 alert、可還原
    {
        const { page, errors } = await open('utils/biz-calc.html', () => { delete Element.prototype.requestFullscreen; delete Element.prototype.webkitRequestFullscreen; });
        await page.evaluate(() => { document.querySelector('#tabs').lastElementChild.click(); });
        await page.evaluate(() => document.querySelector('#tkFs').click());
        const r = await page.evaluate(() => { const b = document.querySelector('#tick').getBoundingClientRect(); return [b.width, b.height, innerWidth, innerHeight]; });
        assert.deepStrictEqual([r[0], r[1]], [r[2], r[3]], '全版 ' + r);
        await page.evaluate(() => document.querySelector('#tkFs').click());
        assert.ok(await page.evaluate(() => !document.querySelector('#tick').classList.contains('full')), '可還原');
        assert.deepStrictEqual(errors, []);
        await page.close();
    }
    // 173 papulatus：無 API → 按鈕隱藏
    {
        const { page, errors } = await open('game-assist/papulatus.html', () => { delete Element.prototype.requestFullscreen; delete Element.prototype.webkitRequestFullscreen; });
        assert.ok(await page.evaluate(() => [...document.querySelectorAll('.fullscreen-btn')].every(b => b.hidden && getComputedStyle(b).display === 'none')));
        assert.deepStrictEqual(errors, []);
        await page.close();
    }
    // 183 snake / tetris：hidden 自動暫停，等待後狀態不變
    {
        const { page, errors } = await open('mini-games/snake.html');
        await page.evaluate(() => document.querySelector('#start').click());
        await sleep(300);
        await page.evaluate(() => { window.__H = true; document.dispatchEvent(new Event('visibilitychange')); });
        const a = await page.evaluate(() => [paused, JSON.stringify(st.snake)]);
        assert.ok(a[0], 'snake paused'); await sleep(1500);
        assert.strictEqual(await page.evaluate(() => JSON.stringify(st.snake)), a[1]);
        await page.evaluate(() => { window.__H = false; document.dispatchEvent(new Event('visibilitychange')); document.querySelector('#pauseBtn').click(); });
        assert.ok(await page.evaluate(() => !paused), '可繼續');
        assert.deepStrictEqual(errors, []); await page.close();
    }
    {
        const { page, errors } = await open('mini-games/tetris.html');
        await page.evaluate(() => document.querySelector('#start').click());
        await sleep(200);
        await page.evaluate(() => { window.__H = true; document.dispatchEvent(new Event('visibilitychange')); });
        const a = await page.evaluate(() => [paused, JSON.stringify(cur)]);
        assert.ok(a[0], 'tetris paused'); await sleep(1500);
        assert.strictEqual(await page.evaluate(() => JSON.stringify(cur)), a[1]);
        await page.evaluate(() => { window.__H = false; document.dispatchEvent(new Event('visibilitychange')); pause(); });
        assert.ok(await page.evaluate(() => !paused), '可繼續');
        // 251 盤面外框
        const bw = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#cv')).borderTopWidth));
        assert.ok(bw >= 1, 'tetris 外框 ' + bw);
        assert.deepStrictEqual(errors, []); await page.close();
    }
    // 184 計時停表（假時鐘離開 3 秒）
    {
        let { page, errors } = await open('mini-games/minesweeper.html');
        await page.evaluate(() => document.querySelector('#grid .c, .c').click());
        await sleep(300);
        await away(page, 3000); await sleep(400);
        assert.ok(await page.evaluate(() => +document.querySelector('#time').textContent) < 1, 'minesweeper');
        assert.deepStrictEqual(errors, []); await page.close();

        ({ page, errors } = await open('mini-games/sliding-puzzle.html'));
        await page.evaluate(() => { const i = b.indexOf(0), nb = neighbors(n, i)[0]; move(moveTile(b, n, nb)); });
        await away(page, 3000); await sleep(700);
        assert.ok(/ 0:0[0-1]$/.test(await page.evaluate(() => document.querySelector('#stat').textContent)), 'sliding');
        assert.deepStrictEqual(errors, []); await page.close();

        ({ page, errors } = await open('mini-games/jigsaw.html'));
        await page.evaluate(() => { started = Date.now(); timer = setInterval(() => { document.querySelector('#time').textContent = fmt(Math.floor((Date.now() - started) / 1000)); }, 500); });
        await away(page, 3000); await sleep(700);
        assert.strictEqual(await page.evaluate(() => document.querySelector('#time').textContent), '0:00', 'jigsaw');
        assert.deepStrictEqual(errors, []); await page.close();

        ({ page, errors } = await open('mini-games/maze.html'));
        await page.evaluate(() => { go([0, 1, 2, 3].find(d => stepTo(M, n, pos, d) >= 0)); });
        await away(page, 3000); await sleep(400);
        assert.ok(+(await page.evaluate(() => document.querySelector('#time').textContent)) < 1, 'maze');
        assert.deepStrictEqual(errors, []); await page.close();

        ({ page, errors } = await open('mini-games/memory-match.html'));
        await page.evaluate(() => { document.querySelector('#soloStart').click(); applyFlip(0, 0); });
        const s0 = await page.evaluate(() => soloSeconds());
        await away(page, 3000);
        assert.ok(await page.evaluate(() => soloSeconds()) - s0 < 1, 'memory-match');
        assert.deepStrictEqual(errors, []); await page.close();
    }
    // 174 maze 補間：以 8.3 / 16.7ms 兩種 rAF 間隔跑，總時間差 < 15%
    {
        const { page } = await open('mini-games/maze.html');
        const ms = await page.evaluate(() => {
            const run = (iv) => {
                let t = 0, cbs = [], k = 0; const rafOrig = window.requestAnimationFrame, pn = performance.now.bind(performance);
                window.requestAnimationFrame = (f) => { cbs.push(f); return ++k; };
                performance.now = () => t;
                vis = { x: .5, y: .5 }; af = 0; pos = 1; animate();
                while (cbs.length && t < 2000) { t += iv; const f = cbs.shift(); f(t); }
                window.requestAnimationFrame = rafOrig; performance.now = pn; return t;
            };
            return [run(8.3), run(16.7)];
        });
        assert.ok(Math.abs(ms[0] - ms[1]) / ms[1] < .15, 'maze tween ' + ms);
        await page.close();
    }
    // 185 twenty-four 鍵盤
    {
        const { page, errors } = await open('mini-games/twenty-four.html');
        await page.evaluate(() => { cards = [3, 3, 8, 8]; tok = []; render(); });
        for (const k of ['1', '/', '(', '2', '-', '3', '/', '4', ')']) await page.keyboard.press(k);
        assert.strictEqual(await page.evaluate(() => document.querySelector('#expr').textContent.replace(/\s/g, '')), '3÷(3−8÷8)');
        await page.keyboard.press('Backspace');
        assert.ok((await page.evaluate(() => document.querySelector('#expr').textContent)).endsWith('8'), 'Backspace');
        await page.keyboard.press('Enter');
        assert.ok(await page.evaluate(() => document.querySelector('#status').textContent) !== '', 'Enter 檢查有回應');
        assert.deepStrictEqual(errors, []); await page.close();
    }
    // 186 typing-test：Esc 重來；結束後 Enter 再來一次，結果卡進入視窗
    {
        const { page, errors } = await open('mini-games/typing-test.html');
        await page.focus('#input'); await page.keyboard.type('a');
        assert.ok(await page.evaluate(() => startAt > 0));
        await page.keyboard.press('Escape');
        assert.ok(await page.evaluate(() => startAt === 0 && document.querySelector('#input').value === ''), 'Esc 重來');
        await page.keyboard.type('a');
        await page.evaluate(() => { startAt -= 40000; });                       // 時間到
        await sleep(450);
        assert.ok(await page.evaluate(() => finished && !document.querySelector('#result').hidden), '已結束');
        const inView = await page.evaluate(() => { const r = document.querySelector('#result').getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; });
        assert.ok(inView, '結果卡在視窗內');
        await page.keyboard.press('Enter');
        assert.ok(await page.evaluate(() => !finished && startAt === 0 && document.querySelector('#result').hidden), 'Enter 再來一次');
        assert.deepStrictEqual(errors, []); await page.close();
    }
    console.log('ok timers-visibility');
} finally { await browser.close(); }
