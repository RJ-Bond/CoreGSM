import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { busiestDay, busyWindow, changePct, dailyPeaks, minutesText, sparkPoints, splitServers, stripCommonPrefix, trendText, uptimeBar, weekEvents, windowText, wrapName } from '../src/alerts/digestLogic.ts';

describe('digest logic', () => {
  it('takes the highest online of each day', () => {
    const dayOf = (ts: number) => (ts < 100 ? 'a' : ts < 200 ? 'b' : 'c');
    const rows = [{ ts: 1, players: 3 }, { ts: 50, players: 9 }, { ts: 120, players: 4 }, { ts: 999, players: 99 }];
    assert.deepEqual(dailyPeaks(rows, ['a', 'b', 'x'], dayOf), [9, 4, 0]);
  });
  it('compares with the week before', () => {
    assert.equal(changePct(15, 10), 50);
    assert.equal(changePct(5, 10), -50);
    assert.equal(changePct(5, 0), null);
  });
  it('lays out the line inside the box', () => {
    const p = sparkPoints([0, 5, 10], 100, 20);
    assert.deepEqual(p, [[0, 20], [50, 10], [100, 0]]);
    assert.deepEqual(sparkPoints([0, 0], 10, 10), [[0, 10], [10, 10]]);
  });
});

describe('digest names', () => {
  it('cuts the shared start so the difference shows', () => {
    assert.deepEqual(stripCommonPrefix(['[RU] Just-Skill.Ru | Standard', '[RU] Just-Skill.Ru | Hardcore']), ['Standard', 'Hardcore']);
  });
  it('leaves a single name and names without a shared start alone', () => {
    assert.deepEqual(stripCommonPrefix(['Alpha']), ['Alpha']);
    assert.deepEqual(stripCommonPrefix(['Alpha', 'Beta']), ['Alpha', 'Beta']);
  });
  it('does not cut when a name would be left too short', () => {
    assert.deepEqual(stripCommonPrefix(['Alpha on', 'Alpha one']), ['Alpha on', 'Alpha one']);
  });
  it('wraps by words onto two lines and marks a cut', () => {
    assert.deepEqual(wrapName('Standard PvE Europe', 12), ['Standard PvE', 'Europe']);
    assert.deepEqual(wrapName('Very long server name that never ends here', 12), ['Very long', 'server name…']);
    assert.deepEqual(wrapName('Short', 12), ['Short']);
  });
});

describe('digest picture helpers', () => {
  it('trend text with an arrow', () => {
    assert.deepEqual(trendText(18), { text: '▲ 18%', kind: 'up' });
    assert.deepEqual(trendText(-5), { text: '▼ 5%', kind: 'down' });
    assert.deepEqual(trendText(0), { text: '=', kind: 'same' });
    assert.equal(trendText(null), null);
  });
  it('busiest day: the first on a tie, -1 for an empty week', () => {
    assert.equal(busiestDay([3, 9, 9, 1]), 1);
    assert.equal(busiestDay([0, 0]), -1);
  });
  it('keeps one row for «more» when there are too many servers', () => {
    assert.deepEqual(splitServers([1, 2, 3], 5), { shown: [1, 2, 3], hidden: [] });
    assert.deepEqual(splitServers([1, 2, 3, 4, 5, 6, 7], 5), { shown: [1, 2, 3, 4], hidden: [5, 6, 7] });
  });
  it('uptime bar width', () => {
    assert.equal(uptimeBar(100, 200), 200);
    assert.equal(uptimeBar(50, 200), 100);
    assert.equal(uptimeBar(0.1, 200), 3);
    assert.equal(uptimeBar(null, 200), 0);
  });
});

describe('week events', () => {
  it('record, the longest outage and new players, in that order', () => {
    const e = weekEvents({ peak: 34, peakWhen: 'пт 18:30', worst: { minutes: 130, server: 'Test' }, newPlayers: 3 });
    assert.deepEqual(e.map((x) => x.text), ['пик 34 · пт 18:30', 'самый долгий сбой 2 ч 10 мин · Test', '3 новых игрока']);
    assert.equal(e[1]!.tone, 'bad');
  });
  it('says so when there were no outages, and skips an empty week', () => {
    assert.deepEqual(weekEvents({ peak: 0, peakWhen: '', worst: null, newPlayers: 0 }), [{ tone: 'ok', text: 'сбоев не было' }]);
  });
  it('minutes as text', () => {
    assert.equal(minutesText(45), '45 мин');
    assert.equal(minutesText(120), '2 ч');
  });
});

describe('the best time to join', () => {
  it('the busiest three hours in a row, also over midnight', () => {
    const evening = Array<number>(24).fill(1);
    evening[19] = 10; evening[20] = 14; evening[21] = 12;
    assert.deepEqual(busyWindow(evening), { from: 19, to: 22, avg: 12 });
    assert.equal(windowText({ from: 19, to: 22 }), '19:00–22:00');
    const night = Array<number>(24).fill(0);
    night[23] = 5; night[0] = 6; night[1] = 5;
    assert.deepEqual(busyWindow(night), { from: 23, to: 2, avg: 5.3 });
    assert.equal(busyWindow(Array<number>(24).fill(0)), null);
  });
});
