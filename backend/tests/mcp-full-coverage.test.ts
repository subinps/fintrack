import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { mcpToolCatalog } from '../src/mcp/server';
import { DRAFT_DENIED_TOOLS, draftDenial } from '../src/mcp/lib';
import type { AuthenticatedToken } from '../src/services/tokens';
import {
    api,
    BASE_URL,
    chartOfAccounts,
    createUser,
    env as harnessEnv,
    prisma,
    startServer,
    stopServer,
    type TestUser,
} from './harness';

let userA: TestUser;
let userB: TestUser;
let directTokenA: string;
let draftTokenA: string;
let directTokenB: string;

const VALID_PNG_BASE64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

async function connect(token: string) {
    const transport = new StreamableHTTPClientTransport(new URL(`${BASE_URL}/mcp`), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
    });
    const client = new Client({ name: 'fynd-mcp-coverage-test', version: '1.0.0' }, { capabilities: {} });
    await client.connect(transport);
    return {
        client,
        call: async (name: string, args: Record<string, unknown> = {}) => {
            const res = await client.callTool({ name, arguments: args });
            const part = (res.content as Array<{ type: string; text?: string }>)?.find((p) => p.type === 'text');
            let parsed: Record<string, any> = {};
            if (part?.text) {
                try {
                    parsed = JSON.parse(part.text);
                } catch {
                    parsed = { error: part.text };
                }
            }
            return { isError: Boolean(res.isError), data: parsed };
        },
        close: () => client.close().catch(() => undefined),
    };
}

