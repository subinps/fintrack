import { ApiError } from './ledger';
import * as ledger from './ledger';
import * as budgets from './budgets';
import * as budgetPlans from './budgetPlans';
import * as recurring from './recurring';
import * as splits from './splits';
import * as finance from './finance';
import * as imports from './imports';
import * as attachments from './attachments';
import * as automations from './automations';
import * as extra from './extra';
import { Db, load, mutate } from './store';

ledger.registerLedgerEventListener(automations.emitLocalAutomationEvent);

export interface LocalRequest {
    method: string;
    url: string;
    body: unknown;
}

export interface LocalResponse {
    status: number;
    data: unknown;
}

interface Context {
    query: URLSearchParams;
    body: Record<string, unknown>;
    rawBody: unknown;
    params: string[];
    /** Lower-cased request headers (Idempotency-Key arrives here in local mode). */
    headers: Record<string, string>;
}

type Handler = (context: Context) => unknown | Promise<unknown>;

function isFormDataLike(value: unknown): boolean {
    if (!value || typeof value !== 'object') return false;
    if (typeof FormData !== 'undefined' && value instanceof FormData) return true;
    const rec = value as { _parts?: unknown; getParts?: unknown; append?: unknown };
    return Array.isArray(rec._parts) || typeof rec.getParts === 'function';
}

function extractMultipartFields(payload: unknown): Record<string, unknown> {
    if (!payload || typeof payload !== 'object') return {};
    const fields: Record<string, unknown> = {};
    const rec = payload as {
        _parts?: [string, unknown][];
        getParts?: () => Array<{ fieldName?: string; name?: string; string?: string; uri?: string; type?: string }>;
        forEach?: (cb: (val: unknown, key: string) => void) => void;
    };

    if (Array.isArray(rec._parts)) {
        for (const [key, val] of rec._parts) {
            if (typeof key === 'string') fields[key] = val;
        }
        return fields;
    }

    if (typeof rec.forEach === 'function') {
        rec.forEach((val, key) => {
            fields[key] = val;
        });
        return fields;
    }

    return fields;
}

function body(text: unknown): Record<string, unknown> {
    if (!text) return {};
    if (typeof text === 'string') {
        try {
            return JSON.parse(text) as Record<string, unknown>;
        } catch {
            return {};
        }
    }
    if (isFormDataLike(text)) return extractMultipartFields(text);
    if (typeof text === 'object') return text as Record<string, unknown>;
    return {};
}

function numberParam(value: string | null, fallback?: number): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) && value !== null && value !== '' ? parsed : (fallback as number);
}

const routes: { method: string; pattern: RegExp; handler: Handler }[] = [];
const record = (method: string, pattern: string, handler: Handler) => {
    const withGroups = pattern.replace(/\[\^\/\]\+/g, '([^/]+)');
    routes.push({ method, pattern: new RegExp(`^${withGroups}$`), handler });
};
const get = (pattern: string, handler: Handler) => record('get', pattern, handler);
const post = (pattern: string, handler: Handler) => record('post', pattern, handler);
const put = (pattern: string, handler: Handler) => record('put', pattern, handler);
const patch = (pattern: string, handler: Handler) => record('patch', pattern, handler);
const del = (pattern: string, handler: Handler) => record('delete', pattern, handler);

// --- profile and session ---------------------------------------------------
get('/auth/me', () => extra.currentUser());
get('/auth/sessions', () => [
    {
        id: 'local-device',
        device: 'This device',
        ip: 'Stored on this device',
        lastActive: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        isCurrent: true,
    },
]);
const noPassword = (): never => {
    throw new ApiError(501, 'Passwords are managed by a fynd.money server. This device has no password to change.');
};
post('/auth/change-password', noPassword);
post('/auth/forgot-password', noPassword);
post('/auth/resend-verification', noPassword);
const oneDevice = (): never => {
    throw new ApiError(501, 'This device is your only session in local mode. Signing other devices out needs a fynd.money server.');
};
del('/auth/sessions/[^/]+', oneDevice);
del('/auth/sessions/others', oneDevice);
post('/auth/reset-data', () => extra.resetData());
put('/auth/me', ({ body: input }) => extra.setLocalName(String(input.name ?? '')));
patch('/auth/me', ({ body: input }) => extra.setLocalName(String(input.name ?? '')));
del('/auth/delete-account', () => extra.resetData());
post('/auth/logout', () => ({ success: true }));
const offlineSignIn = (): never => {
    throw new ApiError(400, 'This device is in local mode. Tap "Use offline" to open your local ledger.');
};
post('/auth/login', offlineSignIn);
post('/auth/register', offlineSignIn);

