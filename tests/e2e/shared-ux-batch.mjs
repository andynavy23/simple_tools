// 共用 UX 批次（IDEAS 170/233/234/236/238/239/245/246/247/252/253）：
// 提示音解鎖、回首頁入口只有一個、勾選框深淺色、桌機欄寬三種、計算機兩欄、toast 成功樣式、st-pop、
// 像素/霓虹標題不被按鈕列壓住、表單標籤層級、輸入框底色、分頁列淡出
import assert from 'assert';
import { launchEdge, openPage } from './lib.mjs';

const browser = await launchEdge();
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const hit = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
try {
    // ---- 170 提示音解鎖：手勢前沒有 context，點一下後 running ----
    let o = await openPage(browser, 'fun/pomodoro.html');
    assert.equal(await o.page.evaluate(() => Util.audio()), null, '手勢前不建 AudioContext');
    await o.page.mouse.click(5, 300); await wait(100);
    assert.equal(await o.page.evaluate(() => Util.audio() && Util.audio().state), 'running');
    await o.page.close();

    // ---- 233 回首頁入口只有一個：themed 工具頁收掉 a.back、只有固定的鈕 ----
    for (const rel of ['utils/sport-calc.html', 'fun/todo.html', 'utils/loan-calculator.html', 'game-assist/artale-calc.html', 'utils/calculator.html']) {
        o = await openPage(browser, rel);
        const r = await o.page.evaluate(() => ({ btn: document.querySelectorAll('.st-homebtn').length, back: [...document.querySelectorAll('a.back[href$="index.html"]')].filter(a => a.offsetParent).length }));
        assert.deepEqual(r, { btn: 1, back: 0 }, rel + ' ' + JSON.stringify(r));
        await o.page.close();
    }

    // ---- 234 勾選框：深色未勾選 = 卡片色 + 細框，勾選 = 主色；appearance none ----
    o = await openPage(browser, 'utils/json-formatter.html');
    await o.page.evaluate(() => Chrome.setMode('dark')); await wait(500);
    const cb = await o.page.evaluate(() => {
        const c = document.querySelector('input[type=checkbox]'), cs = getComputedStyle(c), root = getComputedStyle(document.documentElement);
        const before = { bg: cs.backgroundColor, ap: cs.appearance, bw: cs.borderTopWidth };
        c.click();
        const probe = document.createElement('i'); document.body.append(probe);
        probe.style.color = root.getPropertyValue('--card'); const card = getComputedStyle(probe).color; probe.style.color = root.getPropertyValue('--blue'); const blue = getComputedStyle(probe).color;
        return { before, card, blue };
    });
    cb.after = await o.page.evaluate(async () => { await new Promise(r => setTimeout(r, 300)); return getComputedStyle(document.querySelector('input[type=checkbox]')).backgroundColor; });
    assert.equal(cb.before.ap, 'none'); assert.equal(cb.before.bg, cb.card, JSON.stringify(cb)); assert.equal(cb.after, cb.blue, JSON.stringify(cb)); assert.ok(parseFloat(cb.before.bw) >= 1);
    await o.page.close();

    // ---- 246 / 245 st-pop 與 toast ----
    o = await openPage(browser, 'utils/json-formatter.html');
    const pop = await o.page.evaluate(() => {
        const b = document.querySelector('button'); Util.pop(b);
        const t = (Chrome.toast('完成', 4000, 'ok'), document.querySelector('.st-toast')), cs = getComputedStyle(t), bef = getComputedStyle(t, '::before');
        const c = document.querySelector('input[type=checkbox]'); c.click();
        return { anim: getComputedStyle(b).animationName, ok: t.classList.contains('ok'), shadow: cs.boxShadow, bl: cs.borderLeftWidth, border: cs.borderTopWidth, icon: bef.content, cbPop: c.classList.contains('st-pop') };
    });
    assert.equal(pop.anim, 'st-pop'); assert.ok(pop.ok); assert.equal(pop.shadow, 'none'); assert.equal(pop.bl, '3px'); assert.equal(pop.border, '1px'); assert.notEqual(pop.icon, 'none'); assert.ok(pop.cbPop);
    await o.page.close();

    // ---- 252 / 253 標籤層級與輸入框底色（loan-calculator 淺色）----
    o = await openPage(browser, 'utils/loan-calculator.html');
    const lf = await o.page.evaluate(() => {
        const lab = [...document.querySelectorAll('.card label')].find(l => !l.className && !l.querySelector('input,select,textarea') && l.offsetParent), inp = document.querySelector('.card input:not([type=checkbox]):not([type=radio])');
        const probe = document.createElement('i'); document.body.append(probe); probe.style.color = getComputedStyle(document.documentElement).getPropertyValue('--bg');
        return { size: lab && getComputedStyle(lab).fontSize, weight: lab && getComputedStyle(lab).fontWeight, inBg: getComputedStyle(inp).backgroundColor, bg: getComputedStyle(probe).color };
    });
    assert.equal(lf.size, '13px'); assert.ok(+lf.weight >= 600, JSON.stringify(lf)); assert.equal(lf.inBg, lf.bg, '卡片內輸入框用頁面底色');
    await o.page.close();

    // ---- 247 5 風格 × 390 寬：首頁 h1 與 .st-bar 不相交（工具頁同樣檢查）----
    for (const rel of ['index.html', 'utils/loan-calculator.html']) {
        o = await openPage(browser, rel);
        for (const st of ['apple', 'neon', 'paper', 'forest', 'pixel']) {
            await o.page.evaluate((s) => Chrome.setStyle(s), st); await wait(120);
            const r = await o.page.evaluate(() => { const h = document.querySelector('h1').getBoundingClientRect(), bs = [...document.querySelectorAll('.st-bar button')].map(b => b.getBoundingClientRect()); return { h: { left: h.left, right: h.right, top: h.top, bottom: h.bottom }, bs: bs.map(b => ({ left: b.left, right: b.right, top: b.top, bottom: b.bottom })) }; });
            assert.ok(r.bs.every(b => !hit(r.h, b)), `${rel} ${st} h1 與按鈕列相交 ${JSON.stringify(r.h)}`);
        }
        await o.page.close();
    }

    // ---- 236 分頁列（≥6 顆）右緣淡出、左緣不淡出 ----
    o = await openPage(browser, 'index.html');
    await wait(400); const mk = await o.page.evaluate(() => { const t = document.querySelector('#tabs'); return { n: t.querySelectorAll(':scope>button').length, cls: t.className, mask: getComputedStyle(t).maskImage || getComputedStyle(t).webkitMaskImage, over: t.scrollWidth > t.clientWidth }; });
    if (mk.n >= 6 && mk.over) assert.ok(/linear-gradient/.test(mk.mask), '首頁分類列右緣淡出：' + JSON.stringify(mk));
    await o.page.close();

    // ---- 239 / 238 桌機 1280：欄寬只有三種、計算機兩欄且結果在第一屏 ----
    const lefts = new Set(), wide = await browser.newPage(); await wide.setViewport({ width: 1280, height: 800 });
    for (const rel of ['utils/calculator.html', 'utils/loan-calculator.html', 'utils/json-formatter.html', 'utils/sport-calc.html', 'fun/todo.html', 'utils/timer.html', 'utils/unit-converter.html', 'utils/health-calc.html']) {
        try { await wide.goto(new URL('../../' + rel, import.meta.url).href + '#a', { waitUntil: 'load' }); } catch { continue; }
        await wait(200);
        const x = await wide.evaluate(() => { const w = document.querySelector('.wrap'); return w ? Math.round(w.getBoundingClientRect().left + (innerWidth - document.documentElement.clientWidth) / 2) : null; });
        if (x !== null) lefts.add(x);
    }
    assert.ok(lefts.size <= 3, '桌機欄寬左緣應只有 3 種：' + [...lefts]);
    await wide.goto(new URL('../../utils/loan-calculator.html', import.meta.url).href + '#a', { waitUntil: 'load' }); await wait(300);
    const two = await wide.evaluate(() => { const w = document.querySelector('.wrap'), out = document.querySelector('#out'), card = document.querySelector('#loan'); const r = out.getBoundingClientRect(), c = card.getBoundingClientRect(); return { cls: out.classList.contains('st-result'), ww: w.getBoundingClientRect().width, outTop: r.top, outLeft: r.left, cardRight: c.right }; });
    assert.ok(two.cls && two.ww >= 1000 && two.outTop < 800 && two.outLeft >= two.cardRight - 1, '計算機桌機兩欄：' + JSON.stringify(two));
    await wide.close();

    console.log('shared-ux-batch ok');
} finally { await browser.close(); }
