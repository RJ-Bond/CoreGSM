/** The country of a player: only public addresses are asked, the code is kept by player, the lines written before it get it. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'coregsm-geo-'));
process.env.JWT_SECRET ||= 'j'.repeat(48);
process.env.INTERNAL_TOKEN ||= 'i'.repeat(48);
process.env.DB_PATH = path.join(tmp, 'coregsm.db');
process.env.NODE_ENV = 'test';
const { db } = await import('../src/db.ts');
const C = await import('../src/gamenews/gameNewsConnections.ts');
const G = await import('../src/gamenews/gameNewsPlayerGeo.ts');

describe('the country of a player', () => {
  it('asks only public addresses', () => {
    for (const ip of ['10.0.0.5', '192.168.1.2', '172.20.0.1', '169.254.3.4', '127.0.0.1', '100.64.1.1', 'nonsense', '']) assert.equal(G.publicIp(ip), false, ip);
    for (const ip of ['95.31.10.20', '8.8.8.8', '2a00:1450:4010::1']) assert.equal(G.publicIp(ip), true, ip);
  });
  it('keeps the code, gives it to the lines written before it was known and to the next ones', () => {
    const now = Date.now();
    C.saveConnections(1, [{ kind: 'join', id: '765', name: 'Amo', reason: '', by: '', minutes: -1, at: now, ip: '95.31.10.20' }], now);
    assert.equal((db.prepare("SELECT country FROM game_connections WHERE platform_id = '765'").get() as { country: string }).country, '');
    G.saveCountry('765', 'KZ', now);
    assert.equal(G.playerCountry('765', now), 'KZ');
    assert.equal((db.prepare("SELECT country FROM game_connections WHERE platform_id = '765'").get() as { country: string }).country, 'KZ');
    C.saveConnections(1, [{ kind: 'leave', id: '765', name: 'Amo', reason: 'Timeout x', by: '', minutes: 5, at: now + 1000 }], now + 1000);
    assert.deepEqual((db.prepare("SELECT country FROM game_connections WHERE platform_id = '765' ORDER BY ts").all() as { country: string }[]).map((r) => r.country), ['KZ', 'KZ']);
    assert.equal(G.flagOf('KZ'), '🇰🇿');
    assert.equal(G.flagOf('x'), '');
  });
  it('does not keep the address', () => {
    const cols = (db.prepare('PRAGMA table_info(game_connections)').all() as { name: string }[]).map((c) => c.name);
    assert.ok(!cols.includes('ip'));
  });
});