// --- health ----------------------------------------------------------------
get('/health', () => ({ ok: true, mode: 'local' }));
get('/health/live', () => ({ ok: true, mode: 'local' }));
get('/health/ready', () => ({ ok: true, mode: 'local' }));

// --- accounts --------------------------------------------------------------
get('/accounts', () => ledger.listAccounts());
post('/accounts', ({ body: input }) => ledger.createAccount(input));
get('/accounts/[^/]+/ledger', ({ params, query }) => ledger.accountLedger(Number(params[1]), { startDate: query.get('startDate') ?? undefined, endDate: query.get('endDate') ?? undefined }));
get('/accounts/[^/]+/export', ({ params }) => ledger.exportAccountCsv(Number(params[1])));
patch('/accounts/[^/]+/price', ({ params, body: input }) => ledger.updateAccountPrice(Number(params[1]), Number(input.price)));
get('/accounts/[^/]+', ({ params }) => ledger.getAccount(Number(params[1])));
put('/accounts/[^/]+', ({ params, body: input }) => ledger.updateAccount(Number(params[1]), input));
patch('/accounts/[^/]+', ({ params, body: input }) => ledger.updateAccount(Number(params[1]), input));
del('/accounts/[^/]+', ({ params, body: input }) => ledger.deleteAccount(Number(params[1]), input));
post('/accounts/[^/]+/archive', ({ params }) => ledger.archiveAccount(Number(params[1])));
post('/accounts/[^/]+/hard-delete/send-otp', () => {
    throw new ApiError(400, 'Local mode has no email OTP - type the account name to confirm permanent deletion.', 'LOCAL_MODE_NO_OTP');
});

// --- categories ------------------------------------------------------------
const categories = () => ledger.listCategories();
get('/categories', categories);
get('/settings/categories', categories);
post('/categories', ({ body: input }) => ledger.createCategory(input));
post('/settings/categories', ({ body: input }) => ledger.createCategory(input));
patch('/categories/[^/]+', ({ params, body: input }) => ledger.updateCategory(Number(params[1]), input));
patch('/settings/categories/[^/]+', ({ params, body: input }) => ledger.updateCategory(Number(params[1]), input));
del('/categories/[^/]+', ({ params }) => ledger.deleteCategory(Number(params[1])));
del('/settings/categories/[^/]+', ({ params }) => ledger.deleteCategory(Number(params[1])));

// --- transactions ----------------------------------------------------------
get('/transactions', ({ query }) =>
    ledger.listTransactions({
        status: query.get('status') ?? 'COMPLETED',
        limit: numberParam(query.get('limit'), 50),
        tag: query.get('tag') ?? undefined,
        source: query.get('source') ?? undefined,
        cursor: query.get('cursor') ?? undefined,
        accountId: query.get('accountId') ? Number(query.get('accountId')) : undefined,
        q: query.get('q') ?? undefined,
        startDate: query.get('startDate') ?? undefined,
        endDate: query.get('endDate') ?? undefined,
    }),
);
post('/transactions', ({ body: input, headers }) =>
    ledger.createTransaction({
        ...input,
        idempotencyKey: input.idempotencyKey ?? headers['idempotency-key'],
    }),
);
get('/transactions/tags', () => ledger.listTransactionTags());
get('/transactions/dates', () => ledger.transactionDates());
get('/transactions/sources', () => ledger.listTransactionSources());
get('/transactions/drafts', () => ledger.listTransactionDrafts());
post('/transactions/bulk', ({ body: input }) => ledger.bulkTransactionAction(input));
get('/transactions/[^/]+/history', ({ params }) => ledger.transactionHistory(Number(params[1])));
put('/transactions/[^/]+/approve', ({ params }) => ledger.approveTransaction(Number(params[1])));
post('/transactions/[^/]+/restore', ({ params }) => ledger.restoreTransaction(Number(params[1])));
post('/transactions/[^/]+/void', ({ params }) => ledger.voidTransaction(Number(params[1])));
get('/transactions/[^/]+', ({ params }) => ledger.getTransaction(Number(params[1])));
put('/transactions/[^/]+', ({ params, body: input }) => ledger.updateTransaction(Number(params[1]), input));
patch('/transactions/[^/]+', ({ params, body: input }) => ledger.updateTransaction(Number(params[1]), input));
del('/transactions/[^/]+', ({ params }) => ledger.voidTransaction(Number(params[1])));