async function issueToken(owner: TestUser, writeMode: 'DRAFT' | 'DIRECT', name: string): Promise<string> {
    const stepUp = await api<{ stepUpToken: string }>('/api/auth/step-up', {
        method: 'POST',
        token: owner.token,
        body: { password: owner.password, action: 'mcp.token_create' },
    });
    assert.equal(stepUp.status, 200, JSON.stringify(stepUp.body));
    const res = await api<{ data: { token: string } }>('/api/mcp/tokens', {
        method: 'POST',
        token: owner.token,
        headers: { 'x-step-up': stepUp.body.stepUpToken },
        body: { name, scopes: ['read', 'write:transactions'], writeMode },
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.data.token;
}

before(async () => {
    harnessEnv.PUBLIC_URL = '';
    harnessEnv.ALLOWED_HOSTS = 'ledger.example.com,mcp.example.com';
    await startServer();
    userA = await createUser('mcp-cov-a');
    userB = await createUser('mcp-cov-b');
    await chartOfAccounts(userA);
    await chartOfAccounts(userB);
    directTokenA = await issueToken(userA, 'DIRECT', 'cov-direct-a');
    draftTokenA = await issueToken(userA, 'DRAFT', 'cov-draft-a');
    directTokenB = await issueToken(userB, 'DIRECT', 'cov-direct-b');
});

after(async () => {
    delete harnessEnv.PUBLIC_URL;
    delete harnessEnv.ALLOWED_HOSTS;
    await stopServer();
});

describe('MCP full-feature catalog & security boundaries', () => {
    it('exposes every new feature domain in mcpToolCatalog and excludes privileged/secret surfaces', () => {
        const names = new Set(mcpToolCatalog().map((entry) => entry.name));
        assert.ok(names.size >= 130, `expected >= 130 MCP tools, got ${names.size}`);

        const expected = [
            // Transactions
            'approve_draft', 'restore_transaction', 'get_transaction_history', 'list_transaction_tags',
            'list_transaction_sources', 'list_posting_days',
            // Attachments
            'get_attachment_usage', 'list_attachments', 'get_attachment', 'upload_attachment',
            'rename_attachment', 'delete_attachment',
            // Shared splits
            'list_split_invites', 'invite_to_shared_group', 'respond_to_split_invite', 'update_shared_group',
            'delete_shared_group', 'restore_shared_group', 'add_split_member', 'update_split_member',
            'set_split_member_account', 'remove_split_member', 'set_split_post_account', 'delete_shared_expense',
            'respond_to_split_expense', 'post_shared_expense_to_books', 'post_split_settlement_to_books',
            'apply_cross_net_settlement', 'post_split_adjustment_to_books', 'attach_receipts_to_split_expense',
            'remove_receipt_from_split_expense',
            // Reconciliation
            'get_reconciliation_lines', 'get_reconciliation_summary', 'get_reconciliation_adjustment',
            'complete_reconciliation', 'undo_reconciliation',
            // Imports, rules & views
            'preview_statement_import', 'commit_statement_import', 'import_accounts_file',
            'list_import_rules', 'create_import_rule', 'update_import_rule', 'delete_import_rule',
            'test_import_rule', 'list_saved_views', 'create_saved_view', 'update_saved_view', 'delete_saved_view',
            // Automations
            'list_automations', 'get_automation', 'get_automation_templates', 'get_automation_settings',
            'update_automation_settings', 'eval_finscript', 'create_automation', 'update_automation',
            'delete_automation', 'run_automation_now', 'list_automation_runs',
            // Notifications
            'list_notifications', 'get_unread_notification_count', 'get_notification_preferences',
            'update_notification_preferences', 'mark_notification_read', 'mark_all_notifications_read',
            'delete_notification', 'clear_notifications',
            // Accounts / Debts / Budgets / Recurring / Reports & Profile
            'archive_account', 'restore_account', 'get_account_ledger', 'update_category', 'delete_category',
            'list_credit_cards', 'update_loan_terms', 'lookup_market_price', 'search_market_symbols', 'batch_market_prices',
            'skip_next_recurring', 'create_recurring_from_transaction', 'update_recurring_occurrence', 'retry_recurring_occurrence',
            'list_budget_templates', 'check_budget_plan_warnings', 'acknowledge_budget_warning',
            'get_budget_weekly', 'set_budget_weekly',
            'snapshot_net_worth', 'get_analytics_overview', 'get_income_expense_analytics', 'get_bank_cashflow',
            'get_liability_cycles', 'get_tax_profile', 'update_tax_profile', 'capital_gains_statement',
            'get_user_profile', 'update_user_preferences', 'get_storage_status',
        ];
        for (const tool of expected) {
            assert.ok(names.has(tool), `missing MCP tool: ${tool}`);
        }

        // Security boundary: never expose admin, auth credentials/OTP/deletion, token creation, storage secrets, or BYOK keys
        const forbidden = [
            'delete_account', 'change_password', 'reset_data', 'create_mcp_token',
            'save_storage_credentials', 'save_ai_key', 'admin_list_users', 'admin_impersonate',
        ];
        for (const tool of forbidden) {
            assert.equal(names.has(tool), false, `forbidden tool leaked: ${tool}`);
        }
    });

    it('denies destructive and posted-data-mutating tools for DRAFT tokens', () => {
        const draftToken: AuthenticatedToken = {
            id: 'tok-draft',
            userId: 'u1',
            name: 'draft',
            scopes: ['read', 'write:transactions'],
            writeMode: 'DRAFT',
            accountAllowList: [],
            auditEnabled: true,
        };
        for (const tool of [
            'approve_draft', 'restore_transaction', 'delete_attachment', 'complete_reconciliation',
            'undo_reconciliation', 'commit_statement_import', 'import_accounts_file',
            'create_automation', 'update_automation', 'delete_automation', 'run_automation_now',
            'update_automation_settings', 'clear_notifications', 'delete_notification',
            'update_tax_profile', 'update_user_preferences', 'post_shared_expense_to_books',
        ]) {
            assert.ok(DRAFT_DENIED_TOOLS.has(tool), `${tool} missing from DRAFT_DENIED_TOOLS`);
            assert.ok(draftDenial(draftToken, tool, {}), `${tool} should be denied for DRAFT`);
        }
        assert.ok(draftDenial(draftToken, 'update_shared_group', { posting: 'AUTO' }));
        assert.ok(draftDenial(draftToken, 'add_shared_expense', { post_mine: true }));
        // Safe draft operations remain permitted
        assert.equal(draftDenial(draftToken, 'upload_attachment', {}), null);
        assert.equal(draftDenial(draftToken, 'rename_attachment', {}), null);
        assert.equal(draftDenial(draftToken, 'update_shared_group', { name: 'Trip' }), null);
    });
});

describe('MCP end-to-end tool execution', () => {
    it('supports draft approval, history, tags, sources, posting days, and void/restore', async () => {
        const draft = await connect(draftTokenA);
        const direct = await connect(directTokenA);
        try {
            const added = await draft.call('quick_add_expense', {
                amount: 125,
                description: 'MCP coverage coffee',
                category: 'Food',
            });
            assert.equal(added.isError, false, JSON.stringify(added.data));
            const txId = added.data.id as number;
            assert.equal(added.data.status, 'DRAFT');

            const deniedApprove = await draft.call('approve_draft', { id: txId });
            assert.equal(deniedApprove.isError, true);
            assert.equal(deniedApprove.data.code, 'WRITE_MODE_DENIED');

            const approved = await direct.call('approve_draft', { id: txId });
            assert.equal(approved.isError, false, JSON.stringify(approved.data));
            assert.equal(approved.data.status, 'COMPLETED');

            const hist = await direct.call('get_transaction_history', { id: txId });
            assert.equal(hist.isError, false, JSON.stringify(hist.data));
            assert.ok(hist.data.count >= 1);

            const voided = await direct.call('delete_transaction', { id: txId });
            assert.equal(voided.isError, false, JSON.stringify(voided.data));

            const restored = await direct.call('restore_transaction', { id: txId });
            assert.equal(restored.isError, false, JSON.stringify(restored.data));

            const tags = await direct.call('list_transaction_tags');
            assert.equal(tags.isError, false);
            assert.ok(Array.isArray(tags.data.tags));

            const sources = await direct.call('list_transaction_sources');
            assert.equal(sources.isError, false);
            assert.ok(Array.isArray(sources.data.sources));

            const days = await direct.call('list_posting_days');
            assert.equal(days.isError, false);
            assert.ok(Array.isArray(days.data.days));
        } finally {
            await draft.close();
            await direct.close();
        }
    });

    it('uploads, retrieves, rejects bad magic bytes, renames, attaches to split, and deletes receipts', async () => {
        const clientA = await connect(directTokenA);
        const clientB = await connect(directTokenB);
        try {
            // Reject spoofed file content
            const bad = await clientA.call('upload_attachment', {
                filename: 'fake.png',
                content_base64: Buffer.from('not a png at all').toString('base64'),
                mime_type: 'image/png',
            });
            assert.equal(bad.isError, true);

            const uploaded = await clientA.call('upload_attachment', {
                filename: 'receipt.png',
                content_base64: VALID_PNG_BASE64,
                mime_type: 'image/png',
            });
            assert.equal(uploaded.isError, false, JSON.stringify(uploaded.data));
            const attId = uploaded.data.id as string;

            const fetched = await clientA.call('get_attachment', { id: attId, include_base64: true });
            assert.equal(fetched.isError, false, JSON.stringify(fetched.data));
            assert.equal(fetched.data.content_base64, VALID_PNG_BASE64);

            const renamed = await clientA.call('rename_attachment', { id: attId, filename: 'coffee-receipt.png' });
            assert.equal(renamed.isError, false, JSON.stringify(renamed.data));
            assert.equal(renamed.data.filename, 'coffee-receipt.png');

            const usage = await clientA.call('get_attachment_usage');
            assert.equal(usage.isError, false, JSON.stringify(usage.data));
            assert.ok(usage.data.usedBytes >= 67);

            // Split group + invite + accept + attach receipt + remove receipt
            const group = await clientA.call('create_shared_group', {
                name: 'MCP Trip',
                members: ['Friend'],
                posting: 'DRAFT',
            });
            assert.equal(group.isError, false, JSON.stringify(group.data));
            const groupId = group.data.id as string;

            const invited = await clientA.call('invite_to_shared_group', {
                group: groupId,
                email: userB.email,
                name: 'User B',
            });
            assert.equal(invited.isError, false, JSON.stringify(invited.data));

            const invitesB = await clientB.call('list_split_invites');
            assert.equal(invitesB.isError, false, JSON.stringify(invitesB.data));
            const myInvite = (invitesB.data as Array<{ memberId: string; groupId: string }>).find(
                (i) => i.groupId === groupId,
            );
            assert.ok(myInvite, `expected invite for ${groupId}, got ${JSON.stringify(invitesB.data)}`);

            const accepted = await clientB.call('respond_to_split_invite', {
                group_id: groupId,
                accept: true,
            });
            assert.equal(accepted.isError, false, JSON.stringify(accepted.data));

            const grpDetail = await clientA.call('get_shared_group', { group: groupId });
            assert.equal(grpDetail.isError, false, JSON.stringify(grpDetail.data));
            const memberNames = (grpDetail.data.members as Array<{ name: string; isMe: boolean }>);
            const meName = memberNames.find((m) => m.isMe)!.name;
            const otherName = memberNames.find((m) => !m.isMe && m.name !== 'Friend')!.name;

            const exp = await clientA.call('add_shared_expense', {
                group: groupId,
                description: 'Shared Dinner',
                amount: 600,
                paid_by: meName,
                split_with: [meName, otherName],
                category_account: 'Food',
            });
            assert.equal(exp.isError, false, JSON.stringify(exp.data));
            const expenseId = exp.data.id as string;

            const attached = await clientA.call('attach_receipts_to_split_expense', {
                group: groupId,
                expense_id: expenseId,
                attachment_ids: [attId],
            });
            assert.equal(attached.isError, false, JSON.stringify(attached.data));

            const removed = await clientA.call('remove_receipt_from_split_expense', {
                group: groupId,
                expense_id: expenseId,
                attachment_id: attId,
            });
            assert.equal(removed.isError, false, JSON.stringify(removed.data));

            const deleted = await clientA.call('delete_attachment', { id: attId });
            assert.equal(deleted.isError, false, JSON.stringify(deleted.data));
        } finally {
            await clientA.close();
            await clientB.close();
        }
    });

    it('covers imports, rules, saved views, reconciliation, automations, notifications, tax, profile, and storage status', async () => {
        const client = await connect(directTokenA);
        try {
            // Preview CSV import & account import
            const preview = await client.call('preview_statement_import', {
                account: 'HDFC Bank',
                filename: 'stmt.csv',
                csv_text: 'Date,Description,Amount\n2026-12-01,Swiggy Lunch,-450.00\n',
            });
            assert.equal(preview.isError, false, JSON.stringify(preview.data));
            assert.equal(preview.data.totalRows, 1);

            const impAcc = await client.call('import_accounts_file', {
                filename: 'accounts.csv',
                csv_text: 'Name,Type\nMCP Imported Wallet,Asset\n',
            });
            assert.equal(impAcc.isError, false, JSON.stringify(impAcc.data));
            assert.equal(impAcc.data.created, 1);

            // Import rule lifecycle
            const rule = await client.call('create_import_rule', {
                name: 'Swiggy Food',
                match_type: 'CONTAINS',
                pattern: 'Swiggy',
                account: 'Food',
            });
            assert.equal(rule.isError, false, JSON.stringify(rule.data));
            const tested = await client.call('test_import_rule', { description: 'SWIGGY ORDER 123' });
            assert.equal(tested.isError, false, JSON.stringify(tested.data));
            assert.ok(tested.data.match);
            const delRule = await client.call('delete_import_rule', { id: rule.data.id });
            assert.equal(delRule.isError, false);

            // Saved view lifecycle
            const view = await client.call('create_saved_view', {
                name: 'Coffee Filter',
                filters: { search: 'coffee' },
            });
            assert.equal(view.isError, false, JSON.stringify(view.data));
            const updView = await client.call('update_saved_view', { id: view.data.id, name: 'Coffee Only' });
            assert.equal(updView.isError, false);
            const delView = await client.call('delete_saved_view', { id: view.data.id });
            assert.equal(delView.isError, false);

            // Reconciliation read
            const recSum = await client.call('get_reconciliation_summary', { account: 'HDFC Bank' });
            assert.equal(recSum.isError, false, JSON.stringify(recSum.data));

            // Automations lifecycle
            const templates = await client.call('get_automation_templates');
            assert.equal(templates.isError, false);
            const evalRes = await client.call('eval_finscript', {
                script: '#finScript\nlog("hello from mcp")',
            });
            assert.equal(evalRes.isError, false, JSON.stringify(evalRes.data));
            const auto = await client.call('create_automation', {
                name: 'MCP Log Test',
                script: '#finScript\nlog("ok")',
                trigger_type: 'MANUAL',
            });
            assert.equal(auto.isError, false, JSON.stringify(auto.data));
            const delAuto = await client.call('delete_automation', { id: auto.data.id });
            assert.equal(delAuto.isError, false);

            // Notifications
            const unread = await client.call('get_unread_notification_count');
            assert.equal(unread.isError, false);
            const prefs = await client.call('get_notification_preferences');
            assert.equal(prefs.isError, false);

            // Tax, profile, storage status
            const taxProf = await client.call('get_tax_profile');
            assert.equal(taxProf.isError, false);
            const prof = await client.call('get_user_profile');
            assert.equal(prof.isError, false, JSON.stringify(prof.data));
            assert.equal(prof.data.password, undefined);
            const storage = await client.call('get_storage_status');
            assert.equal(storage.isError, false, JSON.stringify(storage.data));
            assert.equal(storage.data.credentials, undefined);

            const accDb = await prisma.account.findFirst({ where: { userId: userA.id, name: 'MCP Imported Wallet' } });
            assert.ok(accDb);
        } finally {
            await client.close();
        }
    });
});
