import type { AgentToolDef, AiWriteMode } from './aiProviders';
import * as automations from './local/automations';
import * as budgets from './local/budgets';
import * as finance from './local/finance';
import * as imports from './local/imports';
import * as ledger from './local/ledger';
import * as recurring from './local/recurring';
import * as splits from './local/splits';

export const LOCAL_TOOL_DEFINITIONS: AgentToolDef[] = [
  {
    name: 'list_accounts',
    description: 'List active local fynd.money accounts (id, name, type, balance in paise). Call this before recording transactions.',
    access: 'read',
    inputSchema: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['ASSET', 'LIABILITY', 'INCOME', 'EXPENSE', 'EQUITY'] },
      },
    },
  },
  {
    name: 'list_transactions',
    description: 'List recent local transactions with optional search query or limit.',
    access: 'read',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string' },
        limit: { type: 'number' },
        status: { type: 'string', enum: ['COMPLETED', 'DRAFT', 'VOIDED'] },
      },
    },
  },
  {
    name: 'list_drafts',
    description: 'List draft transactions currently waiting for approval in Drafts.',
    access: 'read',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number' },
      },
    },
  },
  {
    name: 'quick_add_expense',
    description:
      'Record a simple expense in rupees from a specified paying account (bank/cash/credit card) to an expense category. Only call once you know paid_from or have a matching saved memory.',
    access: 'write:transactions',
    inputSchema: {
      type: 'object',
      properties: {
        amount: { type: 'number', description: 'Expense amount in rupees (positive number)' },
        description: { type: 'string', description: 'Short merchant or item description' },
        category: { type: 'string', description: 'Expense category account name' },
        paid_from: { type: 'string', description: 'Paying bank/cash/credit card account name' },
        date: { type: 'string', description: 'YYYY-MM-DD date (defaults to today)' },
      },
      required: ['amount', 'description', 'paid_from'],
    },
  },
  {
    name: 'post_transaction',
    description: 'Create a balanced multi-leg double-entry transaction using account IDs and rupee amounts (positive=debit, negative=credit).',
    access: 'write:transactions',
    inputSchema: {
      type: 'object',
      properties: {
        description: { type: 'string' },
        date: { type: 'string' },
        splits: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              accountId: { type: 'number' },
              amount: { type: 'number', description: 'Rupees: positive debit, negative credit' },
            },
            required: ['accountId', 'amount'],
          },
        },
      },
      required: ['description', 'splits'],
    },
  },
  {
    name: 'approve_draft',
    description: 'Approve a pending draft transaction by ID (requires direct write mode).',
    access: 'write:transactions',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number', description: 'Transaction ID of the draft to approve' },
      },
      required: ['id'],
    },
  },
  {
    name: 'void_transaction',
    description: 'Void a transaction by ID (requires direct write mode).',
    access: 'write:transactions',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number', description: 'Transaction ID to void' },
      },
      required: ['id'],
    },
  },
  {
    name: 'list_budgets',
    description: 'List monthly budgets and targets stored locally.',
    access: 'read',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'safe_to_spend',
    description: 'Get remaining safe-to-spend amount from local budgets.',
    access: 'read',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_goals',
    description: 'List savings goals, progress, target dates, and monthly amounts needed.',
    access: 'read',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'contribute_goal',
    description: 'Move money toward a savings goal (creates a draft when in draft mode, or posts directly in direct mode).',
    access: 'write:transactions',
    inputSchema: {
      type: 'object',
      properties: {
        goalId: { type: 'string', description: 'Goal ID from list_goals' },
        amountRupees: { type: 'number', description: 'Positive contribution amount in rupees' },
        fromAccountId: { type: 'number', description: 'Source bank/cash account ID' },
      },
      required: ['goalId', 'amountRupees'],
    },
  },
  {
    name: 'list_recurring',
    description: 'List recurring income/expense rules stored locally.',
    access: 'read',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'recurring_forecast',
    description: 'Forecast upcoming recurring bills and income over the next N days (default 60).',
    access: 'read',
    inputSchema: {
      type: 'object',
      properties: {
        days: { type: 'number', description: 'Horizon in days (1-365)' },
      },
    },
  },
  {
    name: 'list_loans',
    description: 'List loan accounts with principal, EMI, rate, and outstanding balance.',
    access: 'read',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_cards',
    description: 'List credit cards with balance, limit, utilisation, and due dates.',
    access: 'read',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_investments',
    description: 'Get investment holdings and portfolio analytics from the local ledger.',
    access: 'read',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'net_worth_breakdown',
    description: 'Get current net worth breakdown across local assets and liabilities.',
    access: 'read',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'get_profit_and_loss',
    description: 'Compute profit and loss (income vs expenses) for a date range.',
    access: 'read',
    inputSchema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Start date YYYY-MM-DD' },
        to: { type: 'string', description: 'End date YYYY-MM-DD' },
        compare: { type: 'boolean', description: 'Compare against the prior period' },
      },
      required: ['from', 'to'],
    },
  },
  {
    name: 'get_balance_sheet',
    description: 'Compute balance sheet (assets, liabilities, equity) as of a date.',
    access: 'read',
    inputSchema: {
      type: 'object',
      properties: {
        asOf: { type: 'string', description: 'Date YYYY-MM-DD (defaults to today)' },
      },
    },
  },
  {
    name: 'get_insights',
    description: 'Get automated spending and cashflow insights from local data.',
    access: 'read',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_shared_groups',
    description: 'List local shared/split groups and balances.',
    access: 'read',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_notifications',
    description: 'List recent in-app notifications stored locally.',
    access: 'read',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_import_rules',
    description: 'List statement import categorisation rules stored locally.',
    access: 'read',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_automations',
    description: 'List on-device FinScript automations and their status.',
    access: 'read',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'eval_finscript',
    description: 'Dry-run a #finScript snippet inside the on-device sandbox without modifying the ledger.',
    access: 'read',
    inputSchema: {
      type: 'object',
      properties: {
        script: { type: 'string', description: 'FinScript source starting with #finScript' },
        variables: { type: 'object', description: 'Optional string/number variable overrides' },
      },
      required: ['script'],
    },
  },
];

