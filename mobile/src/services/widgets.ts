import { NativeModules, Platform } from 'react-native';
import type { Account, Transaction } from '../hooks/useQueries';
import type { SafeToSpend } from '../hooks/useBudgets';
import type { SplitGroupSummary } from '../hooks/useSplits';
import { cashFlow, monthBounds, netWorthTotals } from '../lib/finance';
import { formatPaise, minor, type Paise } from '../lib/money';
import type { CurrencyCode } from '../design-system/ThemeProvider';

export type WidgetKind = 'balance' | 'quickActions' | 'pulse';

export interface WidgetSnapshotPayload {
  netWorth: string;
  liquid: string;
  monthIn: string;
  monthOut: string;
  safeToSpend: string;
  safeSubtitle: string;
  splitsNet: string;
  splitsStatus: string;
  updatedLabel: string;
}

export interface NativeWidgetStatus {
  balanceCount: number;
  quickActionsCount: number;
  pulseCount: number;
  pinSupported: boolean;
}

interface WidgetBridgeNative {
  updateSnapshot(json: string): Promise<boolean>;
  clearSnapshot?(): Promise<boolean>;
  getWidgetStatus(): Promise<NativeWidgetStatus>;
  requestPinWidget(kind: WidgetKind): Promise<boolean>;
}

const nativeBridge: WidgetBridgeNative | null =
  Platform.OS === 'android' && NativeModules.FyndWidgetBridge
    ? (NativeModules.FyndWidgetBridge as WidgetBridgeNative)
    : null;

export function hasNativeWidgetSupport(): boolean {
  return nativeBridge !== null;
}

export function buildWidgetSnapshot({
  accounts,
  transactions,
  safeToSpend,
  splitGroups,
  privacy,
  currency,
  locale,
}: {
  accounts: Account[];
  transactions: Transaction[];
  safeToSpend?: SafeToSpend | null;
  splitGroups: SplitGroupSummary[];
  privacy: boolean;
  currency: CurrencyCode;
  locale: string;
}): WidgetSnapshotPayload {
  const totals = netWorthTotals(accounts);
  const bounds = monthBounds(0);
  const flow = cashFlow(transactions, bounds.from, bounds.to);

  const safeRaw = safeToSpend ? minor(safeToSpend.safeToSpendPaise) : 0n;
  const safeDays = safeToSpend ? Math.max(1, safeToSpend.horizonDays) : 0;

  let splitsNetPaise: Paise = 0n;
  for (const group of splitGroups) {
    splitsNetPaise += minor(group.myNetPaise);
  }

  const fmt = (val: Paise, signed = false) =>
    privacy ? '••••' : formatPaise(val, { currency, locale, compact: true, signed });

  const now = new Date();
  const timeText = now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });

  return {
    netWorth: fmt(totals.netWorth),
    liquid: fmt(totals.liquid),
    monthIn: fmt(flow.income),
    monthOut: fmt(flow.expense),
    safeToSpend: safeToSpend ? fmt(safeRaw) : '-',
    safeSubtitle: safeToSpend
      ? minor(safeToSpend.reservedBudgetPaise) < 0n
        ? `Over budget by ${fmt(-minor(safeToSpend.reservedBudgetPaise))}`
        : minor(safeToSpend.reservedBudgetPaise) > 0n
          ? `${fmt(minor(safeToSpend.reservedBudgetPaise))} left in budget · ${safeDays}d`
          : `${safeDays}d budget pulse`
      : `${accounts.length} ${accounts.length === 1 ? 'account' : 'accounts'} tracked`,
    splitsNet: fmt(splitsNetPaise < 0n ? -splitsNetPaise : splitsNetPaise),
    splitsStatus:
      splitGroups.length === 0
        ? 'No shared groups'
        : splitsNetPaise > 0n
          ? 'Owed to you'
          : splitsNetPaise < 0n
            ? 'You owe'
            : 'All settled',
    updatedLabel: `Updated ${timeText}`,
  };
}

let lastSentJson = '';

export async function syncHomeWidgets(snapshot: WidgetSnapshotPayload): Promise<boolean> {
  if (!nativeBridge) return false;
  const json = JSON.stringify(snapshot);
  if (json === lastSentJson) return true;
  try {
    await nativeBridge.updateSnapshot(json);
    lastSentJson = json;
    return true;
  } catch {
    return false;
  }
}

export async function clearHomeWidgets(): Promise<boolean> {
  lastSentJson = '';
  if (!nativeBridge?.clearSnapshot) return false;
  try {
    await nativeBridge.clearSnapshot();
    return true;
  } catch {
    return false;
  }
}

export async function getHomeWidgetStatus(): Promise<NativeWidgetStatus> {
  if (!nativeBridge) {
    return { balanceCount: 0, quickActionsCount: 0, pulseCount: 0, pinSupported: false };
  }
  try {
    return await nativeBridge.getWidgetStatus();
  } catch {
    return { balanceCount: 0, quickActionsCount: 0, pulseCount: 0, pinSupported: false };
  }
}

export async function pinHomeWidget(kind: WidgetKind): Promise<'pinned' | 'unsupported' | 'failed'> {
  if (!nativeBridge) return 'unsupported';
  try {
    const ok = await nativeBridge.requestPinWidget(kind);
    return ok ? 'pinned' : 'unsupported';
  } catch {
    return 'failed';
  }
}
