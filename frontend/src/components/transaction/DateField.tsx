import { useEffect, useMemo, useRef, useState } from 'react';
import { addDays, endOfMonth, format, isSameDay, isToday, startOfDay, startOfMonth } from 'date-fns';
import { CalendarIcon } from 'lucide-react';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useTransactionDates } from '@/hooks/useQueries';
import { parseDateText, toDateInputValue } from '@/lib/transaction-draft';
import { cn } from '@/lib/utils';

const MONTHS = Array.from({ length: 12 }, (_, index) => format(new Date(2024, index, 1), 'MMMM'));

export const describeDate = (date: Date): string => {
  if (isToday(date)) return 'Today';
  if (isSameDay(date, addDays(new Date(), -1))) return 'Yesterday';
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return format(date, sameYear ? 'EEE, d MMM' : 'd MMM yyyy');
};

const lastWeekday = (weekday: number): Date => {
  const today = startOfDay(new Date());
  const backwards = (today.getDay() - weekday + 7) % 7 || 7;
  return addDays(today, -backwards);
};

const formatDate = (date: Date) => format(date, 'd MMM yyyy');

type DateFieldProps = {
  id?: string;
  label: string;
  value: Date;
  onChange: (date: Date) => void;
  invalid?: boolean;
};

export function DateField({ id, label, value, onChange, invalid }: DateFieldProps) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState<Date>(startOfMonth(value));
  const [draft, setDraft] = useState<string | null>(null);
  const [textError, setTextError] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const range = useMemo(
    () => ({
      from: toDateInputValue(addDays(startOfMonth(month), -7)),
      to: toDateInputValue(addDays(endOfMonth(month), 8)),
    }),
    [month],
  );
  const { data: busyDays = [] } = useTransactionDates(range.from, range.to, open);
  const busyDates = useMemo(() => busyDays.map((entry) => new Date(`${entry.date}T00:00:00`)), [busyDays]);

  // A new value from the calendar or the parent wins over a half-typed draft.
  // Compared by timestamp: the parent may pass a fresh Date object each render,
  // and setting state on every render would lock the page up.
  const valueStamp = value.getTime();
  const lastStamp = useRef(valueStamp);
  useEffect(() => {
    if (valueStamp === lastStamp.current) return;
    lastStamp.current = valueStamp;
    setDraft(null);
    setTextError(false);
  }, [valueStamp]);

  const pick = (date: Date) => {
    onChange(startOfDay(date));
    setDraft(null);
    setTextError(false);
    setOpen(false);
  };

  const commitDraft = () => {
    if (draft === null) return;
    const typed = draft.trim();
    if (!typed) {
      setDraft(null);
      setTextError(false);
      return;
    }
    const parsed = parseDateText(typed);
    if (!parsed) {
      setTextError(true);
      return;
    }
    pick(parsed);
  };

  const shortcuts = [
    { label: 'Today', date: startOfDay(new Date()) },
    { label: 'Yesterday', date: addDays(startOfDay(new Date()), -1) },
    { label: 'Last Friday', date: lastWeekday(5) },
  ];

  const year = month.getFullYear();
  const hostRef = useRef<HTMLDivElement>(null);

  return (
    <div className="space-y-1" ref={hostRef}>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) {
            setMonth(startOfMonth(value));
            setDraft(null);
          }
          if (!next) setTextError(false);
        }}
      >
        <div
          className={cn(
            'flex h-11 items-center gap-2 rounded-control border border-input bg-card pl-3 pr-1 transition-[border-color,box-shadow] focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/25',
            (invalid || textError) && 'border-destructive',
          )}
        >
          <input
            ref={inputRef}
            id={id}
            value={draft ?? formatDate(value)}
            onChange={(event) => {
              setDraft(event.target.value);
              setTextError(false);
            }}
            onFocus={(event) => event.currentTarget.select()}
            onBlur={commitDraft}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                commitDraft();
              }
              if (event.key === 'ArrowDown' && event.altKey) {
                event.preventDefault();
                setOpen(true);
              }
              if (event.key === 'Escape' && draft !== null) {
                event.preventDefault();
                setDraft(null);
                setTextError(false);
              }
            }}
            aria-label={label}
            aria-invalid={invalid || textError || undefined}
            autoComplete="off"
            spellCheck={false}
            placeholder={formatDate(new Date())}
            className="min-w-0 flex-1 bg-transparent text-base tabular-nums text-foreground outline-none placeholder:text-muted-foreground/70 sm:text-sm"
          />
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={`${label}: ${describeDate(value)} - open calendar`}
              aria-expanded={open}
              className="grid size-9 shrink-0 place-items-center rounded-[10px] text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <CalendarIcon className="size-4" strokeWidth={2} aria-hidden />
            </button>
          </PopoverTrigger>
        </div>
        <PopoverContent align="start" className="w-[min(20rem,calc(100vw-2rem))] p-3">
          <div className="flex flex-wrap gap-1.5">
            {shortcuts.map((shortcut) => (
              <button
                key={shortcut.label}
                type="button"
                onClick={() => pick(shortcut.date)}
                className={cn(
                  'rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors',
                  isSameDay(shortcut.date, value)
                    ? 'border-primary/40 bg-primary-solid text-primary-foreground'
                    : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                )}
              >
                {shortcut.label}
              </button>
            ))}
          </div>

          <div className="mt-3 flex items-center gap-1.5">
            <select
              value={month.getMonth()}
              onChange={(event) => setMonth(new Date(year, Number(event.target.value), 1))}
              aria-label="Month"
              className="h-8 flex-1 rounded-control border border-input bg-card px-2 text-xs text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
            >
              {MONTHS.map((name, index) => (
                <option key={name} value={index}>
                  {name}
                </option>
              ))}
            </select>
            <input
              type="number"
              inputMode="numeric"
              value={year}
              onChange={(event) => {
                const next = Number(event.target.value);
                if (Number.isFinite(next) && next > 1900 && next < 2200) setMonth(new Date(next, month.getMonth(), 1));
              }}
              aria-label="Year"
              className="h-8 w-20 rounded-control border border-input bg-card px-2 text-xs tabular-nums text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
            />
          </div>

          <Calendar
            mode="single"
            selected={value}
            onSelect={(date) => date && pick(date)}
            month={month}
            onMonthChange={setMonth}
            weekStartsOn={1}
            showOutsideDays={false}
            modifiers={{ hasEntries: busyDates }}
            modifiersClassNames={{ hasEntries: 'has-entries' }}
            className="mt-2 p-0 [--cell-size:2.25rem]"
          />
          <p className="mt-2 flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <span className="has-entries-dot" aria-hidden />
            A dot marks a day that already has entries
          </p>
        </PopoverContent>
      </Popover>
      {textError && (
        <p role="alert" className="text-[11px] text-destructive">
          Try “29 nov”, “29/11”, “29-11-2026”, “today” or “friday”.
        </p>
      )}
    </div>
  );
}