export async function executeLocalTool(
  toolName: string,
  args: Record<string, unknown>,
  writeMode: AiWriteMode,
  options?: { allowFallbackAccounts?: boolean },
): Promise<{ result: unknown; isError: boolean }> {
  try {
    switch (toolName) {
      case 'list_accounts': {
        const all = await ledger.listAccounts();
        const typeFilter = typeof args.type === 'string' ? args.type.toUpperCase() : '';
        const filtered = typeFilter ? all.filter((a) => a.type === typeFilter) : all;
        return {
          isError: false,
          result: filtered.map((a) => ({
            id: a.id,
            name: a.name,
            type: a.type,
            subType: a.subType,
            balancePaise: a.balance,
          })),
        };
      }

      case 'list_transactions':
      case 'search_transactions': {
        const q =
          typeof args.q === 'string'
            ? args.q
            : typeof args.query === 'string'
              ? args.query
              : undefined;
        const res = await ledger.listTransactions({
          q,
          limit: typeof args.limit === 'number' ? Math.min(Math.max(1, args.limit), 50) : 15,
          status: typeof args.status === 'string' ? args.status : 'COMPLETED',
        });
        return { isError: false, result: res };
      }

      case 'list_drafts': {
        const res = await ledger.listTransactions({
          limit: typeof args.limit === 'number' ? Math.min(Math.max(1, args.limit), 50) : 25,
          status: 'DRAFT',
        });
        return { isError: false, result: res };
      }

      case 'quick_add_expense': {
        const amount = Number(args.amount);
        const description = String(args.description ?? '').trim();
        if (!Number.isFinite(amount) || amount <= 0) {
          return { isError: true, result: { error: 'amount must be a positive number in rupees.' } };
        }
        if (!description) {
          return { isError: true, result: { error: 'description is required.' } };
        }

        const all = await ledger.listAccounts();
        const rawPaidFrom = args.paid_from ?? args.paidFrom;
        const paidFromQuery = typeof rawPaidFrom === 'string' ? rawPaidFrom.trim().toLowerCase() : '';
        const categoryQuery = typeof args.category === 'string' ? args.category.trim().toLowerCase() : '';

        const paymentCandidates = all.filter((a) => a.type === 'ASSET' || a.type === 'LIABILITY');
        const expenseCandidates = all.filter((a) => a.type === 'EXPENSE');

        if (!paymentCandidates.length) {
          return { isError: true, result: { error: 'Create a bank, cash, or card account first.' } };
        }
        if (!paidFromQuery && !options?.allowFallbackAccounts) {
          return {
            isError: true,
            result: { error: 'Missing paying account (paid_from). Please choose which account you paid from.' },
          };
        }

        let sourceAccount = paidFromQuery
          ? paymentCandidates.find(
              (a) =>
                a.name.toLowerCase() === paidFromQuery ||
                a.name.toLowerCase().includes(paidFromQuery),
            )
          : undefined;
        if (!sourceAccount && options?.allowFallbackAccounts) {
          sourceAccount =
            paymentCandidates.find((a) => a.type === 'ASSET') ?? paymentCandidates[0];
        }
        if (!sourceAccount) {
          return {
            isError: true,
            result: {
              error: `No bank/cash/card account matched "${String(rawPaidFrom)}". Available accounts: ${paymentCandidates.map((a) => a.name).join(', ')}`,
            },
          };
        }

        let categoryAccount = categoryQuery
          ? expenseCandidates.find(
              (a) =>
                a.name.toLowerCase() === categoryQuery ||
                a.name.toLowerCase().includes(categoryQuery),
            )
          : expenseCandidates[0];

        if (!categoryAccount && categoryQuery) {
          if (options?.allowFallbackAccounts) {
            categoryAccount =
              expenseCandidates.find((a) => a.name.toLowerCase().includes('general')) ??
              expenseCandidates[0];
          } else {
            return {
              isError: true,
              result: {
                error: `No expense category matched "${String(args.category)}". Available categories: ${expenseCandidates.map((a) => a.name).join(', ') || 'none'}`,
              },
            };
          }
        }

        if (!categoryAccount) {
          categoryAccount = await ledger.createAccount({
            name: 'General Expense',
            type: 'EXPENSE',
          });
        }

        const created = await ledger.createTransaction({
          description,
          date: typeof args.date === 'string' && args.date.trim() ? args.date.trim() : new Date().toISOString(),
          status: writeMode === 'DIRECT' ? 'COMPLETED' : 'DRAFT',
          source: 'MCP',
          splits: [
            { accountId: categoryAccount.id, amount },
            { accountId: sourceAccount.id, amount: -amount },
          ],
        });

        return {
          isError: false,
          result: {
            id: created.id,
            description: created.description,
            created,
            status: writeMode === 'DIRECT' ? 'COMPLETED' : 'DRAFT',
            paidFrom: sourceAccount.name,
            category: categoryAccount.name,
          },
        };
      }

      case 'post_transaction':
      case 'create_transaction': {
        const description = String(args.description ?? '').trim();
        const rawEntries = Array.isArray(args.splits)
          ? args.splits
          : Array.isArray(args.lines)
            ? args.lines
            : [];
        if (!description || rawEntries.length < 2) {
          return { isError: true, result: { error: 'Provide description and at least two splits.' } };
        }
        const allAccounts = rawEntries.some((entry) => typeof entry?.account === 'string' && !entry?.accountId)
          ? await ledger.listAccounts()
          : [];
        const resolvedSplits = rawEntries.map((entry) => {
          if (typeof entry?.accountId === 'number') {
            return { accountId: entry.accountId, amount: Number(entry.amount) };
          }
          const query = String(entry?.account ?? '').trim().toLowerCase();
          const matched = allAccounts.find(
            (a) => a.name.toLowerCase() === query || a.name.toLowerCase().includes(query),
          );
          if (!matched) {
            throw new Error(`No account matched "${String(entry?.account ?? '')}"`);
          }
          return { accountId: matched.id, amount: Number(entry.amount) };
        });
        const created = await ledger.createTransaction({
          description,
          date: typeof args.date === 'string' && args.date.trim() ? args.date.trim() : new Date().toISOString(),
          status: writeMode === 'DIRECT' ? 'COMPLETED' : 'DRAFT',
          source: 'MCP',
          splits: resolvedSplits,
        });
        return { isError: false, result: created };
      }

      case 'approve_draft': {
        if (writeMode !== 'DIRECT') {
          return { isError: true, result: { error: 'Approving drafts requires direct write mode.' } };
        }
        const id = Number(args.id);
        if (!Number.isFinite(id) || id <= 0) {
          return { isError: true, result: { error: 'Provide a valid draft transaction id.' } };
        }
        return { isError: false, result: await ledger.approveTransaction(id) };
      }

      case 'void_transaction': {
        if (writeMode !== 'DIRECT') {
          return { isError: true, result: { error: 'Voiding transactions requires direct write mode.' } };
        }
        const id = Number(args.id);
        if (!Number.isFinite(id) || id <= 0) {
          return { isError: true, result: { error: 'Provide a valid transaction id.' } };
        }
        return { isError: false, result: await ledger.voidTransaction(id) };
      }

      case 'list_budgets': {
        return { isError: false, result: await budgets.listBudgets() };
      }

      case 'safe_to_spend': {
        return { isError: false, result: await budgets.safeToSpend() };
      }

      case 'list_goals': {
        return { isError: false, result: await budgets.listGoals() };
      }

      case 'contribute_goal': {
        const goalId = String(args.goalId ?? '').trim();
        const amountRupees = Number(args.amountRupees ?? args.amount);
        if (!goalId || !Number.isFinite(amountRupees) || amountRupees <= 0) {
          return { isError: true, result: { error: 'Provide goalId and a positive amountRupees.' } };
        }
        const amountPaise = Math.round(amountRupees * 100);
        if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
          return { isError: true, result: { error: 'Provide a valid positive amount.' } };
        }
        const goal = await budgets.getGoal(goalId);
        if (writeMode === 'DIRECT') {
          return {
            isError: false,
            result: await budgets.contributeToGoal(goalId, {
              amountPaise,
              ...(typeof args.fromAccountId === 'number' ? { fromAccountId: args.fromAccountId } : {}),
            }),
          };
        }
        if (!goal.linkedAccountId || typeof args.fromAccountId !== 'number') {
          return {
            isError: true,
            result: {
              error: 'In draft mode, provide fromAccountId for a goal linked to an account (or switch to direct mode).',
            },
          };
        }
        const draft = await ledger.createTransaction({
          description: `Goal · ${goal.name}`,
          date: new Date().toISOString(),
          status: 'DRAFT',
          source: 'MCP',
          splits: [
            { accountId: goal.linkedAccountId, amount: amountPaise },
            { accountId: args.fromAccountId, amount: -amountPaise },
          ],
        });
        return { isError: false, result: { status: 'DRAFT', transaction: draft } };
      }

      case 'list_recurring': {
        return { isError: false, result: await recurring.listRecurring() };
      }

      case 'recurring_forecast': {
        const days = typeof args.days === 'number' ? Math.min(Math.max(1, Math.round(args.days)), 365) : 60;
        return { isError: false, result: await recurring.recurringForecast(days) };
      }

      case 'list_loans': {
        return { isError: false, result: await finance.listLoans() };
      }

      case 'list_cards': {
        return { isError: false, result: await finance.listCards() };
      }

      case 'list_investments': {
        return { isError: false, result: await finance.portfolioAnalytics() };
      }

      case 'net_worth_breakdown': {
        return { isError: false, result: await finance.netWorthBreakdown() };
      }

      case 'get_profit_and_loss': {
        const from = String(args.from ?? '').trim();
        const to = String(args.to ?? '').trim();
        if (!from || !to) {
          return { isError: true, result: { error: 'Provide both from and to dates (YYYY-MM-DD).' } };
        }
        return { isError: false, result: await finance.profitAndLoss(from, to, Boolean(args.compare)) };
      }

      case 'get_balance_sheet': {
        const asOf = typeof args.asOf === 'string' && args.asOf.trim() ? args.asOf.trim() : new Date().toISOString().slice(0, 10);
        return { isError: false, result: await finance.balanceSheet(asOf) };
      }

      case 'get_insights': {
        return { isError: false, result: await finance.insights() };
      }

      case 'list_shared_groups': {
        return { isError: false, result: await splits.listGroups() };
      }

      case 'list_notifications': {
        return { isError: false, result: await finance.listNotifications() };
      }

      case 'list_import_rules': {
        return { isError: false, result: await imports.listImportRules() };
      }

      case 'list_automations': {
        const data = await automations.listLocalAutomations();
        return {
          isError: false,
          result: {
            paused: data.paused,
            automations: data.automations.map((a) => ({
              id: a.id,
              name: a.name,
              description: a.description,
              triggerType: a.triggerType,
              triggerConfig: a.triggerConfig,
              isActive: a.isActive,
              failCount: a.failCount,
              lastRunAt: a.lastRunAt,
              lastRunStatus: a.lastRunStatus,
            })),
          },
        };
      }

      case 'eval_finscript': {
        const script = typeof args.script === 'string' ? args.script : '';
        const variables =
          args.variables && typeof args.variables === 'object'
            ? (args.variables as Record<string, string | number>)
            : undefined;
        return { isError: false, result: await automations.rehearseLocalFinScript(script, { variables }) };
      }

      default:
        return { isError: true, result: { error: `Tool "${toolName}" is unavailable in offline local mode.` } };
    }
  } catch (error) {
    return {
      isError: true,
      result: { error: error instanceof Error ? error.message : 'Local tool execution failed' },
    };
  }
}

