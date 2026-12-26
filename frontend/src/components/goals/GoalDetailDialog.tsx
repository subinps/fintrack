import { useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CalendarClock, Landmark, LogOut, Target, Trash2, TrendingUp, UserPlus, Users } from 'lucide-react';
import { toast } from 'sonner';
import { DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ChartTooltip } from '@/components/charts/ChartTooltip';
import { formatINR } from '@/lib/finance';
import { cn } from '@/lib/utils';
import { useGetAccounts } from '@/hooks/useQueries';
import {
  useGoalDetail,
  useInviteGoalMember,
  useLeaveGoal,
  useRemoveGoalMember,
  useUpdateMyGoalAccount,
  type Goal,
} from '@/hooks/useBudgets';

const rupees = (paise: string | number | null | undefined) => formatINR(Number(paise ?? 0));

const STATUS_COPY: Record<Goal['status'], { label: string; className: string }> = {
  ON_TRACK: { label: 'On track', className: 'bg-income/10 text-income' },
  BEHIND: { label: 'Behind pace', className: 'bg-expense/10 text-expense' },
  DONE: { label: 'Funded', className: 'bg-primary/10 text-primary-strong' },
};

/**
 * Everything about one goal: where it stands, the pace it needs, and the dated history
 * behind it. Linked goals read the ledger transfer, so history is real money movement.
 */
