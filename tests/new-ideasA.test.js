// IDEAS 187–255 批次 A：json-formatter 修復、text-diff patch、csv-tool 防公式 / 百分比 / Big5
const { load, ok } = require('./_load');
const assert = require('assert');

// 190 / 227 / 228 csv-tool
{
    const m = load('utils/csv-tool.html', 'decodeBytes, guardFormula, normNumber');
    assert.strictEqual(m.decodeBytes(new Uint8Array([0xA7, 0x41, 0xA6, 0x6E, 0x2C, 0x31])).text, '你好,1');
    assert.strictEqual(m.decodeBytes(new Uint8Array([0xA7, 0x41, 0xA6, 0x6E])).enc, 'big5');
    assert.strictEqual(m.decodeBytes(new TextEncoder().encode('你好')).enc, 'utf-8');
    assert.deepStrictEqual(m.guardFormula([['=1+1', '-5', '@SUM(A1)', '+x', 'abc', '-', 7]]), [["'=1+1", '-5', "'@SUM(A1)", "'+x", 'abc', "'-", 7]]);
    assert.strictEqual(m.normNumber('5%'), null);
    assert.strictEqual(m.normNumber('5%', null, 'frac'), '0.05');
    assert.strictEqual(m.normNumber('12.5 %', null, 'frac'), '0.125');
    assert.strictEqual(m.normNumber('5%', null, 'keep'), '5');
    assert.strictEqual(m.normNumber('abc%', null, 'frac'), null);
    assert.strictEqual(m.normNumber('1,234', null, 'frac'), '1234');
    ok('ideasA: csv decode / guard / percent');
}
// 192 text-diff makePatch 與 applyPatch 往返
{
    const m = load('utils/text-diff.html', 'diffSeq, splitKeepEol, parsePatch, applyPatch, makePatch');
    const cases = [
        ['a\nb\nc\n', 'a\nB\nc\n'], ['a\nb\nc', 'a\nb\nc\nd'], ['', 'x\ny\n'], ['1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n11\n12\n', '1\n2x\n3\n4\n5\n6\n7\n8\n9\n10\n11x\n12\n'],
        ['x\ny\n', ''], ['a\n', 'a'], ['中文\n行二\n', '中文\n行三\n'], ['a\n\n\nb\n', 'a\nb\n']
    ];
    for (const [a, b] of cases) {
        const p = m.makePatch(a, b);
        assert.ok(p.startsWith('--- a/file\n+++ b/file\n'), JSON.stringify(p));
        const r = m.applyPatch(a, p);
        assert.ok(r.ok && r.failed === 0 && r.text === b, JSON.stringify([a, b, p, r]));
    }
    assert.strictEqual(m.makePatch('same\n', 'same\n'), '');
    ok('ideasA: makePatch round trip');
}
// 189 json-formatter 嘗試修復
{
    const { repairJSON } = load('utils/json-formatter.html', 'repairJSON');
    const a = repairJSON("{'a':1,}");
    assert.deepStrictEqual(JSON.parse(a.text), { a: 1 });
    assert.ok(a.changes.includes('單引號改成雙引號') && a.changes.includes('移除尾逗號'));
    const b = repairJSON('{a:1, // c\n b:[1,2,]}');
    assert.deepStrictEqual(JSON.parse(b.text), { a: 1, b: [1, 2] });
    assert.deepStrictEqual(repairJSON('{"a":"x//y","b":true}').changes, []);
    assert.deepStrictEqual(JSON.parse(repairJSON('/* c */ {"k": \'it\\\'s "q"\'}').text), { k: 'it\'s "q"' });
    ok('ideasA: json repair');
}
