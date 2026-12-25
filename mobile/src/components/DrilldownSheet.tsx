import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ListItem,
  LocalPrivacyScope,
  Money,
  Sheet,
  Text,
  useTheme,
} from '../design-system';
import { alpha, space } from '../design-system/tokens';
import { SourceBadge } from './SourceBadge';
import { accountBalance } from '../lib/finance';
import { relativeDay } from '../lib/format';
import { Paise } from '../lib/money';
import {
  transactionAmount,
  transactionKind,
  type Account,
  type Transaction,
} from '../hooks/useQueries';

export type DrilldownData =
  | {
      kind: 'accounts';
      title: string;
      subtitle?: string;
      total?: Paise;
      totalLabel?: string;
      tone?: 'primary' | 'income' | 'expense' | 'assets' | 'liabilities';
      accounts: Account[];
      emptyTitle?: string;
      emptyBody?: string;
      footerLabel?: string;
      footerRoute?: string;
    }
  | {
      kind: 'transactions';
      title: string;
      subtitle?: string;
      total?: Paise;
      totalLabel?: string;
      signedTotal?: boolean;
      tone?: 'primary' | 'income' | 'expense' | 'assets' | 'liabilities';
      transactions: Transaction[];
      emptyTitle?: string;
      emptyBody?: string;
      footerLabel?: string;
      footerRoute?: string;
    };

function toneColor(
  tone: 'primary' | 'income' | 'expense' | 'assets' | 'liabilities' | undefined,
  colors: ReturnType<typeof useTheme>['colors'],
) {
  switch (tone) {
    case 'income':
      return colors.income;
    case 'expense':
      return colors.expense;
    case 'assets':
      return colors.assets;
    case 'liabilities':
      return colors.liabilities;
    default:
      return colors.primary;
  }
}

function accountIcon(account: Account): keyof typeof Ionicons.glyphMap {
  const sub = (account.subType ?? '').toLowerCase();
  if (sub === 'credit-card') return 'card-outline';
  if (sub === 'loan' || sub === 'mortgage') return 'home-outline';
  if (sub === 'cash' || sub === 'wallet') return 'cash-outline';
  if (sub === 'stock' || sub === 'mutual-fund' || sub === 'etf' || sub === 'crypto' || sub === 'bond' || sub === 'gold') {
    return 'trending-up-outline';
  }
  if (account.type === 'LIABILITY') return 'card-outline';
  if (account.type === 'INCOME') return 'arrow-down-circle-outline';
  if (account.type === 'EXPENSE') return 'cart-outline';
  return 'wallet-outline';
}