// --- analytics -------------------------------------------------------------
get('/analytics/net-worth-history', () => ledger.netWorthHistory());
get('/analytics/balance-history/[^/]+', ({ params, query }) => ledger.balanceHistory(Number(params[1]), query.get('period') === 'month' ? 'month' : 'day'));
get('/networth', () => finance.netWorthSnapshots());
post('/networth/recompute', () => finance.netWorthSnapshots());

// --- budgets ---------------------------------------------------------------
const budgetList = async () => ({ data: await budgets.listBudgets() });
const templates = () => ({ data: budgets.BUDGET_TEMPLATES });
get('/budgets/templates', templates);
get('/budgets/summary', async () => ({ data: await budgets.budgetSummary() }));
get('/budgets/safe-to-spend', async () => ({ data: await budgets.safeToSpend() }));
get('/budgets/alerts', async () => ({ data: await budgets.budgetAlerts() }));
post('/budgets/from-template', async ({ body: input }) => ({ data: await budgets.budgetFromTemplate(input) }));
get('/budgets', budgetList);
post('/budgets', async ({ body: input }) => ({ data: await budgets.createBudget(input) }));
post('/budgets/[^/]+/items/copy', async ({ params, body: input }) => ({ data: await budgets.copyBudgetItems(params[1], input) }));
post('/budgets/[^/]+/items', async ({ params, body: input }) => ({ data: await budgets.addBudgetItem(params[1], input) }));
put('/budgets/[^/]+/items/[^/]+', async ({ params, body: input }) => ({ data: await budgets.updateBudgetItem(params[1], params[2], input) }));
patch('/budgets/[^/]+/items/[^/]+', async ({ params, body: input }) => ({ data: await budgets.updateBudgetItem(params[1], params[2], input) }));
del('/budgets/[^/]+/items/[^/]+', async ({ params }) => ({ data: await budgets.deleteBudgetItem(params[1], params[2]) }));
post('/budgets/[^/]+/check-alerts', async ({ params }) => ({ data: await budgets.checkBudgetAlerts(params[1]) }));
get('/budgets/[^/]+', async ({ params }) => ({ data: await budgets.getBudget(params[1]) }));
put('/budgets/[^/]+', async ({ params, body: input }) => ({ data: await budgets.updateBudget(params[1], input) }));
patch('/budgets/[^/]+', async ({ params, body: input }) => ({ data: await budgets.updateBudget(params[1], input) }));
del('/budgets/[^/]+', ({ params }) => budgets.deleteBudget(params[1]));

