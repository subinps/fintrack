/**
 * Shared MCP tool-pack definitions, description trimming, and mode resolution.
 *
 * Used by both:
 *  - `mcp/server.ts` (Compact mode with `find_tools`/`call_tool`, Full mode, and per-token pack limits)
 *  - `services/ai-agent.ts` (intent-aware tool selection for the built-in AI assistant)
 */

export type McpToolMode = 'COMPACT' | 'FULL';

export type McpToolPackId =
    | 'core'
    | 'ledger'
    | 'budgets'
    | 'goals'
    | 'investments'
    | 'debts'
    | 'splits'
    | 'recurring'
    | 'analytics'
    | 'tax'
    | 'storage'
    | 'reconcile'
    | 'automations'
    | 'notifications';

export interface McpToolPackMeta {
    id: McpToolPackId;
    label: string;
    description: string;
    /** Keywords that activate this pack in the built-in AI assistant. */
    intentPattern?: RegExp;
    /** Tool-name matcher (evaluated after CORE_MCP_TOOLS). */
    matchTool?: RegExp;
}

/**
 * Core daily tools exposed directly in Compact MCP mode (~16 tools, ~2.5K tok).
 * All other tools remain reachable on demand via `find_tools` + `call_tool`.
 */
export const CORE_MCP_TOOLS = new Set<string>([
    'list_accounts',
    'get_account_balance',
    'get_net_worth',
    'search_transactions',
    'get_transaction',
    'list_drafts',
    'quick_add_expense',
    'create_transaction',
    'update_transaction',
    'delete_transaction',
    'approve_draft',
    'transfer_between_accounts',
    'list_categories',
    'create_account',
    'budget_status',
    'safe_to_spend',
]);

/** Extra core-adjacent tools always included in the built-in AI chat turn. */
export const IN_HOUSE_EXTRA_CORE_TOOLS = new Set<string>([
    'get_account',
    'create_category',
    'spending_by_category',
    'monthly_summary',
    'search',
    'upload_attachment',
    // Virtual in-house tools
    'ask_account_choice',
    'suggest_create_account',
    'save_memory',
    'delete_memory',
]);

export const MCP_TOOL_PACKS: McpToolPackMeta[] = [
    {
        id: 'core',
        label: 'Core',
        description: 'Accounts, balances, transactions, drafts, quick expense, transfers, safe-to-spend.',
    },
    {
        id: 'ledger',
        label: 'Ledger extras',
        description: 'Restore, history, tags, sources, posting days, archive accounts, manage categories.',
        intentPattern:
            /\b(archive|restore|undelete|tag|tags|source|posting|ledger|history|audit|edit|update|delete|rename|remove|modify|category|categories)\b/i,
        matchTool:
            /^(get_account|create_category|update_category|delete_category|restore_transaction|get_transaction_history|list_transaction_tags|list_transaction_sources|list_posting_days|archive_account|restore_account|update_account|get_account_ledger|account_history|search)$/,
    },
    {
        id: 'budgets',
        label: 'Budgets',
        description: 'Budget plans, limits, lines, templates, alerts, warnings, weekly view.',
        intentPattern: /\b(budget|budgets|limit|limits|envelope|rollover|allowance|plan|weekly budget|warning|alert)\b/i,
        matchTool: /budget/i,
    },
    {
        id: 'goals',
        label: 'Goals',
        description: 'Savings goals, contributions, scheduled deposits.',
        intentPattern: /\b(goal|goals|saving|savings target|target|milestone|contribute|contribution)\b/i,
        matchTool: /goal/i,
    },
    {
        id: 'investments',
        label: 'Investments',
        description: 'Portfolio, buy/sell trades, market price lookups and symbol search.',
        intentPattern:
            /\b(invest|investment|investments|stock|stocks|mutual|etf|crypto|sip|share|shares|trade|buy|sell|price|ticker|symbol|portfolio|dividend|xrp|btc|eth|nifty|gold|holding)\b/i,
        matchTool: /(investment|market_price|market_symbol)/i,
    },
    {
        id: 'debts',
        label: 'Debts & cards',
        description: 'Loans, EMIs, credit cards, billing cycles, loan schedules.',
        intentPattern:
            /\b(loan|loans|emi|debt|debts|credit card|credit|card|liability|liabilities|mortgage|borrow|borrowed|lend|lent|interest|billing cycle|due date)\b/i,
        matchTool: /(debt|credit_card|loan|liability_cycle)/i,
    },
    {
        id: 'splits',
        label: 'Shared splits',
        description: 'Groups, invites, shared expenses, settlements, cross-netting, receipt links.',
        intentPattern:
            /\b(split|splits|group|groups|friend|friends|settle|settlement|owe|owed|shared|invite|member|roommate|trip)\b/i,
        matchTool: /(shared_|split_|cross_net_settlement)/i,
    },
    {
        id: 'recurring',
        label: 'Recurring',
        description: 'Recurring rules, pauses, forecasts, occurrences, skip/retry.',
        intentPattern:
            /\b(recurring|subscription|subscriptions|autopay|auto-pay|schedule|scheduled|monthly bill|every month|rent|salary|forecast|occurrence|repeat|skip)\b/i,
        matchTool: /recurring/i,
    },
    {
        id: 'analytics',
        label: 'Reports & analytics',
        description: 'Cash flow, P&L, balance sheet, trial balance, net worth timeline, insights.',
        intentPattern:
            /\b(report|reports|analytics|cash ?flow|profit|loss|p&l|balance sheet|trial balance|timeline|snapshot|insight|insights|digest|overview|trend|breakdown|summary|net worth|spending)\b/i,
        matchTool:
            /^(spending_by_category|monthly_summary|cash_flow|profit_loss|balance_sheet|trial_balance|net_worth_breakdown|net_worth_timeline|snapshot_net_worth|get_analytics_overview|get_income_expense_analytics|get_bank_cashflow|financial_insights|financial_digest)$/,
    },
    {
        id: 'tax',
        label: 'Tax',
        description: 'Tax summary, tax profile, capital gains statements.',
        intentPattern: /\b(tax|taxes|capital gain|gains|ltcg|stcg|itr|fy|financial year|deduction|80c)\b/i,
        matchTool: /(tax|capital_gains)/i,
    },
    {
        id: 'storage',
        label: 'Profile & receipts',
        description: 'Receipts/attachments, storage status, quota, user profile & preferences.',
        intentPattern:
            /\b(receipt|invoice|bill|attachment|attachments|file|files|photo|image|storage|drive|telegram|profile|preference|preferences|currency|timezone|setting|settings)\b/i,
        matchTool:
            /^(get_user_profile|update_user_preferences|get_storage_status|get_attachment_usage|list_attachments|get_attachment|upload_attachment|rename_attachment|delete_attachment)$/,
    },
    {
        id: 'reconcile',
        label: 'Reconcile & import',
        description: 'Reconciliation, statement imports, import rules, saved views.',
        intentPattern: /\b(reconcil|statement|import|csv|xlsx|excel|ofx|bank export|rule|rules|saved view|view|filter)\b/i,
        matchTool: /(reconciliation|statement_import|import_rule|saved_view|import_accounts_file)/i,
    },
    {
        id: 'automations',
        label: 'finScript automations',
        description: 'finScript rules, triggers, dry-run eval, run history.',
        intentPattern: /\b(automati|finscript|script|trigger|webhook|dry run|run now|workflow)\b/i,
        matchTool: /(automation|finscript)/i,
    },
    {
        id: 'notifications',
        label: 'Notifications',
        description: 'Unread count, list/read/clear alerts, notification preferences.',
        intentPattern: /\b(notif|notification|notifications|unread|bell|remind|reminder|push)\b/i,
        matchTool: /notification/i,
    },
];

