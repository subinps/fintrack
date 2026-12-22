import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Search, ShieldOff, ShieldCheck, KeyRound, Trash2, ChevronLeft, ChevronRight, UserCog, MailCheck, PauseCircle, PlayCircle } from 'lucide-react';
import { adminApi, errorMessage, type AdminUserRow } from '@/lib/adminApi';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useStepUp } from './StepUp';
import {
    EmptyState,
    ErrorState,
    PageHeader,
    RoleBadge,
    SkeletonRows,
    StatusPill,
    formatBytes,
    formatDateTime,
    formatNumber,
    formatRelative,
} from './ui';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 25;

export function AdminUsers() {
    const { userId } = useParams();
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const [search, setSearch] = useState('');
    const [debounced, setDebounced] = useState('');
    const [role, setRole] = useState('all');
    const [status, setStatus] = useState('all');
    const [verified, setVerified] = useState('all');
    const [authMethod, setAuthMethod] = useState('all');
    const [sort, setSort] = useState('createdAt');
    const [order, setOrder] = useState('desc');
    const [page, setPage] = useState(1);

    useEffect(() => {
        const timer = setTimeout(() => {
            setDebounced(search.trim());
            setPage(1);
        }, 300);
        return () => clearTimeout(timer);
    }, [search]);

    const params = useMemo(
        () => ({
            page,
            pageSize: PAGE_SIZE,
            search: debounced || undefined,
            role: role === 'all' ? undefined : role,
            status: status === 'all' ? undefined : status,
            verified: verified === 'all' ? undefined : verified,
            authMethod: authMethod === 'all' ? undefined : authMethod,
            sort,
            order,
        }),
        [page, debounced, role, status, verified, authMethod, sort, order]
    );

    const users = useQuery({ queryKey: ['admin', 'users', params], queryFn: () => adminApi.users(params), placeholderData: (prev) => prev });

    const openUser = (id: string) => navigate(`/admin/users/${id}`);

    return (
        <div className="space-y-5">
            <PageHeader
                eyebrow="People"
                title="Users"
                description="Find an account, check what it holds, then suspend, promote or remove it. Every action needs your confirmation."
            />

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                    <Input
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder="Search by email or name"
                        aria-label="Search users"
                        className="h-11 pl-9"
                    />
                </div>
                <div className="flex flex-wrap gap-2">
                    <Select value={role} onValueChange={(value) => { setRole(value); setPage(1); }}>
                        <SelectTrigger className="h-11 w-[124px]" aria-label="Filter by role">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">All roles</SelectItem>
                            <SelectItem value="ADMIN">Admins</SelectItem>
                            <SelectItem value="USER">Members</SelectItem>
                        </SelectContent>
                    </Select>
                    <Select value={status} onValueChange={(value) => { setStatus(value); setPage(1); }}>
                        <SelectTrigger className="h-11 w-[132px]" aria-label="Filter by status">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">All statuses</SelectItem>
                            <SelectItem value="ACTIVE">Active</SelectItem>
                            <SelectItem value="SUSPENDED">Suspended</SelectItem>
                        </SelectContent>
                    </Select>
                    <Select value={verified} onValueChange={(value) => { setVerified(value); setPage(1); }}>
                        <SelectTrigger className="h-11 w-[132px]" aria-label="Filter by verification">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">All verification</SelectItem>
                            <SelectItem value="true">Verified</SelectItem>
                            <SelectItem value="false">Unverified</SelectItem>
                        </SelectContent>
                    </Select>
                    <Select value={authMethod} onValueChange={(value) => { setAuthMethod(value); setPage(1); }}>
                        <SelectTrigger className="h-11 w-[130px]" aria-label="Filter by auth method">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">All sign-in</SelectItem>
                            <SelectItem value="email">Password</SelectItem>
                            <SelectItem value="google">Google</SelectItem>
                        </SelectContent>
                    </Select>
                    <Select value={`${sort}:${order}`} onValueChange={(value) => { const [nextSort, nextOrder] = value.split(':'); setSort(nextSort); setOrder(nextOrder); setPage(1); }}>
                        <SelectTrigger className="h-11 w-[156px]" aria-label="Sort users">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="createdAt:desc">Newest first</SelectItem>
                            <SelectItem value="createdAt:asc">Oldest first</SelectItem>
                            <SelectItem value="email:asc">Email A-Z</SelectItem>
                            <SelectItem value="lastActive:desc">Recently active</SelectItem>
                        </SelectContent>
                    </Select>
                </div>
            </div>

            {users.isError ? <ErrorState message="Could not load users." onRetry={() => users.refetch()} /> : null}
            {!users.data && !users.isError ? <SkeletonRows rows={8} /> : null}

            {users.data && users.data.users.length === 0 ? (
                <EmptyState title="No accounts match" body="Try a different search term, or clear the role and status filters." />
            ) : null}

            {users.data && users.data.users.length > 0 ? (
                <>
                    <div className="panel overflow-hidden">
                        <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-sm sm:min-w-[26rem]">
                            <thead className="hidden sm:table-header-group">
                                <tr className="border-b border-border/60 text-left">
                                    <th scope="col" className="eyebrow px-2 py-3 font-normal text-muted-foreground sm:px-4">Account</th>
                                    <th scope="col" className="eyebrow px-2 py-3 font-normal text-muted-foreground sm:px-4">Role</th>
                                    <th scope="col" className="eyebrow px-2 py-3 font-normal text-muted-foreground sm:px-4">Status</th>
                                    <th scope="col" className="eyebrow hidden px-2 py-3 font-normal text-muted-foreground sm:table-cell sm:px-4">Last active</th>
                                    <th scope="col" className="eyebrow hidden px-4 py-3 font-normal text-muted-foreground md:table-cell">Joined</th>
                                    <th scope="col" className="hidden w-10 sm:table-cell"><span className="sr-only">Open</span></th>
                                </tr>
                            </thead>
                            <tbody>
                                {users.data.users.map((user) => (
                                    <tr
                                        key={user.id}
                                        className="border-b border-border/40 last:border-0 transition-colors hover:bg-accent/40 focus-within:bg-accent/40"
                                    >
                                        <td className="px-2 py-3 sm:px-4">
                                            <button
                                                type="button"
                                                onClick={() => openUser(user.id)}
                                                className="flex min-h-11 w-full flex-col items-start justify-center text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                                            >
                                                <span className="max-w-full truncate font-medium text-foreground">{user.email}</span>
                                                <span className="max-w-full truncate text-xs text-muted-foreground">
                                                    {user.name ?? 'No name'} · {user.hasPassword ? 'password' : 'Google'}
                                                    {user.isVerified ? '' : ' · unverified'}
                                                    {user.automationPaused ? ' · automations paused' : ''}
                                                </span>
                                                <span className="text-xs text-muted-foreground sm:hidden">{formatRelative(user.lastActiveAt)}</span>
                                            </button>
                                        </td>
                                        <td className="px-2 py-3 sm:px-4"><RoleBadge role={user.role} /></td>
                                        <td className="px-2 py-3 sm:px-4"><StatusPill status={user.status} /></td>
                                        <td className="hidden whitespace-nowrap px-2 py-3 text-xs text-muted-foreground sm:table-cell sm:px-4">{formatRelative(user.lastActiveAt)}</td>
                                        <td className="hidden whitespace-nowrap px-4 py-3 text-muted-foreground md:table-cell">{formatDateTime(user.createdAt)}</td>
                                        <td className="hidden px-4 py-3 sm:table-cell">
                                            <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                        </div>
                    </div>

                    <nav className="flex items-center justify-between gap-3" aria-label="Pagination">
                        <p className="text-xs text-muted-foreground">
                            Page {users.data.page} of {users.data.totalPages} · {formatNumber(users.data.total)} accounts
                        </p>
                        <div className="flex gap-2">
                            <Button
                                variant="outline"
                                className="h-11"
                                onClick={() => setPage((current) => Math.max(1, current - 1))}
                                disabled={users.data.page <= 1}
                            >
                                <ChevronLeft className="mr-1 h-4 w-4" aria-hidden /> Previous
                            </Button>
                            <Button
                                variant="outline"
                                className="h-11"
                                onClick={() => setPage((current) => Math.min(users.data!.totalPages, current + 1))}
                                disabled={users.data.page >= users.data.totalPages}
                            >
                                Next <ChevronRight className="ml-1 h-4 w-4" aria-hidden />
                            </Button>
                        </div>
                    </nav>
                </>
            ) : null}

            <UserSheet
                userId={userId ?? null}
                onClose={() => navigate('/admin/users')}
                onChanged={() => {
                    void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
                    void queryClient.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
                    void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-log'] });
                }}
            />
        </div>
    );
}

function UserSheet({ userId, onClose, onChanged }: { userId: string | null; onClose: () => void; onChanged: () => void }) {
    const { runWithStepUp } = useStepUp();
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState<string | null>(null);
    const [confirmDelete, setConfirmDelete] = useState(false);

    useEffect(() => {
        setReason('');
        setConfirmDelete(false);
    }, [userId]);

    const detail = useQuery({
        queryKey: ['admin', 'user', userId],
        queryFn: () => adminApi.user(userId as string),
        enabled: Boolean(userId),
    });

    const user = detail.data?.user;

    const act = async (label: string, action: () => Promise<unknown>) => {
        setBusy(label);
        try {
            await action();
            toast.success(`${label} done`);
            onChanged();
            if (label === 'Delete account') onClose();
            else void detail.refetch();
        } catch (error) {
            toast.error(errorMessage(error, `${label} failed`));
        } finally {
            setBusy(null);
        }
    };

    return (
        <Sheet open={Boolean(userId)} onOpenChange={(open) => (open ? undefined : onClose())}>
            <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
                <SheetHeader>
                    <SheetTitle className="truncate text-left">{user?.email ?? 'Loading account…'}</SheetTitle>
                    <SheetDescription className="text-left">
                        Support view: totals only. No transaction amounts, splits or attachment contents are exposed.
                    </SheetDescription>
                </SheetHeader>

                {detail.isError ? <ErrorState message="Could not load this account." onRetry={() => detail.refetch()} /> : null}

                {!detail.data ? (
                    <div className="mt-6 space-y-2">
                        <div className="h-16 animate-pulse rounded-md bg-muted/30" />
                        <div className="h-16 animate-pulse rounded-md bg-muted/30" />
                    </div>
                ) : (
                    <div className="mt-5 space-y-6">
                        <div className="flex flex-wrap items-center gap-2">
                            <RoleBadge role={user!.role} />
                            <StatusPill status={user!.status} />
                            <span className="text-xs text-muted-foreground">Joined {formatDateTime(user!.createdAt)}</span>
                        </div>

                        {user!.suspendedReason ? (
                            <p className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                                Suspended: {user!.suspendedReason}
                            </p>
                        ) : null}

                        <dl className="grid grid-cols-2 gap-3">
                            <Metric label="Accounts" value={formatNumber(detail.data.counts.accounts)} />
                            <Metric label="Transactions" value={formatNumber(detail.data.counts.transactions)} />
                            <Metric label="Attachments" value={formatNumber(detail.data.counts.attachments)} />
                            <Metric label="Attachment size" value={formatBytes(detail.data.counts.attachmentBytes)} />
                            <Metric label="Automations" value={formatNumber(detail.data.counts.automations)} />
                            <Metric label="Recurring rules" value={formatNumber(detail.data.counts.recurringRules)} />
                            <Metric label="Split groups" value={formatNumber(detail.data.counts.splitGroups)} />
                            <Metric label="Unread alerts" value={formatNumber(detail.data.counts.unreadNotifications)} />
                            <Metric label="Connect AI tokens" value={formatNumber(detail.data.counts.personalAccessTokens)} />
                            <Metric label="AI tool calls" value={formatNumber(detail.data.counts.aiToolCalls)} />
                        </dl>

                        <section aria-labelledby="sessions-heading">
                            <h3 id="sessions-heading" className="eyebrow text-muted-foreground">Recent sessions</h3>
                            <ul className="mt-2 space-y-1.5 text-xs text-muted-foreground">
                                {detail.data.sessions.length === 0 ? <li>No active sessions.</li> : null}
                                {detail.data.sessions.map((session) => (
                                    <li key={session.id} className="flex justify-between gap-3">
                                        <span className="truncate">{session.device ?? 'Unknown device'} · {session.ip ?? 'no ip'}</span>
                                        <span className="shrink-0 mono">{formatRelative(session.lastActive)}</span>
                                    </li>
                                ))}
                            </ul>
                        </section>

                        <section className="space-y-3 rounded-xl border border-border/70 bg-surface p-3.5" aria-labelledby="actions-heading">
                            <h3 id="actions-heading" className="eyebrow text-muted-foreground">Actions</h3>

                            {!user!.isVerified ? (
                                <Button
                                    variant="outline"
                                    className="h-10 w-full rounded-xl"
                                    disabled={busy !== null}
                                    onClick={() => act('Verify email', () => runWithStepUp({ action: 'user.verify', targetId: user!.id }, (token) => adminApi.verifyUser(user!.id, token)))}
                                >
                                    <MailCheck className="mr-2 h-4 w-4 text-primary" aria-hidden /> Mark email verified
                                </Button>
                            ) : null}

                            <Button
                                variant="outline"
                                className="h-10 w-full rounded-xl"
                                disabled={busy !== null}
                                onClick={() =>
                                    act(user!.automationPaused ? 'Resume automations' : 'Pause automations', () =>
                                        runWithStepUp({ action: 'user.automations_toggle', targetId: user!.id }, (token) =>
                                            adminApi.toggleUserAutomations(user!.id, !user!.automationPaused, token)
                                        )
                                    )
                                }
                            >
                                {user!.automationPaused ? (
                                    <>
                                        <PlayCircle className="mr-2 h-4 w-4 text-success" aria-hidden /> Resume user automations
                                    </>
                                ) : (
                                    <>
                                        <PauseCircle className="mr-2 h-4 w-4 text-warning" aria-hidden /> Pause user automations
                                    </>
                                )}
                            </Button>

                            {user!.status === 'SUSPENDED' ? (
                                <Button
                                    variant="outline"
                                    className="h-11 w-full"
                                    disabled={busy !== null}
                                    onClick={() => act('Reactivate account', () => runWithStepUp({ action: 'user.reactivate', targetId: user!.id }, (token) => adminApi.reactivateUser(user!.id, token)))}
                                >
                                    <ShieldCheck className="mr-2 h-4 w-4" aria-hidden /> Reactivate account
                                </Button>
                            ) : (
                                <div className="space-y-2">
                                    <Label htmlFor="suspend-reason" className="text-xs">Reason (shown in the audit log)</Label>
                                    <div className="flex gap-2">
                                        <Input
                                            id="suspend-reason"
                                            value={reason}
                                            onChange={(event) => setReason(event.target.value)}
                                            placeholder="e.g. card chargeback investigation"
                                            maxLength={280}
                                            className="h-11"
                                        />
                                        <Button
                                            variant="outline"
                                            className="h-11 shrink-0"
                                            disabled={busy !== null}
                                            onClick={() => act('Suspend account', () => runWithStepUp({ action: 'user.suspend', targetId: user!.id }, (token) => adminApi.suspendUser(user!.id, reason, token)))}
                                        >
                                            <ShieldOff className="mr-2 h-4 w-4" aria-hidden /> Suspend
                                        </Button>
                                    </div>
                                </div>
                            )}

                            <Button
                                variant="outline"
                                className="h-11 w-full"
                                disabled={busy !== null}
                                onClick={() =>
                                    act(user!.role === 'ADMIN' ? 'Remove admin' : 'Make admin', () =>
                                        runWithStepUp({ action: 'user.role_change', targetId: user!.id }, (token) => adminApi.changeRole(user!.id, user!.role === 'ADMIN' ? 'USER' : 'ADMIN', token))
                                    )
                                }
                            >
                                <UserCog className="mr-2 h-4 w-4" aria-hidden />
                                {user!.role === 'ADMIN' ? 'Remove admin access' : 'Make admin'}
                            </Button>

                            <Button
                                variant="outline"
                                className="h-11 w-full"
                                disabled={busy !== null}
                                onClick={() => act('Revoke sessions', () => runWithStepUp({ action: 'user.sessions_revoked', targetId: user!.id }, (token) => adminApi.revokeSessions(user!.id, token)))}
                            >
                                <KeyRound className="mr-2 h-4 w-4" aria-hidden /> Sign out everywhere
                            </Button>

                            <Button
                                variant="ghost"
                                className="h-11 w-full text-destructive hover:bg-destructive/10 hover:text-destructive"
                                disabled={busy !== null}
                                onClick={() => setConfirmDelete(true)}
                            >
                                <Trash2 className="mr-2 h-4 w-4" aria-hidden /> Delete account
                            </Button>
                        </section>
                    </div>
                )}
            </SheetContent>

            <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete {user?.email}?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This removes the account, its ledger, attachments and sessions. It cannot be undone. The audit log keeps a record that
                            you did this.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel className="h-11">Keep account</AlertDialogCancel>
                        <AlertDialogAction
                            className={cn('h-11 bg-destructive text-destructive-foreground hover:bg-destructive/90')}
                            onClick={() =>
                                act('Delete account', () => runWithStepUp({ action: 'user.deleted', targetId: user!.id }, (token) => adminApi.deleteUser(user!.id, token)))
                            }
                        >
                            Delete permanently
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </Sheet>
    );
}

function Metric({ label, value }: { label: string; value: string }) {
    return (
        <div className="rounded-md border border-border/60 p-3">
            <dt className="eyebrow text-muted-foreground">{label}</dt>
            <dd className="mono mt-1 tabular-nums text-sm text-foreground">{value}</dd>
        </div>
    );
}

export type { AdminUserRow };
