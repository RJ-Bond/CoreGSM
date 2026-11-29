/** The analysis of a game server: the verdict of an outage, the growth of the memory, the newcomers, a player who drops often. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as L from '../src/gamenews/gameNewsInsightsLogic.ts';

const T = Date.UTC(2026, 10, 20, 15);
const M = 60_000, H = 3_600_000, D = 86_400_000;
const to = (ts: number, nick: string, ping = '', country = '') => ({ ts, nick, platform_id: nick, ping, country });

describe('why players drop', () => {
  it('sets each outage against what the plugin saw', () => {
    const outs = L.outagesOf(
      [to(T, 'a'), to(T + 2000, 'b'), to(T + 5000, 'c'),
        to(T + H, 'd'), to(T + H + 3000, 'e'), to(T + H + 4000, 'f'),
        to(T + 2 * H, 'g', 'обычно 48 мс, за 10 с до выхода 51 → 49 → 870 мс'),
        to(T + 3 * H, 'h', 'обычно 48 мс, за 10 с до выхода 50 → 49 мс'),
        to(T + 4 * H, 'i'),
        to(T + 5 * H, 'j'), to(T + 5 * H + 1000, 'k')],
      [{ ts: T - 20_000, kind: 'save', text: 'СОХРАНЕНИЕ AutoSave_1: 80 МБ' }, { ts: T - 5000, kind: 'freeze', text: 'ЗАМИРАНИЕ 6.2 с' },
        { ts: T + 4 * H - 30_000, kind: 'net', text: 'СЕТЬ СЕРВЕРА: интернет недоступен 9 с' }],
      [{ ts: T + H + M, worst_ms: 400, mem_mb: 9000, players: 10, freezes: 0 }, { ts: T + 5 * H + M, worst_ms: 7000, mem_mb: 9000, players: 10, freezes: 1 }]);
    assert.deepEqual(outs.map((o) => [o.players.length, o.verdict]), [[3, 'save'], [3, 'route'], [1, 'player_ping'], [1, 'player'], [1, 'net'], [2, 'freeze']]);
    assert.equal(outs[1].worstMs, 400);
    assert.equal(L.verdictCounts(outs).save, 1);
  });
  it('a ping that grew before the departure', () => {
    assert.equal(L.pingGrew('обычно 48 мс, за 10 с до выхода 51 → 870 мс'), true);
    assert.equal(L.pingGrew('обычно 48 мс, за 10 с до выхода 51 → 60 мс'), false);
    assert.equal(L.pingGrew(''), false);
  });
});

describe('the memory of the server', () => {
  it('the growth between restarts and the quietest hour', () => {
    const pts = [];
    for (let r = 0; r < 2; r++) for (let i = 0; i <= 600; i += 5) {
      const ts = T + r * 12 * H + i * M;
      pts.push({ ts, worst_ms: 0, mem_mb: 4000 + (i / 60) * 300, players: new Date(ts).getUTCHours() === 3 ? 1 : 10, freezes: 0 });
    }
    const m = L.memoryTrend(pts, (ts) => (new Date(ts).getUTCHours() + 3) % 24, T + 22 * H + 5 * M);
    assert.equal(m.perHourMb, 300);
    assert.equal(m.restarts, 1);
    assert.equal(m.nowMb, 7000);
    assert.deepEqual(m.quietHour, { hour: 6, players: 1 });
  });
});

describe('newcomers', () => {
  it('who came back, who left at once or without a character', () => {
    const rows: L.ConnRow[] = [{ ts: T - 29 * D, kind: 'join', platform_id: 'old', nick: 'old', minutes: -1 }];
    const j = (ts: number, id: string) => rows.push({ ts, kind: 'join', platform_id: id, nick: id, minutes: -1 });
    const l = (ts: number, id: string, minutes: number, nick = id) => rows.push({ ts, kind: 'leave', platform_id: id, nick, minutes });
    j(T - 16 * D, 'n1'); l(T - 16 * D + 5 * M, 'n1', 5); j(T - 15 * D, 'n1'); j(T - 8 * D, 'n1');
    j(T - 16 * D, 'n2'); l(T - 16 * D + H, 'n2', 60);
    l(T - 15 * D, 'nc', 3, '');
    j(T - 2 * D, 'n3');
    const weekOf = (ts: number) => new Date(ts - ((new Date(ts).getUTCDay() + 6) % 7) * D).toISOString().slice(0, 10);
    const c = L.cohorts(rows, weekOf, T);
    assert.deepEqual(c.map((x) => [x.newcomers, x.nextDays, x.afterWeek, x.shortFirst, x.noCharacter]), [[1, 0, null, 0, 0], [2, 1, 1, 1, 1]]);
  });
});

describe('a player who drops often', () => {
  it('far above the others; nobody when everybody drops alike', () => {
    const lv = [];
    for (let i = 0; i < 6; i++) lv.push({ ts: T - i * H, platform_id: 'x', nick: 'Darius', reason: 'Timeout', ping: 'обычно 90 мс', country: 'KZ' });
    for (let p = 0; p < 30; p++) lv.push({ ts: T, platform_id: `p${p}`, nick: 'p', reason: p < 3 ? 'Timeout' : 'LeftGame', ping: '', country: 'RU' });
    assert.deepEqual(L.droppers(lv, T - 2 * H).map((p) => [p.nick, p.timeouts, p.today, p.country]), [['Darius', 6, 3, 'KZ']]);
    const all = [];
    for (let p = 0; p < 5; p++) for (let i = 0; i < 6; i++) all.push({ ts: T - i * H, platform_id: `p${p}`, nick: 'p', reason: 'Timeout', ping: '', country: '' });
    assert.deepEqual(L.droppers(all, T), []);
  });
});

describe('the words of the causes and the usual ping', () => {
  it('only the causes that were, the server ones first', () => {
    const c = L.verdictCounts([]);
    assert.equal(L.causesLine(c), '');
    c.player = 6; c.save = 1;
    assert.equal(L.causesLine(c), '💾 замирание при сохранении 1 · 👤 одиночный обрыв 6');
  });
  it('the median of «обычно … мс»', () => {
    assert.equal(L.usualPing(['обычно 48 мс, за 10 с до выхода 51 мс', 'обычно 60 мс', '', 'обычно 52 мс']), 52);
    assert.equal(L.usualPing(['обычно 40 мс', 'обычно 50 мс']), 45);
    assert.equal(L.usualPing(['']), null);
  });
});

describe('the server seen from outside (the polls of the panel)', () => {
  const polls = (from: number, n: number, ping: number, online = 1) => Array.from({ length: n }, (_, i) => ({ ts: from + i * 30_000, online, ping: online ? ping : null }));
  it('down, slow or as usual against the hour before', () => {
    const hour = polls(T - H, 110, 40);
    assert.equal(L.outsideOf([...hour, ...polls(T - 30_000, 3, 0, 0)], T, T + 5000)?.state, 'down');
    assert.deepEqual(L.outsideOf([...hour, ...polls(T - 30_000, 3, 400)], T, T + 5000), { state: 'slow', ping: 400, usual: 40 });
    assert.equal(L.outsideOf([...hour, ...polls(T - 30_000, 3, 45)], T, T + 5000)?.state, 'ok');
    assert.equal(L.outsideOf([], T, T), null);
  });
  it('several at once while the panel could not reach the server either: the network of the server', () => {
    const p = [...polls(T - H, 110, 40), ...polls(T - 30_000, 3, 0, 0)];
    const [o] = L.outagesOf([to(T, 'a'), to(T + 2000, 'b'), to(T + 4000, 'c')], [], [], p);
    assert.equal(o.verdict, 'net');
    assert.equal(o.outside?.state, 'down');
    const [r] = L.outagesOf([to(T, 'a'), to(T + 2000, 'b'), to(T + 4000, 'c')], [], [], [...polls(T - H, 110, 40), ...polls(T - 30_000, 3, 42)]);
    assert.equal(r.verdict, 'route');
    assert.equal(r.outside?.state, 'ok');
  });
});

describe('the message about a player who drops often', () => {
  const none = () => L.verdictCounts([]);
  it('the conclusion: the server, an unstable connection or a sudden cut', () => {
    const c = none(); c.save = 2; c.player = 1;
    assert.equal(L.dropConclusion(c, []).kind, 'server');
    assert.equal(L.dropConclusion(none(), ['обычно 48 мс, за 10 с до выхода 51 → 900 мс']).kind, 'unstable');
    const s = L.dropConclusion(none(), ['обычно 6 мс, за 10 с до выхода 5 → 5 → 5 мс']);
    assert.equal(s.kind, 'sudden');
    assert.match(s.text, /связь была хорошей/);
  });
  it('the ping and the hours in short', () => {
    assert.equal(L.pingSummary(['обычно 6 мс, за 10 с до выхода 5 → 5 → 5 мс']), 'обычно **6 мс** → перед обрывом 5 мс · ровный');
    assert.equal(L.pingSummary([]), '');
    const h = (ts: number) => new Date(ts).getUTCHours();
    assert.equal(L.dropHours([T, T + 60_000, T + 2 * H, T + 3 * H, T + 3 * H + 1], h), '`15:00` ×2 · `18:00` ×2 · `17:00` ×1');
  });
});
