import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { lazyWithRetry } from '@/lib/lazy-retry';
import {
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  BookOpen,
  Camera,
  Check,
  Clock3,
  Download,
  FileText,
  Image as ImageIcon,
  Loader2,
  MailPlus,
  Paperclip,
  Pencil,
  Plus,
  Receipt,
  Settings2,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import api from '@/lib/api';
import { formatBytes } from '@/lib/image-compress';
import { DatePicker } from '@/components/system/DatePicker';
const PdfDocumentPreview = lazyWithRetry(() => import('@/components/transaction/PdfPreview').then((m) => ({ default: m.PdfDocumentPreview })));
import { LedgerViewDialog } from './LedgerViewDialog';
import { useGetAccounts, useUploadAttachment, type Account } from '../hooks/useQueries';
import {
  useAddSplitExpense,
  useAddSplitMember,
  useAddSplitSettlement,
  useApplyCrossNetSettlement,
  useAttachExpenseReceipts,
  useCreateSplitGroup,
  useDeleteSplitExpense,
  useDeleteSplitGroup,
  useInviteByEmail,
  usePostAdjustmentToBooks,
  usePostSplitSettlement,
  usePostSplitShare,
  useRemoveExpenseReceipt,
  useRespondToExpense,
  useRespondToInvite,
  useSetSplitPostAccount,
  useSetMemberAccount,
  useSplitGroup,
  useSplitGroups,
  type SplitExpenseAttachment,
  useSplitInvites,
  useUpdateSplitGroup,
  useUpdateSplitMember,
  type SplitEntryType,
  type SplitExpense,
  type SplitGroupDetail,
  type SplitPostingMode,
} from '../hooks/useSplits';

const POSTING_MODES: { value: SplitPostingMode; label: string; hint: string }[] = [
  { value: 'DRAFT', label: 'Draft', hint: 'Each person posts their own share when they are ready.' },
  { value: 'AUTO', label: 'Auto post', hint: 'Your entries post right away; entries added by others ask which Expense / Asset / Liability / Income account to use.' },
  { value: 'APPROVE', label: 'Approve first', hint: 'Everyone signs off before any share is posted.' },
];

const ENTRY_TYPES: {
  value: SplitEntryType;
  label: string;
  noun: string;
  accountLabel: string;
  placeholder: string;
}[] = [
  {
    value: 'EXPENSE',
    label: 'Expense',
    noun: 'shared expense',
    accountLabel: 'Expense account',
    placeholder: 'Groceries, cab, dinner…',
  },
  {
    value: 'ASSET',
    label: 'Asset',
    noun: 'shared asset',
    accountLabel: 'Asset account',
    placeholder: 'Shared sofa, laptop, gold, fund…',
  },
  {
    value: 'LIABILITY',
    label: 'Liability',
    noun: 'liability payment',
    accountLabel: 'Liability account',
    placeholder: 'Loan EMI, credit card payoff…',
  },
  {
    value: 'INCOME',
    label: 'Income',
    noun: 'shared income',
    accountLabel: 'Income account',
    placeholder: 'Freelance, rental income, refund…',
  },
];

const entryTypeMeta = (entryType?: SplitEntryType) =>
  ENTRY_TYPES.find((t) => t.value === entryType) ?? ENTRY_TYPES[0];

/** One person on the create form: who they are and which account in your books tracks them. */
interface MemberDraft {
  name: string;
  email: string;
  accountMode: 'new' | 'existing' | 'none';
  accountId: number | null;
}

const emptyMember = (): MemberDraft => ({ name: '', email: '', accountMode: 'new', accountId: null });
import { FIELD_HELP } from '@/lib/page-help';
import { InfoButton, PageHelpButton } from '@/components/system/PageGuide';
import { formatINR } from '@/lib/finance';
import { parseRupeesToPaiseString, parseRupeesToPaiseDetailed, PARSE_RUPEES_MESSAGES } from '@/lib/money';

const money = (paise: string | number | null | undefined) => formatINR(paise ?? 0);

const toPaise = (rupees: string) => parseRupeesToPaiseString(rupees);

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

function Avatar({ name, me }: { name: string; me?: boolean }) {
  return (
    <span
      className={cn(
        'flex h-8 w-8 shrink-0 items-center justify-center rounded-full border font-mono text-[11px] font-medium',
        me ? 'border-primary/40 bg-primary/10 text-primary-strong' : 'border-border bg-surface text-muted-foreground'
      )}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}

const postingModeLabel = (mode: SplitPostingMode) =>
  POSTING_MODES.find((entry) => entry.value === mode)?.label ?? mode;

/** Invitations other people sent this user; each waits for an accept or a decline. */
function InviteInbox({ onJoined }: { onJoined?: (groupId: string) => void }) {
  const { data: invites = [] } = useSplitInvites();
  const respond = useRespondToInvite();

  if (invites.length === 0) return null;

  const handleAnswer = async (groupId: string, accept: boolean) => {
    try {
      const res = await respond.mutateAsync({ groupId, accept });
      if (accept && res?.joined) {
        onJoined?.(groupId);
      }
    } catch {
      // handled in mutation onError toast
    }
  };

  return (
    <section className="panel p-5" aria-labelledby="invites-heading">
      <div className="flex items-center gap-2">
        <MailPlus className="h-4 w-4 text-primary" aria-hidden="true" />
        <h2 id="invites-heading" className="text-sm font-semibold text-foreground">
          Invitations
        </h2>
        <span className="mono ml-auto text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
          {invites.length} waiting
        </span>
      </div>
      <ul className="mt-3 space-y-2">
        {invites.map((invite) => (
          <li
            key={invite.memberId}
            className="flex flex-wrap items-center gap-3 rounded-panel border border-primary/30 bg-primary/[0.06] px-3 py-2.5"
          >
            <span className="text-lg" aria-hidden="true">
              {invite.emoji ?? '👥'}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm text-foreground [overflow-wrap:anywhere]">{invite.groupName}</p>
              <p className="text-[11px] text-muted-foreground [overflow-wrap:anywhere]">
                from {invite.invitedByName}
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                className="min-h-11"
                disabled={respond.isPending}
                onClick={() => void handleAnswer(invite.groupId, true)}
              >
                <Check className="mr-1.5 h-3.5 w-3.5" />
                Accept
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="min-h-11"
                disabled={respond.isPending}
                onClick={() => void handleAnswer(invite.groupId, false)}
              >
                <X className="mr-1.5 h-3.5 w-3.5" />
                Decline
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SplitsTab() {
  const { data: groups, isLoading, isError, refetch } = useSplitGroups();
  const removeGroup = useDeleteSplitGroup();
  const [openGroupId, setOpenGroupId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<{ id: string; name: string; isOwner: boolean } | null>(null);

  if (openGroupId) {
    return <GroupDetailView groupId={openGroupId} onBack={() => setOpenGroupId(null)} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Shared money</p>
          <div className="mt-1 flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">Shared expenses</h1>
            <PageHelpButton pageKey="shared" label="Shared groups & splits" />
          </div>
          <p className="mt-1 max-w-xl text-sm text-muted-foreground">
            Split expenses, joint assets, liabilities, or income. Every balance derives live from the group ledger.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)} className="min-h-11">
          <Plus className="mr-2 h-4 w-4" />
          New group
        </Button>
      </div>

      <InviteInbox onJoined={setOpenGroupId} />

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-40 rounded-panel" />
          ))}
        </div>
      ) : isError ? (
        <div className="panel space-y-3 p-6">
          <p className="text-sm text-muted-foreground">Could not load your groups.</p>
          <Button variant="outline" onClick={() => refetch()}>
            Try again
          </Button>
        </div>
      ) : !groups || groups.length === 0 ? (
        <div className="panel space-y-3 p-8 text-center">
          <Users className="mx-auto h-8 w-8 text-muted-foreground" />
          <h2 className="text-lg font-semibold text-foreground">Start with the people you share money with</h2>
          <p className="mx-auto max-w-md text-sm text-muted-foreground">
            A group for your flat, one for the Goa trip. Add who paid, who owes and settle up with a single tap.
          </p>
          <Button onClick={() => setCreateOpen(true)} className="min-h-11">
            Create the first group
          </Button>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {groups.map((group) => {
            const net = Number(group.myNetPaise);
            return (
              <div
                key={group.id}
                role="button"
                tabIndex={0}
                onClick={() => setOpenGroupId(group.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setOpenGroupId(group.id);
                  }
                }}
                className="panel group flex min-h-[9rem] cursor-pointer flex-col justify-between gap-4 p-5 text-left transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-lg" aria-hidden="true">
                        {group.emoji ?? '👥'}
                      </span>
                      <span className="truncate text-base font-semibold text-foreground">{group.name}</span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {group.memberCount} {group.memberCount === 1 ? 'person' : 'people'} · {group.expenseCount}{' '}
                      {group.expenseCount === 1 ? 'expense' : 'expenses'}
                    </p>
                    <p className="mono mt-1.5 inline-flex items-center gap-1 rounded-full border border-border px-1.5 py-0.5 text-[9px] uppercase tracking-[0.08em] text-muted-foreground">
                      {group.postingMode === 'APPROVE' ? <ShieldCheck className="h-3 w-3" /> : <Clock3 className="h-3 w-3" />}
                      {postingModeLabel(group.postingMode)}
                      {!group.isOwner ? ' · shared with you' : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 text-muted-foreground hover:text-destructive"
                      aria-label={group.isOwner ? `Delete ${group.name}` : `Leave ${group.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmDelete({ id: group.id, name: group.name, isOwner: group.isOwner });
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                    <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                  </div>
                </div>
                <div className="flex items-end justify-between gap-3">
                  <div>
                    <p className="eyebrow">Total shared</p>
                    <p className="font-mono text-sm tabular-nums text-foreground">{money(group.totalPaise)}</p>
                  </div>
                  <div className="text-right">
                    <p className="eyebrow">{net > 0 ? 'Owed to you' : net < 0 ? 'You owe' : 'Settled'}</p>
                    <p
                      className={cn(
                        'font-mono text-sm font-medium tabular-nums',
                        net > 0 ? 'text-success' : net < 0 ? 'text-destructive' : 'text-muted-foreground'
                      )}
                    >
                      {net === 0 ? '-' : money(group.myNetPaise)}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={Boolean(confirmDelete)} onOpenChange={(open) => !open && setConfirmDelete(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {confirmDelete?.isOwner ? `Delete ${confirmDelete.name}?` : `Remove ${confirmDelete?.name ?? 'group'}?`}
            </DialogTitle>
            <DialogDescription>
              {confirmDelete?.isOwner
                ? 'Every expense, share and settlement record inside this group is removed. All transactions already posted to your ledger stay untouched in your books.'
                : 'Removes this shared group from your list. All transactions already posted to your ledger stay untouched in your books.'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmDelete(null)}>
              Keep it
            </Button>
            <Button
              variant="destructive"
              disabled={removeGroup.isPending}
              onClick={async () => {
                if (!confirmDelete) return;
                await removeGroup.mutateAsync(confirmDelete.id);
                setConfirmDelete(null);
              }}
            >
              {confirmDelete?.isOwner ? 'Delete group' : 'Remove group'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <CreateGroupDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={setOpenGroupId} />
    </div>
  );
}

function CreateGroupDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (id: string) => void;
}) {
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('');
  const [mode, setMode] = useState<SplitPostingMode>('DRAFT');
  const [rows, setRows] = useState<MemberDraft[]>([emptyMember()]);
  const create = useCreateSplitGroup();
  const { data: accounts } = useGetAccounts();

  const tracksAccounts = useMemo(
    () => (accounts ?? []).filter((account: any) => account.type === 'ASSET' || account.type === 'LIABILITY'),
    [accounts]
  );

  const updateRow = (index: number, patch: Partial<MemberDraft>) =>
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  const reset = () => {
    setName('');
    setEmoji('');
    setMode('DRAFT');
    setRows([emptyMember()]);
  };

  const submit = async () => {
    if (!name.trim()) {
      toast.error('Give the group a name');
      return;
    }
    const filled = rows.filter((row) => row.name.trim() || row.email.trim());
    const missingName = filled.find((row) => !row.name.trim() && row.email.trim());
    if (missingName) {
      toast.error('Give every invited person a name');
      return;
    }
    const badEmail = filled.find((row) => row.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email.trim()));
    if (badEmail) {
      toast.error(`${badEmail.email.trim()} is not an email address`);
      return;
    }
    if (mode === 'APPROVE' && filled.some((row) => !row.email.trim())) {
      toast.error('Approve-first mode requires every member to have a registered fynd.money email');
      return;
    }
    try {
      const group = await create.mutateAsync({
        name: name.trim(),
        emoji: emoji.trim() || undefined,
        postingMode: mode,
        members: filled.map((row) => ({
          name: row.name.trim(),
          email: row.email.trim() || null,
          accountId: row.accountMode === 'existing' ? row.accountId : null,
          createAccount: row.accountMode === 'new',
        })),
      });
      const invited = filled.filter((row) => row.email.trim()).length;
      toast.success(
        invited > 0 ? `${group.name} is ready - ${invited} invitation${invited === 1 ? '' : 's'} sent` : `${group.name} is ready`
      );
      reset();
      onOpenChange(false);
      onCreated(group.id);
    } catch {
      /* the hook already surfaced the error */
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New group</DialogTitle>
          <DialogDescription>
            You are included automatically as “You”. fynd.money users get a group invite right away; new emails get a
            fynd.money signup invite first, then receive the group invite once they join.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex gap-2">
            <div className="w-16">
              <Label htmlFor="split-emoji" className="mb-1 block text-[11px] text-muted-foreground">
                Icon
              </Label>
              <Input
                id="split-emoji"
                value={emoji}
                onChange={(event) => setEmoji(event.target.value)}
                placeholder="🏖"
                maxLength={4}
                className="text-center"
              />
            </div>
            <div className="flex-1">
              <Label htmlFor="split-name" className="mb-1 block text-[11px] text-muted-foreground">
                Group name
              </Label>
              <Input
                id="split-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Flat 4B, Goa trip…"
                autoFocus
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">People</Label>
            <div className="max-h-[42vh] space-y-2 overflow-y-auto pr-1">
              {rows.map((row, index) => (
                <div key={index} className="space-y-2 rounded-panel border border-border bg-surface/60 p-2.5">
                  <div className="flex gap-2">
                    <Input
                      value={row.name}
                      onChange={(event) => updateRow(index, { name: event.target.value })}
                      placeholder={index === 0 ? 'Aditi, Rohan…' : 'Another person'}
                      aria-label={`Person ${index + 1} name`}
                    />
                    {rows.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-11 w-11 shrink-0"
                        aria-label={`Remove person ${index + 1}`}
                        onClick={() => setRows((current) => current.filter((_, i) => i !== index))}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    )}
                  </div>
                  <Input
                    type="email"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={row.email}
                    onChange={(event) => updateRow(index, { email: event.target.value })}
                    placeholder="Email for a fynd.money invite (optional)"
                    aria-label={`Person ${index + 1} email`}
                  />
                  <Select
                    value={row.accountMode === 'existing' ? `existing:${row.accountId ?? ''}` : row.accountMode}
                    onValueChange={(value) => {
                      if (value.startsWith('existing:')) {
                        updateRow(index, { accountMode: 'existing', accountId: Number(value.slice(9)) });
                      } else {
                        updateRow(index, { accountMode: value as MemberDraft['accountMode'] });
                      }
                    }}
                  >
                    <SelectTrigger aria-label={`Account in your books for person ${index + 1}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="new">Create a person account</SelectItem>
                      <SelectItem value="none">Track in the group only</SelectItem>
                      {tracksAccounts.map((account: any) => (
                        <SelectItem key={account.id} value={`existing:${account.id}`}>
                          Use {account.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
            </div>
            <Button type="button" variant="outline" className="w-full min-h-11" onClick={() => setRows((c) => [...c, emptyMember()])}>
              <Plus className="mr-2 h-4 w-4" />
              Add person
            </Button>
            <p className="text-[11px] text-muted-foreground">
              A person account in your books holds what they owe you as a receivable, and flips to a payable once you owe
              them. Pick an existing account, or let fynd.money create one per person.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="split-mode" className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
              Posting
            </Label>
            <Select value={mode} onValueChange={(value) => setMode(value as SplitPostingMode)}>
              <SelectTrigger id="split-mode" aria-label="Posting mode">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {POSTING_MODES.map((entry) => (
                  <SelectItem key={entry.value} value={entry.value}>
                    {entry.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[11px] text-muted-foreground">{POSTING_MODES.find((e) => e.value === mode)?.hint}</p>
            {mode === 'APPROVE' ? (
              <p className="text-[11px] text-warning">
                Approve-first mode requires every member to have a registered fynd.money account (no offline or unregistered members).
              </p>
            ) : null}
          </div>
        </div>
        <DialogFooter>
          <Button onClick={submit} disabled={create.isPending} className="min-h-11">
            {create.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Create group
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const todayIso = () => new Date().toISOString().slice(0, 10);

/**
 * The same entry as the transaction screen - what, how much, from which account - plus
 * how the bill divides. Equal hands everyone the same share with the rounding paise on
 * the payer; custom takes each person's amount and must add up to the bill.
 */
function GroupExpenseDialog({
  open,
  onOpenChange,
  group,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  group: SplitGroupDetail;
  onSaved: () => void;
}) {
  const addExpense = useAddSplitExpense();
  const uploadAttachment = useUploadAttachment();
  const { data: accounts } = useGetAccounts();
  const receiptInputRef = useRef<HTMLInputElement | null>(null);
  const receiptCameraRef = useRef<HTMLInputElement | null>(null);
  const members = useMemo(() => group.members.filter((member) => member.status === 'ACTIVE'), [group.members]);
  const me = members.find((member) => member.id === group.myMemberId) ?? members.find((member) => member.isMe);
  const isMine = (memberId: string) => memberId === me?.id;

  const [entryType, setEntryType] = useState<SplitEntryType>('EXPENSE');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [paidById, setPaidById] = useState('');
  const [date, setDate] = useState(todayIso);
  const [splitMode, setSplitMode] = useState<'EQUAL' | 'CUSTOM'>('EQUAL');
  const [included, setIncluded] = useState<string[] | null>(null);
  const [custom, setCustom] = useState<Record<string, string>>({});
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [postToMyBooks, setPostToMyBooks] = useState(true);
  const [receiptFiles, setReceiptFiles] = useState<File[]>([]);
  const [uploadingReceipts, setUploadingReceipts] = useState(false);

  const meta = entryTypeMeta(entryType);
  const isIncome = entryType === 'INCOME';
  const payerId = paidById || me?.id || '';
  const selected = (included ?? members.map((member) => member.id)).filter((id) => members.some((m) => m.id === id));
  const total = Number(toPaise(amount) ?? 0);

  const sourceAccounts = useMemo(() => {
    const personIds = new Set(
      members.flatMap((member) =>
        [member.accountId, member.myCounterAccountId].filter((id): id is number => typeof id === 'number'),
      ),
    );
    return (accounts ?? []).filter(
      (account: any) => (account.type === 'ASSET' || account.type === 'LIABILITY') && !personIds.has(account.id),
    );
  }, [accounts, members]);
  const targetAccounts = useMemo(
    () => (accounts ?? []).filter((account: any) => account.type === entryType),
    [accounts, entryType]
  );

  const equalShares = useMemo(() => {
    if (total <= 0 || selected.length === 0) return new Map<string, number>();
    const per = Math.floor(total / selected.length);
    const remainder = total - per * selected.length;
    const shares = new Map<string, number>();
    for (const memberId of selected) shares.set(memberId, per);
    const carrier = shares.has(payerId) ? payerId : selected[0];
    shares.set(carrier, (shares.get(carrier) ?? 0) + remainder);
    return shares;
  }, [total, selected, payerId]);

  const customShares = useMemo(() => {
    const shares = new Map<string, number>();
    for (const member of members) {
      const value = Number(toPaise(custom[member.id] ?? '') ?? 0);
      if (value > 0) shares.set(member.id, value);
    }
    return shares;
  }, [custom, members]);

  const activeShares = splitMode === 'EQUAL' ? equalShares : customShares;
  const allocated = [...activeShares.values()].reduce((sum, value) => sum + value, 0);
  const leftover = total - allocated;
  const balanced = total > 0 && leftover === 0 && activeShares.size > 0;

  const reset = () => {
    setEntryType('EXPENSE');
    setAmount('');
    setDescription('');
    setPaidById('');
    setDate(todayIso());
    setSplitMode('EQUAL');
    setIncluded(null);
    setCustom({});
    setAccountId('');
    setCategoryId('');
    setPostToMyBooks(true);
    setReceiptFiles([]);
  };

  const submit = async () => {
    if (!description.trim()) {
      toast.error('What was this for?');
      return;
    }
    const parsedAmount = parseRupeesToPaiseDetailed(amount);
    if (!parsedAmount.ok) {
      toast.error(PARSE_RUPEES_MESSAGES[parsedAmount.reason]);
      document.getElementById('split-expense-amount')?.focus();
      return;
    }
    if (splitMode === 'CUSTOM') {
      const badShare = members.find((member) => {
        const raw = custom[member.id] ?? '';
        return raw.trim() !== '' && !parseRupeesToPaiseDetailed(raw, { allowZero: true }).ok;
      });
      if (badShare) {
        const parsed = parseRupeesToPaiseDetailed(custom[badShare.id] ?? '', { allowZero: true });
        toast.error(`${badShare.name}'s share: ${parsed.ok ? 'enter a valid amount' : PARSE_RUPEES_MESSAGES[parsed.reason]}`);
        return;
      }
    }
    const willPostMine = group.postingMode === 'DRAFT' && iAmPayer && postToMyBooks;
    if (iAmPayer && (group.postingMode === 'AUTO' || willPostMine) && !accountId) {
      toast.error(isIncome ? 'Choose the account that received the income' : 'Choose the account you paid from');
      return;
    }
    if ((group.postingMode === 'AUTO' || willPostMine) && !categoryId && targetAccounts.length > 0) {
      toast.error(`Choose which ${meta.label.toLowerCase()} account this belongs to`);
      return;
    }
    if (!balanced) {
      toast.error(
        leftover > 0
          ? `${money(String(leftover))} is still unassigned`
          : `${money(String(-leftover))} is over the total`
      );
      return;
    }
    try {
      let uploadedIds: string[] | undefined;
      if (receiptFiles.length > 0) {
        setUploadingReceipts(true);
        uploadedIds = [];
        for (const file of receiptFiles) {
          const uploaded = await uploadAttachment.mutateAsync({ file });
          uploadedIds.push(uploaded.attachment.id);
        }
      }
      await addExpense.mutateAsync({
        groupId: group.id,
        entryType,
        description: description.trim(),
        amountPaise: String(total),
        paidById: payerId,
        date,
        accountId: iAmPayer && accountId ? Number(accountId) : null,
        categoryAccountId: categoryId ? Number(categoryId) : null,
        ...(group.postingMode === 'DRAFT' ? { postMine: willPostMine } : {}),
        ...(uploadedIds?.length ? { attachmentIds: uploadedIds } : {}),
        ...(splitMode === 'EQUAL'
          ? { memberIds: selected }
          : { shares: [...customShares].map(([memberId, value]) => ({ memberId, amountPaise: String(value) })) }),
      });
      toast.success(
        willPostMine
          ? `${meta.label} recorded in your books and shared with the group`
          : `${meta.label} added to the group`
      );
      reset();
      onOpenChange(false);
      onSaved();
    } catch {
      /* handled in hooks */
    } finally {
      setUploadingReceipts(false);
    }
  };

  const payerName = isMine(payerId) ? 'You' : members.find((member) => member.id === payerId)?.name ?? 'You';
  const iAmPayer = isMine(payerId);
  const sourceName = sourceAccounts.find((account: any) => String(account.id) === accountId)?.name;
  const targetAccountName = targetAccounts.find((account: any) => String(account.id) === categoryId)?.name ?? meta.label;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add {meta.noun}</DialogTitle>
          <DialogDescription>
            {isIncome
              ? 'Posts shared income to your bank/cash and creates a payable line per member for their share.'
              : 'Posts your share to your chosen Expense, Asset, or Liability account plus one receivable line per member.'}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5">
              <Label className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Type</Label>
              <InfoButton
                label={FIELD_HELP.splitEntryTypes.label}
                summary={FIELD_HELP.splitEntryTypes.summary}
                steps={FIELD_HELP.splitEntryTypes.steps}
                guideHref={FIELD_HELP.splitEntryTypes.guideHref}
              />
            </div>
            <div className="grid grid-cols-2 gap-1 rounded-panel border border-border bg-surface p-1 sm:grid-cols-4" role="group" aria-label="Shared entry type">
              {ENTRY_TYPES.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={entryType === option.value}
                  onClick={() => {
                    setEntryType(option.value);
                    setCategoryId('');
                  }}
                  className={cn(
                    'min-h-9 rounded-control px-2 text-xs font-medium transition-colors',
                    entryType === option.value
                      ? 'bg-primary-solid text-white'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="split-expense-desc" className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
              What for
            </Label>
            <Input
              id="split-expense-desc"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder={meta.placeholder}
              autoFocus
            />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="split-expense-amount" className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                Amount ₹
              </Label>
              <Input
                id="split-expense-amount"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                inputMode="decimal"
                placeholder="1200"
                className="font-mono tabular-nums"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="split-expense-date" className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                Date
              </Label>
              <DatePicker id="split-expense-date" label="Entry date" value={date} onChange={setDate} />
            </div>
            {iAmPayer ? (
              <div className="space-y-2">
                <Label className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                  {isIncome ? 'Received in' : 'Paid from'}
                </Label>
                <Select value={accountId} onValueChange={setAccountId}>
                  <SelectTrigger aria-label={isIncome ? 'Account received in' : 'Account you paid from'}>
                    <SelectValue placeholder="Choose an account" />
                  </SelectTrigger>
                  <SelectContent>
                    {sourceAccounts.map((account: any) => (
                      <SelectItem key={account.id} value={String(account.id)}>
                        {account.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <div className="space-y-2 sm:col-span-2">
                <div className="rounded-panel border border-border bg-surface px-3 py-2.5">
                  <p className="text-[12px] leading-relaxed text-foreground">
                    {isIncome
                      ? `${payerName} received this income, so no bank account of yours is touched yet.`
                      : `${payerName} paid, so no account of yours is touched.`}
                  </p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                    {isIncome
                      ? `Your share is booked as ${meta.label.toLowerCase()} and ${payerName} is debited the amount owed to you.`
                      : `Your share is booked to your chosen ${meta.label.toLowerCase()} account, and ${payerName} is credited the amount they fronted for you.`}
                  </p>
                </div>
              </div>
            )}
            <div className="space-y-2">
              <Label className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                {isIncome ? 'Received by' : 'Paid by'}
              </Label>
              <Select value={payerId} onValueChange={setPaidById}>
                <SelectTrigger aria-label={isIncome ? 'Who received' : 'Who paid'}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {members.map((member) => (
                    <SelectItem key={member.id} value={member.id}>
                      {isMine(member.id)
                        ? 'You'
                        : member.status === 'INVITED'
                          ? `${member.name} (Invited)`
                          : member.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                {meta.accountLabel}
              </Label>
              <Select value={categoryId} onValueChange={setCategoryId}>
                <SelectTrigger aria-label={meta.accountLabel}>
                  <SelectValue placeholder={`Default ${meta.label.toLowerCase()} account`} />
                </SelectTrigger>
                <SelectContent>
                  {targetAccounts.map((account: any) => (
                    <SelectItem key={account.id} value={String(account.id)}>
                      {account.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <Label className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Split</Label>
              <div className="flex rounded-full border border-border p-0.5" role="group" aria-label="Split mode">
                {(['EQUAL', 'CUSTOM'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={splitMode === mode}
                    onClick={() => setSplitMode(mode)}
                    className={cn(
                      'mono min-h-9 rounded-full px-3 text-[10px] uppercase tracking-[0.08em] transition-colors',
                      splitMode === mode ? 'bg-primary-solid text-white' : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {mode === 'EQUAL' ? 'Equal' : 'Custom'}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              {members.map((member) => {
                const share = activeShares.get(member.id) ?? 0;
                const on = splitMode === 'EQUAL' ? selected.includes(member.id) : share > 0;
                return (
                  <div
                    key={member.id}
                    className={cn(
                      'flex min-h-11 items-center gap-2 rounded-panel border px-2.5 py-1.5',
                      on ? 'border-border bg-surface/60' : 'border-dashed border-border/60'
                    )}
                  >
                    {splitMode === 'EQUAL' ? (
                      <Checkbox
                        checked={on}
                        aria-label={`Include ${isMine(member.id) ? 'you' : member.name}`}
                        onCheckedChange={(checked) =>
                          setIncluded(
                            checked ? [...selected, member.id] : selected.filter((id) => id !== member.id)
                          )
                        }
                      />
                    ) : (
                      <span
                        className={cn('h-2 w-2 shrink-0 rounded-full', on ? 'bg-primary' : 'bg-border')}
                        aria-hidden
                      />
                    )}
                    <span className="min-w-0 flex-1 truncate text-sm text-foreground">
                      {isMine(member.id) ? 'You' : member.name}
                      {!isMine(member.id) && member.status === 'INVITED' ? (
                        <span className="mono ml-1.5 text-[9.5px] uppercase tracking-[0.06em] text-warning">invited</span>
                      ) : null}
                    </span>
                    {splitMode === 'EQUAL' ? (
                      <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                        {on ? money(String(share)) : '-'}
                      </span>
                    ) : (
                      <Input
                        value={custom[member.id] ?? ''}
                        onChange={(event) => setCustom((current) => ({ ...current, [member.id]: event.target.value }))}
                        inputMode="decimal"
                        placeholder="0"
                        aria-label={`${isMine(member.id) ? 'Your' : member.name + '’s'} share`}
                        className="h-9 w-24 text-right font-mono tabular-nums"
                      />
                    )}
                  </div>
                );
              })}
            </div>
            {total > 0 ? (
              <p
                className={cn(
                  'font-mono text-[11px] tabular-nums',
                  balanced ? 'text-muted-foreground' : 'text-warning'
                )}
              >
                {money(String(allocated))} of {money(String(total))} assigned
                {leftover !== 0 ? ` · ${money(String(Math.abs(leftover)))} ${leftover > 0 ? 'left' : 'over'}` : ''}
              </p>
            ) : null}
          </div>

          {balanced ? (
            <div className="rounded-panel border border-border bg-surface p-3">
              <p className="mono text-[9.5px] uppercase tracking-[0.1em] text-muted-foreground">What hits your books</p>
              <ul className="mt-1.5 space-y-0.5 font-mono text-[11px] tabular-nums text-foreground">
                {iAmPayer ? (
                  isIncome ? (
                    <>
                      <li className="flex justify-between gap-3">
                        <span className="truncate">
                          {sourceName ?? 'Received in'} <span className="text-muted-foreground">Dr</span>
                        </span>
                        <span>{money(String(total))}</span>
                      </li>
                      {[...activeShares].map(([memberId, value]) => (
                        <li key={memberId} className="flex justify-between gap-3 border-t border-border/60 pt-0.5">
                          <span className="truncate">
                            {memberId === payerId
                              ? targetAccountName
                              : (members.find((m) => m.id === memberId)?.name ?? 'Person')}{' '}
                            <span className="text-muted-foreground">Cr</span>
                          </span>
                          <span>{money(String(value))}</span>
                        </li>
                      ))}
                    </>
                  ) : (
                    <>
                      {[...activeShares].map(([memberId, value]) => (
                        <li key={memberId} className="flex justify-between gap-3">
                          <span className="truncate">
                            {memberId === payerId
                              ? targetAccountName
                              : (members.find((m) => m.id === memberId)?.name ?? 'Person')}{' '}
                            <span className="text-muted-foreground">Dr</span>
                          </span>
                          <span>{money(String(value))}</span>
                        </li>
                      ))}
                      <li className="flex justify-between gap-3 border-t border-border pt-1">
                        <span className="truncate">
                          {sourceName ?? 'Paid from'} <span className="text-muted-foreground">Cr</span>
                        </span>
                        <span>{money(String(total))}</span>
                      </li>
                    </>
                  )
                ) : (() => {
                  const myMember = members.find((member) => isMine(member.id));
                  const myShare = myMember ? activeShares.get(myMember.id) ?? 0n : 0n;
                  return isIncome ? (
                    <>
                      <li className="flex justify-between gap-3">
                        <span className="truncate">
                          {payerName} <span className="text-muted-foreground">Dr</span>
                        </span>
                        <span>{money(String(myShare))}</span>
                      </li>
                      <li className="flex justify-between gap-3 border-t border-border pt-1">
                        <span className="truncate">
                          {targetAccountName} <span className="text-muted-foreground">Cr</span>
                        </span>
                        <span>{money(String(myShare))}</span>
                      </li>
                    </>
                  ) : (
                    <>
                      <li className="flex justify-between gap-3">
                        <span className="truncate">
                          {targetAccountName} <span className="text-muted-foreground">Dr</span>
                        </span>
                        <span>{money(String(myShare))}</span>
                      </li>
                      <li className="flex justify-between gap-3 border-t border-border pt-1">
                        <span className="truncate">
                          {payerName} <span className="text-muted-foreground">Cr</span>
                        </span>
                        <span>{money(String(myShare))}</span>
                      </li>
                    </>
                  );
                })()}
              </ul>
              <p className="mt-1.5 text-[11px] text-muted-foreground">
                {isIncome
                  ? iAmPayer
                    ? `You received ${money(String(total))} into ${sourceName ?? 'bank'}; everyone else's share sits as a payable owed to them.`
                    : `${payerName} received this shared income; they owe you your share.`
                  : iAmPayer
                    ? `${payerName} paid; everyone else's share lands in their person account as a receivable, and each member decides when to add their share to their own books.`
                    : `${payerName} fronted the payment; your share is booked against them, not a bank account.`}
              </p>
            </div>
          ) : null}

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                Receipts (visible to group &amp; linked on books)
              </Label>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                  onClick={() => receiptCameraRef.current?.click()}
                  disabled={receiptFiles.length >= 10}
                >
                  <Camera className="h-3.5 w-3.5" />
                  Take photo
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                  onClick={() => receiptInputRef.current?.click()}
                  disabled={receiptFiles.length >= 10}
                >
                  <Upload className="h-3.5 w-3.5" />
                  Attach receipt
                </Button>
              </div>
              <input
                ref={receiptCameraRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(event) => {
                  const chosen = Array.from(event.target.files ?? []);
                  if (chosen.length === 0) return;
                  const remaining = 10 - receiptFiles.length;
                  setReceiptFiles((prev) => [...prev, ...chosen.slice(0, remaining)]);
                  event.target.value = '';
                }}
              />
              <input
                ref={receiptInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/heic,application/pdf"
                multiple
                className="hidden"
                onChange={(event) => {
                  const chosen = Array.from(event.target.files ?? []);
                  if (chosen.length === 0) return;
                  const remaining = 10 - receiptFiles.length;
                  setReceiptFiles((prev) => [...prev, ...chosen.slice(0, remaining)]);
                  event.target.value = '';
                }}
              />
            </div>
            {receiptFiles.length > 0 ? (
              <ul className="space-y-1.5">
                {receiptFiles.map((file, idx) => (
                  <li
                    key={`${file.name}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-panel border border-border bg-surface/60 px-2.5 py-1.5 text-xs"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {file.type === 'application/pdf' ? (
                        <FileText className="h-3.5 w-3.5 shrink-0 text-primary" />
                      ) : (
                        <ImageIcon className="h-3.5 w-3.5 shrink-0 text-primary" />
                      )}
                      <span className="truncate text-foreground">{file.name}</span>
                      <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                        {formatBytes(file.size)}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="rounded p-1 text-muted-foreground hover:text-destructive"
                      aria-label={`Remove ${file.name}`}
                      onClick={() => setReceiptFiles((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          {group.postingMode === 'DRAFT' && iAmPayer ? (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-panel border border-border bg-surface/60 px-3 py-2.5">
              <Checkbox
                checked={postToMyBooks}
                onCheckedChange={(checked) => setPostToMyBooks(Boolean(checked))}
                aria-label="Record this entry in my books now"
                className="mt-0.5"
              />
              <span className="text-xs leading-relaxed text-foreground">
                Record in my books right away
                <span className="block text-[11px] text-muted-foreground">
                  {isIncome
                    ? `Debits ${sourceName ?? 'your bank account'} and credits your ${meta.label.toLowerCase()} & each member's payable. Others still add their share to their own books.`
                    : `Debits your ${meta.label.toLowerCase()} & each member's receivable and credits ${sourceName ?? 'your bank account'}. Other members still review and add their share to their own books.`}
                </span>
              </span>
            </label>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} className="min-h-11">
            Cancel
          </Button>
          <Button onClick={submit} disabled={addExpense.isPending || uploadingReceipts} className="min-h-11">
            {(addExpense.isPending || uploadingReceipts) && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Add {meta.label.toLowerCase()}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PostShareDialog({
  expense,
  group,
  accounts,
  onClose,
  onSaved,
}: {
  expense: SplitExpense;
  group: SplitGroupDetail;
  accounts: Account[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const postShare = usePostSplitShare();
  const me = group.members.find((m) => m.id === group.myMemberId) ?? group.members.find((m) => m.isMe);
  const iAmPayer = expense.paidById === me?.id;
  const payer = group.members.find((m) => m.id === expense.paidById);
  const myShare = expense.shares.find((s) => s.memberId === me?.id);
  const myShareAmount = myShare ? Number(myShare.amountPaise) : 0;
  const isIncome = expense.entryType === 'INCOME';

  const [targetType, setTargetType] = useState<SplitEntryType>(() => expense.entryType ?? 'EXPENSE');

  const selectableTargetAccounts = useMemo(
    () => accounts.filter((account) => account.type === targetType),
    [accounts, targetType]
  );
  // Accounts that track a person (receivable/payable) are not money accounts:
  // "Paid from" / "Received in" must list bank/cash/card accounts only.
  const personAccountIds = useMemo(
    () =>
      new Set(
        group.members.flatMap((member) =>
          [member.accountId, member.myCounterAccountId].filter((id): id is number => typeof id === 'number'),
        ),
      ),
    [group.members],
  );
  const paymentAccounts = useMemo(() => {
    const usable = accounts.filter(
      (account) => (account.type === 'ASSET' || account.type === 'LIABILITY') && !personAccountIds.has(account.id),
    );
    return [...usable.filter((account) => account.type === 'ASSET'), ...usable.filter((account) => account.type === 'LIABILITY')];
  }, [accounts, personAccountIds]);
  const counterpartyAccounts = useMemo(() => {
    const usable = accounts.filter((account) => account.type === 'ASSET' || account.type === 'LIABILITY');
    return [...usable.filter((account) => account.type === 'ASSET'), ...usable.filter((account) => account.type === 'LIABILITY')];
  }, [accounts]);

  const pickDefaultAccountId = (type: SplitEntryType) => {
    const list = accounts.filter((a) => a.type === type);
    if (expense.categoryAccountId && list.some((a) => a.id === expense.categoryAccountId)) {
      return String(expense.categoryAccountId);
    }
    if (expense.category) {
      const byName = list.find(
        (a) => a.name.trim().toLowerCase() === expense.category!.trim().toLowerCase()
      );
      if (byName) return String(byName.id);
    }
    return '';
  };

  const [description, setDescription] = useState(expense.description);
  const [date, setDate] = useState(() => String(expense.date).slice(0, 10));
  const [categoryAccountId, setCategoryAccountId] = useState(() => pickDefaultAccountId(expense.entryType ?? 'EXPENSE'));
  const [accountId, setAccountId] = useState(() => {
    const preferred =
      (expense.accountId && paymentAccounts.some((a) => a.id === expense.accountId) ? expense.accountId : null) ??
      (group.myPostAccountId && paymentAccounts.some((a) => a.id === group.myPostAccountId) ? group.myPostAccountId : null) ??
      paymentAccounts[0]?.id ??
      null;
    return preferred ? String(preferred) : '';
  });
  const [counterAccountId, setCounterAccountId] = useState(() => {
    const existing = payer?.myCounterAccountId ?? payer?.accountId ?? null;
    return existing ? String(existing) : 'auto';
  });

  const targetMeta = entryTypeMeta(targetType);
  const chosenTargetName =
    selectableTargetAccounts.find((a) => String(a.id) === categoryAccountId)?.name ?? targetMeta.label;
  const chosenPaymentName =
    paymentAccounts.find((a) => String(a.id) === accountId)?.name ?? 'Bank / Cash';
  const chosenCounterName =
    counterAccountId === 'auto'
      ? payer?.name ?? 'Counterparty'
      : counterpartyAccounts.find((a) => String(a.id) === counterAccountId)?.name ?? payer?.name ?? 'Counterparty';

  const submit = async () => {
    if (!categoryAccountId) {
      toast.error(`Choose which ${targetMeta.label.toLowerCase()} account to book this in`);
      return;
    }
    if (iAmPayer && !accountId) {
      toast.error(isIncome ? 'Choose the account that received the income' : 'Choose the account you paid from');
      return;
    }
    try {
      const result = await postShare.mutateAsync({
        groupId: group.id,
        expenseId: expense.id,
        ...(iAmPayer ? { accountId: Number(accountId) } : {}),
        ...(categoryAccountId ? { categoryAccountId: Number(categoryAccountId) } : {}),
        ...(!iAmPayer && counterAccountId !== 'auto' ? { counterAccountId: Number(counterAccountId) } : {}),
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(date ? { date } : {}),
      });
      toast.success(
        iAmPayer
          ? `Recorded ${money(result.amountPaise)} in ${chosenPaymentName}`
          : isIncome
            ? `Recorded ${money(result.amountPaise)} income from ${chosenCounterName}`
            : `Added ${money(result.amountPaise)} to ${chosenTargetName} - ${chosenCounterName} credited`
      );
      onSaved();
      onClose();
    } catch {
      /* handled in hook */
    }
  };

  return (
    <Dialog open onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add shared {entryTypeMeta(expense.entryType).label.toLowerCase()} to your books</DialogTitle>
          <DialogDescription>
            {iAmPayer
              ? isIncome
                ? `You received ${money(expense.amountPaise)} for “${expense.description}”. Choose your income and receiving account.`
                : `You paid ${money(expense.amountPaise)} for “${expense.description}”. Choose your category/account and paying account.`
              : isIncome
                ? `${expense.paidByName} received ${money(expense.amountPaise)} · Your share owed to you is ${money(String(myShareAmount))}. Pick which account this belongs to.`
                : `${expense.paidByName} paid ${money(expense.amountPaise)} · You owe ${expense.paidByName} ${money(String(myShareAmount))}. Pick which account this belongs to in your books.`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {!iAmPayer ? (
            <div className="rounded-panel border border-warning/30 bg-warning/10 px-3 py-2.5 text-xs text-foreground">
              <span className="font-medium">
                {isIncome
                  ? `${expense.paidByName} owes you ${money(String(myShareAmount))}`
                  : `You owe ${expense.paidByName} ${money(String(myShareAmount))}`}
              </span>
              <span className="mt-0.5 block text-[11px] text-muted-foreground">
                {isIncome
                  ? `Credits your income account and records ${expense.paidByName}'s receivable until settled.`
                  : `No bank account is deducted yet. This records your share and tracks what you owe ${expense.paidByName}.`}
              </span>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Book in your ledger as</Label>
            <div className="grid grid-cols-2 gap-1 rounded-panel border border-border bg-surface p-1 sm:grid-cols-4">
              {ENTRY_TYPES.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => {
                    setTargetType(option.value);
                    setCategoryAccountId(pickDefaultAccountId(option.value));
                  }}
                  className={cn(
                    'min-h-8 rounded-control px-2 text-xs font-medium transition-colors',
                    targetType === option.value
                      ? 'bg-primary-solid text-white'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="post-share-category">Which {targetMeta.label.toLowerCase()} account is this?</Label>
            {selectableTargetAccounts.length === 0 ? (
              <p className="rounded-panel border border-dashed border-border px-2.5 py-2 text-xs text-muted-foreground">
                Create a {targetMeta.label.toLowerCase()} account first in Chart of Accounts.
              </p>
            ) : (
              <Select value={categoryAccountId} onValueChange={setCategoryAccountId}>
                <SelectTrigger
                  id="post-share-category"
                  aria-label={targetMeta.accountLabel}
                  className={!categoryAccountId ? 'border-primary/60 bg-primary/[0.04]' : undefined}
                >
                  <SelectValue placeholder={`Choose ${targetMeta.label.toLowerCase()} account`} />
                </SelectTrigger>
                <SelectContent>
                  {selectableTargetAccounts.map((account) => (
                    <SelectItem key={account.id} value={String(account.id)}>
                      {account.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="post-share-desc">Description in your books</Label>
              <Input
                id="post-share-desc"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder={expense.description}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="post-share-date">Date</Label>
              <DatePicker id="post-share-date" label="Entry date" value={date} onChange={setDate} />
            </div>
          </div>

          {iAmPayer ? (
            <div className="space-y-1.5">
              <Label htmlFor="post-share-bank">{isIncome ? 'Received in account' : 'Paid from account'}</Label>
              <Select value={accountId} onValueChange={setAccountId}>
                <SelectTrigger id="post-share-bank" aria-label={isIncome ? 'Account received in' : 'Account paid from'}>
                  <SelectValue placeholder="Choose bank or cash account" />
                </SelectTrigger>
                <SelectContent>
                  {paymentAccounts.map((account) => (
                    <SelectItem key={account.id} value={String(account.id)}>
                      {account.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor="post-share-counter">{expense.paidByName}&apos;s account in your books</Label>
              <Select value={counterAccountId} onValueChange={setCounterAccountId}>
                <SelectTrigger id="post-share-counter" aria-label="Counterparty person account">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">Auto-use / create “{payer?.name ?? 'Counterparty'}” account</SelectItem>
                  {counterpartyAccounts.map((account) => (
                    <SelectItem key={account.id} value={String(account.id)}>
                      {account.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="rounded-panel border border-border bg-surface p-3">
            <p className="mono text-[9.5px] uppercase tracking-[0.1em] text-muted-foreground">What hits your books</p>
            <ul className="mt-1.5 space-y-0.5 font-mono text-[11px] tabular-nums text-foreground">
              {iAmPayer ? (
                isIncome ? (
                  <>
                    <li className="flex justify-between gap-3">
                      <span>
                        {chosenPaymentName} <span className="text-muted-foreground">Dr</span>
                      </span>
                      <span>{money(expense.amountPaise)}</span>
                    </li>
                    {myShareAmount > 0 ? (
                      <li className="flex justify-between gap-3 border-t border-border/60 pt-0.5">
                        <span>
                          {chosenTargetName} <span className="text-muted-foreground">Cr</span>
                        </span>
                        <span>{money(String(myShareAmount))}</span>
                      </li>
                    ) : null}
                    {expense.shares
                      .filter((s) => s.memberId !== me?.id && Number(s.amountPaise) > 0)
                      .map((s) => (
                        <li key={s.memberId} className="flex justify-between gap-3">
                          <span>
                            {group.members.find((m) => m.id === s.memberId)?.name ?? 'Member'}{' '}
                            <span className="text-muted-foreground">Cr</span>
                          </span>
                          <span>{money(s.amountPaise)}</span>
                        </li>
                      ))}
                  </>
                ) : (
                  <>
                    {myShareAmount > 0 ? (
                      <li className="flex justify-between gap-3">
                        <span>
                          {chosenTargetName} <span className="text-muted-foreground">Dr</span>
                        </span>
                        <span>{money(String(myShareAmount))}</span>
                      </li>
                    ) : null}
                    {expense.shares
                      .filter((s) => s.memberId !== me?.id && Number(s.amountPaise) > 0)
                      .map((s) => (
                        <li key={s.memberId} className="flex justify-between gap-3">
                          <span>
                            {group.members.find((m) => m.id === s.memberId)?.name ?? 'Member'}{' '}
                            <span className="text-muted-foreground">Dr</span>
                          </span>
                          <span>{money(s.amountPaise)}</span>
                        </li>
                      ))}
                    <li className="flex justify-between gap-3 border-t border-border pt-1">
                      <span>
                        {chosenPaymentName} <span className="text-muted-foreground">Cr</span>
                      </span>
                      <span>{money(expense.amountPaise)}</span>
                    </li>
                  </>
                )
              ) : isIncome ? (
                <>
                  <li className="flex justify-between gap-3">
                    <span>
                      {chosenCounterName} <span className="text-muted-foreground">Dr</span>
                    </span>
                    <span>{money(String(myShareAmount))}</span>
                  </li>
                  <li className="flex justify-between gap-3 border-t border-border pt-1">
                    <span>
                      {chosenTargetName} <span className="text-muted-foreground">Cr</span>
                    </span>
                    <span>{money(String(myShareAmount))}</span>
                  </li>
                </>
              ) : (
                <>
                  <li className="flex justify-between gap-3">
                    <span>
                      {chosenTargetName} <span className="text-muted-foreground">Dr</span>
                    </span>
                    <span>{money(String(myShareAmount))}</span>
                  </li>
                  <li className="flex justify-between gap-3 border-t border-border pt-1">
                    <span>
                      {chosenCounterName} <span className="text-muted-foreground">Cr</span>
                    </span>
                    <span>{money(String(myShareAmount))}</span>
                  </li>
                </>
              )}
            </ul>
          </div>

          {expense.attachments && expense.attachments.length > 0 ? (
            <div className="rounded-panel border border-border bg-surface/60 px-3 py-2 text-xs">
              <p className="font-medium text-foreground">
                {expense.attachments.length} attached {expense.attachments.length === 1 ? 'receipt' : 'receipts'}
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {expense.attachments.map((a) => a.filename).join(', ')} - automatically linked to this transaction in your
                books.
              </p>
            </div>
          ) : null}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={submit}
            disabled={postShare.isPending || selectableTargetAccounts.length === 0 || (iAmPayer && !accountId)}
          >
            {postShare.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Add to books
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export interface SettlementTarget {
  fromId: string;
  toId: string;
  fromName: string;
  toName: string;
  amountPaise: string;
}

/**
 * Records a real payment, not just a group balance. Asks where the money landed and how much came
 * in, then either posts it to the books (clearing what the other person owes) or only settles the group.
 */
export function SettleUpDialog({
  target,
  groupId,
  myMemberId,
  myPostAccountId,
  accounts,
  onClose,
  onSaved,
}: {
  target: SettlementTarget;
  groupId: string;
  myMemberId: string | null;
  myPostAccountId: number | null;
  accounts: Account[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const addSettlement = useAddSplitSettlement();
  const { data: group } = useSplitGroup(groupId);
  const iAmReceiver = target.toId === myMemberId;
  const iAmPayer = target.fromId === myMemberId;
  const involved = iAmReceiver || iAmPayer;
  const owed = Number(target.amountPaise);

  const paymentAccounts = useMemo(() => {
    const personIds = new Set(
      (group?.members ?? []).flatMap((member) =>
        [member.accountId, member.myCounterAccountId].filter((id): id is number => typeof id === 'number'),
      ),
    );
    const usable = accounts.filter(
      (account) => (account.type === 'ASSET' || account.type === 'LIABILITY') && !personIds.has(account.id),
    );
    // Money lands in a bank or cash account far more often than on a card.
    return [...usable.filter((account) => account.type === 'ASSET'), ...usable.filter((account) => account.type === 'LIABILITY')];
  }, [accounts, group?.members]);
  const [amount, setAmount] = useState(() => String(owed / 100));
  // Settlements operate at the group level by default; posting to your personal ledger is optional.
  const [mode, setMode] = useState<'ledger' | 'mark'>('mark');
  const defaultAccountId = useMemo(() => {
    const posting = paymentAccounts.find((account) => account.id === myPostAccountId && account.type === 'ASSET');
    return posting?.id ?? paymentAccounts[0]?.id ?? null;
  }, [paymentAccounts, myPostAccountId]);
  const [accountId, setAccountId] = useState<number | null>(defaultAccountId);

  const amountPaise = toPaise(amount) ?? '0';
  const received = Number(amountPaise);
  const chosen = paymentAccounts.find((account) => account.id === accountId) ?? null;
  const short = received <= 0;
  const over = received > owed;
  const needsAccount = mode === 'ledger' && !chosen;
  const canSubmit = !short && !needsAccount && !addSettlement.isPending;

  const submit = async () => {
    if (!canSubmit) return;
    try {
      await addSettlement.mutateAsync({
        groupId,
        fromId: target.fromId,
        toId: target.toId,
        amountPaise,
        note: mode === 'ledger' ? 'Settle up' : 'Settle up · marked settled',
        post: mode === 'ledger',
        accountId: mode === 'ledger' ? chosen?.id ?? null : null,
      });
      toast.success(
        mode === 'ledger' && chosen
          ? `${money(amountPaise)} ${iAmPayer ? 'paid from' : 'received in'} ${chosen.name}`
          : `${money(amountPaise)} marked settled`
      );
      onSaved();
      onClose();
    } catch {
      // The hook already shows the server's message.
    }
  };

  return (
    <Dialog open onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{iAmReceiver ? 'Money received' : iAmPayer ? 'Pay someone back' : 'Record a payment'}</DialogTitle>
          <DialogDescription>
            {iAmReceiver
              ? `${target.fromName} → you`
              : iAmPayer
                ? `you → ${target.toName}`
                : `${target.fromName} → ${target.toName}`}
            . Settles at the group level right away, with an option to also post to your books.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex items-center gap-2 rounded-panel border border-border bg-surface px-3 py-2.5">
            <Avatar name={target.fromName} />
            <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
            <Avatar name={target.toName} me={iAmReceiver} />
            <span className="ml-1 text-sm text-foreground">
              {target.fromName} pays {iAmReceiver ? 'you' : target.toName}
            </span>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="settle-amount">Amount {iAmPayer ? 'paid' : 'received'}</Label>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                  ₹
                </span>
                <Input
                  id="settle-amount"
                  inputMode="decimal"
                  className="pl-7 font-mono tabular-nums"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                />
              </div>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 shrink-0"
                onClick={() => setAmount(String(owed / 100))}
                disabled={received === owed}
              >
                Full {money(target.amountPaise)}
              </Button>
            </div>
            {short ? (
              <p className="text-[11px] text-destructive">Enter an amount above zero.</p>
            ) : over ? (
              <p className="text-[11px] text-warning">
                That is more than the {money(target.amountPaise)} suggested - the extra stays as a credit.
              </p>
            ) : (
              <p className="text-[11px] text-muted-foreground">
                Part payment is fine; the rest stays in the settle-up list.
              </p>
            )}
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setMode('mark')}
              aria-pressed={mode === 'mark'}
              className={cn(
                'flex min-h-11 w-full items-start gap-3 rounded-panel border p-3 text-left transition',
                mode === 'mark' ? 'border-primary/60 bg-primary/5' : 'border-border bg-surface hover:border-border-strong'
              )}
            >
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-foreground">Settle at group level</span>
                <span className="mt-0.5 block text-[11px] leading-relaxed text-muted-foreground">
                  Updates this group&apos;s balances only. You can add it to your ledger anytime from Payment history.
                </span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => involved && setMode('ledger')}
              disabled={!involved}
              aria-pressed={mode === 'ledger'}
              className={cn(
                'flex min-h-11 w-full items-start gap-3 rounded-panel border p-3 text-left transition',
                mode === 'ledger' ? 'border-primary/60 bg-primary/5' : 'border-border bg-surface hover:border-border-strong',
                !involved && 'cursor-not-allowed opacity-50'
              )}
            >
              <Wallet className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-foreground">Settle &amp; post to my books</span>
                <span className="mt-0.5 block text-[11px] leading-relaxed text-muted-foreground">
                  {!involved
                    ? 'Only the two people in this payment can put it in their own ledger.'
                    : iAmReceiver
                      ? `Raises ${chosen?.name ?? 'the chosen account'} and clears what ${target.fromName} owes you.`
                      : `Lowers ${chosen?.name ?? 'the chosen account'} and clears what you owe ${target.toName}.`}
                </span>
              </span>
            </button>
          </div>

          {mode === 'ledger' && involved ? (
            <div className="space-y-1.5">
              <Label htmlFor="settle-account">{iAmPayer ? 'Paid from' : 'Received in'}</Label>
              {paymentAccounts.length === 0 ? (
                <p className="rounded-panel border border-dashed border-border px-2.5 py-2 text-[12px] text-muted-foreground">
                  Add a bank or cash account first, or mark the payment as settled instead.
                </p>
              ) : (
                <>
                  <Select
                    value={accountId ? String(accountId) : ''}
                    onValueChange={(value) => setAccountId(Number(value))}
                  >
                    <SelectTrigger id="settle-account" aria-label={iAmPayer ? 'Account paid from' : 'Account payment was received in'}>
                      <SelectValue placeholder="Choose an account" />
                    </SelectTrigger>
                    <SelectContent>
                      {paymentAccounts.map((account) => (
                        <SelectItem key={account.id} value={String(account.id)}>
                          {account.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {chosen && !short ? (
                    <dl className="mt-1 space-y-1 rounded-panel border border-border bg-surface px-3 py-2 text-[11px]">
                      <div className="flex justify-between gap-2">
                        <dt className="text-muted-foreground">{chosen.name}</dt>
                        <dd className={cn('font-mono tabular-nums', iAmPayer ? 'text-foreground' : 'text-success')}>
                          {iAmPayer ? '−' : '+'}
                          {money(amountPaise)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-muted-foreground">
                          {iAmReceiver ? target.fromName : target.toName}
                        </dt>
                        <dd className="font-mono tabular-nums text-foreground">
                          {iAmPayer ? '+' : '−'}
                          {money(amountPaise)}
                        </dd>
                      </div>
                    </dl>
                  ) : null}
                </>
              )}
            </div>
          ) : null}
        </div>

        <DialogFooter>
          <Button variant="ghost" className="min-h-11" onClick={onClose}>
            Cancel
          </Button>
          <Button className="min-h-11" onClick={submit} disabled={!canSubmit}>
            {addSettlement.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            {mode === 'ledger' ? 'Settle & post' : 'Settle in group'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function GroupDetailView({ groupId, onBack }: { groupId: string; onBack: () => void }) {
  const { data: group, isLoading, isError, refetch } = useSplitGroup(groupId);
  const deleteExpense = useDeleteSplitExpense();
  const addMember = useAddSplitMember();
  const invite = useInviteByEmail();
  const removeGroup = useDeleteSplitGroup();
  const postShare = usePostSplitShare();
  const postSettlement = usePostSplitSettlement();
  const applyCrossNet = useApplyCrossNetSettlement();
  const postAdjustment = usePostAdjustmentToBooks();
  const updateGroup = useUpdateSplitGroup();
  const updateMember = useUpdateSplitMember();
  const setPostAccount = useSetSplitPostAccount();
  const setMemberAccount = useSetMemberAccount();
  const respondToExpense = useRespondToExpense();
  const uploadAttachment = useUploadAttachment();
  const attachReceipts = useAttachExpenseReceipts();
  const removeReceipt = useRemoveExpenseReceipt();
  const { data: accounts } = useGetAccounts();

  const attachInputRef = useRef<HTMLInputElement | null>(null);
  const [attachTargetExpenseId, setAttachTargetExpenseId] = useState<string | null>(null);
  const [previewAttachment, setPreviewAttachment] = useState<SplitExpenseAttachment | null>(null);

  const [activeTab, setActiveTab] = useState<'entries' | 'settle' | 'balances' | 'people'>('entries');
  const [entryFilter, setEntryFilter] = useState<'all' | 'action' | 'posted'>('all');

  const [newMember, setNewMember] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [editGroupOpen, setEditGroupOpen] = useState(false);
  const [editGroupName, setEditGroupName] = useState('');
  const [editGroupEmoji, setEditGroupEmoji] = useState('');
  const [editGroupMode, setEditGroupMode] = useState<SplitPostingMode>('DRAFT');
  const [editGroupCrossNet, setEditGroupCrossNet] = useState(false);
  const [editMemberTarget, setEditMemberTarget] = useState<{
    id: string;
    name: string;
    email: string | null;
    userId?: string | null;
  } | null>(null);
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [detailExpenseId, setDetailExpenseId] = useState<string | null>(null);
  const [postExpenseTarget, setPostExpenseTarget] = useState<SplitExpense | null>(null);
  const [ledgerDialog, setLedgerDialog] = useState<{ open: boolean; accountId: number | null; accountName: string }>({
    open: false,
    accountId: null,
    accountName: '',
  });
  const [settleTarget, setSettleTarget] = useState<SettlementTarget | null>(null);
  const [postSettlementTarget, setPostSettlementTarget] = useState<SplitGroupDetail['settlements'][number] | null>(null);
  const [postSettlementAccountId, setPostSettlementAccountId] = useState<number | null>(null);

  const paymentAccounts = useMemo(() => {
    const personIds = new Set(
      (group?.members ?? []).flatMap((member) =>
        [member.accountId, member.myCounterAccountId].filter((id): id is number => typeof id === 'number'),
      ),
    );
    const usable = (accounts ?? []).filter(
      (account: any) => (account.type === 'ASSET' || account.type === 'LIABILITY') && !personIds.has(account.id),
    );
    return [...usable.filter((account: any) => account.type === 'ASSET'), ...usable.filter((account: any) => account.type === 'LIABILITY')];
  }, [accounts, group?.members]);

  const members = useMemo(() => group?.members ?? [], [group?.members]);
  // "You" follows the viewer: a shared group belongs to several people.
  const me = useMemo(
    () => members.find((member) => member.id === group?.myMemberId) ?? members.find((member) => member.isMe),
    [members, group?.myMemberId]
  );
  const isMine = (memberId: string) => memberId === me?.id;

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-48 rounded-panel" />
        <Skeleton className="h-64 rounded-panel" />
      </div>
    );
  }

  if (isError || !group) {
    return (
      <div className="panel space-y-3 p-6">
        <p className="text-sm text-muted-foreground">This group could not be loaded.</p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => refetch()}>
            Try again
          </Button>
          <Button variant="ghost" onClick={onBack}>
            Back to groups
          </Button>
        </div>
      </div>
    );
  }

  const memberName = (memberId: string) =>
    members.find((member) => member.id === memberId)?.name ?? 'Someone';

  const openMemberLedger = async (member: {
    id: string;
    name: string;
    accountId: number | null;
    myCounterAccountId?: number | null;
  }) => {
    const linkedId = member.myCounterAccountId ?? (group.isOwner ? member.accountId : null);
    if (linkedId) {
      const linkedAcc = (accounts ?? []).find((a: any) => a.id === linkedId);
      setLedgerDialog({
        open: true,
        accountId: linkedId,
        accountName: linkedAcc?.name ?? member.name,
      });
      return;
    }
    try {
      const res = await setMemberAccount.mutateAsync({
        groupId,
        memberId: member.id,
        accountId: null,
      });
      if (res?.accountId) {
        setLedgerDialog({
          open: true,
          accountId: res.accountId,
          accountName: member.name,
        });
      }
    } catch {
      /* toast handled in hook */
    }
  };
  const myTransfers = me
    ? group.transfers.filter((transfer) => transfer.fromId === me.id || transfer.toId === me.id)
    : group.transfers;
  const mySettlements = me
    ? group.settlements.filter((settlement) => settlement.fromId === me.id || settlement.toId === me.id)
    : group.settlements;
  const iOweTransfers = myTransfers.filter((transfer) => transfer.fromId === me?.id);
  const owedToMeTransfers = myTransfers.filter((transfer) => transfer.toId === me?.id);
  const myNet = Number(me?.netPaise ?? 0);

  const classifyExpense = (expense: SplitExpense) => {
    const myShare = expense.shares.find((share) => share.memberId === me?.id);
    const myApproval = expense.approvals.find((approval) => approval.memberId === me?.id);
    const waitingOnMe = expense.status === 'PENDING' && myApproval?.status === 'PENDING';
    const iAmPayer = expense.paidById === me?.id;
    const canAddToBooks =
      expense.status === 'APPROVED' &&
      !expense.myShareTransactionId &&
      expense.myShareSharedForBooks !== false &&
      Boolean(iAmPayer || (myShare && Number(myShare.amountPaise) > 0));
    const inMyBooks = Boolean(expense.myShareTransactionId);
    const needsAction = waitingOnMe || canAddToBooks;
    return { myShare, waitingOnMe, iAmPayer, canAddToBooks, inMyBooks, needsAction };
  };

  const actionExpenses = group.expenses.filter((exp) => classifyExpense(exp).needsAction);
  const inBooksExpenses = group.expenses.filter((exp) => classifyExpense(exp).inMyBooks);
  const filteredExpenses =
    entryFilter === 'action'
      ? actionExpenses
      : entryFilter === 'posted'
        ? inBooksExpenses
        : group.expenses;

  const openSettle = (transfer: { fromId: string; toId: string; amountPaise: string }) =>
    setSettleTarget({
      ...transfer,
      fromName: memberName(transfer.fromId),
      toName: memberName(transfer.toId),
    });

  const handleAddMember = async () => {
    const value = newMember.trim();
    if (!value) return;
    try {
      if (value.includes('@')) {
        await invite.mutateAsync({ groupId, email: value });
      } else {
        await addMember.mutateAsync({ groupId, name: value });
      }
      setNewMember('');
    } catch {
      /* handled in the hook */
    }
  };

  const handleInvite = async () => {
    const email = inviteEmail.trim();
    if (!email) return;
    try {
      await invite.mutateAsync({ groupId, email });
      setInviteEmail('');
    } catch {
      /* handled in the hook */
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Button variant="ghost" size="icon" className="h-11 w-11" onClick={onBack} aria-label="Back to groups">
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <p className="eyebrow">Shared money</p>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              <span className="mr-2" aria-hidden="true">{group.emoji ?? '👥'}</span>
              {group.name}
            </h1>
            <p className="mt-1 text-xs text-muted-foreground">
              {group.members.length} people · {money(group.totalPaise)} shared
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <p className="mono inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-[9.5px] uppercase tracking-[0.08em] text-muted-foreground">
                {group.postingMode === 'APPROVE' ? <ShieldCheck className="h-3 w-3" /> : <Clock3 className="h-3 w-3" />}
                {postingModeLabel(group.postingMode)}
                {group.isOwner ? '' : ' · shared with you'}
              </p>
              {group.crossNetEnabled ? (
                <p className="mono inline-flex items-center gap-1 rounded-full border border-primary/35 bg-primary/10 px-2 py-0.5 text-[9.5px] uppercase tracking-[0.08em] text-primary-strong">
                  <ArrowRightLeft className="h-3 w-3" />
                  Cross-net on
                </p>
              ) : null}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button className="min-h-11" onClick={() => setExpenseOpen(true)}>
            <Plus className="mr-2 h-4 w-4" />
            Add shared entry
          </Button>
          {group.isOwner ? (
            <Button
              variant="outline"
              className="min-h-11"
              onClick={() => {
                setEditGroupName(group.name);
                setEditGroupEmoji(group.emoji ?? '');
                setEditGroupMode(group.postingMode);
                setEditGroupCrossNet(Boolean(group.crossNetEnabled));
                setEditGroupOpen(true);
              }}
            >
              <Settings2 className="mr-2 h-4 w-4" />
              Settings
            </Button>
          ) : null}
          <Button variant="outline" className="min-h-11 text-destructive" onClick={() => setDeleteOpen(true)}>
            <Trash2 className="mr-2 h-4 w-4" />
            {group.isOwner ? 'Delete' : 'Remove'}
          </Button>
        </div>
      </div>

      {/* Group Summary Strip */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="panel p-4">
          <p className="eyebrow">Your position</p>
          <p
            className={cn(
              'mt-1 font-mono text-2xl font-semibold tabular-nums',
              myNet > 0 ? 'text-success' : myNet < 0 ? 'text-destructive' : 'text-foreground'
            )}
          >
            {money(String(myNet))}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {myNet > 0 ? 'Owed to you overall' : myNet < 0 ? 'You owe overall' : 'All settled in this group'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setActiveTab('settle')}
          className="panel p-4 text-left transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <p className="eyebrow">Pending settlements</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground">
            {myTransfers.length}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {myTransfers.length === 0
              ? 'Nothing pending for you'
              : `${iOweTransfers.length} to pay · ${owedToMeTransfers.length} to collect`}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('entries');
            setEntryFilter(actionExpenses.length > 0 ? 'action' : 'all');
          }}
          className="panel p-4 text-left transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <p className="eyebrow">Your books sync</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground">
            {actionExpenses.length}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {actionExpenses.length === 0
              ? `${inBooksExpenses.length} recorded in your books`
              : `${actionExpenses.length} waiting for your books or approval`}
          </p>
        </button>
      </div>

      {/* Grouped Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Group sections"
        className="flex flex-wrap gap-1.5 rounded-panel border border-border bg-surface p-1.5"
      >
        {(
          [
            { id: 'entries', label: 'Entries', count: group.expenses.length, badge: actionExpenses.length },
            { id: 'settle', label: 'Settle & Payments', count: mySettlements.length, badge: myTransfers.length },
            { id: 'balances', label: 'Balances', count: group.members.length, badge: 0 },
            { id: 'people', label: 'People & Settings', count: group.members.length, badge: 0 },
          ] as const
        ).map((tab) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-control px-3 py-1.5 text-xs font-medium transition-colors',
                selected
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <span>{tab.label}</span>
              {tab.badge > 0 ? (
                <span className="mono rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                  {tab.badge}
                </span>
              ) : (
                <span className="mono text-[10px] text-muted-foreground">{tab.count}</span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: ENTRIES */}
      {activeTab === 'entries' ? (
        <section className="panel p-5" aria-labelledby="history-heading">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 id="history-heading" className="text-sm font-semibold text-foreground">
                Shared entries
              </h2>
              <p className="text-xs text-muted-foreground">
                Expenses, assets, liabilities &amp; shared income - add eligible shares to your own books.
              </p>
            </div>
            <div className="flex flex-wrap gap-1 rounded-full border border-border bg-surface p-0.5">
              {(
                [
                  { id: 'all', label: `All (${group.expenses.length})` },
                  { id: 'action', label: `Needs action (${actionExpenses.length})` },
                  { id: 'posted', label: `In your books (${inBooksExpenses.length})` },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setEntryFilter(pill.id)}
                  className={cn(
                    'rounded-full px-3 py-1 text-[11px] font-medium transition-colors',
                    entryFilter === pill.id
                      ? 'bg-primary-solid text-white'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>

          {filteredExpenses.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm text-muted-foreground">
                {group.expenses.length === 0
                  ? 'Nothing shared yet. Add your first expense, asset, liability, or income.'
                  : 'No entries match this filter.'}
              </p>
              {group.expenses.length === 0 ? (
                <Button className="mt-3" size="sm" onClick={() => setExpenseOpen(true)}>
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                  Add first entry
                </Button>
              ) : null}
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-border">
              {filteredExpenses.map((expense) => {
                const { myShare, waitingOnMe, iAmPayer, canAddToBooks, inMyBooks } = classifyExpense(expense);
                const iOweAmount =
                  !iAmPayer && myShare && Number(myShare.amountPaise) > 0 ? myShare.amountPaise : null;
                return (
                  <li
                    key={expense.id}
                    className="cursor-pointer rounded-panel px-2 py-3.5 transition-colors hover:bg-surface/70"
                    onClick={() => setDetailExpenseId(expense.id)}
                  >
                    <div className="flex flex-wrap items-start gap-3">
                      <Receipt className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-sm font-medium text-foreground">{expense.description}</p>
                          {expense.entryType && expense.entryType !== 'EXPENSE' ? (
                            <span className="mono shrink-0 rounded-full border border-border bg-surface px-1.5 py-0.5 text-[9px] uppercase tracking-[0.08em] text-muted-foreground">
                              {entryTypeMeta(expense.entryType).label}
                            </span>
                          ) : null}
                          {waitingOnMe ? (
                            <span className="mono rounded-full bg-warning/15 px-2 py-0.5 text-[9px] uppercase tracking-[0.08em] text-warning">
                              Approval needed
                            </span>
                          ) : canAddToBooks ? (
                            <span className="mono rounded-full bg-primary/15 px-2 py-0.5 text-[9px] uppercase tracking-[0.08em] text-primary">
                              Ready for books
                            </span>
                          ) : inMyBooks ? (
                            <span className="mono rounded-full bg-success/15 px-2 py-0.5 text-[9px] uppercase tracking-[0.08em] text-success">
                              In your books
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                          {expense.entryType === 'INCOME'
                            ? iAmPayer
                              ? 'You received'
                              : `${expense.paidByName} received`
                            : iAmPayer
                              ? 'You paid'
                              : `${expense.paidByName} paid`}{' '}
                          · {day(expense.date)}
                          <span className="hidden sm:inline"> · split {expense.shares.length} ways</span>
                          {iOweAmount
                            ? expense.entryType === 'INCOME'
                              ? ` · ${expense.paidByName} owes you ${money(iOweAmount)}`
                              : ` · You owe ${expense.paidByName} ${money(iOweAmount)}`
                            : expense.mySharePaise
                              ? ` · your share ${money(expense.mySharePaise)}`
                              : ''}
                        </p>
                        {expense.status !== 'APPROVED' ? (
                          <p
                            className={cn(
                              'mono mt-1 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] uppercase tracking-[0.08em]',
                              expense.status === 'REJECTED'
                                ? 'bg-destructive/10 text-destructive'
                                : 'bg-warning/10 text-warning'
                            )}
                          >
                            {expense.status === 'REJECTED' ? <X className="h-2.5 w-2.5" /> : <Clock3 className="h-2.5 w-2.5" />}
                            {expense.status === 'REJECTED' ? 'rejected · not posted' : 'waiting for approval'}
                          </p>
                        ) : null}
                        <div
                          className="mt-2 flex flex-wrap items-center gap-1.5"
                          onClick={(event) => event.stopPropagation()}
                        >
                          {(expense.attachments ?? []).map((att) => (
                            <span
                              key={att.id}
                              className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2 py-0.5 text-[11px] text-foreground"
                            >
                              <button
                                type="button"
                                onClick={() => setPreviewAttachment(att)}
                                className="inline-flex items-center gap-1 hover:text-primary"
                              >
                                <Paperclip className="h-3 w-3 text-muted-foreground" />
                                <span className="max-w-[140px] truncate">{att.filename}</span>
                              </button>
                              {att.uploadedByMe || group.isOwner ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    removeReceipt.mutate({
                                      groupId,
                                      expenseId: expense.id,
                                      attachmentId: att.id,
                                    })
                                  }
                                  aria-label={`Remove receipt ${att.filename}`}
                                  className="ml-0.5 text-muted-foreground hover:text-destructive"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              ) : null}
                            </span>
                          ))}
                          {(expense.attachments?.length ?? 0) < 10 ? (
                            <button
                              type="button"
                              disabled={uploadAttachment.isPending || attachReceipts.isPending}
                              onClick={() => {
                                setAttachTargetExpenseId(expense.id);
                                attachInputRef.current?.click();
                              }}
                              className="inline-flex items-center gap-1 rounded-full border border-dashed border-border px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                            >
                              <Paperclip className="h-3 w-3" />
                              Attach receipt
                            </button>
                          ) : null}
                        </div>
                      </div>
                      <div
                        className="flex w-full items-center justify-between gap-2 sm:w-auto sm:shrink-0 sm:justify-end"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <span className="font-mono text-sm font-medium tabular-nums text-foreground">
                          {money(expense.amountPaise)}
                        </span>
                        <div className="flex shrink-0 flex-wrap gap-1">
                          {waitingOnMe ? (
                            <>
                              <Button
                                size="sm"
                                className="min-h-10"
                                disabled={respondToExpense.isPending}
                                onClick={() =>
                                  respondToExpense.mutate({ groupId, expenseId: expense.id, decision: 'APPROVE' })
                                }
                              >
                                <Check className="mr-1.5 h-3.5 w-3.5" />
                                Approve
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                className="min-h-10"
                                disabled={respondToExpense.isPending}
                                onClick={() =>
                                  respondToExpense.mutate({ groupId, expenseId: expense.id, decision: 'REJECT' })
                                }
                              >
                                Reject
                              </Button>
                            </>
                          ) : canAddToBooks ? (
                            <Button
                              size="sm"
                              variant="outline"
                              className="min-h-10 border-primary/40 text-primary hover:bg-primary/10"
                              onClick={() => setPostExpenseTarget(expense)}
                              disabled={postShare.isPending}
                            >
                              Add to books
                            </Button>
                          ) : !iAmPayer && myShare && expense.myShareSharedForBooks === false ? (
                            <span className="self-center font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
                              history only
                            </span>
                          ) : null}
                          {expense.status !== 'PENDING' ? (
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-10 w-10"
                              aria-label={`Delete ${expense.description}`}
                              onClick={() => deleteExpense.mutate({ groupId, expenseId: expense.id })}
                            >
                              <Trash2 className="h-4 w-4 text-muted-foreground" />
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : null}

      {/* TAB 2: SETTLE & PAYMENTS */}
      {activeTab === 'settle' ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="panel space-y-4 p-5" aria-labelledby="settle-heading">
            <div className="flex items-baseline justify-between gap-2">
              <h2 id="settle-heading" className="text-sm font-semibold text-foreground">
                Due with you
              </h2>
              <span className="text-xs text-muted-foreground">
                {myTransfers.length === 0 ? 'All square' : `${myTransfers.length} pending`}
              </span>
            </div>

            {myTransfers.length === 0 ? (
              <div className="rounded-panel border border-dashed border-border px-4 py-8 text-center">
                <p className="text-sm font-medium text-success">You&apos;re all settled up</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  No pending payables or receivables involving you in this group.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {iOweTransfers.length > 0 ? (
                  <div className="space-y-2">
                    <p className="mono text-[10px] font-semibold uppercase tracking-[0.12em] text-destructive">
                      Payable · You owe
                    </p>
                    <ul className="space-y-2">
                      {iOweTransfers.map((transfer) => (
                        <li
                          key={`${transfer.fromId}-${transfer.toId}`}
                          className="flex flex-wrap items-center gap-3 rounded-panel border border-destructive/25 bg-destructive/[0.04] px-3 py-2.5"
                        >
                          <Avatar name={transfer.toName} />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-foreground">Pay {transfer.toName}</p>
                            <p className="text-[11px] text-muted-foreground">Select bank/cash account when settling</p>
                          </div>
                          <span className="font-mono text-sm font-semibold tabular-nums text-destructive">
                            {money(transfer.amountPaise)}
                          </span>
                          <Button size="sm" className="min-h-10" onClick={() => openSettle(transfer)}>
                            <Check className="mr-1.5 h-3.5 w-3.5" />
                            Pay &amp; settle
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {owedToMeTransfers.length > 0 ? (
                  <div className="space-y-2">
                    <p className="mono text-[10px] font-semibold uppercase tracking-[0.12em] text-success">
                      Receivable · Owed to you
                    </p>
                    <ul className="space-y-2">
                      {owedToMeTransfers.map((transfer) => (
                        <li
                          key={`${transfer.fromId}-${transfer.toId}`}
                          className="flex flex-wrap items-center gap-3 rounded-panel border border-success/25 bg-success/[0.04] px-3 py-2.5"
                        >
                          <Avatar name={transfer.fromName} />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-foreground">
                              Collect from {transfer.fromName}
                            </p>
                            <p className="text-[11px] text-muted-foreground">Record payment once received</p>
                          </div>
                          <span className="font-mono text-sm font-semibold tabular-nums text-success">
                            +{money(transfer.amountPaise)}
                          </span>
                          <Button
                            size="sm"
                            variant="outline"
                            className="min-h-10 border-success/40 text-success hover:bg-success/10"
                            onClick={() => openSettle(transfer)}
                          >
                            <Check className="mr-1.5 h-3.5 w-3.5" />
                            Record received
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            )}
          </section>

          <section className="panel space-y-3 p-5" aria-labelledby="payments-heading">
            <div className="flex items-baseline justify-between gap-2">
              <h2 id="payments-heading" className="text-sm font-semibold text-foreground">
                Your payment history
              </h2>
              <span className="text-xs text-muted-foreground">{mySettlements.length} recorded</span>
            </div>
            {mySettlements.length === 0 ? (
              <div className="rounded-panel border border-dashed border-border px-4 py-8 text-center">
                <p className="text-sm text-muted-foreground">No settle-up payments recorded for you yet.</p>
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {mySettlements.map((settlement) => {
                  const inMyBooks = Boolean(settlement.myTransactionId ?? settlement.transactionId);
                  const canPostMine = Boolean(settlement.canPostToBooks && !settlement.myTransactionId);
                  return (
                    <li key={settlement.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
                      <Avatar name={memberName(settlement.fromId)} />
                      <p className="min-w-0 flex-1 text-sm text-foreground">
                        {settlement.fromId === me?.id ? 'You' : memberName(settlement.fromId)} paid{' '}
                        {settlement.toId === me?.id ? 'you' : memberName(settlement.toId)}
                        <span className="ml-1.5 text-[11px] text-muted-foreground">{day(settlement.date)}</span>
                      </p>
                      <span className="font-mono text-sm tabular-nums text-foreground">
                        {money(settlement.amountPaise)}
                      </span>
                      {canPostMine ? (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 border-primary/40 px-2.5 text-xs text-primary hover:bg-primary/10"
                          disabled={postSettlement.isPending}
                          onClick={() => {
                            const fallback =
                              paymentAccounts.find((a: any) => a.id === group.myPostAccountId)?.id ??
                              paymentAccounts[0]?.id ??
                              null;
                            setPostSettlementAccountId(fallback);
                            setPostSettlementTarget(settlement);
                          }}
                        >
                          Add to books
                        </Button>
                      ) : (
                        <span
                          className={cn(
                            'mono rounded-full px-2 py-0.5 text-[9px] uppercase tracking-[0.08em]',
                            inMyBooks ? 'bg-success/10 text-success' : 'bg-muted text-muted-foreground'
                          )}
                        >
                          {settlement.myTransactionId
                            ? 'in your books'
                            : settlement.transactionId
                              ? 'in ledger'
                              : 'group only'}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {group.crossNetEnabled || (group.crossNet?.appliedAdjustments?.length ?? 0) > 0 ? (
            <section className="panel space-y-4 p-5 lg:col-span-2" aria-labelledby="cross-net-heading">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <ArrowRightLeft className="h-4 w-4 text-primary" />
                    <h2 id="cross-net-heading" className="text-sm font-semibold text-foreground">
                      Cross-net settlement &amp; calculation
                    </h2>
                    {group.crossNet?.needsAdjustment ? (
                      <span className="mono rounded-full bg-warning/15 px-2 py-0.5 text-[10px] uppercase tracking-[0.08em] text-warning">
                        Adjustment needed
                      </span>
                    ) : group.crossNetEnabled ? (
                      <span className="mono rounded-full bg-success/15 px-2 py-0.5 text-[10px] uppercase tracking-[0.08em] text-success">
                        Netted
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Simplifies who-owes-whom chains into fewer direct payments and keeps everyone&apos;s balances in sync.
                  </p>
                </div>
                {group.crossNet?.needsAdjustment ? (
                  <Button
                    size="sm"
                    disabled={applyCrossNet.isPending}
                    onClick={async () => {
                      try {
                        await applyCrossNet.mutateAsync({ groupId, postToBooks: true });
                        toast.success('Simplified settlement applied and saved');
                      } catch {
                        /* handled in hook */
                      }
                    }}
                  >
                    {applyCrossNet.isPending ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                    Apply simplified settlement
                  </Button>
                ) : null}
              </div>

              {group.crossNet?.needsAdjustment ? (
                <div className="space-y-3 rounded-panel border border-primary/25 bg-primary/[0.03] p-4">
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="space-y-1.5 rounded-panel border border-border bg-surface p-3">
                      <p className="mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
                        Before simplifying (direct IOUs)
                      </p>
                      <ul className="space-y-1 text-xs">
                        {group.crossNet.directTransfers.map((t) => (
                          <li key={`before-${t.fromId}-${t.toId}`} className="flex items-center justify-between gap-2">
                            <span>
                              {t.fromName} → {t.toName}
                            </span>
                            <span className="font-mono font-medium tabular-nums">{money(t.amountPaise)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="space-y-1.5 rounded-panel border border-border bg-surface p-3">
                      <p className="mono text-[10px] uppercase tracking-[0.1em] text-primary">
                        After cross-net (suggested net payable)
                      </p>
                      {group.crossNet.netTransfers.length === 0 ? (
                        <p className="text-xs text-success">All mutual debts cancel out (₹0 payable)</p>
                      ) : (
                        <ul className="space-y-1 text-xs">
                          {group.crossNet.netTransfers.map((t) => (
                            <li key={`after-${t.fromId}-${t.toId}`} className="flex items-center justify-between gap-2">
                              <span className="font-medium text-foreground">
                                {t.fromName} → {t.toName}
                              </span>
                              <span className="font-mono font-semibold tabular-nums text-primary">
                                {money(t.amountPaise)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>

                  {group.crossNet.explanation.length > 0 ? (
                    <div className="space-y-1.5 rounded-panel border border-border bg-surface px-3 py-2.5 text-xs">
                      <p className="mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
                        How it was calculated
                      </p>
                      {group.crossNet.explanation.map((line, i) => (
                        <p key={i} className="leading-relaxed text-foreground">
                          {line}
                        </p>
                      ))}
                      <div className="mt-2 border-t border-border/70 pt-2 text-[11px] text-muted-foreground">
                        {group.crossNet.memberNets.map((m) => (
                          <p key={m.memberId}>
                            <span className="font-medium text-foreground">{m.name}:</span> {m.breakdown}
                          </p>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {group.crossNet.myAdjustmentLines.length > 0 ? (
                    <div className="space-y-1.5 rounded-panel border border-border bg-surface px-3 py-2.5 text-xs">
                      <p className="mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
                        Your ledger adjustment entry (balanced offset, no bank impact)
                      </p>
                      <ul className="space-y-1">
                        {group.crossNet.myAdjustmentLines.map((line) => {
                          const amt = Number(line.deltaPaise);
                          return (
                            <li key={line.counterMemberId} className="flex items-center justify-between gap-2 font-mono">
                              <span className="text-foreground">
                                {line.counterMemberName}{' '}
                                <span className="text-muted-foreground">{amt > 0 ? 'Dr' : 'Cr'}</span>
                              </span>
                              <span className={amt > 0 ? 'text-success' : 'text-destructive'}>
                                {amt > 0 ? '+' : '−'}
                                {money(String(Math.abs(amt)))}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {(group.crossNet?.appliedAdjustments.length ?? 0) > 0 ? (
                <div className="space-y-2">
                  <p className="mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
                    Adjustment entries ({group.crossNet!.appliedAdjustments.length})
                  </p>
                  <ul className="divide-y divide-border rounded-panel border border-border bg-surface/40">
                    {group.crossNet!.appliedAdjustments.map((adj) => (
                      <li key={adj.id} className="space-y-2 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-foreground">{adj.note}</p>
                            <p className="text-[11px] text-muted-foreground">{day(adj.date)}</p>
                          </div>
                          {adj.myTransactionId ? (
                            <span className="mono inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-[10px] uppercase tracking-[0.08em] text-success">
                              <Check className="h-3 w-3" />
                              In your ledger
                            </span>
                          ) : adj.canPostToBooks ? (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-8 border-primary/40 text-xs text-primary hover:bg-primary/10"
                              disabled={postAdjustment.isPending}
                              onClick={async () => {
                                try {
                                  await postAdjustment.mutateAsync({ groupId, adjustmentId: adj.id });
                                  toast.success('Adjustment journal entry posted to your ledger');
                                } catch {
                                  /* handled in hook */
                                }
                              }}
                            >
                              Post adjustment to books
                            </Button>
                          ) : null}
                        </div>
                        {adj.explanation ? (
                          <p className="whitespace-pre-line text-[11px] leading-relaxed text-muted-foreground">
                            {adj.explanation}
                          </p>
                        ) : null}
                        {adj.myLines.length > 0 ? (
                          <div className="flex flex-wrap gap-2 pt-0.5">
                            {adj.myLines.map((line) => {
                              const amt = Number(line.deltaPaise);
                              return (
                                <span
                                  key={line.counterMemberId}
                                  className="mono rounded-full border border-border bg-surface px-2 py-0.5 text-[10px] text-foreground"
                                >
                                  {line.counterMemberName} {amt > 0 ? 'Dr +' : 'Cr −'}
                                  {money(String(Math.abs(amt)))}
                                </span>
                              );
                            })}
                          </div>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : !group.crossNet?.needsAdjustment ? (
                <p className="rounded-panel border border-dashed border-border px-3 py-3 text-xs text-muted-foreground">
                  No multi-person chains to offset right now. Direct balances already match net payables.
                </p>
              ) : null}
            </section>
          ) : null}
        </div>
      ) : null}

      {/* TAB 3: BALANCES */}
      {activeTab === 'balances' ? (
        <section className="panel p-5" aria-labelledby="balances-heading">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div>
              <h2 id="balances-heading" className="text-sm font-semibold text-foreground">
                Group member balances
              </h2>
              <p className="text-xs text-muted-foreground">
                Total shared {money(group.totalPaise)} across {group.members.length} active{' '}
                {group.members.length === 1 ? 'member' : 'members'}.
              </p>
            </div>
          </div>
          <ul className="mt-4 divide-y divide-border">
            {group.members.map((member) => {
              const net = Number(member.netPaise);
              return (
                <li key={member.id} className="flex flex-wrap items-center gap-3 py-3">
                  <Avatar name={member.name} me={isMine(member.id)} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">
                      {isMine(member.id) ? 'You' : member.name}
                    </p>
                    <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
                      paid {money(member.paidPaise)} · share {money(member.owedPaise)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <span
                        className={cn(
                          'font-mono text-sm font-semibold tabular-nums',
                          net > 0 ? 'text-success' : net < 0 ? 'text-destructive' : 'text-muted-foreground'
                        )}
                      >
                        {net === 0 ? 'Even' : formatINR(String(net), { signed: true })}
                      </span>
                      <p className="text-[10px] text-muted-foreground">
                        {net > 0 ? 'gets back' : net < 0 ? 'owes' : 'settled'}
                      </p>
                    </div>
                    {!isMine(member.id) ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1.5 text-xs"
                        disabled={setMemberAccount.isPending}
                        onClick={() => void openMemberLedger(member)}
                      >
                        <BookOpen className="h-3.5 w-3.5" />
                        View ledger
                      </Button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {/* TAB 4: PEOPLE & SETTINGS */}
      {activeTab === 'people' ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
          <section className="panel space-y-4 p-5" aria-labelledby="people-heading">
            <div>
              <h2 id="people-heading" className="text-sm font-semibold text-foreground">
                Members &amp; book accounts
              </h2>
              <p className="text-xs text-muted-foreground">
                Choose which asset/liability account in your books tracks receivables &amp; payables for each person.
              </p>
            </div>
            <ul className="space-y-3">
              {group.members.map((member) => (
                <li key={member.id} className="space-y-2 rounded-panel border border-border/70 bg-surface/40 p-3">
                  <div className="flex items-center gap-2 text-sm text-foreground">
                    <Avatar name={member.name} me={isMine(member.id)} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">
                        {isMine(member.id) ? 'You' : member.name}
                        {!isMine(member.id) && member.status === 'INVITED' ? (
                          <span className="mono ml-1.5 text-[9px] uppercase tracking-[0.08em] text-warning">awaiting accept</span>
                        ) : !isMine(member.id) && member.userId ? (
                          <span className="mono ml-1.5 text-[9px] uppercase tracking-[0.08em] text-primary">linked</span>
                        ) : !isMine(member.id) && member.email ? (
                          <span className="mono ml-1.5 text-[9px] uppercase tracking-[0.08em] text-warning">signup invite sent</span>
                        ) : null}
                      </p>
                      {member.email && !isMine(member.id) ? (
                        <p className="truncate text-[11px] text-muted-foreground">{member.email}</p>
                      ) : null}
                    </div>
                    {!isMine(member.id) ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 shrink-0 gap-1.5 text-xs"
                        disabled={setMemberAccount.isPending}
                        onClick={() => void openMemberLedger(member)}
                      >
                        <BookOpen className="h-3.5 w-3.5" />
                        View ledger
                      </Button>
                    ) : null}
                    {group.isOwner && !isMine(member.id) ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
                        aria-label={`Edit ${member.name}`}
                        onClick={() =>
                          setEditMemberTarget({
                            id: member.id,
                            name: member.name,
                            email: member.email,
                            userId: member.userId,
                          })
                        }
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                    ) : null}
                  </div>
                  {!isMine(member.id) ? (
                    <Select
                      value={
                        (member.myCounterAccountId ?? (group.isOwner ? member.accountId : null))
                          ? String(member.myCounterAccountId ?? member.accountId)
                          : 'new'
                      }
                      onValueChange={(value) =>
                        setMemberAccount.mutate({
                          groupId,
                          memberId: member.id,
                          accountId: value === 'new' ? null : Number(value),
                        })
                      }
                    >
                      <SelectTrigger className="h-10" aria-label={`Account in your books for ${member.name}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="new">Create a person account</SelectItem>
                        {(accounts ?? [])
                          .filter((account: any) => account.type === 'ASSET' || account.type === 'LIABILITY')
                          .map((account: any) => (
                            <SelectItem key={account.id} value={String(account.id)}>
                              Use {account.name}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  ) : null}
                </li>
              ))}
            </ul>
            {(() => {
              const pureInvited = group.invited.filter((entry) => !group.members.some((m) => m.id === entry.id));
              return pureInvited.length > 0 ? (
              <div className="rounded-panel border border-dashed border-border px-3 py-2.5">
                <p className="mono text-[9.5px] uppercase tracking-[0.1em] text-warning">Invited · waiting</p>
                <ul className="mt-1.5 space-y-1">
                  {pureInvited.map((entry) => (
                    <li key={entry.id} className="flex items-center justify-between gap-2 text-[12px] text-muted-foreground">
                      <span className="min-w-0 truncate">{entry.email ?? entry.name}</span>
                      {group.isOwner ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-[11px] text-primary hover:text-primary"
                          onClick={() =>
                            setEditMemberTarget({
                              id: entry.id,
                              name: entry.name,
                              email: entry.email,
                            })
                          }
                        >
                          Edit
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
              ) : null;
            })()}
          </section>

          <div className="space-y-4">
            {group.isOwner ? (
              <section className="panel space-y-3 p-5" aria-labelledby="invite-add-heading">
                <h2 id="invite-add-heading" className="text-sm font-semibold text-foreground">
                  Add or invite people
                </h2>
                <div className="flex gap-2">
                  <Input
                    type="email"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={inviteEmail}
                    onChange={(event) => setInviteEmail(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') handleInvite();
                    }}
                    placeholder="friend@example.com"
                    aria-label="Invite by email"
                  />
                  <Button
                    variant="outline"
                    className="min-h-10 shrink-0"
                    onClick={handleInvite}
                    disabled={invite.isPending}
                  >
                    Invite
                  </Button>
                </div>
                {group.postingMode !== 'APPROVE' ? (
                  <>
                    <div className="flex gap-2">
                      <Input
                        value={newMember}
                        onChange={(event) => setNewMember(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') handleAddMember();
                        }}
                        placeholder="Add offline person by name"
                        aria-label="New person name or email"
                      />
                      <Button
                        variant="outline"
                        className="min-h-10 shrink-0"
                        onClick={handleAddMember}
                        disabled={addMember.isPending}
                      >
                        Add
                      </Button>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      fynd.money users get a group invite immediately. New emails get invited to join fynd.money first, then receive the group invite once they sign up.
                    </p>
                  </>
                ) : (
                  <p className="text-[11px] text-muted-foreground">
                    Approve-first mode requires every member to already have a fynd.money account, so offline or unregistered people cannot be added here.
                  </p>
                )}
              </section>
            ) : null}

            {group.isOwner ? (
              <section className="panel space-y-3 p-5" aria-labelledby="posting-heading">
                <div className="flex items-center gap-2">
                  <h2 id="posting-heading" className="text-sm font-semibold text-foreground">
                    Saving &amp; settlement rules
                  </h2>
                  <InfoButton
                    label={FIELD_HELP.postingMode.label}
                    summary={FIELD_HELP.postingMode.summary}
                    steps={FIELD_HELP.postingMode.steps}
                    guideHref={FIELD_HELP.postingMode.guideHref}
                  />
                </div>
                <Select
                  value={group.postingMode}
                  onValueChange={(value) =>
                    updateGroup.mutate({ groupId, postingMode: value as SplitPostingMode })
                  }
                >
                  <SelectTrigger aria-label="How group expenses are saved">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {POSTING_MODES.map((entry) => (
                      <SelectItem key={entry.value} value={entry.value}>
                        {entry.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-[11px] text-muted-foreground">
                  {POSTING_MODES.find((entry) => entry.value === group.postingMode)?.hint}
                </p>
                <label className="flex cursor-pointer items-start gap-2.5 rounded-panel border border-border bg-surface/60 px-3 py-2.5">
                  <Checkbox
                    checked={Boolean(group.crossNetEnabled)}
                    onCheckedChange={(checked) =>
                      updateGroup.mutate({ groupId, crossNetEnabled: Boolean(checked) })
                    }
                    aria-label="Simplify debts across members"
                    className="mt-0.5"
                  />
                  <span className="text-xs leading-relaxed text-foreground">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      Simplify debts
                      <InfoButton
                        label={FIELD_HELP.crossNet.label}
                        summary={FIELD_HELP.crossNet.summary}
                        example={FIELD_HELP.crossNet.example}
                        guideHref={FIELD_HELP.crossNet.guideHref}
                      />
                    </span>
                    <span className="block text-[11px] text-muted-foreground">
                      Reduces chains (A owes B, B owes C → A pays C) and updates balances automatically.
                    </span>
                  </span>
                </label>
              </section>
            ) : null}

            <section className="panel space-y-2 p-5" aria-labelledby="my-account-heading">
              <div className="flex items-center gap-2">
                <h2 id="my-account-heading" className="text-sm font-semibold text-foreground">
                  My default account
                </h2>
                <InfoButton
                  label={FIELD_HELP.myPostingAccount.label}
                  summary={FIELD_HELP.myPostingAccount.summary}
                  example={FIELD_HELP.myPostingAccount.example}
                  guideHref={FIELD_HELP.myPostingAccount.guideHref}
                />
              </div>
              {accounts && accounts.length > 0 ? (
                <Select
                  value={group.myPostAccountId ? String(group.myPostAccountId) : ''}
                  onValueChange={(value) => setPostAccount.mutate({ groupId, accountId: Number(value) })}
                >
                  <SelectTrigger aria-label="Account my share posts to">
                    <SelectValue placeholder="Choose an account" />
                  </SelectTrigger>
                  <SelectContent>
                    {accounts.map((account: any) => (
                      <SelectItem key={account.id} value={String(account.id)}>
                        {account.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <p className="rounded-panel border border-dashed border-border px-2.5 py-2 text-[12px] text-muted-foreground">
                  Add a bank or cash account to post your share into your own books.
                </p>
              )}
              <p className="text-[11px] text-muted-foreground">
                Default account used when recording your share or auto-posting.
              </p>
            </section>
          </div>
        </div>
      ) : null}

      <GroupExpenseDialog open={expenseOpen} onOpenChange={setExpenseOpen} group={group} onSaved={() => refetch()} />

      {(() => {
        const detailExpense = detailExpenseId
          ? group.expenses.find((e) => e.id === detailExpenseId) ?? null
          : null;
        if (!detailExpense) return null;
        const statusInfo = classifyExpense(detailExpense);
        return (
          <SplitExpenseDetailDialog
            expense={detailExpense}
            group={group}
            meId={me?.id ?? null}
            waitingOnMe={statusInfo.waitingOnMe}
            canAddToBooks={statusInfo.canAddToBooks}
            inMyBooks={statusInfo.inMyBooks}
            iAmPayer={statusInfo.iAmPayer}
            memberName={memberName}
            responding={respondToExpense.isPending}
            uploadingReceipt={uploadAttachment.isPending || attachReceipts.isPending}
            onClose={() => setDetailExpenseId(null)}
            onAddToBooks={() => {
              setDetailExpenseId(null);
              setPostExpenseTarget(detailExpense);
            }}
            onApprove={() =>
              respondToExpense.mutate({ groupId, expenseId: detailExpense.id, decision: 'APPROVE' })
            }
            onReject={() =>
              respondToExpense.mutate({ groupId, expenseId: detailExpense.id, decision: 'REJECT' })
            }
            onDelete={() => {
              deleteExpense.mutate({ groupId, expenseId: detailExpense.id });
              setDetailExpenseId(null);
            }}
            onPreviewAttachment={(att) => setPreviewAttachment(att)}
            onRemoveAttachment={(attachmentId) =>
              removeReceipt.mutate({ groupId, expenseId: detailExpense.id, attachmentId })
            }
            onAttachReceipt={() => {
              setAttachTargetExpenseId(detailExpense.id);
              attachInputRef.current?.click();
            }}
          />
        );
      })()}

      {postExpenseTarget ? (
        <PostShareDialog
          expense={postExpenseTarget}
          group={group}
          accounts={accounts ?? []}
          onClose={() => setPostExpenseTarget(null)}
          onSaved={() => refetch()}
        />
      ) : null}

      {settleTarget ? (
        <SettleUpDialog
          key={`${settleTarget.fromId}:${settleTarget.toId}`}
          target={settleTarget}
          groupId={groupId}
          myMemberId={group.myMemberId ?? me?.id ?? null}
          myPostAccountId={group.myPostAccountId ?? null}
          accounts={accounts ?? []}
          onClose={() => setSettleTarget(null)}
          onSaved={() => refetch()}
        />
      ) : null}

      {postSettlementTarget ? (
        <Dialog open onOpenChange={(next) => (!next ? setPostSettlementTarget(null) : undefined)}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>Record settlement in your books</DialogTitle>
              <DialogDescription>
                {postSettlementTarget.toId === me?.id
                  ? `Choose which account received ${money(postSettlementTarget.amountPaise)} from ${memberName(postSettlementTarget.fromId)}.`
                  : `Choose which account paid ${money(postSettlementTarget.amountPaise)} to ${memberName(postSettlementTarget.toId)}.`}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2 py-2">
              <Label htmlFor="post-settlement-account">
                {postSettlementTarget.toId === me?.id ? 'Received in' : 'Paid from'}
              </Label>
              {paymentAccounts.length === 0 ? (
                <p className="rounded-panel border border-dashed border-border px-2.5 py-2 text-xs text-muted-foreground">
                  Add a bank or cash account first.
                </p>
              ) : (
                <Select
                  value={postSettlementAccountId ? String(postSettlementAccountId) : ''}
                  onValueChange={(value) => setPostSettlementAccountId(Number(value))}
                >
                  <SelectTrigger id="post-settlement-account">
                    <SelectValue placeholder="Choose an account" />
                  </SelectTrigger>
                  <SelectContent>
                    {paymentAccounts.map((account: any) => (
                      <SelectItem key={account.id} value={String(account.id)}>
                        {account.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setPostSettlementTarget(null)}>
                Cancel
              </Button>
              <Button
                disabled={!postSettlementAccountId || postSettlement.isPending}
                onClick={async () => {
                  if (!postSettlementAccountId) return;
                  try {
                    await postSettlement.mutateAsync({
                      groupId,
                      settlementId: postSettlementTarget.id,
                      accountId: postSettlementAccountId,
                    });
                    toast.success('Settlement synced to your ledger');
                    setPostSettlementTarget(null);
                  } catch {
                    /* error toast handled in hook */
                  }
                }}
              >
                {postSettlement.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Add to books
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}

      <Dialog open={editGroupOpen} onOpenChange={setEditGroupOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit group settings</DialogTitle>
            <DialogDescription>
              Update the group name, icon, or how shared expenses are posted into members&apos; books.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-1">
            <div className="grid grid-cols-[5rem_minmax(0,1fr)] gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="edit-group-emoji">Icon</Label>
                <Input
                  id="edit-group-emoji"
                  value={editGroupEmoji}
                  onChange={(e) => setEditGroupEmoji(e.target.value)}
                  placeholder="👥"
                  maxLength={8}
                  className="text-center text-lg"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-group-name">Group name</Label>
                <Input
                  id="edit-group-name"
                  value={editGroupName}
                  onChange={(e) => setEditGroupName(e.target.value)}
                  placeholder="e.g. Flatmates"
                  maxLength={80}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-group-mode">Posting mode</Label>
              <Select value={editGroupMode} onValueChange={(v) => setEditGroupMode(v as SplitPostingMode)}>
                <SelectTrigger id="edit-group-mode">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {POSTING_MODES.map((entry) => (
                    <SelectItem key={entry.value} value={entry.value}>
                      {entry.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {POSTING_MODES.find((entry) => entry.value === editGroupMode)?.hint}
              </p>
            </div>
            <label className="flex cursor-pointer items-start gap-2.5 rounded-panel border border-border bg-surface/60 px-3 py-2.5">
              <Checkbox
                checked={editGroupCrossNet}
                onCheckedChange={(checked) => setEditGroupCrossNet(Boolean(checked))}
                aria-label="Enable cross-net settlement"
                className="mt-0.5"
              />
              <span className="text-xs leading-relaxed text-foreground">
                Enable cross-net settlement
                <span className="block text-[11px] text-muted-foreground">
                  Compute simplified net payables across members, show step-by-step calculation, and post counterparty offset entries to ledger.
                </span>
              </span>
            </label>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditGroupOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!editGroupName.trim() || updateGroup.isPending}
              onClick={async () => {
                try {
                  await updateGroup.mutateAsync({
                    groupId,
                    name: editGroupName.trim(),
                    emoji: editGroupEmoji.trim() || null,
                    postingMode: editGroupMode,
                    crossNetEnabled: editGroupCrossNet,
                  });
                  setEditGroupOpen(false);
                } catch {
                  /* toast handled in hook */
                }
              }}
            >
              {updateGroup.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Save settings
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {editMemberTarget ? (
        <EditMemberDialog
          key={editMemberTarget.id}
          group={group}
          member={editMemberTarget}
          isPending={updateMember.isPending}
          onClose={() => setEditMemberTarget(null)}
          onSave={async (payload) => {
            await updateMember.mutateAsync({ groupId, memberId: editMemberTarget.id, ...payload });
            setEditMemberTarget(null);
          }}
        />
      ) : null}

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{group.isOwner ? `Delete ${group.name}?` : `Remove ${group.name}?`}</DialogTitle>
            <DialogDescription>
              {group.isOwner
                ? 'Every expense, share and settlement record inside this group is removed. All transactions already posted to your ledger stay untouched in your books.'
                : 'Removes this group from your Shared view. All transactions already posted to your ledger stay untouched in your books.'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteOpen(false)}>
              Keep it
            </Button>
            <Button
              variant="destructive"
              onClick={async () => {
                await removeGroup.mutateAsync(groupId);
                setDeleteOpen(false);
                onBack();
              }}
            >
              {group.isOwner ? 'Delete group' : 'Remove group'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <input
        ref={attachInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/heic,application/pdf"
        multiple
        className="hidden"
        onChange={async (event) => {
          const files = Array.from(event.target.files ?? []);
          const targetExpenseId = attachTargetExpenseId;
          event.target.value = '';
          if (!targetExpenseId || files.length === 0) return;
          try {
            const uploadedIds: string[] = [];
            for (const file of files.slice(0, 10)) {
              const uploaded = await uploadAttachment.mutateAsync({ file });
              uploadedIds.push(uploaded.attachment.id);
            }
            if (uploadedIds.length > 0) {
              await attachReceipts.mutateAsync({
                groupId,
                expenseId: targetExpenseId,
                attachmentIds: uploadedIds,
              });
            }
          } catch {
            /* handled in hooks */
          } finally {
            setAttachTargetExpenseId(null);
          }
        }}
      />

      <SplitReceiptPreviewDialog
        attachment={previewAttachment}
        onClose={() => setPreviewAttachment(null)}
      />

      <LedgerViewDialog
        open={ledgerDialog.open}
        onOpenChange={(open) => setLedgerDialog((prev) => ({ ...prev, open }))}
        accountId={ledgerDialog.accountId}
        accountName={ledgerDialog.accountName}
        onAccountChange={(id, name) => setLedgerDialog({ open: true, accountId: id, accountName: name })}
      />
    </div>
  );
}

function SplitExpenseDetailDialog({
  expense,
  group,
  meId,
  waitingOnMe,
  canAddToBooks,
  inMyBooks,
  iAmPayer,
  memberName,
  responding,
  uploadingReceipt,
  onClose,
  onAddToBooks,
  onApprove,
  onReject,
  onDelete,
  onPreviewAttachment,
  onRemoveAttachment,
  onAttachReceipt,
}: {
  expense: SplitExpense;
  group: SplitGroupDetail;
  meId: string | null;
  waitingOnMe: boolean;
  canAddToBooks: boolean;
  inMyBooks: boolean;
  iAmPayer: boolean;
  memberName: (id: string) => string;
  responding: boolean;
  uploadingReceipt: boolean;
  onClose: () => void;
  onAddToBooks: () => void;
  onApprove: () => void;
  onReject: () => void;
  onDelete: () => void;
  onPreviewAttachment: (att: SplitExpenseAttachment) => void;
  onRemoveAttachment: (attachmentId: string) => void;
  onAttachReceipt: () => void;
}) {
  const meta = entryTypeMeta(expense.entryType);
  const isIncome = expense.entryType === 'INCOME';
  const myShare = expense.shares.find((s) => s.memberId === meId);
  const memberById = new Map(group.members.map((m) => [m.id, m]));

  return (
    <Dialog open onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <span className="mono rounded-full border border-border bg-surface px-2 py-0.5 text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
              {meta.label}
            </span>
            {waitingOnMe ? (
              <span className="mono rounded-full bg-warning/15 px-2 py-0.5 text-[10px] uppercase tracking-[0.08em] text-warning">
                Approval needed
              </span>
            ) : expense.status === 'PENDING' ? (
              <span className="mono rounded-full bg-warning/10 px-2 py-0.5 text-[10px] uppercase tracking-[0.08em] text-warning">
                Pending approval
              </span>
            ) : expense.status === 'REJECTED' ? (
              <span className="mono rounded-full bg-destructive/15 px-2 py-0.5 text-[10px] uppercase tracking-[0.08em] text-destructive">
                Rejected
              </span>
            ) : inMyBooks ? (
              <span className="mono rounded-full bg-success/15 px-2 py-0.5 text-[10px] uppercase tracking-[0.08em] text-success">
                In your books
              </span>
            ) : canAddToBooks ? (
              <span className="mono rounded-full bg-primary/15 px-2 py-0.5 text-[10px] uppercase tracking-[0.08em] text-primary">
                Ready for books
              </span>
            ) : null}
          </div>
          <DialogTitle className="mt-1">{expense.description}</DialogTitle>
          <DialogDescription>
            {isIncome
              ? iAmPayer
                ? 'You received'
                : `${expense.paidByName} received`
              : iAmPayer
                ? 'You paid'
                : `${expense.paidByName} paid`}{' '}
            {money(expense.amountPaise)} · {day(expense.date)}
            {expense.category ? ` · ${expense.category}` : ''}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-panel border border-border bg-surface px-3 py-2.5">
              <p className="mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">Total amount</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-foreground">
                {money(expense.amountPaise)}
              </p>
            </div>
            <div className="rounded-panel border border-border bg-surface px-3 py-2.5">
              <p className="mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">Your share</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-foreground">
                {myShare ? money(myShare.amountPaise) : money('0')}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <p className="mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
              Split breakdown ({expense.shares.length})
            </p>
            <ul className="divide-y divide-border rounded-panel border border-border bg-surface/50">
              {expense.shares.map((share) => {
                const member = memberById.get(share.memberId);
                const isSelf = share.memberId === meId;
                const isPayerRow = share.memberId === expense.paidById;
                return (
                  <li key={share.memberId} className="flex items-center justify-between gap-3 px-3 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Avatar name={member?.name ?? memberName(share.memberId)} />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">
                          {isSelf ? `${member?.name ?? 'You'} (you)` : member?.name ?? memberName(share.memberId)}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {isPayerRow ? (isIncome ? 'Received bill' : 'Paid bill') : 'Member share'}
                          {share.transactionId ? ' · In ledger' : share.shareForBooks === false ? ' · History only' : ''}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-sm font-medium tabular-nums text-foreground">
                      {money(share.amountPaise)}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>

          {expense.approvals && expense.approvals.length > 0 ? (
            <div className="space-y-2">
              <p className="mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">Approvals</p>
              <div className="flex flex-wrap gap-1.5">
                {expense.approvals.map((approval) => (
                  <span
                    key={approval.memberId}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px]',
                      approval.status === 'APPROVED'
                        ? 'border-success/30 bg-success/10 text-success'
                        : approval.status === 'REJECTED'
                          ? 'border-destructive/30 bg-destructive/10 text-destructive'
                          : 'border-warning/30 bg-warning/10 text-warning'
                    )}
                  >
                    {approval.memberId === meId ? 'You' : memberName(approval.memberId)} ·{' '}
                    {approval.status.toLowerCase()}
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
                Receipts ({expense.attachments?.length ?? 0})
              </p>
              {(expense.attachments?.length ?? 0) < 10 ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={onAttachReceipt}
                  disabled={uploadingReceipt}
                  className="h-8 gap-1.5 text-xs"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Attach receipt
                </Button>
              ) : null}
            </div>
            {(expense.attachments?.length ?? 0) > 0 ? (
              <ul className="space-y-1.5">
                {expense.attachments!.map((att) => (
                  <li
                    key={att.id}
                    className="flex items-center justify-between gap-2 rounded-panel border border-border bg-surface px-3 py-2 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => onPreviewAttachment(att)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left hover:text-primary"
                    >
                      <Paperclip className="h-3.5 w-3.5 shrink-0 text-primary" />
                      <span className="truncate font-medium">{att.filename}</span>
                      <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                        {formatBytes(att.sizeBytes)}
                      </span>
                    </button>
                    {att.uploadedByMe || group.isOwner ? (
                      <button
                        type="button"
                        onClick={() => onRemoveAttachment(att.id)}
                        aria-label={`Remove receipt ${att.filename}`}
                        className="rounded p-1 text-muted-foreground hover:text-destructive"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-panel border border-dashed border-border px-3 py-3 text-center text-xs text-muted-foreground">
                No receipts attached yet.
              </p>
            )}
          </div>
        </div>

        <DialogFooter className="flex-wrap gap-2">
          {expense.status !== 'PENDING' ? (
            <Button variant="ghost" className="text-destructive hover:text-destructive" onClick={onDelete}>
              <Trash2 className="mr-1.5 h-4 w-4" />
              Delete
            </Button>
          ) : null}
          <div className="flex flex-1 flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              Close
            </Button>
            {waitingOnMe ? (
              <>
                <Button variant="outline" disabled={responding} onClick={onReject}>
                  Reject
                </Button>
                <Button disabled={responding} onClick={onApprove}>
                  <Check className="mr-1.5 h-4 w-4" />
                  Approve
                </Button>
              </>
            ) : canAddToBooks ? (
              <Button onClick={onAddToBooks}>Add to books</Button>
            ) : null}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SplitReceiptPreviewDialog({
  attachment,
  onClose,
}: {
  attachment: SplitExpenseAttachment | null;
  onClose: () => void;
}) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [buffer, setBuffer] = useState<ArrayBuffer | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!attachment) {
      setBlobUrl(null);
      setBuffer(null);
      return;
    }
    let cancelled = false;
    let objectUrl: string | null = null;
    setLoading(true);
    setError(false);

    api
      .get<ArrayBuffer>(`/attachments/${attachment.id}/file`, { responseType: 'arraybuffer' })
      .then((res) => {
        if (cancelled) return;
        const data = res.data;
        const SAFE_PREVIEW_MIMES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
        const rawMime = (attachment.mimeType || '').toLowerCase();
        const safeMime = SAFE_PREVIEW_MIMES.has(rawMime) ? rawMime : 'application/octet-stream';
        const blob = new Blob([data], { type: safeMime });
        objectUrl = URL.createObjectURL(blob);
        setBuffer(data);
        setBlobUrl(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attachment]);

  const mime = (attachment?.mimeType || '').toLowerCase();
  const isPdf =
    mime === 'application/pdf' ||
    mime === 'application/x-pdf' ||
    Boolean(attachment?.filename.toLowerCase().endsWith('.pdf'));
  const isImage = mime === 'image/png' || mime === 'image/jpeg' || mime === 'image/webp';

  const triggerDownload = () => {
    if (!attachment || !blobUrl) return;
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = attachment.filename || 'receipt';
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  return (
    <Dialog open={Boolean(attachment)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="truncate">{attachment?.filename ?? 'Receipt'}</DialogTitle>
          <DialogDescription>
            {attachment ? formatBytes(attachment.sizeBytes) : ''}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-[220px]">
          {loading ? (
            <div className="flex h-56 items-center justify-center text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading receipt...
            </div>
          ) : error ? (
            <p className="py-12 text-center text-sm text-destructive">Could not load this receipt.</p>
          ) : isPdf && buffer ? (
            <Suspense fallback={<div className="flex h-56 items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" />Preparing PDF...</div>}>
              <PdfDocumentPreview data={buffer} blobUrl={blobUrl} />
            </Suspense>
          ) : isImage && blobUrl ? (
            <img
              src={blobUrl}
              alt={attachment?.filename ?? 'Receipt preview'}
              className="mx-auto max-h-[65vh] rounded-panel border border-border object-contain"
            />
          ) : (
            <p className="py-12 text-center text-sm text-muted-foreground">
              Preview not available for this file type. Use Download below.
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={triggerDownload} disabled={!blobUrl} className="gap-1.5">
            <Download className="h-4 w-4" />
            Download
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditMemberDialog({
  group,
  member,
  isPending,
  onClose,
  onSave,
}: {
  group: SplitGroupDetail;
  member: { id: string; name: string; email: string | null; userId?: string | null };
  isPending: boolean;
  onClose: () => void;
  onSave: (payload: { name: string; email: string | null; shareExpenseIds?: string[] }) => Promise<void>;
}) {
  const [name, setName] = useState(member.name);
  const [email, setEmail] = useState(member.email ?? '');

  // Pre-check expenses already assigned to this member with shareForBooks !== false
  const initialSelected = useMemo(() => {
    const ids: string[] = [];
    for (const exp of group.expenses) {
      const share = exp.shares.find((s) => s.memberId === member.id);
      if (share && share.shareForBooks !== false) {
        ids.push(exp.id);
      }
    }
    return ids;
  }, [group.expenses, member.id]);

  const [shareExisting, setShareExisting] = useState(() => initialSelected.length > 0);
  const [selectedIds, setSelectedIds] = useState<string[]>(initialSelected);

  const toggleExpense = (expenseId: string) => {
    setSelectedIds((prev) =>
      prev.includes(expenseId) ? prev.filter((id) => id !== expenseId) : [...prev, expenseId]
    );
  };

  const hasEmail = Boolean(email.trim());
  const emailChanged = email.trim().toLowerCase() !== (member.email ?? '').trim().toLowerCase();
  const selectableExpenses = useMemo(
    () =>
      group.expenses.filter((exp) => {
        const hasShare = exp.shares.some((s) => s.memberId === member.id);
        const anyPosted = exp.transactionId != null || exp.shares.some((s) => s.transactionId != null);
        return hasShare || !anyPosted;
      }),
    [group.expenses, member.id]
  );

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      toast.error('Name is required');
      return;
    }
    const cleanEmail = email.trim();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      toast.error('Enter a valid email address');
      return;
    }
    try {
      await onSave({
        name: name.trim(),
        email: cleanEmail || null,
        ...(hasEmail && selectableExpenses.length > 0
          ? { shareExpenseIds: shareExisting ? selectedIds : [] }
          : {}),
      });
    } catch {
      /* toast handled in hook */
    }
  };

  return (
    <Dialog open onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit member details</DialogTitle>
          <DialogDescription>
            {member.email
              ? 'Update their name or fix an email typo. If the corrected email belongs to a fynd.money user, an invitation will be sent to them.'
              : 'Update their name or link their fynd.money email to invite them and share expenses to their books.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="edit-member-name">Name</Label>
              <Input
                id="edit-member-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Name"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-member-email">Email (fynd.money invite)</Label>
              <Input
                id="edit-member-email"
                type="email"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="friend@example.com"
              />
            </div>
          </div>

          {emailChanged && hasEmail ? (
            <p className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-primary">
              If a fynd.money user uses <span className="font-medium">{email.trim()}</span>, this member link and invite
              will be sent to them (email + mobile alert).
            </p>
          ) : null}

          {hasEmail && selectableExpenses.length > 0 ? (
            <div className="space-y-2.5 rounded-panel border border-border bg-surface/50 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-foreground">Share existing expenses to their books?</p>
                  <p className="text-[11px] text-muted-foreground">
                    Choose which past entries should appear for them to add as new entries on their books.
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant={shareExisting ? 'secondary' : 'ghost'}
                    className="h-7 px-2.5 text-xs"
                    onClick={() => {
                      setShareExisting(true);
                      if (selectedIds.length === 0) {
                        setSelectedIds(selectableExpenses.map((e) => e.id));
                      }
                    }}
                  >
                    Yes, choose
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={!shareExisting ? 'secondary' : 'ghost'}
                    className="h-7 px-2.5 text-xs"
                    onClick={() => setShareExisting(false)}
                  >
                    New only
                  </Button>
                </div>
              </div>

              {shareExisting ? (
                <>
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>
                      {selectedIds.length} of {selectableExpenses.length} selected
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="text-primary hover:underline"
                        onClick={() => setSelectedIds(selectableExpenses.map((e) => e.id))}
                      >
                        Select all
                      </button>
                      <button
                        type="button"
                        className="hover:underline"
                        onClick={() => setSelectedIds([])}
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                  <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
                    {selectableExpenses.map((exp) => {
                      const share = exp.shares.find((s) => s.memberId === member.id);
                      const checked = selectedIds.includes(exp.id);
                      return (
                        <label
                          key={exp.id}
                          className={cn(
                            'flex cursor-pointer items-center gap-3 rounded-lg border px-2.5 py-2 transition-colors',
                            checked ? 'border-primary/40 bg-primary/5' : 'border-border/70 bg-card'
                          )}
                        >
                          <Checkbox checked={checked} onCheckedChange={() => toggleExpense(exp.id)} />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-medium text-foreground">{exp.description}</p>
                            <p className="text-[11px] text-muted-foreground">
                              {day(exp.date)} · {exp.paidByName} paid {money(exp.amountPaise)}
                            </p>
                          </div>
                          <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                            {share ? `share ${money(share.amountPaise)}` : 'add to split'}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </>
              ) : null}
            </div>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Save member
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