// --- budget-plans ----------------------------------------------------------
get('/budget-plans/categories', () => budgetPlans.planCategories());
get('/budget-plans/billing/overview', () => budgetPlans.billingOverview());
get('/budget-plans/legacy/summary', () => budgetPlans.legacySummary());
get('/budget-plans', ({ query }) => budgetPlans.listPlans(query.get('month') ?? undefined));
post('/budget-plans', ({ body: input }) => budgetPlans.createPlan(input));
get('/budget-plans/[^/]+/weekly', ({ params, query }) => budgetPlans.listPlanWeeks(params[1], query.get('month') ?? undefined));
put('/budget-plans/[^/]+/weekly/[^/]+', ({ params, body: input }) => budgetPlans.savePlanWeeks(params[1], params[3], input));
post('/budget-plans/[^/]+/warnings/[^/]+/acknowledge', ({ params }) => budgetPlans.acknowledgeWarning(params[1], params[3]));
post('/budget-plans/[^/]+/check-warnings', ({ params }) => budgetPlans.checkPlanWarnings(params[1]));
get('/budget-plans/[^/]+/summary', ({ params }) => budgetPlans.planSummary(params[1]));
put('/budget-plans/[^/]+/lines', ({ params, body: input }) => budgetPlans.savePlanLines(params[1], input));
post('/budget-plans/[^/]+/lines', ({ params, body: input }) => budgetPlans.addPlanLine(params[1], input));
patch('/budget-plans/[^/]+/lines/[^/]+', ({ params, body: input }) => budgetPlans.updatePlanLine(params[1], params[2], input));
del('/budget-plans/[^/]+/lines/[^/]+', ({ params }) => budgetPlans.deletePlanLine(params[1], params[2]));
get('/budget-plans/[^/]+', ({ params }) => budgetPlans.getPlan(params[1]));
patch('/budget-plans/[^/]+', ({ params, body: input }) => budgetPlans.updatePlan(params[1], input));
del('/budget-plans/[^/]+', ({ params }) => budgetPlans.deletePlan(params[1]));

// --- goals -----------------------------------------------------------------
get('/goals', async () => ({ data: await budgets.listGoals() }));
get('/goals/[^/]+', async ({ params }) => ({ data: await budgets.getGoal(params[1]) }));
post('/goals', async ({ body: input }) => ({ data: await budgets.createGoal(input) }));
post('/goals/[^/]+/contribute', async ({ params, body: input }) => ({ data: await budgets.contributeToGoal(params[1], input) }));
post('/goals/[^/]+/auto-contribute', async ({ params, body: input }) => ({ data: await budgets.autoContributeToGoal(params[1], input) }));
put('/goals/[^/]+', async ({ params, body: input }) => ({ data: await budgets.updateGoal(params[1], input) }));
patch('/goals/[^/]+', async ({ params, body: input }) => ({ data: await budgets.updateGoal(params[1], input) }));
del('/goals/[^/]+', ({ params }) => budgets.deleteGoal(params[1]));

// --- recurring -------------------------------------------------------------
get('/recurring/forecast', async ({ query }) => ({ data: await recurring.recurringForecast(numberParam(query.get('days'), 60)) }));
get('/recurring/suggestions', async () => ({ data: await recurring.recurringSuggestions() }));
post('/recurring/preview', async ({ body: input }) => ({ data: await recurring.previewRecurring(input) }));
post('/recurring/estimate', async ({ body: input }) => ({ data: await recurring.estimateRecurring(input) }));
post('/recurring/from-transaction/[^/]+', async ({ params, body: input }) => ({ data: await recurring.ruleFromTransaction(Number(params[2]), input) }));
patch('/recurring/occurrences/[^/]+', async ({ params, body: input }) => ({ data: await recurring.updateRecurringOccurrence(params[1], input) }));
get('/recurring/[^/]+/occurrences', async ({ params }) => ({ data: await recurring.recurringOccurrences(params[1]) }));
post('/recurring/[^/]+/[^/]+', ({ params }) => recurring.recurringAction(params[1], params[2]));
get('/recurring', () => recurring.listRecurring());
post('/recurring', async ({ body: input }) => ({ data: await recurring.createRecurringRule(input) }));
get('/recurring/[^/]+', async ({ params }) => ({ data: await recurring.getRecurringRule(params[1]) }));
put('/recurring/[^/]+', async ({ params, body: input }) => ({ data: await recurring.updateRecurringRule(params[1], input) }));
patch('/recurring/[^/]+', async ({ params, body: input }) => ({ data: await recurring.updateRecurringRule(params[1], input) }));
del('/recurring/[^/]+', ({ params }) => recurring.deleteRecurringRule(params[1]));

