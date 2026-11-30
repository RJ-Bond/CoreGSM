// @vitest-environment happy-dom
/** A form that is filled by the answer of the server is not «changed»: no «unsaved changes» right after opening a page. */
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAutosave } from '../src/autosave';

afterEach(() => { cleanup(); vi.useRealTimers(); });

type V = { fail: number };
const start = { value: { fail: 3 }, saved: { fail: 3 }, enabled: false };

describe('autosave and the first answer of the server', () => {
  it('takes the loaded values as the starting point, even when they differ from the placeholders', () => {
    vi.useFakeTimers();
    const save = vi.fn(async () => undefined);
    const h = renderHook((p: { value: V; saved: V; enabled: boolean }) => useAutosave<V>({ ...p, save, manual: true }), { initialProps: start });
    h.rerender({ value: { fail: 2 }, saved: { fail: 2 }, enabled: true });
    act(() => { vi.advanceTimersByTime(5000); });
    expect(h.result.current.status).toBe('idle');
    expect(save).not.toHaveBeenCalled();
  });

  it('does not send anything by itself after loading either', () => {
    vi.useFakeTimers();
    const save = vi.fn(async () => undefined);
    const h = renderHook((p: { value: V; saved: V; enabled: boolean }) => useAutosave<V>({ ...p, save, delay: 100 }), { initialProps: start });
    h.rerender({ value: { fail: 2 }, saved: { fail: 2 }, enabled: true });
    act(() => { vi.advanceTimersByTime(1000); });
    expect(save).not.toHaveBeenCalled();
  });

  it('still sees a real edit after that, and keeps it over a reload', () => {
    const save = vi.fn(async () => undefined);
    const h = renderHook((p: { value: V; saved: V; enabled: boolean }) => useAutosave<V>({ ...p, save, manual: true }), { initialProps: start });
    h.rerender({ value: { fail: 2 }, saved: { fail: 2 }, enabled: true });
    h.rerender({ value: { fail: 5 }, saved: { fail: 2 }, enabled: true });
    expect(h.result.current.status).toBe('dirty');
    h.rerender({ value: { fail: 5 }, saved: { fail: 4 }, enabled: true });
    expect(h.result.current.status).toBe('dirty');
  });
});
