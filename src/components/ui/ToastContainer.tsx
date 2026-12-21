import { useEffect, useSyncExternalStore } from 'react';
import {
  TOAST_EVENT_NAME,
  toastStore as defaultToastStore,
  type ToastInput,
  type ToastItem,
  type ToastStore,
  type ToastVariant,
} from '../../lib/toast-store';

const VARIANT_LABELS: Record<ToastVariant, string> = {
  info: 'Dispatch',
  success: 'Confirmed',
  warning: 'Notice',
  error: 'Alert',
};

export interface ToastViewportProps {
  /** Optional custom store instance (defaults to the shared global toastStore). */
  store?: ToastStore;
  /** Optional initial items for testing or static preview. */
  initialItems?: readonly ToastItem[];
}

export function ToastViewport({ store = defaultToastStore, initialItems }: ToastViewportProps) {
  const subscribedItems = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    () => initialItems ?? store.getSnapshot(),
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleToastEvent = (event: Event) => {
      const detail = (event as CustomEvent<ToastInput | undefined>).detail;
      if (detail && typeof detail.message === 'string' && detail.message.trim().length > 0) {
        store.push(detail);
      }
    };
    window.addEventListener(TOAST_EVENT_NAME, handleToastEvent);
    return () => {
      window.removeEventListener(TOAST_EVENT_NAME, handleToastEvent);
    };
  }, [store]);

  const items = subscribedItems;

  return (
    <div
      className="toast-viewport"
      role="region"
      aria-label="Notifications"
      aria-live="polite"
      aria-relevant="additions text"
      data-testid="toast-viewport"
    >
      {items.map((item) => (
        <div
          key={item.id}
          role="status"
          aria-live={item.variant === 'error' ? 'assertive' : 'polite'}
          aria-atomic="true"
          className={`toast-card toast-card-${item.variant}`}
          data-toast-id={item.id}
          data-toast-variant={item.variant}
        >
          <div className="toast-card-body">
            <div className="toast-card-header">
              <span className={`toast-variant-label toast-variant-label-${item.variant}`}>
                {VARIANT_LABELS[item.variant]}
              </span>
              {item.title && <strong className="toast-card-title">{item.title}</strong>}
            </div>
            <p className="toast-card-message">{item.message}</p>
            {item.action && (
              <div className="toast-card-actions">
                {item.action.href ? (
                  <a
                    href={item.action.href}
                    className="toast-action-link"
                    onClick={() => {
                      item.action?.onClick?.();
                    }}
                  >
                    {item.action.label}
                  </a>
                ) : (
                  <button
                    type="button"
                    className="toast-action-link"
                    onClick={() => {
                      item.action?.onClick?.();
                      store.dismiss(item.id);
                    }}
                  >
                    {item.action.label}
                  </button>
                )}
              </div>
            )}
          </div>
          {item.dismissible && (
            <button
              type="button"
              className="toast-dismiss-btn"
              aria-label={`Dismiss ${item.title ?? VARIANT_LABELS[item.variant]} notification`}
              onClick={() => store.dismiss(item.id)}
            >
              <svg
                aria-hidden="true"
                focusable="false"
                viewBox="0 0 16 16"
                width="14"
                height="14"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="square"
              >
                <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
              </svg>
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

export const ToastContainer = ToastViewport;
export default ToastViewport;