export function GoalDetailDialog({ goal, onContribute, onEdit, onClose }: { goal: Goal; onContribute: () => void; onEdit: () => void; onClose: () => void }) {
  const detailQuery = useGoalDetail(goal.id);
  const detail = detailQuery.data;
  const current = detail ?? { ...goal, history: [], series: [], untrackedPaise: '0', pacePaise: '0', paceWindowMonths: 6, projectedDate: null, planDeltaMonths: null };
  const percent = Math.max(0, Math.min(100, current.percentComplete));
  const status = STATUS_COPY[current.status];
  const isOwner = current.isOwner !== false;
  const members = current.members ?? [];
  const inviteMember = useInviteGoalMember();
  const removeMember = useRemoveGoalMember();
  const leaveGoal = useLeaveGoal();
  const updateMyAccount = useUpdateMyGoalAccount();
  const { data: accounts = [] } = useGetAccounts();
  const assetAccounts = useMemo(() => accounts.filter((a) => a.type === 'ASSET'), [accounts]);
  const [inviteEmail, setInviteEmail] = useState('');

  const handleMyAccountChange = async (value: string) => {
    const linkedAccountId = value === 'none' ? null : Number(value);
    try {
      await updateMyAccount.mutateAsync({ goalId: current.id, linkedAccountId });
      toast.success(linkedAccountId ? 'Linked account updated (private to you)' : 'Switched to manual tracking');
    } catch (error) {
      const msg = (error as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Could not update tracked account';
      toast.error(msg);
    }
  };

  const handleInvite = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = inviteEmail.trim();
    if (!trimmed) return;
    try {
      await inviteMember.mutateAsync({ goalId: current.id, email: trimmed });
      setInviteEmail('');
      toast.success(`Invite sent to ${trimmed}`);
    } catch (error) {
      const msg = (error as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Could not send invite';
      toast.error(msg);
    }
  };

  const handleRemoveMember = async (memberId: string, label: string) => {
    try {
      await removeMember.mutateAsync({ goalId: current.id, memberId });
      toast.success(`Removed ${label}`);
    } catch (error) {
      const msg = (error as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Could not remove member';
      toast.error(msg);
    }
  };

  const handleLeave = async () => {
    try {
      await leaveGoal.mutateAsync(current.id);
      toast.success(`Left "${current.name}"`);
      onClose();
    } catch (error) {
      const msg = (error as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Could not leave goal';
      toast.error(msg);
    }
  };

  // Two reference lines on one axis: the straight line from createdAt to targetDate that
  // ends at the target ("needed pace"), and where the current monthly pace lands ("at this pace").
  const chart = useMemo(() => {
    const series = current.series.map((point) => ({
      key: point.month,
      label: point.label,
      saved: Number(point.cumulativePaise),
    }));
    if (series.length === 0) return series;
    const target = Number(current.targetAmount);
    const start = new Date(current.createdAt);
    const pace = Number(current.pacePaise);
    const withPace = series.map((point) => {
      const [year, month] = point.key.split('-').map(Number);
      return { ...point, projected: Math.min(target, Math.round(pace * Math.max(0, (year - start.getFullYear()) * 12 + (month - 1 - start.getMonth())))) };
    });

    // Extend a few months forward so the projection line is visible beyond today.
    const last = withPace[withPace.length - 1];
    if (pace <= 0 || !last) return withPace;
    const [lastYear, lastMonth] = last.key.split('-').map(Number);
    const remaining = Number(current.remainingPaise);
    const monthsToTarget = Math.min(12, Math.max(1, Math.ceil(remaining / pace)));
    for (let step = 1; step <= monthsToTarget; step += 1) {
      const date = new Date(Date.UTC(lastYear, lastMonth - 1 + step, 1));
      withPace.push({
        key: `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`,
        label: date.toLocaleDateString('en-IN', { month: 'short' }),
        saved: undefined as unknown as number,
        projected: Math.min(target, Number(last.saved ?? 0) + pace * step),
      });
    }

    if (!current.targetDate) return withPace;
    const end = new Date(current.targetDate);
    const spanMonths = Math.max(1, (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth()));
    return withPace.map((point) => {
      const [year, month] = point.key.split('-').map(Number);
      const elapsed = Math.max(0, (year - start.getFullYear()) * 12 + (month - 1 - start.getMonth()));
      return { ...point, pace: Math.round((target * Math.min(elapsed, spanMonths)) / spanMonths) };
    });
  }, [current.series, current.createdAt, current.targetDate, current.targetAmount, current.pacePaise, current.remainingPaise]);

  const projectionCopy = current.status === 'DONE'
    ? 'Target reached.'
    : current.projectedDate && Number(current.pacePaise) > 0
      ? `${new Date(current.projectedDate).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })} at ${rupees(current.pacePaise)} a month${
          current.planDeltaMonths === null ? '' : current.planDeltaMonths > 0 ? ` - ${current.planDeltaMonths} month${current.planDeltaMonths === 1 ? '' : 's'} behind plan` : current.planDeltaMonths < 0 ? ` - ${-current.planDeltaMonths} month${current.planDeltaMonths === -1 ? '' : 's'} ahead of plan` : ' - right on plan'
        }`
      : current.linkedAccountName
        ? 'Add contributions to see a projected funding date.'
        : Number(current.untrackedPaise) > 0
          ? 'Manual contributions record a total, not a pace. Link a savings account to project a funding date.'
          : 'Add contributions or link a savings account to see a projected funding date.';

  const paceCopy = current.status === 'DONE'
    ? 'Target reached.'
    : current.requiredMonthlyPaise && current.monthsLeft !== null
      ? current.monthsLeft === 1
        ? `${rupees(current.requiredMonthlyPaise)} needed this month to close the gap.`
        : `${rupees(current.requiredMonthlyPaise)} a month for ${current.monthsLeft} months closes the gap.`
      : 'No target date set, so there is no monthly requirement yet.';

  return (
    <DialogContent className="w-[min(760px,96vw)] max-h-[90dvh] overflow-y-auto" resizeKey="goal-detail">
      <DialogHeader>
        <DialogTitle className="flex flex-wrap items-center gap-2">
          <Target className="h-4 w-4 text-primary" aria-hidden="true" />
          {current.name}
          <span className={cn('mono rounded-full px-2 py-0.5 text-[9.5px] uppercase tracking-[0.1em]', status.className)}>{status.label}</span>
          {current.isShared ? (
            <span className="mono inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-[9.5px] uppercase tracking-[0.1em] text-muted-foreground">
              <Users className="h-2.5 w-2.5" aria-hidden="true" />
              Shared · {current.memberCount ?? members.filter((m) => m.status === 'ACTIVE').length}
            </span>
          ) : null}
        </DialogTitle>
        <DialogDescription>
          {current.linkedAccountName
            ? `Progress follows the real balance of ${current.linkedAccountName}; every transfer is history below.`
            : 'This goal keeps a running total only. Link a savings account to read dated history from the ledger.'}
        </DialogDescription>
      </DialogHeader>

      {detailQuery.isLoading ? (
        <div className="h-[320px] animate-pulse rounded-panel bg-surface" />
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
            <div>
              <p className="eyebrow text-muted-foreground">Saved</p>
              <p className="mono mt-0.5 text-[24px] font-semibold tabular-nums text-foreground">{rupees(current.progressPaise)}</p>
              <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                of {rupees(current.targetAmount)} · {rupees(current.remainingPaise)} to go
              </p>
            </div>
            <div>
              <p className="eyebrow text-muted-foreground">Progress</p>
              <p className="mono mt-0.5 text-[24px] font-semibold tabular-nums text-foreground">{Math.round(percent)}%</p>
              <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                {current.targetDate
                  ? `due ${new Date(current.targetDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`
                  : 'no deadline'}
              </p>
            </div>
            <div>
              <p className="eyebrow text-muted-foreground">Needed</p>
              <p className="mono mt-0.5 text-[24px] font-semibold tabular-nums text-foreground">
                {current.requiredMonthlyPaise ? `${rupees(current.requiredMonthlyPaise)}` : '-'}
              </p>
              <p className="mt-0.5 text-[11.5px] text-muted-foreground">per month</p>
            </div>
            <div>
              <p className="eyebrow text-muted-foreground">Your pace</p>
              <p className="mono mt-0.5 text-[24px] font-semibold tabular-nums text-foreground">
                {Number(current.pacePaise) > 0 ? rupees(current.pacePaise) : '-'}
              </p>
              <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                per month, {current.paceWindowMonths === 1 ? 'last month' : `last ${current.paceWindowMonths} months`}
              </p>
            </div>
            <div className="min-w-[140px] flex-1">
              <p className="eyebrow text-muted-foreground">Projected</p>
              <p className="mono mt-0.5 text-[15px] font-semibold tabular-nums text-foreground">
                {current.projectedDate ? new Date(current.projectedDate).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) : '-'}
              </p>
              <p className="mt-0.5 text-[11.5px] leading-snug text-muted-foreground">{projectionCopy}</p>
            </div>
            <div className="flex items-center gap-2">
              {isOwner ? (
                <Button variant="outline" size="sm" onClick={onEdit}>
                  Edit goal
                </Button>
              ) : null}
              <Button size="sm" className="pill-glow" onClick={onContribute}>
                Add money
              </Button>
            </div>
          </div>

          <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface" role="img" aria-label={`${Math.round(percent)} percent funded`}>
            <div
              className={cn('h-full rounded-full', current.status === 'DONE' ? 'bg-[hsl(var(--success))]' : current.status === 'BEHIND' ? 'bg-expense' : 'bg-primary')}
              style={{ width: `${Math.max(1, percent)}%` }}
            />
          </div>
          <p className="mt-1.5 text-[11.5px] text-muted-foreground">{paceCopy}</p>

          <section className="mt-4 rounded-panel border border-border/70 p-3">
            <h3 className="eyebrow text-muted-foreground">Cumulative saved</h3>
            {chart.length === 0 ? (
              <p className="mt-4 text-[12px] text-muted-foreground">
                No dated history yet. {current.linkedAccountName ? 'Contributions appear here as soon as one posts.' : 'Link an account to start tracking by date.'}
              </p>
            ) : (
              <div className="mt-2 h-[210px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chart} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeDasharray="2 6" />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} interval="preserveStartEnd" />
                    <YAxis
                      tickLine={false}
                      axisLine={false}
                      width={52}
                      tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }}
                      tickFormatter={(value: number) => formatINR(value, { compact: true })}
                      domain={[0, 'auto']}
                    />
                    <Tooltip content={<ChartTooltip formatter={(value: number) => formatINR(value)} />} />
                    <Line type="monotone" dataKey="saved" name="Saved" stroke="hsl(var(--chart-1))" strokeWidth={2.25} dot={false} activeDot={{ r: 3.5 }} connectNulls />
                    <Line type="monotone" dataKey="projected" name="At this pace" stroke="hsl(var(--chart-3))" strokeDasharray="5 4" strokeWidth={1.5} dot={false} connectNulls />
                    <Line type="monotone" dataKey="pace" name="Needed pace" stroke="hsl(var(--muted-foreground))" strokeDasharray="2 4" strokeWidth={1.25} dot={false} connectNulls />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          <section className="mt-4 rounded-panel border border-border/70 p-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="eyebrow inline-flex items-center gap-1.5 text-muted-foreground">
                <Users className="h-3 w-3" aria-hidden="true" />
                Shared goal members
              </h3>
              {!isOwner ? (
                <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-[11px] text-muted-foreground hover:text-destructive" onClick={handleLeave} disabled={leaveGoal.isPending}>
                  <LogOut className="h-3 w-3" aria-hidden="true" />
                  Leave goal
                </Button>
              ) : null}
            </div>
            {members.length > 0 ? (
              <ul className="mt-2 divide-y divide-border/60">
                {members.map((member) => {
                  const displayName = member.isMe ? 'You' : (member.name || member.email);
                  return (
                    <li key={member.id} className="flex items-center gap-3 py-2">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[11px] font-semibold uppercase text-primary">
                        {(member.name || member.email).slice(0, 1)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12.5px] font-medium text-foreground">
                          {displayName}{' '}
                          <span className="ml-1 rounded-full bg-surface px-1.5 py-0.5 text-[9.5px] font-normal uppercase text-muted-foreground">
                            {member.role === 'OWNER' ? 'Owner' : member.status === 'INVITED' ? 'Invited' : member.status === 'DECLINED' ? 'Declined' : 'Member'}
                          </span>
                        </p>
                        <p className="truncate text-[11px] text-muted-foreground">{member.email}</p>
                      </div>
                      <div className="text-right">
                        <p className="mono text-[12px] font-medium tabular-nums text-foreground">{rupees(member.contributedPaise)}</p>
                        <p className="mono text-[10px] tabular-nums text-muted-foreground">{member.sharePercent}% share</p>
                      </div>
                      {isOwner && member.role !== 'OWNER' ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive"
                          aria-label={`Remove ${displayName}`}
                          onClick={() => handleRemoveMember(member.id, displayName)}
                          disabled={removeMember.isPending}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-1.5 text-[12px] text-muted-foreground">
                Invite a partner or family member by their fynd.money email to save toward this goal together. Each person keeps their own accounts private.
              </p>
            )}
            {isOwner ? (
              <form onSubmit={handleInvite} className="mt-2.5 flex items-center gap-2">
                <Input
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="Partner's fynd.money email"
                  aria-label="Invite member email"
                  className="h-8 text-[12.5px]"
                />
                <Button type="submit" size="sm" variant="outline" className="h-8 shrink-0 gap-1" disabled={inviteMember.isPending || !inviteEmail.trim()}>
                  <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  {inviteMember.isPending ? 'Inviting...' : 'Invite'}
                </Button>
              </form>
            ) : null}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
              <div className="min-w-0">
                <p className="text-[12px] font-medium text-foreground">Your tracking method</p>
                <p className="text-[11px] text-muted-foreground">Private to you. Other members never see your account.</p>
              </div>
              <Select
                value={current.linkedAccountId ? String(current.linkedAccountId) : 'none'}
                onValueChange={(value) => void handleMyAccountChange(value)}
                disabled={updateMyAccount.isPending}
              >
                <SelectTrigger className="h-8 w-[220px] text-[12px]" aria-label="Your tracked account">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Track contributions manually</SelectItem>
                  {assetAccounts.map((account) => (
                    <SelectItem key={account.id} value={String(account.id)}>
                      {account.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </section>

          <section className="mt-3">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="eyebrow text-muted-foreground">Contribution history</h3>
              <span className="mono text-[11px] tabular-nums text-muted-foreground">
                {current.history.length === 0 && Number(current.untrackedPaise) > 0
                  ? 'Manual total'
                  : `${current.history.length} ${current.history.length === 1 ? 'entry' : 'entries'}`}
              </span>
            </div>
            {current.history.length === 0 ? (
              <p className="mt-2 text-[12px] text-muted-foreground">
                {Number(current.untrackedPaise) > 0
                  ? `${rupees(current.untrackedPaise)} is tracked manually as a running total (manual additions update the total without separate dated entries). Link a savings account to log each contribution with a date.`
                  : 'No contributions recorded yet.'}
              </p>
            ) : (
              <ul className="mt-1 divide-y divide-border/60">
                {[...current.history].reverse().map((entry, index) => (
                  <li key={`${entry.date}-${index}`} className="flex items-center gap-3 py-2">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface text-muted-foreground">
                      {entry.source === 'ledger' ? <Landmark className="h-3 w-3" aria-hidden="true" /> : <TrendingUp className="h-3 w-3" aria-hidden="true" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12.5px] font-medium text-foreground">{entry.label}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {new Date(`${entry.date}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}
                        {entry.source === 'ledger'
                          ? ' · ledger transfer'
                          : entry.source === 'opening'
                            ? ' · opening balance'
                            : entry.source === 'shared'
                              ? ` · ${entry.isMe ? 'You' : (entry.contributorName || 'Member')}`
                              : ''}
                      </p>
                    </div>
                    <span className={cn('mono text-[12.5px] font-medium tabular-nums', Number(entry.amountPaise) >= 0 ? 'text-income' : 'text-expense')}>
                      {formatINR(Number(entry.amountPaise), { signed: true })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {Number(current.untrackedPaise) > 0 && current.history.length > 0 ? (
              <p className="mt-2 text-[11px] text-muted-foreground">
                Plus {rupees(current.untrackedPaise)} recorded before dated history, counted in the total above.
              </p>
            ) : null}
          </section>

          <div className="mt-4 flex items-center justify-between gap-2 border-t border-border/70 pt-3">
            <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <CalendarClock className="h-3 w-3" aria-hidden="true" />
              Created {new Date(current.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
              {current.recurringRuleId ? ' · auto contribution on' : ''}
            </p>
            <Button variant="ghost" size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
        </>
      )}
    </DialogContent>
  );
}
