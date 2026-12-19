import { z } from 'zod';
import {
    addExpense,
    addMember,
    addSettlement,
    applyCrossNetSettlement,
    attachReceiptsToExpense,
    createGroup,
    deleteExpense,
    deleteGroup,
    groupDetail,
    inviteByEmail,
    listGroups,
    listInvites,
    personBalances,
    postAdjustmentToBooks,
    postMyShare,
    postSettlementToBooks,
    removeMember,
    removeReceiptFromExpense,
    respondToExpense,
    respondToInvite,
    restoreGroup,
    setMemberAccount,
    setPostAccount,
    splitEqually,
    updateGroup,
    updateMember,
    type SplitEntryType,
} from '../../services/splits';
import { formatPaise } from '../../lib/money';
import { resolveUserTransactionDate } from '../../lib/dates';
import {
    accountFromRef,
    accountRef,
    assertAccountWritable,
    confirmLargeAmountInput,
    confirmOverdraftInput,
    defaultCashAccount,
    getUserTimeZone,
    idempotencyKeyInput,
    isDraftToken,
    isoDay,
    moneyInput,
    rupeesToPaise,
    type ToolContext,
} from '../lib';

const groupRef = z.union([z.string().trim().min(1), z.number().int().positive()]).describe('Group id or name');

async function resolveGroup(userId: string, ref: string | number) {
    const groups = await listGroups(userId);
    const query = String(ref).trim().toLowerCase();
    const exact = groups.find((group) => group.id === String(ref)) ?? groups.find((group) => group.name.toLowerCase() === query);
    if (exact) return exact;
    const matches = groups.filter((group) => group.name.toLowerCase().includes(query));
    if (matches.length === 1) return matches[0];
    if (matches.length > 1) throw new Error(`"${String(ref)}" matches several groups: ${matches.map((group) => group.name).join(', ')}`);
    throw new Error(`No shared group matches "${String(ref)}". List them with list_shared_groups.`);
}

function sharesFor(
    detail: { members: { id: string; name: string }[] },
    entries: { member: string; amount: any }[] | undefined,
    amount: bigint
) {
    if (!entries?.length) return undefined;
    const rows = entries.map((entry) => ({ memberId: memberByName(detail, entry.member).id, amountPaise: rupeesToPaise(entry.amount) }));
    const total = rows.reduce((sum, row) => sum + row.amountPaise, 0n);
    if (total !== amount) throw new Error(`Shares add up to ${formatPaise(total)}, not ${formatPaise(amount)}`);
    return rows;
}

function memberByName(detail: { members: { id: string; name: string }[] }, name: string) {
    const query = name.trim().toLowerCase();
    const member =
        detail.members.find((entry) => entry.id === name) ??
        detail.members.find((entry) => entry.name.toLowerCase() === query) ??
        detail.members.find((entry) => entry.name.toLowerCase().includes(query));
    if (!member) throw new Error(`"${name}" is not in this group. Members: ${detail.members.map((entry) => entry.name).join(', ')}`);
    return member;
}

