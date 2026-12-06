// plan-board / game-tools / zettel / power-cost：上限與保留提示改用 Chrome.toast，不再用 alert（會擋畫面）
import assert from 'assert';
import fs from 'fs';
import { repo } from './lib.mjs';
for (const f of ['utils/plan-board.html', 'game-assist/game-tools.html', 'utils/zettel.html', 'utils/power-cost.html']) {
    const s = fs.readFileSync(repo + '/' + f, 'utf8');
    assert.ok(!/\balert\(/.test(s), f + ' 仍有 alert()');
    assert.ok(/Chrome\.toast\(/.test(s), f + ' 沒有 Chrome.toast');
}
console.log('toast-limits ok');
