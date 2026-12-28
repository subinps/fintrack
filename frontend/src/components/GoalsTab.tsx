import { useState } from 'react';
import { RefreshingIndicator } from '@/components/system/RefreshingIndicator';
import { Check, Coins, Flag, Pencil, Plus, Trash2, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import { PageHelpButton } from '@/components/system/PageGuide';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useGetAccounts } from '../hooks/useQueries';
import {
  useAutoContribute,
  useContributeToGoal,
  useCreateGoal,
  useDeleteGoal,
  useGoalInvites,
  useGoals,
  useInviteGoalMember,
  useRespondGoalInvite,
  useUpdateGoal,
  type Goal,
} from '../hooks/useBudgets';
import { formatINR } from '../lib/finance';
import { parseRupeesToPaiseDetailed, PARSE_RUPEES_MESSAGES } from '@/lib/money';
import { extractServerError } from '@/lib/server-error';
import { cn } from '@/lib/utils';
import { DatePicker } from '@/components/system/DatePicker';
import { GoalDetailDialog } from './goals/GoalDetailDialog';
import { SectionHeading, SkeletonBlock } from './overview/primitives';

const rupees = (paise: string | number | null | undefined) => formatINR(Number(paise ?? 0));

function GoalCard({ goal, onOpen, onContribute, onEdit, onDelete }: { goal: Goal; onOpen: (goal: Goal) => void; onContribute: (goal: Goal) => void; onEdit: (goal: Goal) => void; onDelete: (goal: Goal) => void }) {
  const percent = Math.max(0, Math.min(100, goal.percentComplete));
  const circumference = 2 * Math.PI * 26;
  return (
    <article className="ft-card card-hover flex items-center gap-4 p-4">
      <button
        type="button"
        onClick={() => onOpen(goal)}
        aria-label={`Open ${goal.name} details`}
        className="flex min-w-0 flex-1 items-center gap-4 rounded-control text-left transition-colors hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="relative block h-[68px] w-[68px] shrink-0">
          <svg viewBox="0 0 64 64" className="h-full w-full -rotate-90" aria-hidden="true">
            <circle cx="32" cy="32" r="26" fill="none" stroke="hsl(var(--muted))" strokeWidth="5" />
            <circle
              cx="32"
              cy="32"
              r="26"
              fill="none"
              stroke={goal.status === 'DONE' ? 'hsl(var(--success))' : 'hsl(var(--primary))'}
              strokeWidth="5"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={circumference * (1 - percent / 100)}
              className="motion-safe:transition-[stroke-dashoffset] duration-700 ease-out"
            />
          </svg>
          <span className="mono absolute inset-0 flex items-center justify-center text-[12px] font-medium tabular-nums text-foreground">
            {Math.round(percent)}%
          </span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-[13.5px] font-semibold text-foreground">{goal.name}</span>
            {goal.isShared ? (
              <span className="mono inline-flex items-center gap-1 rounded-full bg-surface px-1.5 py-0.5 text-[9px] uppercase tracking-[0.1em] text-muted-foreground">
                <Users className="h-2.5 w-2.5" aria-hidden="true" />
                {goal.memberCount ?? 2}
              </span>
            ) : null}
            {goal.recurringRuleId ? (
              <span className="mono rounded-full bg-primary/10 px-1.5 py-0.5 text-[9px] uppercase tracking-[0.1em] text-primary-strong">auto</span>
            ) : null}
          </span>
          <span className="mono mt-1 block text-[11px] tabular-nums text-muted-foreground">
            {rupees(goal.progressPaise)} <span className="opacity-60">of</span> {rupees(goal.targetAmount)}
          </span>
          <span className="mt-1 block text-[11px] text-muted-foreground">
            {goal.status === 'DONE' ? 'Fully funded' : goal.targetDate ? `${rupees(goal.requiredMonthlyPaise)}/mo to be on time` : `${rupees(goal.remainingPaise)} to go`}
          </span>
        </span>
      </button>
      <div className="flex shrink-0 gap-1">
        <Button variant="outline" size="sm" onClick={() => onContribute(goal)} aria-label={`Contribute to ${goal.name}`}>
          <Coins className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
          Add
        </Button>
        {goal.isOwner !== false ? (
          <>
            <Button variant="ghost" size="sm" className="w-8 p-0 text-muted-foreground hover:text-foreground" onClick={() => onEdit(goal)} aria-label={`Edit ${goal.name}`}>
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
            <Button variant="ghost" size="sm" className="w-8 p-0 text-muted-foreground hover:text-rose-300" onClick={() => onDelete(goal)} aria-label={`Delete ${goal.name}`}>
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </>
        ) : null}
      </div>
    </article>
  );
}

