import { readFileSync, existsSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import ru from '../src/locales/ru';
import ruAdmin from '../src/locales/ru.admin';

// The first visit does not download the texts of the admin area. A public page that names one of those keys would show
// the key itself to a guest, so every module reachable without the admin area is read here.
const SRC = fileURLToPath(new URL('../src', import.meta.url));
const ADMIN_ROOT = resolve(SRC, 'pages/Admin.tsx');

function find(from: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const base = resolve(dirname(from), spec);
  return [base, `${base}.ts`, `${base}.tsx`, resolve(base, 'index.ts'), resolve(base, 'index.tsx')].find((c) => existsSync(c) && statSync(c).isFile()) ?? null;
}

function publicSources(): Map<string, string> {
  const seen = new Map<string, string>();
  const queue = [resolve(SRC, 'main.tsx')];
  while (queue.length) {
    const f = queue.pop()!;
    if (seen.has(f) || f === ADMIN_ROOT || !/\.tsx?$/.test(f) || /[\\/]locales[\\/]/.test(f)) continue;
    const code = readFileSync(f, 'utf8').replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\n)\s*\/\/[^\n]*/g, '$1');
    seen.set(f, code);
    const specs = [
      ...[...code.matchAll(/(?:^|\n)\s*(?:import|export)\s+(type\s+)?(?:[^;'"]*?\sfrom\s+)?'([^']+)'/g)].filter((m) => !m[1]).map((m) => m[2]),
      ...[...code.matchAll(/import\(\s*'([^']+)'\s*\)/g)].map((m) => m[1]),
    ];
    for (const s of specs) { const r = find(f, s); if (r) queue.push(r); }
  }
  return seen;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

describe('the texts of the admin area stay out of the first visit', () => {
  const adminKeys = Object.keys(ruAdmin);

  it('has no key in both dictionaries', () => {
    expect(adminKeys.filter((k) => k in ru)).toEqual([]);
  });

  it('no public module names a key of the admin dictionary', () => {
    const sources = publicSources();
    expect(sources.size).toBeGreaterThan(100);
    const literals = new Set<string>();
    const patterns: RegExp[] = [];
    for (const code of sources.values()) {
      for (const m of code.matchAll(/['"`]([A-Za-z0-9_]+\.[A-Za-z0-9_.-]*)['"`]/g)) {
        literals.add(m[1]);
        if (m[1].endsWith('.')) patterns.push(new RegExp(`^${escape(m[1])}`));
      }
      for (const m of code.matchAll(/`((?:[A-Za-z0-9_]+\.)(?:[A-Za-z0-9_.-]|\$\{[^}]*\})*)`/g)) {
        if (m[1].includes('${')) patterns.push(new RegExp(`^${m[1].split(/\$\{[^}]*\}/).map(escape).join('.+')}$`));
      }
    }
    const wrong = adminKeys.filter((k) => literals.has(k) || patterns.some((r) => r.test(k)));
    expect(wrong, 'move these keys from locales/ru.admin.ts to locales/ru.ts').toEqual([]);
  });
});