export function DrilldownSheet({
  data,
  onClose,
}: {
  data: DrilldownData | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const { colors, locale, privacy } = useTheme();
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    setRevealed(false);
  }, [data?.title, data?.kind]);

  if (!data) return null;

  const accent = toneColor(data.tone, colors);
  const count = data.kind === 'accounts' ? data.accounts.length : data.transactions.length;

  return (
    <Sheet
      visible={data !== null}
      onClose={onClose}
      title={data.title}
      description={data.subtitle}
      height="78%"
      footer={
        data.footerLabel && data.footerRoute ? (
          <Button
            label={data.footerLabel}
            variant="tonal"
            fullWidth
            iconRight="arrow-forward"
            onPress={() => {
              const target = data.footerRoute!;
              onClose();
              router.push(target as any);
            }}
          />
        ) : undefined
      }
    >
      <View style={{ gap: space.md }}>
        {privacy ? (
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
            <Chip
              label={revealed ? 'Hide balances' : 'Tap to reveal'}
              icon={revealed ? 'eye-off-outline' : 'eye-outline'}
              compact
              selected={revealed}
              onPress={() => setRevealed((v) => !v)}
            />
          </View>
        ) : null}
        <LocalPrivacyScope revealed={revealed}>
        {data.total !== undefined ? (
          <View
            style={[
              styles.summary,
              {
                backgroundColor: alpha(accent, 0.1),
                borderColor: alpha(accent, 0.28),
              },
            ]}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="eyebrow" tone="muted">
                {(data.totalLabel ?? 'TOTAL').toUpperCase()}
              </Text>
              <Money
                value={data.total}
                size="h1"
                signed={data.kind === 'transactions' && data.signedTotal}
                color={accent}
              />
            </View>
            <View style={[styles.countPill, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text variant="caption" tone="muted" tabular>
                {count} {data.kind === 'accounts' ? (count === 1 ? 'ledger' : 'ledgers') : count === 1 ? 'entry' : 'entries'}
              </Text>
            </View>
          </View>
        ) : null}

        {data.kind === 'accounts' ? (
          data.accounts.length === 0 ? (
            <EmptyState
              compact
              icon="wallet-outline"
              title={data.emptyTitle ?? 'No accounts here'}
              body={data.emptyBody ?? 'Accounts in this group will show up here once created.'}
            />
          ) : (
            <Card padding={0}>
              {data.accounts.map((account, idx) => {
                const rawBalance = accountBalance(account);
                const sub = (account.subType ?? '').toLowerCase();
                const isInvest = ['stock', 'mutual-fund', 'crypto', 'bond', 'etf', 'other-investment'].includes(sub);
                let displayBalance = rawBalance;
                if (account.type === 'ASSET' && isInvest && account.units && account.lastMarketPrice) {
                  const price = Number(account.lastMarketPrice);
                  if (Number.isFinite(price) && price > 0) {
                    displayBalance = BigInt(Math.round(Number(account.units) * price * 100));
                  }
                }
                const subtitle = account.subType
                  ? account.subType.replace(/[-_]/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase())
                  : account.type.toLowerCase();
                return (
                  <ListItem
                    key={account.id}
                    title={account.name}
                    subtitle={subtitle}
                    icon={accountIcon(account)}
                    iconTone={accent}
                    divider={idx < data.accounts.length - 1}
                    chevron
                    trailing={
                      <Money
                        value={account.type === 'LIABILITY' && displayBalance < 0n ? -displayBalance : displayBalance}
                        size="title"
                        tone={displayBalance < 0n && account.type === 'ASSET' ? 'expense' : 'default'}
                      />
                    }
                    onPress={() => {
                      onClose();
                      router.push({ pathname: '/ledger/[id]', params: { id: account.id } });
                    }}
                  />
                );
              })}
            </Card>
          )
        ) : data.transactions.length === 0 ? (
          <EmptyState
            compact
            icon="receipt-outline"
            title={data.emptyTitle ?? 'No transactions found'}
            body={data.emptyBody ?? 'Matching entries for this selection will appear here.'}
          />
        ) : (
          <Card padding={0}>
            {data.transactions.map((entry, idx) => {
              const kind = transactionKind(entry);
              const amount = transactionAmount(entry);
              const debits = entry.splits
                .filter((split) => BigInt(split.amount) > 0n && split.account)
                .map((split) => split.account?.name)
                .filter(Boolean);
              const credits = entry.splits
                .filter((split) => BigInt(split.amount) < 0n && split.account)
                .map((split) => split.account?.name)
                .filter(Boolean);
              const flow =
                credits.length && debits.length
                  ? `${credits.join(', ')} → ${debits.join(', ')}`
                  : debits.join(', ') || credits.join(', ');
              return (
                <ListItem
                  key={entry.id}
                  title={
                    entry.description ||
                    (kind === 'EXPENSE'
                      ? debits[0] || 'Expense'
                      : kind === 'INCOME'
                        ? credits[0] || 'Income'
                        : 'Transaction')
                  }
                  subtitle={flow ? `${flow} · ${relativeDay(entry.date, locale)}` : relativeDay(entry.date, locale)}
                  icon={kind === 'INCOME' ? 'arrow-down' : kind === 'EXPENSE' ? 'arrow-up' : 'swap-horizontal'}
                  iconTone={kind === 'INCOME' ? colors.income : kind === 'EXPENSE' ? colors.expense : colors.primary}
                  divider={idx < data.transactions.length - 1}
                  chevron
                  trailing={
                    <View style={{ alignItems: 'flex-end', gap: 3 }}>
                      <Money
                        value={kind === 'EXPENSE' ? -amount : amount}
                        signed
                        size="body"
                        tone={kind === 'INCOME' ? 'income' : kind === 'EXPENSE' ? 'expense' : 'default'}
                      />
                      <SourceBadge source={entry.source} />
                    </View>
                  }
                  onPress={() => {
                    onClose();
                    router.push(`/edit-transaction/${entry.id}`);
                  }}
                />
              );
            })}
          </Card>
        )}
        </LocalPrivacyScope>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    borderWidth: 1,
    borderRadius: 16,
    borderCurve: 'continuous',
    padding: space.lg,
  },
  countPill: {
    paddingHorizontal: space.sm + 2,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
});
