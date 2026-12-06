// 稽核修正：千分位清單、食譜縮放、CSV 排序 / 歐式小數 / 前導 0、民國前、cron AND、夏令不存在時刻、X 字數、千分位前導 0、tan、預產期
const { load, ok } = require('./_load');
const assert = require('assert');
const eq = assert.deepStrictEqual;

// 1 千分位清單（finance-calc / math-sci-calc）
{
    const { parseList } = load('utils/finance-calc.html', 'parseList');
    eq(parseList('-1,000,000 300,000 400,000 500,000'), [-1000000, 300000, 400000, 500000]);
    eq(parseList('-100,60,60'), [-100, 60, 60]);
    eq(parseList('100,200,300'), [100, 200, 300]);
    const { parseNums } = load('utils/math-sci-calc.html', 'parseNums');
    eq(parseNums('1,000 2,000 3').xs, [1000, 2000, 3]);
    eq(parseNums('1,2,3').xs, [1, 2, 3]);
    ok('fix2: 千分位清單');
}
// 2 3 食譜
{
    const { parseLine, scaleLine } = load('utils/recipe-scaler.html', 'parseLine, scaleLine');
    const sc = (l, f) => scaleLine(parseLine(l), f).text;
    assert.ok(sc('1 cup (240 ml) milk', 2).includes('(480 ml)'), sc('1 cup (240 ml) milk', 2));
    assert.equal(sc('牛奶 1杯半', 2), '牛奶 3杯');
    ok('fix2: 食譜括號量 / 杯半');
}
// 4 5 6 CSV
{
    const m = load('utils/csv-tool.html', 'sortRows, normNumber');
    const col = ['10', '9', '1,000', 'NT$1,200'].map(x => [x]);
    eq(m.sortRows(col, 0, 1).map(r => r[0]), ['9', '10', '1,000', 'NT$1,200']);
    assert.equal(m.normNumber('1.234,56'), '1234.56');
    assert.equal(m.normNumber('12,5'), '12.5');
    assert.equal(m.normNumber('1,234.56'), '1234.56');
    assert.equal(m.normNumber('1,234'), '1234');
    const o = Util.toObjects(['a', 'b', 'c', 'd', 'e'], [['007', '0912345678', '12345678901234567890', '0', '-1.5']])[0];
    eq(o, { a: '007', b: '0912345678', c: '12345678901234567890', d: 0, e: -1.5 });
    ok('fix2: CSV 排序 / 歐式小數 / 前導 0');
}
// 7 民國前
{
    const { parseDate } = load('utils/cn-number.html', 'parseDate');
    const r = parseDate('民國前1年1月1日');
    assert.ok(r.ok && r.y === 1911 && r.m === 1 && r.d === 1, JSON.stringify(r));
    assert.equal(parseDate('民國113年3月5日').y, 2024);
    ok('fix2: 民國前');
}
// 8 cron：*/2 視為星號 → 日與週取 AND
{
    const { parseCron, nextRuns } = load('utils/cron-parser.html', 'parseCron, nextRuns');
    const runs = nextRuns(parseCron('0 0 */2 * 1'), new Date(2024, 0, 1), 10);
    assert.ok(runs.length && runs.every(d => d.getDay() === 1 && d.getDate() % 2 === 1), runs.map(String).join('\n'));
    const either = nextRuns(parseCron('0 0 1 * 1'), new Date(2024, 0, 1), 10);
    assert.ok(either.some(d => d.getDay() !== 1) && either.some(d => d.getDate() !== 1)); // 兩欄都是明確值仍是 OR
    ok('fix2: cron 日週 AND');
}
// 9 夏令不存在時刻
{
    const { parseInZone } = load('utils/timestamp.html', 'parseInZone');
    assert.equal(new Date(parseInZone('2024-03-10 02:30', 'America/New_York')).toISOString(), '2024-03-10T07:30:00.000Z');
    assert.equal(new Date(parseInZone('2024-03-10 03:30', 'America/New_York')).toISOString(), '2024-03-10T07:30:00.000Z');
    assert.equal(new Date(parseInZone('2024-11-03 01:30', 'America/New_York')).toISOString(), '2024-11-03T05:30:00.000Z');
    assert.equal(new Date(parseInZone('2024-07-01 12:00', 'Asia/Taipei')).toISOString(), '2024-07-01T04:00:00.000Z');
    ok('fix2: 夏令不存在時刻');
}
// 10 11 text-tools
{
    const { socialMeasure, numFormat } = load('utils/text-tools.html', 'socialMeasure, numFormat');
    assert.equal(socialMeasure('👨‍👩‍👧‍👦', 'x').used, 2);
    assert.equal(socialMeasure('🇹🇼', 'x').used, 2);
    assert.equal(socialMeasure('é', 'x').used, 1);
    assert.equal(socialMeasure('abc', 'x').used, 3);
    assert.equal(numFormat('00123', { decimals: 2 }).text, '123.00');
    assert.equal(numFormat('0.5', { decimals: 1 }).text, '0.5');
    assert.equal(numFormat('0001234567').text, '0,001,234,567'); // 不指定小數位時保留原樣（007）
    ok('fix2: X 字數 / 千分位前導 0');
}
// 12 tan
{
    const { evaluate } = load('utils/calculator.html', 'evaluate');
    assert.throws(() => evaluate('tan(90)'));
    assert.throws(() => evaluate('tan(270)'));
    assert.ok(Math.abs(evaluate('tan(45)') - 1) < 1e-9);
    ok('fix2: tan 90');
}
// 13 預產期
{
    const { preg } = load('utils/health-calc.html', 'preg, dueDate, gestAge');
    for (const lmp of ['2024-01-01', '2024-03-15', '2023-08-31']) {
        const r = preg(lmp, '2024-05-01');
        assert.equal(r.marks.find(x => x[0] === 40)[1], r.due, lmp);
    }
    ok('fix2: 預產期 = 第 40 週');
}
{
    const { zonedToMs: z } = load('utils/timezone.html', 'zonedToMs');
    assert.equal(new Date(z(2024, 3, 10, 2, 30, 'America/New_York')).toISOString(), '2024-03-10T07:30:00.000Z');
    const i = load('utils/ics-gen.html', 'toUtc');
    assert.equal(i.toUtc('2024-03-10', '02:30', 'America/New_York'), '20240310T073000Z');
    ok('fix2: timezone / ics 不存在時刻');
}
