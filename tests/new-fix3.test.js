// IDEAS 205–226、229–232：分帳權重 / 編輯、休息日時數、計算機、號碼驗證、中文數字、時間戳、cron 時區、倒數跨午夜、食譜中文量、
// 股價檔位、英呎吋、配速對照、三個 CSV 匯入、現金流括號、面額複製、全形輸入
const { load, ok } = require('./_load');
const assert = require('assert');
const eq = assert.deepStrictEqual;

// 205 / 206 分帳
{
    const m = load('utils/split-bill.html', 'settle, normBill, replaceExpense, apportion');
    const mk = (extra) => m.normBill({ people: ['A', 'B', 'C'], expenses: [{ payer: 'A', amount: 30000, shares: ['B', 'C'], ...extra }] });
    const r = m.settle(['A', 'B', 'C'], mk({ w: [2, 1] }).expenses);
    eq([r.net.A, r.net.B, r.net.C], [30000, -20000, -10000]);
    // 任何權重組合加總都等於原金額
    for (const w of [[1, 1, 1], [0.5, 1, 1], [3, 7, 11], [0.3, 0.3, 0.3], [1, 2, 3]]) {
        const sh = ['A', 'B', 'C'], e = m.normBill({ people: sh, expenses: [{ payer: 'A', amount: 10001, shares: sh, w }] }).expenses;
        const s = m.settle(sh, e);
        assert.equal(Object.values(s.net).reduce((a, b) => a + b, 0), 0, String(w));
        assert.equal(m.apportion(10001, w).reduce((a, b) => a + b, 0), 10001);
    }
    // 舊資料沒有 w / id：補預設，均分行為不變
    const old = m.normBill({ people: ['A', 'B'], expenses: [{ payer: 'A', amount: 101, shares: ['A', 'B'] }] }).expenses[0];
    assert.ok(old.id); eq(old.w, [1, 1]);
    eq(m.settle(['A', 'B'], [old]).net, { A: 50, B: -50 });
    // 壞權重當 1
    eq(mk({ w: [-3, 'x'] }).expenses[0].w, [1, 1]);
    // 206 編輯：用 id 覆蓋、筆數不變
    const S = m.normBill({ people: ['A', 'B'], expenses: [{ payer: 'A', amount: 1000, shares: ['A', 'B'] }, { payer: 'B', amount: 500, shares: ['A', 'B'] }] });
    const id = S.expenses[0].id, n = m.replaceExpense(S, id, { desc: '改', payer: 'B', amount: 3000, shares: ['A', 'B'], w: [1, 1] });
    assert.equal(n.expenses.length, 2); assert.equal(n.expenses[0].amount, 3000); assert.equal(n.expenses[0].payer, 'B'); assert.equal(n.expenses[0].id, id);
    eq(m.settle(S.people, n.expenses).transfers, [{ from: 'A', to: 'B', amount: 1750 }]);
    assert.equal(m.replaceExpense(S, 'nope', { payer: 'A', amount: 1, shares: ['A'] }), null);
    assert.equal(m.replaceExpense(S, id, { payer: 'Z', amount: 1, shares: ['A'] }), null);
    ok('fix3: 分帳權重與編輯');
}
// 207 休息日
{
    const m = load('utils/salary-calc.html', 'restBilled, otPay');
    eq([0, 1, 4, 4.1, 5, 8, 9, 12, 13].map(m.restBilled), [0, 4, 4, 8, 8, 8, 12, 12, 13]);
    assert.equal(m.otPay(100, 'rest', m.restBilled(1)).pay, m.otPay(100, 'rest', 4).pay);
    assert.equal(m.otPay(100, 'rest', m.restBilled(5)).pay, m.otPay(100, 'rest', 8).pay);
    assert.ok(m.otPay(100, 'rest', 4).pay > m.otPay(100, 'rest', 1).pay);
    ok('fix3: 休息日 4/8/12');
}
// 208–211 計算機
{
    const { evaluate, normMem, memStep } = load('utils/calculator.html', 'evaluate, normMem, memStep');
    const ev = (s) => evaluate(s);
    assert.equal(ev('100+10%'), 110); assert.equal(ev('200-10%'), 180); assert.equal(ev('50%'), 0.5); assert.equal(ev('50%*200'), 100);
    assert.equal(ev('100+10%+10%'), 121); assert.equal(ev('(100+10)%'), 1.1);
    assert.equal(ev('10 mod 3'), 1); assert.equal(ev('-7 mod 3'), 2); assert.equal(ev('7 mod -3'), -2); assert.equal(ev('2+10 mod 4*3'), 8);
    assert.throws(() => ev('5 mod 0'));
    assert.equal(ev('１＋２×３'), 7); assert.equal(ev('（1+2）*3'), 9); assert.equal(ev('１０ mod ３'), 1);
    assert.equal(normMem(8), 8); assert.equal(normMem(NaN), 0); assert.equal(normMem('5'), 0); assert.equal(normMem(null), 0); assert.equal(normMem(Infinity), 0);
    let mem = 0; mem = memStep(mem, 5, 1); mem = memStep(mem, 3, 1); assert.equal(mem, 8); mem = memStep(mem, 2, -1); assert.equal(mem, 6);
    assert.throws(() => memStep(1e308, 1e308, 1));
    ok('fix3: 計算機');
}
// 212 213 號碼驗證
{
    const m = load('utils/id-validator.html', 'twIdCheck, ubnCheck, cardCheck, twPhoneCheck, batchCheck');
    eq(m.twIdCheck('Ａ１２３４５６７８９'), m.twIdCheck('A123456789'));
    assert.ok(m.twIdCheck(' a123-456 789 ').valid);
    eq(m.twPhoneCheck('０９１２３４５６７８').valid, true);
    eq(m.twPhoneCheck('０９１２３４５６７８'), m.twPhoneCheck('0912345678'));
    assert.equal(m.ubnCheck('０４５９５２５７').valid, true);
    assert.equal(m.cardCheck('４１１１　１１１１　１１１１　１１１１').valid, true);
    const b = m.batchCheck('A123456789\nA123456788\n\n04595257x');
    assert.equal(b.rows.length, 3); assert.equal(b.rows.filter(x => x.valid).length, 1); assert.equal(b.rows.filter(x => !x.valid).length, 2);
    assert.ok(/應為 9/.test(b.rows[1].reason)); assert.equal(b.rows[2].reason, '格式不對'); assert.equal(b.rows[2].line, 4);
    const big = m.batchCheck(Array(600).fill('A123456789').join('\n'));
    assert.equal(big.rows.length, 500); assert.equal(big.truncated, true); assert.equal(m.batchCheck('04595257').rows[0].type, '統編');
    ok('fix3: 號碼驗證全形與批次');
}
// 214 215 216 中文數字
{
    const m = load('utils/cn-number.html', 'convert, parseDate, batchConvert, numStr');
    eq(m.convert('１２，３４５'), m.convert('12,345'));
    assert.equal(m.numStr(m.convert('１２，３４５').p), '12345');
    const d = m.parseDate('民國元年1月1日'); assert.ok(d.ok && d.y === 1912 && d.m === 1 && d.d === 1, JSON.stringify(d));
    assert.equal(m.parseDate('民國１１３年３月５日').y, 2024); assert.equal(m.parseDate('民國前1年1月1日').y, 1911);
    const b = m.batchConvert('12345.67\n壹萬元整\n\nabc\n１０００');
    assert.equal(b.rows.length, 4);
    assert.equal(b.rows[0].out, '新臺幣壹萬貳仟參佰肆拾伍元陸角柒分'); assert.equal(b.rows[1].out, '10000'); assert.equal(b.rows[2].ok, false); assert.ok(b.rows[2].out); assert.equal(b.rows[3].out, '新臺幣壹仟元整');
    assert.equal(m.batchConvert(Array(300).fill('1').join('\n')).rows.length, 200);
    assert.equal(m.batchConvert(Array(300).fill('1').join('\n')).truncated, true);
    ok('fix3: 中文數字');
}
// 217 時間戳
{
    const { parseTimeLine } = load('utils/timestamp.html', 'parseTimeLine');
    const t = (s, tz = 'UTC') => { const r = parseTimeLine(s, tz); assert.ok(r.ok, s + ' ' + JSON.stringify(r)); return new Date(r.ms).toISOString().slice(0, 16); };
    assert.equal(t('2024-05-20 8:30 PM'), '2024-05-20T20:30'); assert.equal(t('2024-05-20 12:00 AM'), '2024-05-20T00:00'); assert.equal(t('2024-05-20 12:00 PM'), '2024-05-20T12:00');
    assert.equal(t('2024-05-20 8:30 am'), '2024-05-20T08:30'); assert.equal(t('2024-05-20 下午3:30'), '2024-05-20T15:30'); assert.equal(t('2024-05-20 晚上 9:00'), '2024-05-20T21:00');
    assert.equal(t('2024-05-20 上午 12:10'), '2024-05-20T00:10'); assert.equal(t('2024-05-20 中午12:00'), '2024-05-20T12:00');
    assert.equal(t('２０２４-０５-２０ １０:００'), '2024-05-20T10:00'); assert.equal(t('2024年5月20日下午3:30'), '2024-05-20T15:30');
    assert.equal(parseTimeLine('2024-05-20 13:00 PM', 'UTC').ok, false);
    assert.equal(t('2024-05-20 20:30'), '2024-05-20T20:30');
    assert.equal(parseTimeLine('1700000000', 'UTC').ok, true);
    ok('fix3: 時間戳 12 小時制');
}
// 218 cron 時區
{
    const { parseCron, nextRuns, nextRunsTz, fmtWall, tzValid } = load('utils/cron-parser.html', 'parseCron, nextRuns, nextRunsTz, fmtWall, tzValid');
    const from = new Date(Date.UTC(2026, 0, 1, 0, 0));
    const r = nextRunsTz(parseCron('0 9 * * *'), from, 3, 'UTC');
    assert.equal(r[0].toISOString(), '2026-01-01T09:00:00.000Z');
    assert.ok(fmtWall(r[0], 'Asia/Taipei').endsWith('17:00')); assert.ok(fmtWall(r[0], 'UTC').endsWith('09:00'));
    assert.equal(nextRunsTz(parseCron('0 9 * * *'), from, 1, 'Asia/Taipei')[0].toISOString(), '2026-01-01T01:00:00.000Z');
    // 週與 AND / lead 規則在時區版同樣有效
    const runs = nextRunsTz(parseCron('0 0 */2 * 1'), from, 8, 'UTC');
    assert.ok(runs.length && runs.every(d => d.getUTCDay() === 1 && d.getUTCDate() % 2 === 1));
    // 夏令不存在時刻（紐約 2026-03-08 02:30）略過
    const dst = nextRunsTz(parseCron('30 2 * * *'), new Date(Date.UTC(2026, 2, 7, 12)), 3, 'America/New_York');
    assert.ok(dst.every(d => fmtWall(d, 'America/New_York').endsWith('02:30')) && !dst.some(d => fmtWall(d, 'America/New_York').startsWith('2026-03-08')));
    assert.ok(tzValid('Asia/Tokyo') && !tzValid('Foo/Bar') && !tzValid(''));
    assert.ok(nextRuns(parseCron('0 9 * * *'), from, 2).length === 2); // 本機版仍可用
    ok('fix3: cron 時區');
}
// 219 倒數跨午夜
{
    const { todayProgress: tp } = load('utils/countdown.html', 'todayProgress');
    const H = (h) => h * 3600, a = H(22), b = H(6);
    assert.equal(tp(H(23), a, b).state, 'during'); assert.equal(tp(H(3), a, b).state, 'during'); assert.equal(tp(H(12), a, b).state, 'before');
    assert.equal(tp(H(23), a, b).remaining, H(7)); assert.equal(tp(H(3), a, b).remaining, H(3));
    const f1 = tp(H(23), a, b).fraction, f2 = tp(H(23.999), a, b).fraction, f3 = tp(0, a, b).fraction, f4 = tp(H(3), a, b).fraction;
    assert.ok(f1 < f2 && f2 <= f3 + 0.01 && f3 < f4 && f4 < 1, [f1, f2, f3, f4].join());
    assert.ok(Math.abs(tp(a, a, b).fraction) < 1e-9); assert.equal(tp(H(10), H(9), H(18)).state, 'during');
    assert.equal(tp(0, H(10), H(10)).state, 'invalid'); assert.equal(tp(0, NaN, H(1)).state, 'invalid');
    ok('fix3: 倒數跨午夜');
}
// 220 食譜中文量
{
    const { parseLine, scaleLine } = load('utils/recipe-scaler.html', 'parseLine, scaleLine');
    const sc = (l, f) => scaleLine(parseLine(l), f).text;
    assert.equal(sc('牛奶 一杯', 2), '牛奶 2杯'); assert.equal(sc('半杯', 2), '1杯'); assert.equal(sc('雞蛋 兩顆', 2), '雞蛋 4顆');
    assert.equal(sc('糖 十五克', 2), '糖 30克'); assert.equal(sc('水 二十ml', 2), '水 40ml'); assert.equal(sc('鹽 三分之一茶匙', 3), '鹽 1茶匙');
    assert.equal(sc('牛奶 一杯半', 2), '牛奶 3杯'); assert.equal(sc('牛奶 1杯半', 2), '牛奶 3杯'); assert.equal(sc('牛奶 2 杯', 2), '牛奶 4 杯');
    assert.equal(parseLine('一些鹽').ok, false); assert.equal(parseLine('適量鹽').ok, false); assert.equal(parseLine('第一次攪拌').ok, false);
    assert.equal(sc('烤 180°C', 2), '烤 180°C');
    ok('fix3: 食譜中文數量');
}
// 221 股價檔位
{
    const { tickCheck: t } = load('utils/stock-cost.html', 'tickCheck');
    let r = t(100.03, 'stock'); assert.equal(r.ok, false); assert.equal(r.nearest, 100); assert.equal(r.tick, 0.5);
    assert.equal(t(100.5, 'stock').ok, true); assert.equal(t(9.99, 'stock').ok, true); assert.equal(t(9.995, 'stock').ok, false); assert.equal(t(49.95, 'stock').ok, true);
    assert.equal(t(10.02, 'stock').nearest, 10); assert.equal(t(50.05, 'stock').ok, false); assert.equal(t(99.9, 'stock').ok, true); assert.equal(t(500.5, 'stock').ok, false); assert.equal(t(501, 'stock').ok, true);
    assert.equal(t(1002, 'stock').nearest, 1000); assert.equal(t(1005, 'stock').ok, true); assert.equal(t(0.1 + 0.2, 'stock').ok, true);
    assert.equal(t(60.05, 'etf').ok, true); assert.equal(t(30.03, 'etf').ok, true); assert.equal(t(0, 'stock'), null); assert.equal(t(NaN, 'stock'), null);
    ok('fix3: 股價檔位');
}
// 222 英呎吋
{
    const { parseFtIn, ftInStr } = load('utils/unit-converter.html', 'parseFtIn, ftInStr');
    const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' ' + b);
    close(parseFtIn('5\'10"'), 177.8); close(parseFtIn('5ft10in'), 177.8); close(parseFtIn('5 ft 10 in'), 177.8); close(parseFtIn('５′１０″'), 177.8);
    close(parseFtIn('6\''), 182.88); close(parseFtIn('5ft 9.5'), 176.53);
    assert.equal(parseFtIn('abc'), null); assert.equal(parseFtIn('170'), null); assert.equal(parseFtIn(''), null);
    assert.equal(ftInStr(170), '5 ft 6.9 in'); assert.equal(ftInStr(177.8), '5 ft 10 in'); assert.equal(ftInStr(182.88), '6 ft 0 in'); assert.equal(ftInStr(NaN), '—');
    assert.equal(ftInStr(2.54 * 71.97), '6 ft 0 in'); // 進位到 12 吋
    ok('fix3: 英呎吋');
}
// 223 配速對照
{
    const { paceTable, fmtTime } = load('utils/pace-calc.html', 'paceTable, fmtTime');
    const rows = paceTable(300, 2);
    assert.equal(rows.length, 5); assert.ok(rows[2].center); eq(rows.map(r => r.spk), [290, 295, 300, 305, 310]);
    eq(rows[2].times.map(fmtTime), ['25:00', '50:00', '1:45:29', '3:30:59']);
    assert.equal(paceTable(8, 5).every(r => r.spk > 0), true); assert.equal(paceTable(8, 5).length, 7);
    assert.equal(paceTable(0).length, 0); assert.equal(paceTable(NaN).length, 0); assert.equal(paceTable(300, 99).length, 21); assert.equal(paceTable(300, 0).length, 1);
    ok('fix3: 配速對照');
}
// 224 記帳本匯入
{
    const m = load('utils/expense-tracker.html', 'importExpenses, toCSV, validEntry');
    const ex = [
        { id: 'a', d: '2024-05-01', type: 'out', cat: '餐飲', amt: 120, note: '午餐' }, { id: 'b', d: '2024-05-01', type: 'out', cat: '餐飲', amt: 120, note: '午餐' },
        { id: 'c', d: '2024-05-02', type: 'in', cat: '薪資', amt: 50000, note: '-bonus' }, { id: 'd', d: '2024-05-03', type: 'out', cat: '購物', amt: 12.5, note: '=1+1, "x"' },
    ];
    const csv = m.toCSV(ex, true, null);
    let r = m.importExpenses(csv, ex);
    assert.equal(r.err, undefined); assert.equal(r.add.length, 0); assert.equal(r.dup, 4); assert.equal(r.bad.length, 0);   // 匯出再匯入同一份不產生重複
    r = m.importExpenses(csv, []);
    assert.equal(r.add.length, 4); assert.equal(r.add[2].note, '-bonus'); assert.equal(r.add[3].note, '=1+1, "x"'); assert.equal(new Set(r.add.map(e => e.id)).size, 4);
    assert.ok(r.add.every(e => m.validEntry(e)));
    r = m.importExpenses(csv, ex.slice(0, 1));
    assert.equal(r.dup, 1); assert.equal(r.add.length, 3);
    // 壞列：行號、略過；別名標題
    r = m.importExpenses('日期,金額,類別,說明\n2024-05-01,100,餐飲,a\n2024-13-01,5,餐飲,b\n2024-05-02,abc,餐飲,c\n2024-05-03,-5,餐飲,d\n2024/5/4,"1,200",亂寫,e', []);
    assert.equal(r.add.length, 2); eq(r.bad.map(b => b.row), [3, 4, 5]); assert.equal(r.add[1].cat, '其他'); assert.equal(r.add[1].amt, 1200); assert.equal(r.add[1].d, '2024-05-04'); assert.equal(r.add[0].type, 'out');
    r = m.importExpenses('日期,收支,金額\n2024-05-01,收入,10\n2024-05-01,亂,10', []);
    assert.equal(r.add.length, 1); assert.equal(r.add[0].type, 'in'); assert.equal(r.bad[0].row, 3);
    // 超過上限整批拒絕；格式錯誤
    r = m.importExpenses('日期,金額\n2024-05-01,1\n2024-05-02,2', ex, [], 5); assert.ok(r.err && !r.add);
    assert.ok(m.importExpenses('foo,bar\n1,2', []).err); assert.ok(m.importExpenses('', []).err); assert.ok(m.importExpenses('日期,金額\n"x', []).err);
    assert.ok(m.importExpenses('日期,金額\n', []).err);
    ok('fix3: 記帳本 CSV 匯入');
}
// 225 油耗匯入
{
    const m = load('utils/fuel-log.html', 'importFuel, toCSV, validEntry');
    const ex = [{ id: '1', d: '2024-01-01', odo: 1000, l: 30, p: 30, full: true }, { id: '2', d: '2024-01-10', odo: 1400.5, l: 25.5, p: 31.2, full: false }, { id: '3', d: '2024-01-20', odo: 1800, l: 28, p: 0, full: true }];
    const csv = m.toCSV(ex);
    let r = m.importFuel(csv, []);
    assert.equal(r.add.length, 3); eq(r.add.map(({ id, ...x }) => x), ex.map(({ id, ...x }) => x));          // 匯出再匯入結果相同
    r = m.importFuel(csv, ex); assert.equal(r.add.length, 0); assert.equal(r.dup, 3); assert.equal(r.bad.length, 0);
    // 里程倒退 / 重複 / 壞欄位
    r = m.importFuel('日期,里程,公升,單價,金額,加滿\n2024-02-01,500,30,30,900,是\n2024-02-02,2000,30,30,900,是\n2024-01-05,1000,10,30,300,是\n2024-02-03,2100,0,30,0,是\n2024-02-30,2200,30,30,900,是\n2024-02-04,2300,30,30,900,也許', ex);
    eq(r.bad.map(b => b.row), [2, 4, 5, 6, 7]); assert.ok(/倒退/.test(r.bad[0].reason)); assert.ok(/已有另一筆/.test(r.bad[2 - 1] ? r.bad[1].reason : '')); assert.equal(r.add.length, 1); assert.equal(r.add[0].odo, 2000);
    r = m.importFuel('date,odometer,liters,amount\n2024-03-01,3000,10,300', []); assert.equal(r.add[0].p, 30); assert.equal(r.add[0].full, true);
    // 同一檔內互相矛盾：第二列日期較晚但里程較小
    r = m.importFuel('日期,里程,公升\n2024-03-01,3000,10\n2024-03-05,2500,10', []); assert.equal(r.add.length, 1); assert.equal(r.bad[0].row, 3);
    r = m.importFuel('日期,里程,公升\n2024-03-01,3000,10', ex, 3); assert.ok(r.err && !r.add);
    assert.ok(m.importFuel('a,b\n1,2', []).err); assert.ok(m.importFuel('日期,里程,公升\n', []).err);
    ok('fix3: 油耗 CSV 匯入');
}
// 226 工時匯入
{
    const m = load('utils/time-tracker.html', 'importLogs, toCsv, cleanLogs, cleanProjects, addProject');
    const projects = [{ id: 'p1', name: '專案A', color: '#4f8cff', rate: 100, study: false, goal: 0 }, { id: 'p2', name: '=危險', color: '#4f8cff', rate: 0, study: false, goal: 0 }];
    const t = (y, mo, d, h, mi) => new Date(y, mo - 1, d, h, mi, 17).getTime();
    const logs = [{ id: 'l1', p: 'p1', s: t(2024, 5, 1, 9, 0), e: t(2024, 5, 1, 10, 30), note: '會議' }, { id: 'l2', p: 'p2', s: t(2024, 5, 1, 23, 0), e: t(2024, 5, 2, 1, 0), note: '-夜' }];
    const csv = m.toCsv(logs, projects);
    let r = m.importLogs(csv, logs, projects);
    assert.equal(r.err, undefined); assert.equal(r.add.length, 0); assert.equal(r.dup, 2); assert.equal(r.bad.length, 0); assert.equal(r.newProjects.length, 0);   // 匯出再匯入不重複
    r = m.importLogs(csv, [], []);
    assert.equal(r.add.length, 2); assert.equal(r.newProjects.length, 2); assert.equal(r.total, 2);
    const names = Object.fromEntries(r.newProjects.map(p => [p.id, p.name])); eq(r.add.map(l => names[l.p]).sort(), ['=危險', '專案A']);
    const back = r.add.find(l => names[l.p] === '=危險'); assert.equal(back.note, '-夜'); assert.equal(back.e - back.s, 2 * 3600e3);     // 跨日結束
    assert.equal(m.cleanLogs(r.add).length, 2); assert.equal(m.cleanProjects(r.newProjects).length, 2);
    // 起訖顛倒、壞格式
    r = m.importLogs('專案,日期,開始,結束,時數,金額,備註\nX,2024-05-01,10:00,09:00,,,\nX,2024-05-01,10:00,10:00,,,\nX,2024-05-01,9:00,10:00,,,ok\nX,2024-05-32,9:00,10:00,,,\n,2024-05-01,9:00,10:00,,,\nX,2024-05-01,25:00,26:00,,,', [], []);
    eq(r.bad.map(b => b.row), [2, 3, 5, 6, 7]); assert.equal(r.add.length, 1); assert.equal(r.newProjects.length, 1);
    // 專案 50 個上限：新專案的列拒絕，既有專案仍可
    const many = Array.from({ length: 50 }, (_, i) => ({ id: 'q' + i, name: 'P' + i, color: '#4f8cff', rate: 0, study: false, goal: 0 }));
    r = m.importLogs('專案,日期,開始,結束\nNEW,2024-05-01,9:00,10:00\nP3,2024-05-01,9:00,10:00', [], many);
    assert.equal(r.add.length, 1); assert.equal(r.bad.length, 1); assert.equal(r.newProjects.length, 0); assert.ok(/上限/.test(r.bad[0].reason));
    // 同一檔內新專案不重複建立
    r = m.importLogs('專案,日期,開始,結束\nN,2024-05-01,9:00,10:00\nN,2024-05-02,9:00,10:00', [], []); assert.equal(r.newProjects.length, 1); assert.equal(r.add[0].p, r.add[1].p);
    assert.ok(m.importLogs('a,b\n1,2', [], []).err); assert.ok(m.importLogs('專案,日期,開始,結束\n', [], []).err);
    ok('fix3: 工時 CSV 匯入');
}
// 229 現金流
{
    const { parseList } = load('utils/finance-calc.html', 'parseList');
    eq(parseList('(500) 600'), [-500, 600]); eq(parseList('−100 60 60'), [-100, 60, 60]); eq(parseList('－100，60，60'), [-100, 60, 60]);
    eq(parseList('(1,000) 2,000'), [-1000, 2000]); eq(parseList('-1,000,000 300,000'), [-1000000, 300000]); eq(parseList('１００　２００'), [100, 200]);
    eq(parseList('( 500 ),600'), [-500, 600]); eq(parseList('100,200,300'), [100, 200, 300]); assert.equal(parseList('(abc) 1'), null);
    ok('fix3: 現金流括號 / 全形減號');
}
// 230 面額複製
{
    const m = load('utils/cash-count.html', 'countText, total, fmtMoney, activeDenoms');
    const vs = m.activeDenoms('twd', false).map(d => d.v), counts = { 1000: 3, 500: 0, 100: 2, 1: 5 };
    const txt = m.countText(counts, 'twd', vs), lines = txt.split('\n');
    assert.ok(lines.includes('1,000 × 3 = NT$3,000') && lines.includes('100 × 2 = NT$200') && lines.includes('1 × 5 = NT$5')); assert.ok(!txt.includes('500 ×'));
    assert.ok(lines[lines.length - 1].startsWith('總額 ' + m.fmtMoney(m.total(counts).sum, 'twd'))); assert.ok(txt.includes('NT$3,205'));
    assert.equal(m.countText({}, 'twd', vs), ''); assert.equal(m.countText({ 1000: 0 }, 'twd', vs), '');
    assert.ok(m.countText({ 100: 1, 25: 4 }, 'usd', m.activeDenoms('usd', false).map(d => d.v)).includes('$2.00'));
    ok('fix3: 面額複製');
}
// 231 統計全形
{
    const m = load('utils/math-sci-calc.html', 'parseNums, parseNum, big');
    eq(m.parseNums('１ ２ ３').xs, [1, 2, 3]); eq(m.parseNums('１，２，３').xs, m.parseNums('1,2,3').xs); eq(m.parseNums('１，０００　２').xs, [1000, 2]);
    assert.equal(m.parseNum('－５'), -5); assert.equal(m.parseNum('−5'), -5); assert.equal(m.parseNum('１．５'), 1.5); assert.equal(m.big('１２３'), 123n);
    ok('fix3: 統計全形數字');
}
// 232 進位全形
{
    const { parseBig } = load('utils/base-converter.html', 'parseBig');
    assert.equal(parseBig('ＦＦ', 16), 255n); assert.equal(parseBig('１２３', 10), 123n); assert.equal(parseBig('ＦＦ　', 16), 255n); assert.equal(parseBig('ｆｆ', 16), 255n);
    assert.equal(parseBig('−１０', 10), -10n); assert.equal(parseBig('１１１１_００００', 2), 240n); assert.equal(parseBig('１１１１＿００００', 2), 240n); assert.equal(parseBig('ＧＧ', 16), null);
    ok('fix3: 進位全形');
}
