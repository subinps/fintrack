import { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { format, isValid } from 'date-fns';
import { Calendar } from '@/components/ui/calendar';
import type { Matcher } from 'react-day-picker';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { calendarDay, cn, dayKey } from '@/lib/utils';

export type DatePickerVariant = 'pill' | 'field';

interface DatePickerProps {
  /** ISO date, `yyyy-MM-dd`. An empty string shows the placeholder. */
  value: string;
  /** Latest selectable day, `yyyy-MM-dd`. */
  max?: string;
  min?: string;
  onChange: (iso: string) => void;
  label: string;
  /** Visible section label for the pill variant, e.g. "as of". */
  prefix?: string;
  placeholder?: string;
  variant?: DatePickerVariant;
  className?: string;
  id?: string;
}

const toIso = (date: Date) => dayKey(date);
const parse = (iso?: string) => {
  if (!iso) return undefined;
  const date = calendarDay(iso);
  return isValid(date) ? date : undefined;
};

export function DatePicker({
  value,
  max,
  min,
  onChange,
  label,
  prefix,
  placeholder = 'Pick a date',
  variant = 'field',
  className,
  id,
}: DatePickerProps) {
  const selected = parse(value);
  const maxDate = parse(max);
  const minDate = parse(min);
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState<Date | undefined>(selected);

  const today = useMemo(() => new Date(), []);
  const todayIso = toIso(today);
  const latestIso = max && max < todayIso ? max : todayIso;

  const disabled = useMemo<Matcher[] | undefined>(() => {
    const rules: Matcher[] = [];
    if (minDate) rules.push({ before: minDate });
    if (maxDate) rules.push({ after: maxDate });
    return rules.length ? rules : undefined;
  }, [minDate, maxDate]);

  const pick = (date?: Date) => {
    if (!date) return;
    onChange(toIso(date));
    setOpen(false);
  };

  const triggerClass =
    variant === 'pill'
      ? cn(
          'mono group flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-card/80 px-2.5 py-1 text-[10px] uppercase tracking-[0.12em] text-muted-foreground',
          'transition-colors hover:border-primary/40 hover:text-foreground',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          'data-[state=open]:border-primary/50 data-[state=open]:text-foreground',
          className
        )
      : cn(
          'flex h-10 w-full items-center justify-between gap-2 rounded-control border border-input bg-card px-3 text-sm text-foreground',
          'transition-[border-color,box-shadow] duration-150 hover:border-border-strong',
          'focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25',
          'data-[state=open]:border-ring data-[state=open]:ring-2 data-[state=open]:ring-ring/25',
          className
        );

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setMonth(selected ?? maxDate ?? today);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          id={id}
          className={triggerClass}
          aria-label={label}
          aria-haspopup="dialog"
        >
          {prefix ? <span className="text-muted-foreground/80">{prefix}</span> : null}
          <span className={cn('tabular-nums', selected ? 'text-foreground' : 'normal-case tracking-normal text-muted-foreground')}>
            {selected ? format(selected, 'd MMM yyyy') : placeholder}
          </span>
          <CalendarDays
            className={cn('shrink-0 text-muted-foreground transition-colors group-hover:text-foreground', variant === 'pill' ? 'h-3 w-3' : 'h-4 w-4')}
            aria-hidden="true"
          />
        </button>
      </PopoverTrigger>
      <PopoverContent align={variant === 'pill' ? 'end' : 'start'} className="w-auto p-3" aria-label={label}>
        <Calendar
          mode="single"
          className="p-0"
          selected={selected}
          month={month}
          onMonthChange={setMonth}
          onSelect={pick}
          defaultMonth={selected ?? maxDate ?? today}
          disabled={disabled}
          weekStartsOn={1}
          classNames={{
            month: 'space-y-3',
            caption: 'relative flex items-center justify-center pb-1',
            caption_label: 'font-sans text-sm font-semibold tracking-tight text-foreground',
            nav: 'flex items-center gap-1',
            nav_button:
              'inline-flex h-9 w-9 items-center justify-center rounded-control border border-border text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            nav_button_previous: 'absolute left-0',
            nav_button_next: 'absolute right-0',
            table: 'w-full border-collapse',
            head_row: 'flex',
            head_cell: 'w-10 pb-1 text-center text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground',
            row: 'mt-0.5 flex w-full',
            cell: 'relative h-11 w-10 p-0 text-center',
            day: cn(
              'inline-flex h-11 w-10 items-center justify-center rounded-control text-sm tabular-nums text-foreground',
              'transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              'aria-selected:bg-primary-solid aria-selected:text-white aria-selected:hover:bg-primary-solid'
            ),
            day_today: 'font-semibold text-primary-strong ring-1 ring-inset ring-primary/45',
            day_outside: 'text-muted-foreground/40 aria-selected:text-white',
            day_disabled: 'text-muted-foreground/30 hover:bg-transparent',
            day_hidden: 'invisible',
          }}
          components={{
            IconLeft: () => <ChevronLeft className="h-4 w-4" aria-hidden="true" />,
            IconRight: () => <ChevronRight className="h-4 w-4" aria-hidden="true" />,
          }}
          labels={{
            labelPrevious: () => 'Previous month',
            labelNext: () => 'Next month',
          }}
        />
        <div className="mt-2 flex items-center justify-between gap-2 border-t border-border pt-2">
          <button
            type="button"
            onClick={() => {
              setMonth(parse(latestIso));
              pick(parse(latestIso));
            }}
            className="mono rounded-control px-2 py-1.5 text-[10px] uppercase tracking-[0.12em] text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {latestIso === todayIso ? 'Today' : 'Latest'}
          </button>
          <span className="mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground/70">
            {maxDate && maxDate < today ? 'history' : 'to date'}
          </span>
        </div>
      </PopoverContent>
    </Popover>
  );
}
