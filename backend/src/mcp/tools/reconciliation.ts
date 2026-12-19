import { z } from 'zod';
import {
    adjustmentSuggestion,
    completeReconciliation,
    listLines,
    listLinesPage,
    summarise,
    undoReconciliation,
} from '../../services/reconciliation';
import { accountFromRef, accountRef, assertAccountWritable, isoDay, moneyInput, rupees, type ToolContext } from '../lib';

export function registerReconciliationTools({ userId, token, read, write }: ToolContext) {
    read(
        'get_reconciliation_lines',
        'Statement lines for an account filtered by cleared/uncleared status and optional date range.',
        {
            account: accountRef,
            status: z.enum(['all', 'cleared', 'uncleared']).optional().describe('Default all'),
            from: isoDay.optional(),
            to: isoDay.optional(),
            limit: z.number().int().min(1).max(1000).optional(),
            cursor: z.number().int().positive().optional(),
        },
        async (input: any) => {
            const account = await accountFromRef(userId, input.account);
            const options = { from: input.from, to: input.to, status: input.status ?? 'all', limit: input.limit };
            if (input.cursor !== undefined) {
                return listLinesPage(userId, account.id, { ...options, cursor: input.cursor });
            }
            const lines = await listLines(userId, account.id, options);
            return { account: account.name, lines, count: lines.length };
        }
    );

    read(
        'get_reconciliation_summary',
        'Cleared balance, uncleared count, book balance, and last reconciled date for an account.',
        { account: accountRef },
        async (input: any) => {
            const account = await accountFromRef(userId, input.account);
            return { account: account.name, ...(await summarise(userId, account.id)) };
        }
    );

    read(
        'get_reconciliation_adjustment',
        'Compute the difference between the cleared balance and a bank statement balance.',
        {
            account: accountRef,
            statement_balance: moneyInput.describe('Ending balance shown on the bank statement, in rupees'),
        },
        async (input: any) => {
            const account = await accountFromRef(userId, input.account);
            return adjustmentSuggestion(userId, account.id, String(input.statement_balance));
        }
    );

    write(
        'complete_reconciliation',
        'Mark selected transaction splits for an account as reconciled/cleared against a statement balance.',
        {
            account: accountRef,
            split_ids: z.array(z.number().int().positive()).min(1).max(1000),
            statement_balance: moneyInput.optional(),
            allow_re_reconcile: z.boolean().optional(),
        },
        async (input: any) => {
            const account = await accountFromRef(userId, input.account, undefined, { write: true });
            assertAccountWritable(token, account.id, account.name);
            const result = await completeReconciliation(
                userId,
                account.id,
                input.split_ids,
                input.statement_balance !== undefined ? String(input.statement_balance) : undefined,
                { allowReReconcile: input.allow_re_reconcile },
            );
            return { ...result, _summary: `reconciled ${input.split_ids.length} line(s) on ${account.name}` };
        }
    );

    write(
        'undo_reconciliation',
        'Unmark previously reconciled splits on an account so they become uncleared again.',
        {
            account: accountRef,
            split_ids: z.array(z.number().int().positive()).min(1).max(1000),
        },
        async (input: any) => {
            const account = await accountFromRef(userId, input.account, undefined, { write: true });
            assertAccountWritable(token, account.id, account.name);
            const result = await undoReconciliation(userId, account.id, input.split_ids);
            return { ...result, _summary: `unreconciled ${input.split_ids.length} line(s) on ${account.name}` };
        }
    );
}
void rupees;