export function describeMobileToolActivity(
  toolName: string,
  args: Record<string, unknown>,
  done = false,
): string {
  const desc = typeof args.description === 'string' ? args.description.trim() : '';
  const amount = typeof args.amount === 'number' && Number.isFinite(args.amount) ? `₹${args.amount}` : '';
  switch (toolName) {
    case 'list_accounts':
      return done ? 'Checked your accounts' : 'Checking your accounts…';
    case 'list_transactions':
    case 'search_transactions':
      return done ? 'Checked recent transactions' : 'Looking up recent transactions…';
    case 'list_drafts':
      return done ? 'Checked pending drafts' : 'Checking pending drafts…';
    case 'list_budgets':
    case 'budget_status':
      return done ? 'Checked budgets' : 'Reading your budget status…';
    case 'safe_to_spend':
      return done ? 'Calculated safe-to-spend' : 'Calculating safe-to-spend…';
    case 'list_goals':
      return done ? 'Checked savings goals' : 'Checking your savings goals…';
    case 'contribute_goal':
      return done ? 'Prepared goal contribution' : 'Preparing goal contribution…';
    case 'list_recurring':
      return done ? 'Checked recurring rules' : 'Looking up recurring bills…';
    case 'recurring_forecast':
      return done ? 'Calculated upcoming bills' : 'Forecasting upcoming bills…';
    case 'list_loans':
      return done ? 'Checked loans' : 'Checking your loans…';
    case 'list_cards':
      return done ? 'Checked credit cards' : 'Checking your credit cards…';
    case 'list_investments':
      return done ? 'Checked investments' : 'Checking your investments…';
    case 'net_worth_breakdown':
    case 'get_net_worth':
      return done ? 'Calculated net worth' : 'Checking your net worth breakdown…';
    case 'get_profit_and_loss':
      return done ? 'Computed profit & loss' : 'Computing profit & loss…';
    case 'get_balance_sheet':
      return done ? 'Computed balance sheet' : 'Computing balance sheet…';
    case 'get_insights':
      return done ? 'Checked financial insights' : 'Generating local insights…';
    case 'list_shared_groups':
      return done ? 'Checked shared groups' : 'Looking up your shared groups…';
    case 'list_notifications':
      return done ? 'Checked notifications' : 'Reading notifications…';
    case 'list_import_rules':
      return done ? 'Checked import rules' : 'Reading import rules…';
    case 'list_automations':
      return done ? 'Checked automations' : 'Checking your FinScript automations…';
    case 'eval_finscript':
      return done ? 'Dry-ran FinScript' : 'Running FinScript in sandbox…';
    case 'approve_draft':
      return done ? 'Approved draft transaction' : 'Approving draft transaction…';
    case 'void_transaction':
      return done ? 'Voided transaction' : 'Voiding transaction…';
    case 'quick_add_expense': {
      const target = [amount, desc].filter(Boolean).join(' ');
      if (done) return target ? `Prepared ${target} expense` : 'Prepared expense entry';
      return target ? `Preparing ${target} expense…` : 'Preparing expense entry…';
    }
    case 'post_transaction':
    case 'create_transaction':
      return done
        ? `Prepared "${desc || 'ledger entry'}"`
        : `Preparing "${desc || 'ledger entry'}"…`;
    case 'ask_account_choice':
      return done ? 'Asked which account paid' : 'Checking which account you paid from…';
    case 'suggest_create_account':
      return done ? 'Suggested creating missing account' : 'Preparing account suggestion…';
    case 'save_memory':
      return done ? 'Saved preference to memory' : 'Saving preference to memory…';
    case 'delete_memory':
      return done ? 'Removed saved memory' : 'Updating saved memories…';
    default:
      return done
        ? `Finished ${toolName.replace(/_/g, ' ')}`
        : `Working on ${toolName.replace(/_/g, ' ')}…`;
  }
}