function GoalEditor({ goal, onClose }: { goal?: Goal; onClose: () => void }) {
  const { data: accounts = [] } = useGetAccounts();
  const createGoal = useCreateGoal();
  const updateGoal = useUpdateGoal();
  const inviteMember = useInviteGoalMember();
  const editing = Boolean(goal);
  const [name, setName] = useState(goal?.name ?? '');
  const [target, setTarget] = useState(goal ? String(Math.round(Number(goal.targetAmount) / 100)) : '');
  const initialSavedRupees = goal ? String(Math.round(Number(goal.progressPaise ?? goal.savedPaise ?? '0') / 100)) : '';
  const [openingSaved, setOpeningSaved] = useState(initialSavedRupees);
  const [targetDate, setTargetDate] = useState(goal?.targetDate ? goal.targetDate.slice(0, 10) : '');
  const [accountId, setAccountId] = useState(goal?.linkedAccountId ? String(goal.linkedAccountId) : 'none');
  const [shareGoal, setShareGoal] = useState(false);
  const [inviteEmails, setInviteEmails] = useState('');
  const pending = createGoal.isPending || updateGoal.isPending || inviteMember.isPending;
  const [errors, setErrors] = useState<{ name?: string; target?: string; openingSaved?: string; emails?: string; form?: string }>({});

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const next: typeof errors = {};
    if (!name.trim()) next.name = 'Name the goal.';
    const parsedTarget = parseRupeesToPaiseDetailed(target);
    if (!parsedTarget.ok) next.target = PARSE_RUPEES_MESSAGES[parsedTarget.reason];
    let openingSavedPaise: string | undefined;
    const openingChanged = !editing ? Boolean(openingSaved.trim()) : openingSaved.trim() !== initialSavedRupees;
    if (openingChanged) {
      if (!openingSaved.trim()) {
        openingSavedPaise = '0';
      } else {
        const parsedOpening = parseRupeesToPaiseDetailed(openingSaved);
        if (!parsedOpening.ok) {
          next.openingSaved = PARSE_RUPEES_MESSAGES[parsedOpening.reason];
        } else {
          openingSavedPaise = parsedOpening.paiseString;
        }
      }
    }
    const parsedEmails = !editing && shareGoal
      ? [...new Set(inviteEmails.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))]
      : [];
    const invalidEmail = parsedEmails.find((e) => !e.includes('@') || !e.includes('.'));
    if (invalidEmail) next.emails = `"${invalidEmail}" does not look like a valid email address.`;
    setErrors(next);
    if (next.name || next.target || next.openingSaved || next.emails) {
      document.getElementById(next.name ? 'goal-name' : next.target ? 'goal-target' : next.openingSaved ? 'goal-opening' : 'goal-share-emails')?.focus();
      return;
    }
    const payload = {
      name: name.trim(),
      targetAmountPaise: parsedTarget.ok ? parsedTarget.paiseString : '0',
      ...(openingSavedPaise !== undefined ? { openingSavedPaise } : {}),
      targetDate: targetDate || null,
      linkedAccountId: accountId === 'none' ? null : Number(accountId),
    };
    try {
      if (goal) {
        await updateGoal.mutateAsync({ id: goal.id, ...payload });
        toast.success('Goal updated');
      } else {
        const created = await createGoal.mutateAsync(payload);
        if (created?.id && parsedEmails.length > 0) {
          const results = await Promise.allSettled(
            parsedEmails.map((email) => inviteMember.mutateAsync({ goalId: created.id, email })),
          );
          const failed = results.filter((r) => r.status === 'rejected').length;
          if (failed === 0) {
            toast.success(`Shared goal created and ${parsedEmails.length} ${parsedEmails.length === 1 ? 'invite' : 'invites'} sent`);
          } else {
            toast.warning(`Goal created, but ${failed} of ${parsedEmails.length} invites failed. You can retry from the goal details.`);
          }
        } else {
          toast.success('Goal created');
        }
      }
      onClose();
    } catch (error) {
      setErrors({ form: extractServerError(error, editing ? 'Could not update the goal' : 'Could not create the goal').message });
    }
  };

  return (
    <DialogContent className="w-[min(520px,95vw)]">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Flag className="h-4 w-4 text-primary" aria-hidden="true" />
          {editing ? 'Edit goal' : 'New goal'}
        </DialogTitle>
        <DialogDescription>
          {editing ? 'Change the target, deadline or the account progress is read from.' : 'Link a savings account and progress comes from its real balance.'}
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={(event) => void save(event)} noValidate>
      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="goal-name">What are you saving for?</Label>
          <Input id="goal-name" value={name} onChange={(event) => { setName(event.target.value); setErrors((current) => ({ ...current, name: undefined })); }} placeholder="Emergency fund" required aria-invalid={Boolean(errors.name) || undefined} aria-describedby={errors.name ? 'goal-name-error' : undefined} />
          {errors.name && <p id="goal-name-error" role="alert" className="text-xs text-destructive">{errors.name}</p>}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="goal-target">Target (₹)</Label>
            <Input id="goal-target" inputMode="decimal" value={target} onChange={(event) => { setTarget(event.target.value); setErrors((current) => ({ ...current, target: undefined })); }} placeholder="500000" required aria-invalid={Boolean(errors.target) || undefined} aria-describedby={errors.target ? 'goal-target-error' : undefined} />
            {errors.target && <p id="goal-target-error" role="alert" className="text-xs text-destructive">{errors.target}</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="goal-date">Target date</Label>
            <DatePicker id="goal-date" label="Target date" value={targetDate} onChange={setTargetDate} />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="goal-opening">
            {editing ? 'Saved so far / opening value (₹)' : 'Already saved (opening value, optional, ₹)'}
          </Label>
          <Input
            id="goal-opening"
            inputMode="decimal"
            value={openingSaved}
            onChange={(event) => {
              setOpeningSaved(event.target.value);
              setErrors((current) => ({ ...current, openingSaved: undefined }));
            }}
            placeholder="4000"
            aria-invalid={Boolean(errors.openingSaved) || undefined}
            aria-describedby={errors.openingSaved ? 'goal-opening-error' : undefined}
          />
          {errors.openingSaved ? (
            <p id="goal-opening-error" role="alert" className="text-xs text-destructive">{errors.openingSaved}</p>
          ) : (
            <p className="text-xs text-muted-foreground">
              {accountId === 'none'
                ? 'Sets your manual goal tracker balance without moving any account.'
                : editing
                  ? 'Changing this resets the goal baseline inside the selected account so progress matches this amount.'
                  : 'Starts progress at this amount inside the selected account. Future deposits build on top of it.'}
            </p>
          )}
        </div>
        <div className="space-y-2">
          <Label htmlFor="goal-account">Track an account</Label>
          <Select value={accountId} onValueChange={setAccountId}>
            <SelectTrigger id="goal-account">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Track contributions manually</SelectItem>
              {accounts
                .filter((account) => account.type === 'ASSET')
                .map((account) => (
                  <SelectItem key={account.id} value={String(account.id)}>
                    {account.name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>
        {!editing ? (
          <div className="space-y-2.5 rounded-control border border-border/70 bg-surface/40 p-3">
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                checked={shareGoal}
                onChange={(event) => {
                  setShareGoal(event.target.checked);
                  setErrors((current) => ({ ...current, emails: undefined }));
                }}
                className="mt-0.5 accent-[hsl(var(--primary))]"
              />
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 text-[13px] font-medium text-foreground">
                  <Users className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  Make this a shared goal
                </span>
                <span className="block text-[11.5px] text-muted-foreground">
                  Save together with a partner or family members. Each person&apos;s accounts stay private.
                </span>
              </span>
            </label>
            {shareGoal ? (
              <div className="space-y-1.5 pt-1">
                <Label htmlFor="goal-share-emails">Invite by fynd.money email</Label>
                <Input
                  id="goal-share-emails"
                  value={inviteEmails}
                  onChange={(event) => {
                    setInviteEmails(event.target.value);
                    setErrors((current) => ({ ...current, emails: undefined }));
                  }}
                  placeholder="partner@example.com, mom@example.com"
                  aria-invalid={Boolean(errors.emails) || undefined}
                />
                <p className="text-[11px] text-muted-foreground">
                  Separate multiple emails with commas. You can also invite more people later.
                </p>
                {errors.emails && <p role="alert" className="text-xs text-destructive">{errors.emails}</p>}
              </div>
            ) : null}
          </div>
        ) : null}
        {errors.form && <p role="alert" className="text-xs text-destructive">{errors.form}</p>}
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? (editing ? 'Saving…' : 'Creating…') : editing ? 'Save changes' : 'Create goal'}
        </Button>
      </DialogFooter>
      </form>
    </DialogContent>
  );
}

function ContributeDialog({ goal, onClose }: { goal: Goal; onClose: () => void }) {
  const { data: accounts = [] } = useGetAccounts();
  const contribute = useContributeToGoal();
  const auto = useAutoContribute();
  const [amount, setAmount] = useState('');
  const [fromAccountId, setFromAccountId] = useState('none');
  const [mode, setMode] = useState<'once' | 'auto'>('once');
  const [day, setDay] = useState('5');

  const [errors, setErrors] = useState<{ amount?: string; from?: string; form?: string }>({});
  const [pendingConfirm, setPendingConfirm] = useState<{
    kind: 'overdraft' | 'large';
    message: string;
    flags: { overdraft?: boolean; large?: boolean };
  } | null>(null);

  const submitWithFlags = async (flags: { overdraft?: boolean; large?: boolean }) => {
    const parsed = parseRupeesToPaiseDetailed(amount);
    const next: typeof errors = {};
    if (!parsed.ok) next.amount = PARSE_RUPEES_MESSAGES[parsed.reason];
    if (goal.linkedAccountId && fromAccountId === 'none') next.from = 'Choose the account the money comes from.';
    setErrors(next);
    if (next.amount || next.from) {
      document.getElementById(next.amount ? 'contribute-amount' : 'contribute-from')?.focus();
      return;
    }
    const amountPaise = parsed.ok ? parsed.paiseString : '0';
    try {
      if (mode === 'auto') {
        await auto.mutateAsync({
          id: goal.id,
          amountPaise,
          dayOfMonth: Math.min(28, Math.max(1, Number(day) || 5)),
          fromAccountId: Number(fromAccountId),
        });
        toast.success(`Monthly contribution scheduled for day ${day}`);
      } else {
        await contribute.mutateAsync({
          id: goal.id,
          amountPaise,
          fromAccountId: fromAccountId === 'none' ? undefined : Number(fromAccountId),
          confirmOverdraft: Boolean(flags.overdraft),
          confirmLargeAmount: Boolean(flags.large),
        });
        toast.success('Contribution recorded');
      }
      onClose();
    } catch (error) {
      const info = extractServerError(error, 'Could not record the contribution');
      if (info.code === 'OVERDRAFT_CONFIRMATION_REQUIRED') {
        const warnings = (
          error as { response?: { data?: { warnings?: { accountName?: string; balanceAfterPaise?: string }[] } } }
        )?.response?.data?.warnings;
        const first = warnings?.[0];
        const msg =
          first?.accountName && first.balanceAfterPaise
            ? `${first.accountName} will go to ${(Number(first.balanceAfterPaise) / 100).toLocaleString('en-IN', { style: 'currency', currency: 'INR' })} after this transfer. Add money anyway?`
            : info.message;
        setPendingConfirm({ kind: 'overdraft', message: msg, flags: { ...flags, overdraft: true } });
        return;
      }
      if (info.code === 'LARGE_AMOUNT_CONFIRMATION_REQUIRED') {
        setPendingConfirm({ kind: 'large', message: info.message, flags: { ...flags, large: true } });
        return;
      }
      setErrors({ form: info.message });
    }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setPendingConfirm(null);
    await submitWithFlags({});
  };

  const busy = contribute.isPending || auto.isPending;

  return (
    <DialogContent className="w-[min(480px,95vw)]">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Coins className="h-4 w-4 text-primary" aria-hidden="true" />
          Contribute to {goal.name}
        </DialogTitle>
        <DialogDescription>
          {goal.linkedAccountId ? 'This posts a real transfer into the linked account.' : 'No account is linked, so this adds to the goal balance directly.'}
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={(event) => void submit(event)} noValidate>
      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="contribute-amount">Amount (₹)</Label>
          <Input id="contribute-amount" inputMode="decimal" value={amount} onChange={(event) => { setAmount(event.target.value); setErrors((current) => ({ ...current, amount: undefined })); }} placeholder="5000" autoFocus required aria-invalid={Boolean(errors.amount) || undefined} aria-describedby={errors.amount ? 'contribute-amount-error' : undefined} />
          {errors.amount && <p id="contribute-amount-error" role="alert" className="text-xs text-destructive">{errors.amount}</p>}
        </div>
        {goal.linkedAccountId ? (
          <>
            <div className="space-y-2">
              <Label htmlFor="contribute-from">From account</Label>
              <Select value={fromAccountId} onValueChange={(value) => { setFromAccountId(value); setErrors((current) => ({ ...current, from: undefined })); }}>
                <SelectTrigger id="contribute-from" aria-invalid={Boolean(errors.from) || undefined} aria-describedby={errors.from ? 'contribute-from-error' : undefined}>
                  <SelectValue placeholder="Choose an account" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Choose an account</SelectItem>
                  {accounts
                    .filter((account) => account.type === 'ASSET' && account.id !== goal.linkedAccountId)
                    .map((account) => (
                      <SelectItem key={account.id} value={String(account.id)}>
                        {account.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setMode('once')}
                aria-pressed={mode === 'once'}
                className={cn(
                  'rounded-full border px-3 py-1.5 text-[11px] transition-colors',
                  mode === 'once' ? 'border-primary bg-primary/10 text-primary-strong' : 'border-border text-muted-foreground hover:text-foreground',
                )}
              >
                One time
              </button>
              <button
                type="button"
                onClick={() => setMode('auto')}
                aria-pressed={mode === 'auto'}
                className={cn(
                  'rounded-full border px-3 py-1.5 text-[11px] transition-colors',
                  mode === 'auto' ? 'border-primary bg-primary/10 text-primary-strong' : 'border-border text-muted-foreground hover:text-foreground',
                )}
              >
                Every month
              </button>
            </div>
            {mode === 'auto' ? (
              <div className="space-y-2">
                <Label htmlFor="contribute-day">Day of month</Label>
                <Input id="contribute-day" type="number" min={1} max={28} value={day} onChange={(event) => setDay(event.target.value)} />
              </div>
            ) : null}
          </>
        ) : null}
        {errors.from && <p id="contribute-from-error" role="alert" className="text-xs text-destructive">{errors.from}</p>}
        {errors.form && <p role="alert" className="text-xs text-destructive">{errors.form}</p>}
        {pendingConfirm ? (
          <div className="space-y-2 rounded-control border border-warning/40 bg-warning/10 p-3 text-xs">
            <p className="font-semibold text-foreground">
              {pendingConfirm.kind === 'overdraft' ? 'Account will go below zero' : 'Confirm large amount'}
            </p>
            <p className="text-muted-foreground">{pendingConfirm.message}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => setPendingConfirm(null)}
              >
                Go back
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={busy}
                onClick={() => {
                  const flags = pendingConfirm.flags;
                  setPendingConfirm(null);
                  void submitWithFlags(flags);
                }}
              >
                {busy ? 'Saving…' : 'Proceed anyway'}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving…' : mode === 'auto' ? 'Schedule' : 'Contribute'}
        </Button>
      </DialogFooter>
      </form>
    </DialogContent>
  );
}

export function GoalsTab() {
  const goalsQuery = useGoals();
  const invitesQuery = useGoalInvites();
  const respondInvite = useRespondGoalInvite();
  const deleteGoal = useDeleteGoal();
  const [goalOpen, setGoalOpen] = useState(false);
  const [contributing, setContributing] = useState<Goal | null>(null);
  const [deletingGoal, setDeletingGoal] = useState<Goal | null>(null);
  const [detailGoal, setDetailGoal] = useState<Goal | null>(null);
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);

  const goals = goalsQuery.data ?? [];

  // A failed list fetch must never render as "No goals yet" (P1-1).
  if (goalsQuery.isError) {
    return (
      <div className="space-y-6">
        <SectionHeading eyebrow="Save" title="Goals" description="Savings targets that fill from real account balances." />
        <section role="alert" className="panel px-6 py-10 text-center">
          <h2 className="text-[15px] font-semibold text-foreground">Couldn’t load your goals</h2>
          <p className="mx-auto mt-1 max-w-[420px] text-[12.5px] text-muted-foreground">
            The goals list failed to load, so nothing here is missing - the request didn’t complete. Try again.
          </p>
          <Button size="sm" className="mt-4 pill-glow" onClick={() => void goalsQuery.refetch()} disabled={goalsQuery.isFetching}>
            {goalsQuery.isFetching ? 'Retrying…' : 'Try again'}
          </Button>
        </section>
      </div>
    );
  }

  if (goalsQuery.isLoading) {
    return (
      <div className="space-y-6">
        <SectionHeading eyebrow="Save" title="Goals" description="Savings targets that fill from real account balances." />
        <div className="panel space-y-3 px-4 py-5">
          <SkeletonBlock className="h-[68px] w-full" />
          <SkeletonBlock className="h-[68px] w-full" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <SectionHeading
        eyebrow="Save"
        title="Goals"
        description="Every goal tracks a target and a date; link a savings account and progress follows its real balance."
        action={
          <div className="flex items-center gap-2">
            <RefreshingIndicator isFetching={goalsQuery.isFetching} isLoading={goalsQuery.isLoading} />
            <PageHelpButton pageKey="goals" label="Goals" />
            <Button size="sm" onClick={() => setGoalOpen(true)} className="pill-glow">
              <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              New goal
            </Button>
          </div>
        }
      />

      {(invitesQuery.data ?? []).length > 0 ? (
        <section className="space-y-2" aria-label="Shared goal invites">
          {(invitesQuery.data ?? []).map((invite) => (
            <div key={invite.memberId} className="ft-card flex flex-wrap items-center justify-between gap-3 border border-primary/30 bg-primary/5 p-3.5">
              <div className="min-w-0 flex-1">
                <p className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-foreground">
                  <Users className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  {invite.ownerName} invited you to &ldquo;{invite.goalName}&rdquo;
                </p>
                <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                  Target {rupees(invite.targetAmount)}
                  {invite.targetDate
                    ? ` · by ${new Date(invite.targetDate).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}`
                    : ''}
                  {' · your accounts stay private'}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={respondInvite.isPending}
                  onClick={async () => {
                    await respondInvite.mutateAsync({ memberId: invite.memberId, accept: false });
                    toast.success('Invite declined');
                  }}
                >
                  <X className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                  Decline
                </Button>
                <Button
                  size="sm"
                  className="pill-glow"
                  disabled={respondInvite.isPending}
                  onClick={async () => {
                    await respondInvite.mutateAsync({ memberId: invite.memberId, accept: true });
                    toast.success(`Joined "${invite.goalName}"`);
                  }}
                >
                  <Check className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                  Accept
                </Button>
              </div>
            </div>
          ))}
        </section>
      ) : null}

      {goals.length === 0 ? (
        <section className="panel px-6 py-10 text-center">
          <Flag className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden="true" />
          <h2 className="mt-3 text-[15px] font-semibold text-foreground">No goals yet</h2>
          <p className="mx-auto mt-1 max-w-[420px] text-[12.5px] text-muted-foreground">
            Set a target and a date - an emergency fund, a trip, a laptop. Contributions post a real transfer, so the
            goal and your accounts never disagree.
          </p>
          <Button size="sm" className="mt-4 pill-glow" onClick={() => setGoalOpen(true)}>
            <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Create a goal
          </Button>
        </section>
      ) : (
        <section className="grid gap-3 md:grid-cols-2" aria-label="Goals">
          {goals.map((goal) => (
            <GoalCard key={goal.id} goal={goal} onOpen={setDetailGoal} onContribute={setContributing} onEdit={setEditingGoal} onDelete={setDeletingGoal} />
          ))}
        </section>
      )}

      {goalOpen ? (
        <Dialog open onOpenChange={(open) => !open && setGoalOpen(false)}>
          <GoalEditor onClose={() => setGoalOpen(false)} />
        </Dialog>
      ) : null}
      {editingGoal ? (
        <Dialog open onOpenChange={(open) => !open && setEditingGoal(null)}>
          <GoalEditor goal={editingGoal} onClose={() => setEditingGoal(null)} />
        </Dialog>
      ) : null}
      {detailGoal ? (
        <Dialog open onOpenChange={(open) => !open && setDetailGoal(null)}>
          <GoalDetailDialog
            key={detailGoal.id}
            goal={detailGoal}
            onClose={() => setDetailGoal(null)}
            onContribute={() => {
              setContributing(detailGoal);
              setDetailGoal(null);
            }}
            onEdit={() => {
              setEditingGoal(detailGoal);
              setDetailGoal(null);
            }}
          />
        </Dialog>
      ) : null}
      {contributing ? (
        <Dialog open onOpenChange={(open) => !open && setContributing(null)}>
          <ContributeDialog goal={contributing} onClose={() => setContributing(null)} />
        </Dialog>
      ) : null}
      {deletingGoal ? (
        <Dialog open onOpenChange={(open) => !open && setDeletingGoal(null)}>
          <DialogContent className="w-[min(420px,95vw)]">
            <DialogHeader>
              <DialogTitle>Delete {deletingGoal.name}?</DialogTitle>
              <DialogDescription>Progress on this goal is removed; its linked account keeps its balance.</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setDeletingGoal(null)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={async () => {
                  await deleteGoal.mutateAsync(deletingGoal.id);
                  toast.success('Goal deleted');
                  setDeletingGoal(null);
                }}
              >
                Delete
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}
