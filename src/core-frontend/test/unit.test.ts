import { describe, expect, it } from 'vitest';
import { BLACK, WHITE, contrast, ensureContrast, parseHex, parseTriplet } from '../src/colors';
import { blank, fromPayload, toPayload, LIMITS, payloadKey } from '../src/components/news/model';
import { normalizePrefs } from '../src/i18n';
import ruPublic from '../src/locales/ru';
import ruAdmin from '../src/locales/ru.admin';
import en from '../src/locales/en';

const ru = { ...ruPublic, ...ruAdmin };

describe('colors', () => {
  it('parses hex and triplets', () => {
    expect(parseHex('#ff0000')).toEqual([255, 0, 0]);
    expect(parseHex('nonsense')).toBeNull();
    expect(parseTriplet('12 34 56')).toEqual([12, 34, 56]);
  });

  it('computes WCAG contrast', () => {
    expect(contrast(BLACK, WHITE)).toBeCloseTo(21, 0);
    expect(contrast(WHITE, WHITE)).toBeCloseTo(1, 5);
  });

  it('darkens a colour until it reaches the minimum contrast', () => {
    const c = ensureContrast([250, 220, 60], [WHITE], 4.5, 'darken');
    expect(contrast(c, WHITE)).toBeGreaterThanOrEqual(4.5);
  });

});

describe('news editor model', () => {
  it('round-trips a draft through the API payload', () => {
    const d = blank('123456789012345678');
    d.content = 'hello';
    d.embeds[0]!.title = 'Title';
    d.embeds[0]!.description = 'Body';
    const p = toPayload(d);
    const back = fromPayload(p, d.channelId);
    expect(payloadKey(toPayload(back))).toBe(payloadKey(p));
  });

  it('keeps Discord limits in one place', () => {
    expect(LIMITS.total).toBe(6000);
  });
});

describe('i18n', () => {
  it('has every Russian key in English and no empty strings', () => {
    const ruKeys = Object.keys(ru).sort();
    expect(Object.keys(en).sort()).toEqual(ruKeys);
    for (const k of ruKeys) {
      expect((en as Record<string, string>)[k], k).toBeTruthy();
      expect((ru as Record<string, string>)[k], k).toBeTruthy();
    }
  });

  it('uses the same placeholders in both languages', () => {
    const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).filter((v, i, a) => a.indexOf(v) === i).sort().join(',');
    for (const k of Object.keys(ru)) {
      expect(ph((en as Record<string, string>)[k]!), k).toBe(ph((ru as Record<string, string>)[k]!));
    }
  });

  it('normalises preferences', () => {
    const p = normalizePrefs({ lang: 'xx', timeFormat: '12', dateFormat: 'nope', timezone: 5 });
    expect(p.lang).toBe('ru');
    expect(p.timeFormat).toBe('12');
    expect(p.dateFormat).toBe('dmy');
    expect(p.timezone).toBe('');
  });
});