// --- split groups ----------------------------------------------------------
// The backend answers these with a { data } envelope and the hooks read
// res.data.data, so the local shapes must match or settlements vanish silently.
get('/splits/invites', () => ({ data: [] }));
post('/splits/invites/[^/]+/respond', () => ({ data: { joined: false } }));
get('/splits/people', async () => ({ data: await splits.personBalances() }));
get('/splits/groups', async () => ({ data: await splits.listGroups() }));
post('/splits/groups', async ({ body: input }) => ({ data: await splits.createGroup(input) }));
post('/splits/groups/[^/]+/members/[^/]+/account', async ({ params, body: input }) => ({ data: await splits.setMemberAccount(params[1], params[2], input) }));
patch('/splits/groups/[^/]+/members/[^/]+', async ({ params, body: input }) => ({ data: await splits.updateMember(params[1], params[2], input) }));
post('/splits/groups/[^/]+/members', async ({ params, body: input }) => ({ data: await splits.addMember(params[1], input) }));
del('/splits/groups/[^/]+/members/[^/]+', async ({ params }) => ({ data: await splits.removeMember(params[1], params[2]) }));
post('/splits/groups/[^/]+/expenses/[^/]+/attachments', async ({ params, body: input }) => ({
    data: await splits.attachExpenseReceipts(params[1], params[2], input),
}));
del('/splits/groups/[^/]+/expenses/[^/]+/attachments/[^/]+', async ({ params }) => ({
    data: await splits.removeExpenseReceipt(params[1], params[2], params[3]),
}));
post('/splits/groups/[^/]+/expenses/[^/]+/post', async ({ params, body: input }) => ({ data: await splits.postShare(params[1], params[2], input) }));
post('/splits/groups/[^/]+/expenses', async ({ params, body: input }) => ({ data: await splits.addExpense(params[1], input) }));
del('/splits/groups/[^/]+/expenses/[^/]+', async ({ params }) => ({ data: await splits.deleteExpense(params[1], params[2]) }));
post('/splits/groups/[^/]+/settlements/[^/]+/post', async ({ params, body: input }) => ({
    data: await splits.postSettlement(params[1], params[2], input),
}));
post('/splits/groups/[^/]+/settlements', async ({ params, body: input }) => ({ data: await splits.addSettlement(params[1], input) }));
get('/splits/groups/[^/]+', async ({ params }) => ({ data: await splits.getGroup(params[1]) }));
patch('/splits/groups/[^/]+', async ({ params, body: input }) => ({ data: await splits.updateGroup(params[1], input) }));
del('/splits/groups/[^/]+', async ({ params }) => ({ data: await splits.deleteGroup(params[1]) }));
get('/splits', async () => ({ data: await splits.listGroups() }));

// --- reports ---------------------------------------------------------------
get('/reports/pnl', ({ query }) => finance.profitAndLoss(query.get('from') ?? '', query.get('to') ?? '', query.get('compare') === 'true'));
get('/reports/balance-sheet', ({ query }) => finance.balanceSheet(query.get('asOf') ?? new Date().toISOString().slice(0, 10)));
get('/reports/cash-flow', ({ query }) => finance.cashFlow(query.get('from') ?? '', query.get('to') ?? ''));
get('/reports/trial-balance', ({ query }) => finance.trialBalance(query.get('asOf') ?? new Date().toISOString().slice(0, 10)));
post('/reports/export-csv', ({ body: input }) => finance.exportReportCsv(input));
get('/chart-of-accounts', () => extra.chartOfAccounts());

// --- tax, insights, search -------------------------------------------------
get('/tax/profile', () => finance.getTaxProfile());
get('/tax/summary', () => finance.taxSummary());
get('/tax/capital-gains', ({ query }) => finance.capitalGainsStatement(query.get('from') ?? undefined, query.get('to') ?? undefined));
put('/tax/profile', ({ body: input }) => finance.updateTaxProfile(input));
get('/tax', () => finance.taxSummary());
get('/insights/digest', () => finance.digest());
get('/insights/search', ({ query }) => finance.search(query.get('q') ?? ''));
get('/insights', () => finance.insights());
get('/search', ({ query }) => finance.search(query.get('q') ?? ''));