export function registerSplitTools({ userId, token, read, write }: ToolContext) {
    read('list_shared_groups', 'Shared expense groups with your net position in each.', {}, async () => {
        const groups = await listGroups(userId);
        return groups.map((group) => ({
            id: group.id,
            name: group.name,
            emoji: group.emoji,
            postingMode: group.postingMode,
            memberCount: group.memberCount,
            expenseCount: group.expenseCount,
            total: formatPaise(BigInt(group.totalPaise)),
            myNet: formatPaise(BigInt(group.myNetPaise)),
            updatedAt: group.updatedAt,
        }));
    });

    read(
        'get_shared_group',
        'One shared group in full: members, balances, settle plan, expenses (with share posting status & attachments), settlements, and pending approvals.',
        { group: groupRef },
        async (input: any) => {
            const summary = await resolveGroup(userId, input.group);
            const detail = await groupDetail(userId, summary.id);
            return {
                id: detail.id,
                name: detail.name,
                emoji: detail.emoji,
                postingMode: detail.postingMode,
                crossNetEnabled: detail.crossNetEnabled,
                total: formatPaise(BigInt(detail.totalPaise)),
                members: detail.members.map((member) => ({
                    id: member.id,
                    name: member.name,
                    email: member.email,
                    isMe: member.isMe,
                    status: member.status,
                    paid: formatPaise(BigInt(member.paidPaise)),
                    owed: formatPaise(BigInt(member.owedPaise)),
                    settled: formatPaise(BigInt(member.settledPaise)),
                    net: formatPaise(BigInt(member.netPaise)),
                    postAccountId: member.postAccountId,
                    counterAccountId: member.myCounterAccountId,
                })),
                settlePlan: detail.transfers.map((transfer) => ({
                    from: transfer.fromName,
                    to: transfer.toName,
                    amount: formatPaise(BigInt(transfer.amountPaise)),
                })),
                expenses: detail.expenses.slice(0, 50).map((expense) => ({
                    id: expense.id,
                    date: expense.date,
                    description: expense.description,
                    entryType: expense.entryType,
                    category: expense.category,
                    amount: formatPaise(BigInt(expense.amountPaise)),
                    paidBy: expense.paidByName,
                    status: expense.status,
                    transactionId: expense.transactionId,
                    myShareTransactionId: expense.myShareTransactionId,
                    shares: expense.shares,
                    approvals: expense.approvals,
                    attachments: expense.attachments,
                })),
                settlements: detail.settlements,
                adjustments: detail.crossNet?.appliedAdjustments ?? [],
            };
        }
    );

    read(
        'list_split_people',
        'Each person you share expenses with, what they owe you (receivable) or you owe them (payable).',
        {},
        async () => {
            const people = await personBalances(userId);
            return people.map((person) => ({
                memberId: person.memberId,
                name: person.name,
                email: person.email,
                groupId: person.groupId,
                group: person.groupName,
                balance: formatPaise(BigInt(person.balancePaise)),
                nature: person.nature,
                transactionCount: person.transactionCount,
            }));
        }
    );

    read(
        'list_split_invites',
        'List pending shared split group invitations waiting for you to accept or decline.',
        {},
        async () => listInvites(userId)
    );

    write(
        'invite_to_shared_group',
        'Invite someone to a shared group by email (creates an invite for registered or unregistered users).',
        {
            group: groupRef,
            email: z.string().trim().email().max(160),
        },
        async (input: any) => {
            const summary = await resolveGroup(userId, input.group);
            const result = await inviteByEmail(userId, summary.id, input.email);
            return { ...result, _summary: `invited ${input.email} to ${summary.name}` };
        }
    );

    write(
        'respond_to_split_invite',
        'Accept or decline a pending shared split group invitation.',
        {
            group_id: z.string().trim().min(1),
            accept: z.boolean().describe('true to join the group, false to decline'),
        },
        async (input: any) => {
            const result = await respondToInvite(userId, input.group_id, input.accept);
            return { ...result, _summary: `${input.accept ? 'accepted' : 'declined'} split invite ${input.group_id}` };
        }
    );

    write(
        'create_shared_group',
        'Create a shared expense group with members by name or email.',
        {
            name: z.string().trim().min(1).max(60),
            emoji: z.string().trim().max(4).optional(),
            members: z.array(z.string().trim().min(1).max(60)).max(30).optional().describe('Names of offline members'),
            member_entries: z
                .array(
                    z.object({
                        name: z.string().trim().min(1).max(60).optional(),
                        email: z.string().trim().email().max(160).optional(),
                        create_account: z.boolean().optional(),
                    }),
                )
                .max(30)
                .optional()
                .describe('Structured members with optional email invites'),
            posting: z.enum(['DRAFT', 'AUTO', 'APPROVE']).optional().describe('DRAFT books nothing until posted, AUTO posts at once, APPROVE waits for sign-off'),
            cross_net_enabled: z.boolean().optional(),
        },
        async (input: any) => {
            const entries = [
                ...(input.members ?? []).map((name: string) => ({ name, createAccount: true })),
                ...(input.member_entries ?? []).map((m: any) => ({
                    name: m.name,
                    email: m.email,
                    createAccount: m.create_account ?? true,
                })),
            ];
            const group = await createGroup(userId, {
                name: input.name,
                emoji: input.emoji ?? null,
                postingMode: input.posting,
                crossNetEnabled: input.cross_net_enabled,
                members: entries,
            });
            return { id: group.id, name: group.name, postingMode: group.postingMode, _summary: `created group ${group.name}` };
        }
    );

    write(
        'update_shared_group',
        'Update a shared group name, emoji, posting mode, or cross-net setting.',
        {
            group: groupRef,
            name: z.string().trim().min(1).max(60).optional(),
            emoji: z.string().trim().max(4).nullable().optional(),
            posting: z.enum(['DRAFT', 'AUTO', 'APPROVE']).optional(),
            cross_net_enabled: z.boolean().optional(),
        },
        async (input: any) => {
            const summary = await resolveGroup(userId, input.group);
            if (isDraftToken(token) && input.posting === 'AUTO') {
                throw new Error('This token is draft-only: it cannot switch a group to AUTO posting.');
            }
            const detail = await updateGroup(userId, summary.id, {
                name: input.name,
                emoji: input.emoji,
                postingMode: input.posting,
                crossNetEnabled: input.cross_net_enabled,
            });
            return { id: detail.id, name: detail.name, postingMode: detail.postingMode, crossNetEnabled: detail.crossNetEnabled, _summary: `updated group ${detail.name}` };
        }
    );

    write(
        'delete_shared_group',
        'Soft-delete a shared group (owner) or leave it (member). Posted ledger transactions stay intact.',
        { group: groupRef },
        async (input: any) => {
            const summary = await resolveGroup(userId, input.group);
            await deleteGroup(userId, summary.id);
            return { deleted: summary.name, _summary: `deleted/left group ${summary.name}` };
        }
    );

    write(
        'restore_shared_group',
        'Restore a previously soft-deleted shared group you own.',
        { group_id: z.string().trim().min(1) },
        async (input: any) => {
            const detail = await restoreGroup(userId, input.group_id);
            return { id: detail.id, name: detail.name, _summary: `restored group ${detail.name}` };
        }
    );

    write(
        'add_split_member',
        'Add a member (offline name and/or fynd.money email invite) to a shared group.',
        {
            group: groupRef,
            name: z.string().trim().min(1).max(60).optional(),
            email: z.string().trim().email().max(160).optional(),
            account: accountRef.optional().describe('Optional receivable/payable account to link'),
            create_account: z.boolean().optional(),
        },
        async (input: any) => {
            const summary = await resolveGroup(userId, input.group);
            const account = input.account !== undefined ? await accountFromRef(userId, input.account) : null;
            const detail = await addMember(userId, summary.id, {
                name: input.name,
                email: input.email,
                accountId: account?.id,
                createAccount: input.create_account ?? !account,
            });
            return { id: detail.id, name: detail.name, memberCount: detail.members.length, members: detail.members, _summary: `added member to ${detail.name}` };
        }
    );

    write(
        'update_split_member',
        'Rename a member, update/link their email (sending an invite), and optionally choose which existing expenses to share with them.',
        {
            group: groupRef,
            member: z.string().trim().min(1).describe('Member id or name'),
            name: z.string().trim().min(1).max(60).optional(),
            email: z.string().trim().email().max(160).nullable().optional(),
            share_expense_ids: z.array(z.string().trim().min(1)).optional(),
        },
        async (input: any) => {
            const summary = await resolveGroup(userId, input.group);
            const existing = await groupDetail(userId, summary.id);
            const member = memberByName(existing, input.member);
            const detail = await updateMember(userId, summary.id, member.id, {
                name: input.name,
                email: input.email,
                shareExpenseIds: input.share_expense_ids,
            });
            return { id: detail.id, name: detail.name, members: detail.members, _summary: `updated member ${member.name}` };
        }
    );

    write(
        'set_split_member_account',
        'Link a member to a receivable/payable ledger account in your books (or create one).',
        {
            group: groupRef,
            member: z.string().trim().min(1),
            account: accountRef.optional(),
            create_account: z.boolean().optional(),
        },
        async (input: any) => {
            const summary = await resolveGroup(userId, input.group);
            const existing = await groupDetail(userId, summary.id);
            const member = memberByName(existing, input.member);
            const account = input.account !== undefined ? await accountFromRef(userId, input.account) : null;
            const result = await setMemberAccount(userId, summary.id, member.id, {
                accountId: account?.id,
                createAccount: input.create_account ?? !account,
            });
            return { group: summary.name, member: member.name, accountId: result.accountId, _summary: `linked account for ${member.name}` };
        }
    );

    write(
        'remove_split_member',
        'Remove a member from a shared group (fails if they have posted/linked expenses).',
        {
            group: groupRef,
            member: z.string().trim().min(1),
        },
        async (input: any) => {
            const summary = await resolveGroup(userId, input.group);
            const existing = await groupDetail(userId, summary.id);
            const member = memberByName(existing, input.member);
            const detail = await removeMember(userId, summary.id, member.id);
            return { id: detail.id, name: detail.name, memberCount: detail.members.length, _summary: `removed ${member.name}` };
        }
    );

    write(
        'set_split_post_account',
        'Set your default paying/receiving bank or cash account for a shared group.',
        {
            group: groupRef,
            account: accountRef,
        },
        async (input: any) => {
            const summary = await resolveGroup(userId, input.group);
            const account = await accountFromRef(userId, input.account, ['ASSET', 'LIABILITY'], { write: true });
            const detail = await setPostAccount(userId, summary.id, account.id);
            return { id: detail.id, name: detail.name, postAccount: account.name, _summary: `set default account to ${account.name}` };
        }
    );

    write(
        'add_shared_expense',
        'Record a shared EXPENSE, ASSET purchase, LIABILITY, or INCOME entry in a group, optionally posting your share immediately.',
        {
            group: groupRef,
            description: z.string().trim().min(1).max(120),
            amount: moneyInput,
            entry_type: z.enum(['EXPENSE', 'ASSET', 'LIABILITY', 'INCOME']).optional(),
            paid_by: z.string().trim().min(1).describe('Member who paid (or received, for INCOME)'),
            split_with: z.array(z.string().trim().min(1)).optional().describe('Members sharing the cost; everyone active when omitted'),
            shares: z.array(z.object({ member: z.string().trim().min(1), amount: moneyInput })).optional().describe('Exact share per person, in rupees'),
            account: accountRef.optional().describe('Account the bill was paid from / received into'),
            category_account: accountRef.optional().describe('Your own category/asset/liability/income account to post your share into'),
            category: z.string().trim().max(60).optional().describe('Category label'),
            date: isoDay.optional(),
            post_mine: z.boolean().optional().describe('In DRAFT mode, also post your own share right away'),
            confirm_large_amount: confirmLargeAmountInput,
            confirm_overdraft: confirmOverdraftInput,
            idempotency_key: idempotencyKeyInput,
        },
        async (input: any) => {
            const summary = await resolveGroup(userId, input.group);
            const detail = await groupDetail(userId, summary.id);
            const payer = memberByName(detail, input.paid_by);
            const amount = rupeesToPaise(input.amount);
            const shares = sharesFor(detail, input.shares, amount);

            const memberIds = input.split_with?.length
                ? input.split_with.map((name: string) => memberByName(detail, name).id)
                : undefined;

            if (isDraftToken(token) && detail.postingMode === 'AUTO') {
                throw new Error('This token is draft-only: this group posts expenses automatically. Use a DRAFT or APPROVE group, or a DIRECT token.');
            }
            if (isDraftToken(token) && input.post_mine) {
                throw new Error('This token is draft-only: cannot post your share directly with post_mine.');
            }
            const payingAccount =
                input.account !== undefined
                    ? await accountFromRef(userId, input.account, ['ASSET', 'LIABILITY'], { write: true })
                    : await defaultCashAccount(userId);
            assertAccountWritable(token, payingAccount.id, payingAccount.name);
            const categoryAccount =
                input.category_account !== undefined
                    ? await accountFromRef(userId, input.category_account, ['EXPENSE', 'ASSET', 'LIABILITY', 'INCOME'], { write: true })
                    : null;
            const userTz = await getUserTimeZone(userId);
            const expense = await addExpense(userId, summary.id, {
                entryType: (input.entry_type ?? 'EXPENSE') as SplitEntryType,
                description: input.description,
                amountPaise: amount,
                date: resolveUserTransactionDate(input.date, userTz),
                category: input.category ?? null,
                paidById: payer.id,
                memberIds,
                shares,
                accountId: payingAccount.id,
                categoryAccountId: categoryAccount?.id ?? null,
                postMine: input.post_mine === true,
                confirmLargeAmount: input.confirm_large_amount,
                confirmOverdraft: input.confirm_overdraft,
                clientRequestId: input.idempotency_key ?? null,
            });

            const activeMembers = detail.members.filter((member) => member.status === 'ACTIVE');
            const perHead = shares
                ? shares.map((share) => `${detail.members.find((member) => member.id === share.memberId)?.name}: ${formatPaise(share.amountPaise)}`).join(', ')
                : splitEqually(amount, memberIds?.length ?? activeMembers.length)
                    .map((part, index) => `${activeMembers[index]?.name ?? `member ${index + 1}`}: ${formatPaise(part)}`)
                    .join(', ');

            return {
                id: expense.id,
                group: summary.name,
                description: expense.description,
                amount: formatPaise(amount),
                paidBy: payer.name,
                split: perHead,
                status: expense.status,
                ...(expense.autoPostFailures?.length ? { autoPostFailures: expense.autoPostFailures } : {}),
                _summary: `added ${formatPaise(amount)} to ${summary.name}`,
            };
        }
    );

    write(
        'delete_shared_expense',
        'Delete an unposted shared expense from a group.',
        {
            group: groupRef,
            expense_id: z.string().trim().min(1),
        },
        async (input: any) => {
            const summary = await resolveGroup(userId, input.group);
            const detail = await deleteExpense(userId, summary.id, input.expense_id);
            return { id: detail.id, name: detail.name, expenseCount: detail.expenses.length, _summary: `deleted expense ${input.expense_id}` };
        }
    );

    write(
        'respond_to_split_expense',
        'Approve or reject a pending shared expense in an APPROVE-mode group.',
        {
            group: groupRef,
            expense_id: z.string().trim().min(1),
            decision: z.enum(['APPROVE', 'REJECT']),
            confirm_large_amount: confirmLargeAmountInput,
        },
        async (input: any) => {
            const summary = await resolveGroup(userId, input.group);
            const result = await respondToExpense(userId, summary.id, input.expense_id, input.decision, {
                confirmLargeAmount: input.confirm_large_amount,
            });
            return { ...result, _summary: `${input.decision.toLowerCase()}d expense ${input.expense_id}` };
        }
    );

    write(
        'post_shared_expense_to_books',
        'Post your share of an approved shared expense into your own ledger with your chosen category and/or paying account.',
        {
            group: groupRef,
            expense_id: z.string().trim().min(1),
            account: accountRef.optional().describe('Paying/receiving account (if you paid)'),
            category_account: accountRef.optional().describe('Your expense/asset/liability/income account for this share'),
            counter_account: accountRef.optional().describe('Optional receivable/payable account for the other member'),
            description: z.string().trim().max(160).optional(),
            date: isoDay.optional(),
            confirm_large_amount: confirmLargeAmountInput,
            confirm_overdraft: confirmOverdraftInput,
        },
        async (input: any) => {
            const summary = await resolveGroup(userId, input.group);
            const account = input.account !== undefined ? await accountFromRef(userId, input.account, ['ASSET', 'LIABILITY'], { write: true }) : undefined;
            if (account) assertAccountWritable(token, account.id, account.name);
            const categoryAccount =
                input.category_account !== undefined
                    ? await accountFromRef(userId, input.category_account, ['EXPENSE', 'ASSET', 'LIABILITY', 'INCOME'], { write: true })
                    : undefined;
            const counterAccount =
                input.counter_account !== undefined
                    ? await accountFromRef(userId, input.counter_account, ['ASSET', 'LIABILITY'], { write: true })
                    : undefined;
            const userTz = await getUserTimeZone(userId);
            const result = await postMyShare(userId, summary.id, input.expense_id, {
                accountId: account?.id,
                categoryAccountId: categoryAccount?.id,
                counterAccountId: counterAccount?.id,
                description: input.description,
                date: input.date ? resolveUserTransactionDate(input.date, userTz) : undefined,
                confirmLargeAmount: input.confirm_large_amount,
                confirmOverdraft: input.confirm_overdraft,
            });
            return { ...result, _summary: `posted shared expense ${input.expense_id} to books` };
        }
    );

    write(
        'record_split_settlement',
        'Mark money paid between two members of a group, optionally posting it directly to your bank/cash account.',
        {
            group: groupRef,
            from: z.string().trim().min(1).describe('Who paid'),
            to: z.string().trim().min(1).describe('Who received it'),
            amount: moneyInput,
            account: accountRef.optional().describe('Optional bank/cash account to record this payment in your ledger'),
            note: z.string().trim().max(200).optional(),
            confirm_large_amount: confirmLargeAmountInput,
            confirm_overdraft: confirmOverdraftInput,
        },
        async (input: any) => {
            const summary = await resolveGroup(userId, input.group);
            const detail = await groupDetail(userId, summary.id);
            const from = memberByName(detail, input.from);
            const to = memberByName(detail, input.to);
            const account = input.account !== undefined ? await accountFromRef(userId, input.account, ['ASSET', 'LIABILITY'], { write: true }) : undefined;
            if (account) assertAccountWritable(token, account.id, account.name);
            const settlement = await addSettlement(userId, summary.id, {
                fromId: from.id,
                toId: to.id,
                amountPaise: rupeesToPaise(input.amount),
                accountId: account?.id,
                note: input.note ?? null,
                confirmLargeAmount: input.confirm_large_amount,
                confirmOverdraft: input.confirm_overdraft,
            });
            const recorded = settlement.settlements[0];
            return {
                id: recorded?.id ?? null,
                group: summary.name,
                from: from.name,
                to: to.name,
                amount: formatPaise(rupeesToPaise(input.amount)),
                ...(settlement.autoPostFailures?.length ? { autoPostFailures: settlement.autoPostFailures } : {}),
                _summary: `settled ${String(input.amount)} from ${from.name} to ${to.name}`,
            };
        }
    );

    write(
        'post_split_settlement_to_books',
        'Post your side of an existing settlement into your chosen bank/cash account.',
        {
            group: groupRef,
            settlement_id: z.string().trim().min(1),
            account: accountRef.optional(),
            confirm_large_amount: confirmLargeAmountInput,
            confirm_overdraft: confirmOverdraftInput,
        },
        async (input: any) => {
            const summary = await resolveGroup(userId, input.group);
            const account = input.account !== undefined ? await accountFromRef(userId, input.account, ['ASSET', 'LIABILITY'], { write: true }) : undefined;
            if (account) assertAccountWritable(token, account.id, account.name);
            const result = await postSettlementToBooks(userId, summary.id, input.settlement_id, account?.id, {
                confirmLargeAmount: input.confirm_large_amount,
                confirmOverdraft: input.confirm_overdraft,
            });
            return { ...result, _summary: `posted settlement ${input.settlement_id} to books` };
        }
    );

    write(
        'apply_cross_net_settlement',
        'Apply cross-net debt simplification offsets in a group where cross-net is enabled.',
        {
            group: groupRef,
            post_to_books: z.boolean().optional(),
            confirm_large_amount: confirmLargeAmountInput,
            confirm_overdraft: confirmOverdraftInput,
        },
        async (input: any) => {
            const summary = await resolveGroup(userId, input.group);
            const detail = await applyCrossNetSettlement(userId, summary.id, {
                postToBooks: input.post_to_books,
                confirmLargeAmount: input.confirm_large_amount,
                confirmOverdraft: input.confirm_overdraft,
            });
            return { id: detail.id, name: detail.name, adjustments: detail.crossNet?.appliedAdjustments ?? [], _summary: `applied cross-net offset in ${detail.name}` };
        }
    );

    write(
        'post_split_adjustment_to_books',
        'Post your side of an applied cross-net adjustment into your ledger.',
        {
            group: groupRef,
            adjustment_id: z.string().trim().min(1),
            confirm_large_amount: confirmLargeAmountInput,
            confirm_overdraft: confirmOverdraftInput,
        },
        async (input: any) => {
            const summary = await resolveGroup(userId, input.group);
            const detail = await postAdjustmentToBooks(userId, summary.id, input.adjustment_id, {
                confirmLargeAmount: input.confirm_large_amount,
                confirmOverdraft: input.confirm_overdraft,
            });
            return { id: detail.id, name: detail.name, adjustments: detail.crossNet?.appliedAdjustments ?? [], _summary: `posted adjustment ${input.adjustment_id} to books` };
        }
    );

    write(
        'attach_receipts_to_split_expense',
        'Attach already-uploaded receipts (by attachment id) to a shared split expense.',
        {
            group: groupRef,
            expense_id: z.string().trim().min(1),
            attachment_ids: z.array(z.string().trim().min(1)).min(1).max(10),
        },
        async (input: any) => {
            const summary = await resolveGroup(userId, input.group);
            const detail = await attachReceiptsToExpense(userId, summary.id, input.expense_id, input.attachment_ids);
            return { id: detail.id, expenseId: input.expense_id, _summary: `attached ${input.attachment_ids.length} receipt(s) to expense` };
        }
    );

    write(
        'remove_receipt_from_split_expense',
        'Detach a receipt from a shared split expense.',
        {
            group: groupRef,
            expense_id: z.string().trim().min(1),
            attachment_id: z.string().trim().min(1),
        },
        async (input: any) => {
            const summary = await resolveGroup(userId, input.group);
            const detail = await removeReceiptFromExpense(userId, summary.id, input.expense_id, input.attachment_id);
            return { id: detail.id, removed: input.attachment_id, _summary: `removed receipt from expense` };
        }
    );
}
