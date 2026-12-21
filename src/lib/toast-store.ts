export type ToastVariant = 'info' | 'success' | 'warning' | 'error';

export interface ToastAction {
  readonly label: string;
  readonly href?: string;
  readonly onClick?: () => void;
}

export interface ToastInput {
  readonly id?: string;
  readonly title?: string;
  readonly message: string;
  readonly variant?: ToastVariant;
  /** Auto-dismiss timeout in ms. Pass `null` or `0` to require manual dismissal. */
  readonly durationMs?: number | null;
  readonly dismissible?: boolean;
  readonly action?: ToastAction;
}

export interface ToastItem {
  readonly id: string;
  readonly title?: string;
  readonly message: string;
  readonly variant: ToastVariant;
  readonly durationMs: number | null;
  readonly dismissible: boolean;
  readonly action?: ToastAction;
  readonly createdAt: number;
}

export type ToastListener = () => void;

export interface ToastStoreOptions {
  readonly maxToasts?: number;
  readonly defaultDurationMs?: number;
  readonly scheduleTimer?: (callback: () => void, delayMs: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
  readonly now?: () => number;
}

export interface ToastStore {
  push(input: ToastInput): ToastItem;
  info(message: string, options?: Omit<ToastInput, 'message' | 'variant'>): ToastItem;
  success(message: string, options?: Omit<ToastInput, 'message' | 'variant'>): ToastItem;
  warning(message: string, options?: Omit<ToastInput, 'message' | 'variant'>): ToastItem;
  error(message: string, options?: Omit<ToastInput, 'message' | 'variant'>): ToastItem;
  dismiss(id: string): boolean;
  clear(): void;
  getSnapshot(): readonly ToastItem[];
  subscribe(listener: ToastListener): () => void;
}

export const TOAST_EVENT_NAME = 'torn-pages:toast';
export const DEFAULT_TOAST_DURATION_MS = 5000;
export const DEFAULT_MAX_TOASTS = 5;

const GLOBAL_STORE_KEY = '__tornPagesToastStore';

export function createToastStore(options: ToastStoreOptions = {}): ToastStore {
  const maxToasts = Math.max(1, options.maxToasts ?? DEFAULT_MAX_TOASTS);
  const defaultDurationMs = options.defaultDurationMs ?? DEFAULT_TOAST_DURATION_MS;
  const scheduleTimer =
    options.scheduleTimer ??
    ((cb: () => void, delayMs: number) => globalThis.setTimeout(cb, delayMs));
  const clearTimer =
    options.clearTimer ??
    ((handle: unknown) => {
      globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>);
    });
  const now = options.now ?? (() => Date.now());

  let items: ToastItem[] = [];
  let sequence = 0;
  const listeners = new Set<ToastListener>();
  const timers = new Map<string, unknown>();

  const notify = () => {
    for (const listener of listeners) {
      listener();
    }
  };

  const cancelTimer = (id: string) => {
    const handle = timers.get(id);
    if (handle !== undefined) {
      timers.delete(id);
      clearTimer(handle);
    }
  };

  const dismiss = (id: string): boolean => {
    const index = items.findIndex((item) => item.id === id);
    if (index === -1) return false;
    cancelTimer(id);
    items = [...items.slice(0, index), ...items.slice(index + 1)];
    notify();
    return true;
  };

  const push = (input: ToastInput): ToastItem => {
    const id = input.id?.trim() || `toast-${++sequence}`;
    const variant: ToastVariant = input.variant ?? 'info';
    const rawDuration =
      input.durationMs === undefined ? defaultDurationMs : input.durationMs;
    const durationMs =
      rawDuration === null || rawDuration <= 0 || !Number.isFinite(rawDuration)
        ? null
        : Math.round(rawDuration);

    const nextItem: ToastItem = {
      id,
      title: input.title,
      message: input.message,
      variant,
      durationMs,
      dismissible: input.dismissible ?? true,
      action: input.action,
      createdAt: now(),
    };

    cancelTimer(id);

    const filtered = items.filter((existing) => existing.id !== id);
    const combined = [...filtered, nextItem];

    if (combined.length > maxToasts) {
      const evicted = combined.slice(0, combined.length - maxToasts);
      for (const old of evicted) {
        cancelTimer(old.id);
      }
      items = combined.slice(combined.length - maxToasts);
    } else {
      items = combined;
    }

    if (durationMs !== null) {
      const handle = scheduleTimer(() => {
        dismiss(id);
      }, durationMs);
      timers.set(id, handle);
    }

    notify();
    return nextItem;
  };

  const clear = (): void => {
    if (items.length === 0 && timers.size === 0) return;
    for (const id of [...timers.keys()]) {
      cancelTimer(id);
    }
    items = [];
    notify();
  };

  const getSnapshot = (): readonly ToastItem[] => items;

  const subscribe = (listener: ToastListener): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return {
    push,
    info: (message, opts) => push({ ...opts, message, variant: 'info' }),
    success: (message, opts) => push({ ...opts, message, variant: 'success' }),
    warning: (message, opts) => push({ ...opts, message, variant: 'warning' }),
    error: (message, opts) => push({ ...opts, message, variant: 'error' }),
    dismiss,
    clear,
    getSnapshot,
    subscribe,
  };
}

function getGlobalToastStore(): ToastStore {
  const scope = globalThis as Record<string, unknown>;
  const existing = scope[GLOBAL_STORE_KEY] as ToastStore | undefined;
  if (existing) return existing;
  const created = createToastStore();
  scope[GLOBAL_STORE_KEY] = created;
  return created;
}

export const toastStore: ToastStore = getGlobalToastStore();

export function pushToast(input: ToastInput): ToastItem {
  return toastStore.push(input);
}

export function dismissToast(id: string): boolean {
  return toastStore.dismiss(id);
}

export function clearToasts(): void {
  toastStore.clear();
}

export function getToasts(): readonly ToastItem[] {
  return toastStore.getSnapshot();
}

export function subscribeToasts(listener: ToastListener): () => void {
  return toastStore.subscribe(listener);
}

export const toast = {
  push: (input: ToastInput) => toastStore.push(input),
  info: (message: string, options?: Omit<ToastInput, 'message' | 'variant'>) =>
    toastStore.info(message, options),
  success: (message: string, options?: Omit<ToastInput, 'message' | 'variant'>) =>
    toastStore.success(message, options),
  warning: (message: string, options?: Omit<ToastInput, 'message' | 'variant'>) =>
    toastStore.warning(message, options),
  error: (message: string, options?: Omit<ToastInput, 'message' | 'variant'>) =>
    toastStore.error(message, options),
  dismiss: (id: string) => toastStore.dismiss(id),
  clear: () => toastStore.clear(),
};