// --- investments, loans ----------------------------------------------------
get('/investments/analytics', () => finance.portfolioAnalytics());
get('/networth/timeline', ({ query }) => finance.netWorthTimeline(Number(query.get('months') ?? 12)));
get('/networth/breakdown', ({ query }) => finance.netWorthBreakdown(query.get('date') ?? undefined));
post('/investments/[^/]+/price', ({ params, body: input }) => ledger.updateAccountPrice(Number(params[1]), Number(input.price)));
get('/loans/cards', () => finance.listCards());
get('/loans/[^/]+/schedule', ({ params, query }) => finance.loanSchedule(Number(params[1]), Number(query.get('extra') ?? 0)));
get('/loans', () => finance.listLoans());
patch('/loans/[^/]+', ({ params, body: input }) => finance.updateLoanTerms(Number(params[1]), input));
put('/loans/[^/]+', ({ params, body: input }) => finance.updateLoanTerms(Number(params[1]), input));

// --- reconciliation --------------------------------------------------------
get('/reconciliation/[^/]+/lines', ({ params, query }) => finance.reconcileLines(Number(params[1]), (query.get('status') as 'all' | 'cleared' | 'uncleared') ?? 'all'));
get('/reconciliation/[^/]+/summary', ({ params }) => finance.reconcileSummary(Number(params[1])));
get('/reconciliation/[^/]+/adjustment', ({ params, query }) => finance.reconcileAdjustment(Number(params[1]), query.get('statementBalance') ?? undefined));
post('/reconciliation/[^/]+/complete', ({ params, body: input }) => finance.completeReconcile(Number(params[1]), input));
post('/reconciliation/[^/]+/undo', ({ params, body: input }) => finance.undoReconcile(Number(params[1]), input));

// --- imports ---------------------------------------------------------------
post('/import/accounts', async ({ body: input, rawBody }) => {
    const fields = isFormDataLike(rawBody) ? extractMultipartFields(rawBody) : input;
    const upload = fields.file ?? input.file ?? rawBody ?? input;
    return imports.importAccounts(upload);
});

post('/import/preview', async ({ body: input, rawBody }) => {
    const fields = isFormDataLike(rawBody) ? extractMultipartFields(rawBody) : input;
    const accountId = Number(fields.accountId ?? input.accountId);
    const upload = fields.file ?? input.file ?? rawBody ?? input;
    return imports.previewImport(accountId, upload);
});
post('/import/commit', ({ body: input }) => {
    const request = body(input);
    return imports.commitImport(Number(request.accountId), (request.rows ?? []) as { date: string; description: string; amount: string }[]);
});
post('/import/rules/test', ({ body: input }) => imports.testImportRules(input));
get('/import/rules', () => imports.listImportRules());
post('/import/rules', ({ body: input }) => imports.createImportRule(input));
put('/import/rules/[^/]+', ({ params, body: input }) => imports.updateImportRule(params[1], input));
patch('/import/rules/[^/]+', ({ params, body: input }) => imports.updateImportRule(params[1], input));
del('/import/rules/[^/]+', ({ params }) => imports.deleteImportRule(params[1]));
get('/import/views', () => imports.listImportViews());
post('/import/views', ({ body: input }) => imports.createImportView(input));
patch('/import/views/[^/]+', ({ params, body: input }) => imports.updateImportView(params[1], input));
del('/import/views/[^/]+', ({ params }) => imports.deleteImportView(params[1]));

// --- notifications ---------------------------------------------------------
get('/notifications/push-status', () => ({
    tokenCount: 0,
    activeTokenCount: 0,
    latestError: null,
    lastSentAt: null,
    pushEnabled: false,
    hasToken: false,
    local: true,
}));
get('/notifications', () => finance.listNotifications());
get('/notifications/unread-count', () => finance.unreadNotificationCount());
get('/notifications/preferences', () => finance.getPushPreferences());
put('/notifications/preferences', ({ body: input }) => finance.updatePushPreferences(body(input)));
post('/notifications/push-token', () => ({ ok: true, local: true }));
del('/notifications/push-token', () => ({ ok: true, local: true }));
post('/notifications/test-push', () => ({ tokens: 1, sent: 1, failed: 0, local: true }));
post('/notifications/read', () => finance.markAllNotificationsRead());
post('/notifications/[^/]+/read', ({ params }) => finance.markNotificationRead(Number(params[1])));
del('/notifications/[^/]+', ({ params }) => finance.deleteNotification(Number(params[1])));
del('/notifications', () => finance.clearNotifications());

