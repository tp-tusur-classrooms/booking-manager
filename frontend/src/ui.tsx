import {
  cloneElement,
  useEffect,
  useId,
  useRef,
  useState,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';

const buttonBase =
  'inline-flex h-11 cursor-pointer items-center justify-center rounded-[10px] px-4 text-sm leading-5 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-default disabled:text-muted';

const filledDisabled = 'disabled:border-transparent disabled:bg-line';

export const primaryButton = `${buttonBase} ${filledDisabled} bg-accent text-white outline-accent`;

export const secondaryButton = `${buttonBase} ${filledDisabled} border border-line bg-white text-ink outline-accent hover:bg-page`;

export const tertiaryButton = `${buttonBase} text-ink outline-accent hover:bg-page disabled:hover:bg-transparent`;

export const dangerButton = `${buttonBase} ${filledDisabled} bg-danger text-white outline-danger`;

const fieldBase =
  'w-full rounded-[10px] border border-line bg-white px-3 text-sm leading-[22px] text-ink outline-none focus:border-accent focus:ring-3 focus:ring-accent/20 disabled:cursor-default disabled:bg-page aria-invalid:border-danger aria-invalid:focus:ring-danger/20';

export const inputClass = `h-12 ${fieldBase}`;

export const textareaClass = `${fieldBase} block min-h-12 resize-none py-3 field-sizing-content`;

export type Tone = 'success' | 'warning' | 'neutral' | 'danger' | 'accent';

const badgeTones: Record<Tone, string> = {
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  neutral: 'bg-line/60 text-muted',
  danger: 'bg-error-soft text-danger',
  accent: 'bg-accent-soft text-accent',
};

export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className={`inline-flex h-[26px] w-fit shrink-0 items-center rounded-full px-3 text-xs leading-[18px] whitespace-nowrap ${badgeTones[tone]}`}>
      {children}
    </span>
  );
}

type CheckboxProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'className'> & { label: ReactNode };

export function Checkbox({ label, ...input }: CheckboxProps) {
  return (
    <label className="flex w-fit cursor-pointer items-center gap-3 text-sm leading-[22px] text-ink has-disabled:cursor-default has-disabled:text-muted">
      <span className="relative inline-flex size-[18px] shrink-0">
        <input
          {...input}
          type="checkbox"
          className="peer size-[18px] cursor-pointer appearance-none rounded-[5px] border border-line bg-white outline-accent checked:border-accent checked:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-default disabled:bg-page"
        />
        <svg aria-hidden="true" viewBox="0 0 18 18" className="pointer-events-none absolute inset-0 hidden text-white peer-checked:block">
          <path d="M5 9.5l2.5 2.5L13 6.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      {label}
    </label>
  );
}

interface FormFieldProps {
  label: string;
  error?: string;
  className?: string;
  children: ReactElement<{ id?: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }>;
}

