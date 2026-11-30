// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { APPEARANCE_KEY, getAppearance, initAppearance, setAppearance } from '../src/appearance';

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('data-ember');
});

describe('the one look of the panel', () => {
  it('is marked on the page whatever an older version remembered', () => {
    localStorage.setItem('coregsm_look', '0');
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify({ ember: false, largeText: true }));
    initAppearance();
    expect(document.documentElement.getAttribute('data-ember')).toBe('1');
    expect(getAppearance().largeText).toBe(true);
    expect('ember' in getAppearance()).toBe(false);
  });

  it('keeps the mark when another option changes', () => {
    initAppearance();
    setAppearance({ reduceMotion: true });
    expect(document.documentElement.getAttribute('data-ember')).toBe('1');
    expect(JSON.parse(localStorage.getItem(APPEARANCE_KEY)!).reduceMotion).toBe(true);
  });
});
