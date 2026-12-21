import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import {
  toastStore as defaultToastStore,
  type ToastInput,
  type ToastItem,
  type ToastStore,
} from '../../lib/toast-store';
import { ToastContainer, ToastViewport } from './ToastContainer';

export interface ToastContextValue {
  readonly toasts: readonly ToastItem[];
  push(input: ToastInput): ToastItem;
  info(message: string, options?: Omit<ToastInput, 'message' | 'variant'>): ToastItem;
  success(message: string, options?: Omit<ToastInput, 'message' | 'variant'>): ToastItem;
  warning(message: string, options?: Omit<ToastInput, 'message' | 'variant'>): ToastItem;
  error(message: string, options?: Omit<ToastInput, 'message' | 'variant'>): ToastItem;
  dismiss(id: string): boolean;
  clear(): void;
}

const ToastStoreContext = createContext<ToastStore>(defaultToastStore);

export interface ToastProviderProps {
  children?: ReactNode;
  store?: ToastStore;
  /** Set false when BaseLayout already mounts the global ToastViewport. */
  renderViewport?: boolean;
}

export function ToastProvider({
  children,
  store = defaultToastStore,
  renderViewport = true,
}: ToastProviderProps) {
  return (
    <ToastStoreContext.Provider value={store}>
      {children}
      {renderViewport && <ToastViewport store={store} />}
    </ToastStoreContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const store = useContext(ToastStoreContext);
  const toasts = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);

  return useMemo(
    () => ({
      toasts,
      push: (input) => store.push(input),
      info: (message, options) => store.info(message, options),
      success: (message, options) => store.success(message, options),
      warning: (message, options) => store.warning(message, options),
      error: (message, options) => store.error(message, options),
      dismiss: (id) => store.dismiss(id),
      clear: () => store.clear(),
    }),
    [store, toasts],
  );
}

export { ToastContainer, ToastViewport };
export default ToastProvider;
