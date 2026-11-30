import { useSyncExternalStore } from 'react';

/**
 * Accessibility appearance options, kept in this browser only (localStorage) and applied to <html> before the first paint:
 *   reduceMotion  -> data-motion="reduce"   (CSS switches animations and transitions off; without it the OS setting rules)
 *   largeText     -> data-text="large"      (root font scale 112.5 %)
 *   highContrast  -> data-contrast="high"   (stronger ink and borders)
 *   noMap         -> data-nomap="1"       (the map behind the page is switched off)
 *   shapes        -> data-shapes="1"       (a status says its state with a sign as well as a colour: ✓ ! ✕)
 *   liteData      -> data-lite="1"          (data saving: no decorations or animations, polling twice as rare);
 *                    also on by itself when the browser asks for it (Save-Data, a 2G connection)
 */
export interface Appearance {
  reduceMotion: boolean;
  largeText: boolean;
  highContrast: boolean;
  liteData: boolean;
  /** statuses carry a sign (✓ ! ✕) next to the colour: for those who tell green from red badly */
  shapes: boolean;
  /** no map of the land behind the page */
  noMap: boolean;
  /** pure black page and darker cards in the dark theme (saves an OLED screen, rests the eyes at night) */
  oled: boolean;
}

/** presets: a few options at once; the ones not named are switched off */
export type PresetId = 'standard' | 'contrast' | 'soft' | 'oled';
export const PRESETS: Record<PresetId, Appearance> = {
  standard: { reduceMotion: false, largeText: false, highContrast: false, liteData: false, noMap: false, shapes: false, oled: false },
  contrast: { reduceMotion: false, largeText: true, highContrast: true, liteData: false, noMap: false, shapes: false, oled: false },
  soft: { reduceMotion: true, largeText: false, highContrast: false, liteData: true, noMap: false, shapes: false, oled: false },
  oled: { reduceMotion: false, largeText: false, highContrast: false, liteData: false, noMap: false, shapes: false, oled: true },
};
export const PRESET_IDS = Object.keys(PRESETS) as PresetId[];
/** the preset the options match exactly, or null (a custom mix) */
export function presetOf(a: Appearance): PresetId | null {
  return PRESET_IDS.find((id) => (Object.keys(PRESETS[id]) as (keyof Appearance)[]).every((k) => PRESETS[id][k] === a[k])) ?? null;
}

export const APPEARANCE_KEY = 'coregsm_appearance';
export const DEFAULT_APPEARANCE: Appearance = { reduceMotion: false, largeText: false, highContrast: false, liteData: false, noMap: false, shapes: false, oled: false };

/** anything (a stored string, a broken value) -> a complete Appearance */
export function normalizeAppearance(raw: unknown): Appearance {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return { reduceMotion: r.reduceMotion === true, largeText: r.largeText === true, highContrast: r.highContrast === true, liteData: r.liteData === true, shapes: r.shapes === true, noMap: r.noMap === true, oled: r.oled === true };
}

function read(): Appearance {
  try {
    const s = localStorage.getItem(APPEARANCE_KEY);
    return s ? normalizeAppearance(JSON.parse(s)) : DEFAULT_APPEARANCE;
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

/** a device that will hardly draw the decorations: 2 GB of memory or less (where the browser tells it), or two cores and little memory */
export function deviceIsWeak(nav: { deviceMemory?: number; hardwareConcurrency?: number } | undefined = typeof navigator !== 'undefined' ? (navigator as unknown as { deviceMemory?: number; hardwareConcurrency?: number }) : undefined): boolean {
  if (!nav) return false;
  const mem = nav.deviceMemory;
  const cores = nav.hardwareConcurrency;
  if (typeof mem === 'number' && mem > 0 && mem <= 2) return true;
  return typeof mem === 'number' && mem <= 4 && typeof cores === 'number' && cores > 0 && cores <= 2;
}

/** the browser or the network asks to spare the traffic, or the device is weak */
export function networkWantsLite(): boolean {
  const c = (typeof navigator !== 'undefined' ? (navigator as unknown as { connection?: { saveData?: boolean; effectiveType?: string } }).connection : undefined);
  return (!!c && (c.saveData === true || c.effectiveType === 'slow-2g' || c.effectiveType === '2g')) || deviceIsWeak();
}

/** writes the attributes: an option that is off removes its attribute, so the CSS defaults apply */
export function applyAppearance(a: Appearance, root: HTMLElement = document.documentElement) {
  const set = (name: string, value: string | null) => {
    if (value === null) root.removeAttribute(name);
    else root.setAttribute(name, value);
  };
  set('data-motion', a.reduceMotion ? 'reduce' : null);
  set('data-text', a.largeText ? 'large' : null);
  set('data-contrast', a.highContrast ? 'high' : null);
  set('data-lite', a.liteData || networkWantsLite() ? '1' : null);
  set('data-shapes', a.shapes ? '1' : null);
  set('data-nomap', a.noMap ? '1' : null);
  set('data-oled', a.oled ? '1' : null);
  // the one look of the panel: the style sheets are written against this mark (index.html has it from the first paint)
  set('data-ember', '1');
}

let current: Appearance = typeof window === 'undefined' ? DEFAULT_APPEARANCE : read();
const listeners = new Set<() => void>();

export const getAppearance = () => current;

export function setAppearance(patch: Partial<Appearance>) {
  const next = normalizeAppearance({ ...current, ...patch });
  if ((Object.keys(next) as (keyof Appearance)[]).every((k) => next[k] === current[k])) return;
  current = next;
  try {
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify(next));
  } catch {
    /* private mode: applied for this visit only */
  }
  applyAppearance(next);
  listeners.forEach((l) => l());
}

/** call once before React renders: paints the saved options and follows changes made in another tab */
export function initAppearance() {
  current = read();
  applyAppearance(current);
  window.addEventListener('storage', (e) => {
    if (e.key !== APPEARANCE_KEY) return;
    current = read();
    applyAppearance(current);
    listeners.forEach((l) => l());
  });
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => { listeners.delete(l); };
};

export function useAppearance(): [Appearance, (patch: Partial<Appearance>) => void] {
  const a = useSyncExternalStore(subscribe, getAppearance, getAppearance);
  return [a, setAppearance];
}