// --- price -----------------------------------------------------------------
get('/price/lookup/[^/]+', ({ params }) => ledger.lookupSymbol(decodeURIComponent(params[1])));
get('/price/batch', ({ query }) => ledger.pricesFor((query.get('symbols') ?? '').split(',').filter(Boolean)));
post('/price/batch', ({ body: input }) => {
    const request = body(input);
    return ledger.pricesFor(((request.symbols ?? []) as string[]).map(String));
});
get('/price/search', async ({ query }) => {
    const text = query.get('q') ?? '';
    return { query: text.trim(), results: await ledger.searchTickers(text) };
});
get('/price/[^/]+', async ({ params }) => (await ledger.pricesFor([decodeURIComponent(params[1])]))[0]);
post('/price/[^/]+', ({ params, body: input }) => ledger.setManualPrice(decodeURIComponent(params[1]), Number(body(input).price)));

// --- billing (Local Mode is always free, never paywalled) ------------------
get('/billing/status', () => ({
    data: {
        billingEnabled: false,
        hasCloudAccess: true,
        status: 'LOCAL',
        priceInr: 89,
        trialDays: 30,
        trialEndsAt: null,
        trialDaysLeft: 0,
        currentPeriodEnd: null,
        provider: null,
        razorpayConfigured: false,
        canSubscribeWeb: false,
    },
}));

// --- data portability ------------------------------------------------------
get('/user/export', () => extra.exportData());
post('/user/import', async ({ body: input, rawBody }) => {
    if (isFormDataLike(rawBody)) {
        const fields = extractMultipartFields(rawBody);
        const upload = fields.file;
        const { text } = await imports.readUpload(upload);
        try {
            return extra.importData(JSON.parse(text) as Record<string, unknown>);
        } catch (error) {
            if (error instanceof SyntaxError) throw new ApiError(400, 'That file is not valid JSON');
            throw error;
        }
    }
    return extra.importData(input);
});

