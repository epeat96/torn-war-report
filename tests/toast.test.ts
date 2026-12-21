import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  DEFAULT_TOAST_DURATION_MS,
  createToastStore,
} from '../src/lib/toast-store';
import { ToastViewport } from '../src/components/ui/ToastContainer';
import { ToastProvider } from '../src/components/ui/ToastProvider';

function createFakeTimers() {
  let nextHandle = 1;
  const scheduled = new Map<number, { callback: () => void; delayMs: number }>();
  const cleared: number[] = [];

  return {
    scheduleTimer(callback: () => void, delayMs: number): number {
      const handle = nextHandle++;
      scheduled.set(handle, { callback, delayMs });
      return handle;
    },
    clearTimer(handle: unknown): void {
      const id = handle as number;
      if (scheduled.delete(id)) {
        cleared.push(id);
      }
    },
    fire(handle: number): void {
      const entry = scheduled.get(handle);
      if (!entry) return;
      scheduled.delete(handle);
      entry.callback();
    },
    pendingCount(): number {
      return scheduled.size;
    },
    pendingEntries(): Array<{ handle: number; delayMs: number }> {
      return [...scheduled.entries()].map(([handle, v]) => ({
        handle,
        delayMs: v.delayMs,
      }));
    },
    clearedHandles(): readonly number[] {
      return cleared;
    },
  };
}

describe('toast store queue & dismissal', () => {
  test('pushes toasts with variants, defaults, and convenience helpers', () => {
    const timers = createFakeTimers();
    let tick = 1000;
    const store = createToastStore({
      scheduleTimer: timers.scheduleTimer,
      clearTimer: timers.clearTimer,
      now: () => ++tick,
    });

    const a = store.info('Settings restored from browser storage');
    const b = store.success('Discord dispatch copied', { title: 'Copied', durationMs: 3000 });
    const c = store.warning('Rate limit approaching', { durationMs: null });
    const d = store.error('Invalid Torn API key', {
      action: { label: 'Check key', href: '/#wire-desk' },
    });

    const snapshot = store.getSnapshot();
    assert.equal(snapshot.length, 4);
    assert.equal(a.variant, 'info');
    assert.equal(a.durationMs, DEFAULT_TOAST_DURATION_MS);
    assert.equal(a.dismissible, true);
    assert.equal(b.variant, 'success');
    assert.equal(b.title, 'Copied');
    assert.equal(b.durationMs, 3000);
    assert.equal(c.variant, 'warning');
    assert.equal(c.durationMs, null);
    assert.equal(d.variant, 'error');
    assert.equal(d.action?.href, '/#wire-desk');
    // Sticky toast (c) does not schedule a timer, so 3 timers pending.
    assert.equal(timers.pendingCount(), 3);
  });

  test('auto-dismisses after durationMs and cancels timer on early manual dismiss', () => {
    const timers = createFakeTimers();
    const store = createToastStore({
      scheduleTimer: timers.scheduleTimer,
      clearTimer: timers.clearTimer,
    });

    const first = store.success('Saved draft', { durationMs: 4000 });
    const second = store.info('Export ready', { durationMs: 6000 });

    const pending = timers.pendingEntries();
    assert.equal(pending.length, 2);
    assert.equal(pending[0].delayMs, 4000);
    assert.equal(pending[1].delayMs, 6000);

    // Manually dismiss the first toast before its timer fires.
    assert.equal(store.dismiss(first.id), true);
    assert.equal(store.dismiss(first.id), false);
    assert.equal(timers.clearedHandles().length, 1);
    assert.equal(store.getSnapshot().length, 1);
    assert.equal(store.getSnapshot()[0].id, second.id);

    // Firing the second toast's timer removes it cleanly.
    timers.fire(pending[1].handle);
    assert.equal(store.getSnapshot().length, 0);
    assert.equal(timers.pendingCount(), 0);
  });

  test('deduplicates explicit toast IDs and enforces maxToasts eviction', () => {
    const timers = createFakeTimers();
    const store = createToastStore({
      maxToasts: 2,
      scheduleTimer: timers.scheduleTimer,
      clearTimer: timers.clearTimer,
    });

    store.info('First version', { id: 'autosave', durationMs: 5000 });
    store.success('Updated version', { id: 'autosave', durationMs: 2500 });

    assert.equal(store.getSnapshot().length, 1);
    assert.equal(store.getSnapshot()[0].message, 'Updated version');
    assert.equal(store.getSnapshot()[0].variant, 'success');
    assert.equal(timers.pendingCount(), 1);
    assert.equal(timers.pendingEntries()[0].delayMs, 2500);

    store.info('Second slot');
    store.warning('Third pushes out oldest');

    const ids = store.getSnapshot().map((item) => item.message);
    assert.deepEqual(ids, ['Second slot', 'Third pushes out oldest']);
    assert.equal(timers.pendingCount(), 2);
  });

  test('notifies subscribers on changes and clears all timers on clear()', () => {
    const timers = createFakeTimers();
    const store = createToastStore({
      scheduleTimer: timers.scheduleTimer,
      clearTimer: timers.clearTimer,
    });

    let notifications = 0;
    const unsubscribe = store.subscribe(() => {
      notifications += 1;
    });

    store.info('One');
    store.info('Two');
    assert.equal(notifications, 2);

    store.clear();
    assert.equal(notifications, 3);
    assert.equal(store.getSnapshot().length, 0);
    assert.equal(timers.pendingCount(), 0);

    unsubscribe();
    store.info('After unsubscribe');
    assert.equal(notifications, 3);
    store.clear();
  });
});

describe('ToastViewport & ToastProvider SSR markup', () => {
  test('renders accessible aria-live region, role="status" slips, action link, and dismiss buttons', () => {
    const timers = createFakeTimers();
    const store = createToastStore({
      scheduleTimer: timers.scheduleTimer,
      clearTimer: timers.clearTimer,
    });

    store.success('Auto-saved payout ledger locally.', {
      id: 'save-1',
      title: 'Ledger Saved',
      durationMs: null,
    });
    store.info('Armory Manager is now live.', {
      id: 'release-1',
      title: "What's New",
      durationMs: null,
      action: { label: 'Read notes', href: '/whats-new' },
    });

    const html = renderToStaticMarkup(createElement(ToastViewport, { store }));

    assert.match(html, /class="toast-viewport"/);
    assert.match(html, /role="region"/);
    assert.match(html, /aria-label="Notifications"/);
    assert.match(html, /aria-live="polite"/);
    assert.match(html, /role="status"/);
    assert.match(html, /data-toast-id="save-1"/);
    assert.match(html, /data-toast-variant="success"/);
    assert.match(html, /Ledger Saved/);
    assert.match(html, /Auto-saved payout ledger locally\./);
    assert.match(html, /href="\/whats-new"/);
    assert.match(html, /Read notes/);
    assert.match(html, /aria-label="Dismiss Ledger Saved notification"/);
    assert.match(html, /toast-dismiss-btn/);
  });

  test('ToastProvider renders children and shared ToastViewport', () => {
    const timers = createFakeTimers();
    const store = createToastStore({
      scheduleTimer: timers.scheduleTimer,
      clearTimer: timers.clearTimer,
    });
    store.warning('Check your API key permissions', { durationMs: null });

    const html = renderToStaticMarkup(
      createElement(
        ToastProvider,
        { store },
        createElement('div', { id: 'child-content' }, 'Broadsheet Content'),
      ),
    );

    assert.match(html, /id="child-content"/);
    assert.match(html, /Broadsheet Content/);
    assert.match(html, /Check your API key permissions/);
    assert.match(html, /toast-card-warning/);
  });
});