export function FormField({ label, error, className = '', children }: FormFieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      <label htmlFor={id} className="text-sm leading-5 text-muted">
        {label}
      </label>
      {cloneElement(children, {
        id,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': error ? errorId : undefined,
      })}
      {error && (
        <p id={errorId} className="text-xs leading-[18px] text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export interface MenuOption {
  value: string;
  label: string;
  display?: string;
  note?: string;
  disabled?: boolean;
}

interface MenuSelectProps {
  value: string;
  options: MenuOption[];
  placeholder: string;
  onChange: (value: string) => void;
  markSelected?: boolean;
  id?: string;
  'aria-label'?: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}

export function MenuSelect({ value, options, placeholder, onChange, markSelected = true, id, ...aria }: MenuSelectProps) {
  const listId = useId();
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const selected = options.find((option) => option.value === value);

  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', outside);
    return () => document.removeEventListener('mousedown', outside);
  }, [open]);

  useEffect(() => {
    if (open && active >= 0) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active, listId]);

  function show(fromKeyboard: boolean) {
    setActive(fromKeyboard ? options.findIndex((option) => option.value === value && !option.disabled) : -1);
    setOpen(true);
  }

  function move(step: number, from = active) {
    let index = from;
    for (let tries = 0; tries < options.length; tries += 1) {
      index = (index + step + options.length) % options.length;
      if (!options[index].disabled) {
        setActive(index);
        return;
      }
    }
  }

  function choose(index: number) {
    const option = options[index];
    if (!option || option.disabled) return;
    onChange(option.value);
    setOpen(false);
  }

  function keyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
        event.preventDefault();
        show(true);
      }
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      move(event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      move(event.key === 'Home' ? 1 : -1, event.key === 'Home' ? -1 : options.length);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      choose(active);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  }

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        id={id}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        {...aria}
        onClick={() => (open ? setOpen(false) : show(false))}
        onKeyDown={keyDown}
        className={`${inputClass} flex cursor-pointer items-center justify-between gap-3 text-left disabled:cursor-default disabled:bg-page disabled:text-muted`}
      >
        <span className={`truncate ${selected ? '' : 'text-muted'}`}>{selected ? (selected.display ?? selected.label) : placeholder}</span>
        <svg aria-hidden="true" viewBox="0 0 16 16" className={`size-4 shrink-0 text-ink ${open ? 'rotate-180' : ''}`}>
          <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute inset-x-0 top-full z-20 mt-2 max-h-80 overflow-y-auto rounded-xl border border-line bg-white p-2 shadow-[0_12px_32px_rgba(36,37,41,0.12)]"
        >
          {options.map((option, index) => {
            const chosen = markSelected && option.value === value;
            return (
              <li
                key={option.value}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={option.value === value}
                aria-disabled={option.disabled || undefined}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => !option.disabled && setActive(index)}
                onClick={() => choose(index)}
                className={`flex min-h-12 items-center justify-between gap-4 rounded-lg px-3 py-2 text-sm leading-5 ${
                  option.disabled && !chosen ? 'cursor-default text-muted' : 'cursor-pointer text-ink'
                } ${chosen ? 'bg-accent-soft' : index === active ? 'bg-page' : ''}`}
              >
                <span className="min-w-0">{option.label}</span>
                {option.note && (
                  <span className={`shrink-0 text-xs leading-[18px] ${chosen ? 'text-accent' : 'text-muted'}`}>{option.note}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  confirmLabel: string;
  cancelLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children: ReactNode;
}

export function ConfirmDialog({ open, title, confirmLabel, cancelLabel, busy, onConfirm, onCancel, children }: ConfirmDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
      className="m-auto w-[calc(100%-32px)] max-w-[560px] rounded-2xl bg-white p-6 text-ink backdrop:bg-ink/40 sm:p-8"
    >
      <h2 id={titleId} className="text-[22px] leading-[30px] font-bold">
        {title}
      </h2>
      <div className="mt-6">{children}</div>
      <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row">
        <button type="button" autoFocus disabled={busy} onClick={onCancel} className={`${secondaryButton} sm:flex-1`}>
          {cancelLabel}
        </button>
        <button type="button" disabled={busy} onClick={onConfirm} className={`${dangerButton} sm:flex-1`}>
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}

type NoticeTone = 'error' | 'warning' | 'success';

const noticeTones: Record<NoticeTone, string> = {
  error: 'border-danger/15 bg-error-soft',
  warning: 'border-warning/15 bg-warning-soft',
  success: 'border-success/15 bg-success-soft',
};

export function Notice({ title, text, tone = 'error' }: { title: string; text: string; tone?: NoticeTone }) {
  return (
    <div role={tone === 'success' ? 'status' : 'alert'} className={`flex flex-col gap-1 rounded-xl border p-4 ${noticeTones[tone]}`}>
      <p className="text-sm leading-5 text-ink">{title}</p>
      <p className="text-xs leading-[18px] text-muted">{text}</p>
    </div>
  );
}

interface PaginationProps {
  page: number;
  total: number;
  pageSize: number;
  onPage: (page: number) => void;
}

export function Pagination({ page, total, pageSize, onPage }: PaginationProps) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <nav aria-label="Страницы" className="mt-8 flex flex-wrap items-center justify-center gap-4">
      <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)} className={secondaryButton}>
        Назад
      </button>
      <p className="text-sm leading-5 text-muted">
        Страница {Math.min(page, pages)} из {pages}
      </p>
      <button type="button" disabled={page >= pages} onClick={() => onPage(page + 1)} className={secondaryButton}>
        Дальше
      </button>
    </nav>
  );
}

export function plural(count: number, forms: [string, string, string]) {
  const tens = count % 100;
  const units = count % 10;
  if (tens >= 11 && tens <= 14) return forms[2];
  if (units === 1) return forms[0];
  if (units >= 2 && units <= 4) return forms[1];
  return forms[2];
}

interface StatePanelProps {
  title: string;
  text: string;
  alert?: boolean;
  children?: ReactNode;
}

export function StatePanel({ title, text, alert, children }: StatePanelProps) {
  return (
    <section
      role={alert ? 'alert' : undefined}
      className="flex min-h-80 flex-col items-center gap-4 rounded-2xl border border-line bg-white px-8 pt-24 pb-8 text-center"
    >
      <h2 className="text-[22px] leading-[30px] font-bold">{title}</h2>
      <p className="max-w-[461px] text-sm leading-[22px] text-muted">{text}</p>
      {children && <div className="mt-2">{children}</div>}
    </section>
  );
}
