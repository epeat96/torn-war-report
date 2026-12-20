import { useCallback, useRef, type InputHTMLAttributes } from 'react';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'inputMode' | 'onKeyDown' | 'onFocus'> & {
  value: string | number;
  onChange: (value: string) => void;
  percent?: boolean;
};

function normalizeDraft(value: string, percent: boolean): string {
  // Preserve invalid signs, fractions and exponents for the existing validator.
  const numeric = percent ? /^\d+(?:\.\d*)?$/.test(value) : /^[\d,]+$/.test(value);
  if (!numeric) return value;
  return (percent ? value : value.replace(/,/g, '')).replace(/^0+(?=\d)/, '');
}

function displayDraft(value: string, percent: boolean): string {
  return !percent && /^\d+$/.test(value) ? value.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : value;
}

/** Commas are presentation only; controlled drafts and payout payloads stay ungrouped. */
export function PayoutNumberInput({ value, onChange, percent = false, ...props }: Props) {
  const displayed = displayDraft(String(value), percent);
  const beforeEdit = useRef<{ value: string; start: number | null; end: number | null; type: string } | null>(null);
  const captureBeforeInput = useCallback((input: HTMLInputElement | null) => {
    if (!input) return;
    // Capture native beforeinput: React's synthetic event does not consistently
    // cover touch-keyboard deletions. Remember ranges without changing selection.
    const capture = (event: Event) => {
      beforeEdit.current = { value: input.value, start: input.selectionStart, end: input.selectionEnd, type: (event as InputEvent).inputType };
    };
    input.addEventListener('beforeinput', capture);
    return () => { input.removeEventListener('beforeinput', capture); beforeEdit.current = null; };
  }, []);
  return <input {...props} ref={captureBeforeInput} type="text" inputMode={percent ? 'decimal' : 'numeric'} value={displayed}
    onFocus={event => { if (event.target.value === '0') event.target.select(); }}
    onKeyDown={event => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const input = event.currentTarget;
      if (input.value === '0' && /^\d$/.test(event.key)) { input.select(); return; }
      const start = input.selectionStart;
      if (percent || start === null || start !== input.selectionEnd) return;
      // Skip a separator so Backspace/Delete remove a digit rather than a comma
      // that the mask would immediately put back.
      if (event.key === 'Backspace' && input.value[start - 1] === ',') input.setSelectionRange(start - 1, start - 1);
      if (event.key === 'Delete' && input.value[start] === ',') input.setSelectionRange(start + 1, start + 1);
    }}
    onChange={event => {
      const input = event.target;
      const native = event.nativeEvent as InputEvent | undefined;
      const edit = beforeEdit.current;
      beforeEdit.current = null;
      let typed = input.value;
      let startPosition = input.selectionStart ?? typed.length;
      let endPosition = input.selectionEnd ?? typed.length;
      const captured = edit?.value === displayed && edit.type === native?.inputType;
      if (displayed === '0' && native?.inputType?.startsWith('insert')) {
        const inserted = native.data ?? (captured && edit.start !== null && edit.end !== null
          ? typed.slice(edit.start, edit.start + typed.length - displayed.length + edit.end - edit.start) : null);
        if (inserted !== null) {
          typed = percent && inserted.startsWith('.') ? `0${inserted}` : inserted;
          startPosition = endPosition = typed.length;
        }
      } else if (!percent && captured && edit.start !== null && edit.start === edit.end) {
        const backward = native?.inputType === 'deleteContentBackward';
        const forward = native?.inputType === 'deleteContentForward';
        const separator = backward ? edit.start - 1 : edit.start;
        if ((backward || forward) && displayed[separator] === ',' && typed === displayed.slice(0, separator) + displayed.slice(separator + 1)) {
          const digit = backward ? separator - 1 : separator;
          typed = typed.slice(0, digit) + typed.slice(digit + 1);
          startPosition = endPosition = digit;
        }
      }
      const raw = normalizeDraft(typed, percent);
      const formatted = displayDraft(raw, percent);
      const caret = (position: number) => {
        if (raw === typed && formatted === typed) return position;
        const ungrouped = percent ? typed : typed.replace(/,/g, '');
        const removedZeros = ungrouped.length - raw.length;
        const before = percent ? typed.slice(0, position) : typed.slice(0, position).replace(/,/g, '');
        const wanted = Math.max(0, before.length - removedZeros);
        let offset = 0, digits = 0;
        while (offset < formatted.length && digits < wanted) {
          if (formatted[offset] !== ',') digits++;
          offset++;
        }
        return offset;
      };
      const start = caret(startPosition);
      const end = caret(endPosition);
      onChange(raw);
      // Apply before React restores the controlled value, including edits that
      // normalize back to the same draft (e.g. another zero in a zero field).
      input.value = formatted;
      input.setSelectionRange?.(start, end);
    }} />;
}