export const VALID_MCP_TOOL_PACK_IDS = new Set<string>(MCP_TOOL_PACKS.map((p) => p.id));

export function classifyToolPack(toolName: string): McpToolPackId {
    if (CORE_MCP_TOOLS.has(toolName)) return 'core';
    for (const pack of MCP_TOOL_PACKS) {
        if (pack.matchTool && pack.matchTool.test(toolName)) return pack.id;
    }
    return 'ledger';
}

/** Trim excessive whitespace and cap verbose descriptions to keep tool schemas lean. */
export function compactDescription(raw: string | undefined, maxLen = 140): string {
    const clean = (raw ?? '').replace(/\s+/g, ' ').trim();
    if (clean.length <= maxLen) return clean;
    const sentenceEnd = clean.indexOf('. ');
    if (sentenceEnd > 24 && sentenceEnd <= maxLen) {
        return clean.slice(0, sentenceEnd + 1);
    }
    return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

export function normalizeToolPacks(raw: unknown): McpToolPackId[] {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<McpToolPackId>();
    for (const entry of raw) {
        const clean = String(entry ?? '').trim().toLowerCase();
        if (VALID_MCP_TOOL_PACK_IDS.has(clean)) seen.add(clean as McpToolPackId);
    }
    return [...seen];
}

export function parseToolPacksQuery(raw: unknown): McpToolPackId[] | null {
    if (typeof raw !== 'string' || !raw.trim()) return null;
    const list = normalizeToolPacks(
        raw
            .split(',')
            .map((part) => part.trim())
            .filter(Boolean),
    );
    return list.length > 0 ? list : null;
}

export function normalizeToolMode(raw: unknown): McpToolMode {
    const clean = String(raw ?? '').trim().toUpperCase();
    return clean === 'FULL' ? 'FULL' : 'COMPACT';
}

/**
 * Intersect token-level allowed packs with an optional request query override.
 * Query params can only narrow what the token allows, never widen it.
 */
export function resolveAllowedPackSet(
    tokenPacks: string[] | undefined | null,
    queryPacks: McpToolPackId[] | null | undefined,
): Set<McpToolPackId> | null {
    const normalizedToken = normalizeToolPacks(tokenPacks ?? []);
    const hasTokenRestriction = normalizedToken.length > 0;
    const hasQueryRestriction = Boolean(queryPacks && queryPacks.length > 0);
    if (!hasTokenRestriction && !hasQueryRestriction) return null; // null = all packs allowed

    if (hasTokenRestriction && hasQueryRestriction) {
        const tokenSet = new Set(normalizedToken);
        const intersection = queryPacks!.filter((id) => tokenSet.has(id));
        return new Set(intersection.length > 0 ? intersection : []);
    }
    return new Set(hasTokenRestriction ? normalizedToken : queryPacks!);
}

export function publicToolPacksCatalog() {
    return MCP_TOOL_PACKS.map(({ id, label, description }) => ({ id, label, description }));
}