// --- server-only surfaces --------------------------------------------------
get('/mcp/tokens', () => extra.serverOnly('MCP tokens'));
get('/mcp/audit', () => extra.serverOnly('The MCP call log'));
del('/mcp/audit', () => extra.serverOnly('The MCP call log'));
get('/mcp/settings', () => extra.serverOnly('MCP settings'));
patch('/mcp/settings', () => extra.serverOnly('MCP settings'));
get('/mcp/setup', () => extra.serverOnly('MCP access'));
post('/mcp/tokens', () => extra.serverOnly('MCP tokens'));
patch('/mcp/tokens/[^/]+', () => extra.serverOnly('MCP tokens'));
del('/mcp/tokens/[^/]+', () => extra.serverOnly('MCP tokens'));
get('/ai/settings', () => ({ data: null }));
put('/ai/settings', ({ body: input }) => ({ data: input }));
get('/attachments/usage', () => attachments.attachmentUsage());
get('/attachments', ({ query }) =>
    attachments.listAttachments({
        unlinked: query.get('unlinked') === '1',
        transactionId: query.get('transactionId') ? Number(query.get('transactionId')) : undefined,
        limit: query.get('limit') ? Number(query.get('limit')) : undefined,
    }),
);
post('/attachments', async ({ body: input, rawBody }) => {
    const fields = isFormDataLike(rawBody) ? extractMultipartFields(rawBody) : input;
    const file = (fields.file ?? input.file ?? fields) as attachments.LocalFileUpload;
    const rawTxId = fields.transactionId ?? input.transactionId;
    const transactionId = rawTxId != null && rawTxId !== '' ? Number(rawTxId) : null;
    return attachments.uploadAttachment(file, { transactionId });
});
patch('/attachments/[^/]+', ({ params, body: input }) =>
    attachments.updateAttachment(params[1], {
        filename: typeof input.filename === 'string' ? input.filename : undefined,
        transactionId: input.transactionId === null ? null : input.transactionId !== undefined ? Number(input.transactionId) : undefined,
    }),
);
del('/attachments/[^/]+', ({ params }) => attachments.deleteAttachment(params[1]));
get('/connect-ai', () => extra.serverOnly('The AI assistant'));
post('/connect-ai', () => extra.serverOnly('The AI assistant'));
get('/automation/settings', () => extra.serverOnly('Automations'));
put('/automation/settings', () => extra.serverOnly('Automations'));
// --- FinScript automations (on-device sandbox) -----------------------------
get('/automations/templates', () => ({ data: automations.listAutomationTemplates() }));
get('/automations/settings', async () => ({ data: await automations.getAutomationSettings() }));
patch('/automations/settings', async ({ body: input }) => ({ data: await automations.updateAutomationSettings(input) }));
post('/automations/sweep', async () => ({ data: await automations.sweepDueLocalAutomations() }));
post('/automations/finscript/eval', async ({ body: input }) => {
    const script = typeof input.script === 'string' ? input.script : '';
    const rawEvent =
        input.event && typeof input.event === 'object' ? (input.event as Record<string, unknown>) : undefined;
    const result = await automations.rehearseLocalFinScript(script, {
        variables:
            input.variables && typeof input.variables === 'object'
                ? (input.variables as Record<string, string | number>)
                : undefined,
        event: rawEvent
            ? {
                  type: typeof rawEvent.type === 'string' ? rawEvent.type : 'MANUAL',
                  transactionId: typeof rawEvent.transactionId === 'number' ? rawEvent.transactionId : undefined,
              }
            : undefined,
    });
    return { data: result };
});
get('/automations', async () => ({ data: await automations.listLocalAutomations() }));
post('/automations', async ({ body: input }) => ({ data: await automations.createLocalAutomation(input) }));
get('/automations/([^/]+)/runs', async ({ params, query }) => ({
    data: await automations.getLocalAutomationRuns(params[1], Number(query.get('limit') ?? 25)),
}));
post('/automations/([^/]+)/run', async ({ params, body: input }) => ({
    data: await automations.runLocalAutomation({
        automationId: params[1],
        trigger: input.dryRun ? 'DRY_RUN' : 'MANUAL',
        dryRun: Boolean(input.dryRun),
    }),
}));
post('/automations/[^/]+/webhook-secret/rotate', () => {
    throw new ApiError(501, 'Inbound webhooks need a fynd.money server. Connect one in Settings to use webhook triggers.');
});
get('/automations/([^/]+)', async ({ params }) => ({ data: await automations.getLocalAutomation(params[1]) }));
patch('/automations/([^/]+)', async ({ params, body: input }) => ({
    data: await automations.updateLocalAutomation(params[1], input),
}));
del('/automations/([^/]+)', async ({ params }) => ({ data: await automations.archiveLocalAutomation(params[1]) }));

export async function handleRequest(
    method: string,
    url: string,
    payload: unknown,
    headers: Record<string, string> = {},
): Promise<LocalResponse> {
    const [path, search] = url.split('?');
    const clean = `/${path.replace(/^\/+|\/+$/g, '')}`.replace(/^\/$/, '/');
    const context: Context = {
        query: new URLSearchParams(search ?? ''),
        body: body(payload),
        rawBody: payload,
        params: [],
        headers,
    };
    const verb = method.toLowerCase();
    for (const route of routes) {
        if (route.method !== verb) continue;
        const match = clean.match(route.pattern);
        if (!match) continue;
        context.params = match;
        try {
            const result = await route.handler(context);
            return { status: 200, data: result };
        } catch (error) {
            if (error instanceof ApiError) {
                // Mirror the server's { error, code } shape so client code
                // branching on `code` behaves identically in both modes.
                return {
                    status: error.status,
                    data: {
                        error: error.message,
                        ...(error.code ? { code: error.code } : {}),
                        ...(error.details ?? {}),
                    },
                };
            }
            return { status: 500, data: { error: error instanceof Error ? error.message : 'Something went wrong' } };
        }
    }
    return { status: 404, data: { error: `No local handler for ${verb.toUpperCase()} ${clean}` } };
}

export async function localDb(): Promise<Db> {
    return load();
}

export async function withDb<T>(fn: (data: Db) => T): Promise<T> {
    return mutate(fn);
}
