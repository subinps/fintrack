import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import {
  Chip,
  EmptyState,
  Sheet,
  Text,
  TextField,
  radius,
  space,
  useTheme,
} from '../design-system';
import type { Account } from '../hooks/useQueries';
import * as SecureStore from '../lib/secureStore';

interface AccountSelectorProps {
  accounts: Account[] | undefined;
  selectedAccountId: number | null;
  onSelect: (accountId: number) => void;
  label?: string;
  placeholder?: string;
}

const ACCOUNT_TYPES = ['RECENT', 'ASSET', 'LIABILITY', 'INCOME', 'EXPENSE'] as const;
const RECENT_ACCOUNTS_KEY = 'recent_accounts_ids';
const TYPE_LABEL: Record<string, string> = { RECENT: 'Recent', ASSET: 'Assets', LIABILITY: 'Debt', INCOME: 'Income', EXPENSE: 'Spending' };

export default function AccountSelector({
  accounts,
  selectedAccountId,
  onSelect,
  label,
  placeholder = 'Select account',
}: AccountSelectorProps) {
  const router = useRouter();
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<string>('RECENT');
  const [recentIds, setRecentIds] = useState<number[]>([]);

  const selected = accounts?.find((account) => account.id === selectedAccountId);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const stored = await SecureStore.getItemAsync(RECENT_ACCOUNTS_KEY);
        if (!cancelled && stored) setRecentIds(JSON.parse(stored) as number[]);
      } catch {
        if (!cancelled) setRecentIds([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const remember = (id: number) => {
    const next = [id, ...recentIds.filter((recent) => recent !== id)].slice(0, 10);
    setRecentIds(next);
    void SecureStore.setItemAsync(RECENT_ACCOUNTS_KEY, JSON.stringify(next)).catch(() => {});
  };

  const visible = useMemo(() => {
    if (!accounts) return [];
    const needle = query.trim().toLowerCase();
    if (needle) {
      return accounts.filter(
        (account) =>
          account.name.toLowerCase().includes(needle) ||
          account.type.toLowerCase().includes(needle) ||
          (account.subType ?? '').toLowerCase().includes(needle),
      );
    }
    if (tab === 'RECENT') {
      return recentIds
        .map((id) => accounts.find((account) => account.id === id))
        .filter((account): account is Account => account !== undefined);
    }
    return accounts.filter((account) => account.type === tab);
  }, [accounts, query, tab, recentIds]);

  const openSheet = () => {
    setTab(selected && (ACCOUNT_TYPES as readonly string[]).includes(selected.type) ? selected.type : 'RECENT');
    setOpen(true);
  };

  const choose = (id: number) => {
    remember(id);
    onSelect(id);
    setOpen(false);
    setQuery('');
  };

  return (
    <View>
      {label ? (
        <Text variant="label" tone="muted" style={styles.label}>
          {label}
        </Text>
      ) : null}
      <Chip
        field
        label={selected ? selected.name : placeholder}
        onPress={openSheet}
        accessibilityLabel={selected ? `Account: ${selected.name}. Change` : placeholder}
      />

      <Sheet visible={open} onClose={() => setOpen(false)} title="Choose account" height="80%">
        <View style={styles.search}>
          <TextField
            icon="search"
            placeholder="Search accounts"
            value={query}
            onChangeText={setQuery}
            autoCorrect={false}
            returnKeyType="search"
          />
        </View>

        {query.trim() ? null : (
          <View style={styles.tabs}>
            {ACCOUNT_TYPES.map((type) => (
              <Chip
                key={type}
                compact
                label={TYPE_LABEL[type]}
                selected={tab === type}
                onPress={() => setTab(type)}
              />
            ))}
          </View>
        )}

        {visible.length === 0 ? (
          <EmptyState
            icon="wallet-outline"
            title={query.trim() ? 'No matches' : tab === 'RECENT' ? 'No recent accounts' : `No ${TYPE_LABEL[tab].toLowerCase()} yet`}
            body={
              query.trim()
                ? `Nothing matches “${query.trim()}”. Create it as a new account?`
                : 'Accounts you pick here show up first next time.'
            }
            actionLabel={query.trim() ? `Create “${query.trim()}”` : undefined}
            onAction={
              query.trim()
                ? () => {
                    setOpen(false);
                    router.push({ pathname: '/add-account', params: { name: query.trim() } });
                  }
                : undefined
            }
            compact
          />
        ) : (
          visible.map((account, index) => (
            <View key={account.id}>
              {showsHeader(visible, index) ? (
                <Text variant="caption" tone="muted" style={styles.group}>
                  {groupLabel(account)}
                </Text>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: account.id === selectedAccountId }}
                onPress={() => choose(account.id)}
                android_ripple={{ color: colors.surfaceStrong }}
                style={({ pressed }) => [
                  styles.row,
                  { borderBottomColor: colors.border },
                  pressed ? { backgroundColor: colors.surfaceStrong } : null,
                ]}
              >
                <View style={styles.rowText}>
                  <Text variant="body" numberOfLines={1}>
                    {account.name}
                  </Text>
                  <Text variant="caption" tone="muted" numberOfLines={1}>
                    {account.subType ? humanise(account.subType) : humanise(account.type)}
                  </Text>
                </View>
                {account.id === selectedAccountId ? (
                  <Ionicons name="checkmark" size={20} color={colors.primaryStrong} />
                ) : null}
              </Pressable>
            </View>
          ))
        )}
      </Sheet>
    </View>
  );
}

function humanise(value: string): string {
  return value.replace(/-/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function groupLabel(account: Account): string {
  return TYPE_LABEL[account.type] ?? humanise(account.type);
}

function showsHeader(list: Account[], index: number): boolean {
  if (index === 0) return true;
  return groupLabel(list[index]) !== groupLabel(list[index - 1]);
}

const styles = StyleSheet.create({
  label: { marginBottom: space.xs },
  search: { paddingHorizontal: space.md, paddingTop: space.sm },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, paddingHorizontal: space.md, paddingVertical: space.sm },
  group: {
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    paddingHorizontal: space.md,
    paddingTop: space.md,
    paddingBottom: space.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 60,
    marginHorizontal: space.md,
    paddingVertical: space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.xs,
  },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
});
