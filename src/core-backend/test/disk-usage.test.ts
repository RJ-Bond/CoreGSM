/** «Место на диске»: the parts of the data folder, what can be freed, and that a running backup is not touched. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'coregsm-disk-'));
process.env.JWT_SECRET ||= 'j'.repeat(48);
process.env.INTERNAL_TOKEN ||= 'i'.repeat(48);
process.env.DB_PATH = path.join(tmp, 'coregsm.db');
process.env.NODE_ENV = 'test';
const D = await import('../src/admin/diskUsage.ts');

describe('disk space', () => {
  it('sorts the names of the data folder into parts', () => {
    assert.equal(D.partOf('coregsm.db-wal'), 'db');
    assert.equal(D.partOf('backups'), 'backups');
    assert.equal(D.partOf('.backup-stage-x1'), 'leftovers');
    assert.equal(D.partOf('coregsm.db.before-restore'), 'leftovers');
    assert.equal(D.partOf('avatars'), 'profiles');
    assert.equal(D.partOf('brand-logo.png'), 'other');
  });
  it('frees the old leftovers and the old database before a restore, not a stage that may be running', () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'coregsm-disk-data-'));
    const old = (Date.now() - 2 * 86_400_000) / 1000;
    fs.mkdirSync(path.join(d, '.backup-stage-old'));
    fs.writeFileSync(path.join(d, '.backup-stage-old', 'x'), Buffer.alloc(7000));
    fs.utimesSync(path.join(d, '.backup-stage-old'), old, old);
    fs.mkdirSync(path.join(d, '.verify-stage-now'));
    fs.writeFileSync(path.join(d, '.verify-stage-now', 'x'), Buffer.alloc(100));
    fs.writeFileSync(path.join(d, 'coregsm.db.before-restore'), Buffer.alloc(4000));
    fs.utimesSync(path.join(d, 'coregsm.db.before-restore'), old, old);
    const r = D.diskReport(d);
    assert.deepEqual(r.leftovers, { bytes: 7000, n: 1 });
    assert.equal(r.beforeRestore?.bytes, 4000);
    const c = D.cleanDisk({ leftovers: true, beforeRestore: true }, d);
    assert.equal(c.freed, 11000);
    assert.deepEqual(fs.readdirSync(d).sort(), ['.verify-stage-now']);
  });
  it('keeps the newest backups', () => {
    assert.deepEqual(D.backupsBeyond([{ createdAt: 1 }, { createdAt: 3 }, { createdAt: 2 }], 2), [{ createdAt: 1 }]);
  });
  it('says when the disk fills at the pace of the last days, and keeps quiet without a day of history', () => {
    const now = Date.UTC(2026, 10, 29), GB = 1024 ** 3, DAY = 86_400_000;
    const pts = Array.from({ length: 3 * 288 + 1 }, (_, i) => ({ ts: now - 3 * DAY + i * 300_000, free: 6 * GB - (i / 288) * 0.8 * GB }));
    const f = D.diskForecast(pts, now)!;
    assert.equal(f.daysToLow, 3.2);
    assert.equal(f.daysToFull, 4.5);
    assert.equal(D.diskForecast(pts.slice(-5), now), null);
    const flat = pts.map((p) => ({ ...p, free: 6 * GB }));
    assert.deepEqual(D.diskForecast(flat, now), { perDay: 0, daysToLow: null, daysToFull: null });
  });
});
