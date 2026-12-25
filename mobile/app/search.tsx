import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Card,
  Chip,
  EmptyState,
  ErrorState,
  IconButton,
  ListItem,
  Money,
  Screen,
  SectionHeader,
  SkeletonList,
  Text,
  TextField,
  useTheme,
} from '../src/design-system';
import { space } from '../src/design-system/tokens';
import { useSearch } from '../src/hooks/useAnalytics';

const SUGGESTIONS = ['Rent', 'Groceries', 'Salary', 'UPI', 'Fuel'];

type DateFilter = 'ALL' | 'YEAR' | 'MONTH';

const DATE_FILTERS: readonly { id: DateFilter; label: string }[] = [
  { id: 'ALL', label: 'All time' },
  { id: 'YEAR', label: 'This year' },
  { id: 'MONTH', label: 'Last 30 days' },
];

function inferMatchReason(
  hit: { description: string; accountName?: string | null; tags: string[]; amount: string },
  query: string,
): string {
  const q = query.trim().toLowerCase();
  if (!q) return 'Matched';
  if (hit.description.toLowerCase().includes(q)) return 'Matched description';
  if (hit.tags.some((t) => t.toLowerCase().includes(q))) return 'Matched tag';
  if (hit.accountName && hit.accountName.toLowerCase().includes(q)) return 'Matched account';
  if (/\d/.test(q)) return 'Matched amount';
  return 'Matched entry';
}

export default function SearchScreen() {
  const router = useRouter();
  const { colors, locale } = useTheme();
  const [term, setTerm] = useState('');
  const [dateFilter, setDateFilter] = useState<DateFilter>('ALL');
  const results = useSearch(term);
  const tooShort = term.trim().length < 2;

  const groupedTransactions = useMemo(() => {
    const raw = results.data?.transactions ?? [];
    const now = Date.now();
    const currentYear = new Date(now).getFullYear();
    const filtered = raw.filter((hit) => {
      if (dateFilter === 'ALL') return true;
      const d = new Date(hit.date);
      if (dateFilter === 'YEAR') return d.getFullYear() === currentYear;
      return now - d.getTime() <= 30 * 24 * 60 * 60 * 1000;
    });
    const buckets = new Map<string, typeof filtered>();
    for (const hit of filtered) {
      const year = String(new Date(hit.date).getFullYear());
      const list = buckets.get(year);
      if (list) list.push(hit);
      else buckets.set(year, [hit]);
    }
    return [...buckets.entries()].sort(([a], [b]) => Number(b) - Number(a));
  }, [results.data?.transactions, dateFilter]);

  const filteredCount = groupedTransactions.reduce((sum, [, list]) => sum + list.length, 0);

  return (
    <Screen
      title="Search"
      eyebrow="Everything you have recorded"
      info="search"
      right={<IconButton icon="close" label="Close search" onPress={() => router.back()} />}
    >
      <TextField
        label="Search"
        placeholder="Description, tag, account or amount"
        value={term}
        onChangeText={setTerm}
        autoFocus
        icon="search-outline"
        returnKeyType="search"
        accessibilityLabel="Search transactions and accounts"
      />

      <View style={styles.chips}>
        {DATE_FILTERS.map((opt) => (
          <Chip
            key={opt.id}
            label={opt.label}
            compact
            selected={dateFilter === opt.id}
            onPress={() => setDateFilter(opt.id)}
          />
        ))}
      </View>

      {tooShort ? (
        <View style={{ gap: space.md }}>
          <SectionHeader title="Try one of these" hint="Matched against descriptions, tags and accounts" />
          <View style={styles.chips}>
            {SUGGESTIONS.map((suggestion) => (
              <Chip key={suggestion} label={suggestion} onPress={() => setTerm(suggestion)} />
            ))}
          </View>
        </View>
      ) : results.error ? (
        <ErrorState message="Search is unavailable right now." onRetry={() => void results.refetch()} />
      ) : results.isLoading || results.isFetching ? (
        <SkeletonList rows={4} />
      ) : (
        <>
          <SectionHeader
            title="Transactions"
            hint={`${filteredCount} matched`}
          />
          {groupedTransactions.length === 0 ? (
            <EmptyState
              icon="search-outline"
              title={`Nothing matched "${term.trim()}"`}
              body="Try a shorter word, widen the date filter, or search an account name."
              actionLabel="Add new entry"
              onAction={() => router.push('/add-transaction')}
            />
          ) : (
            groupedTransactions.map(([year, hits]) => (
              <View key={year} style={{ gap: space.xs }}>
                <Text variant="eyebrow" tone="muted" style={{ paddingHorizontal: space.xs }}>
                  {year}
                </Text>
                <Card padding={0}>
                  {hits.map((hit, index) => (
                    <ListItem
                      key={hit.id}
                      title={hit.description || (hit.accountName ? `${hit.accountName} entry` : 'Transaction')}
                      subtitle={`${new Date(hit.date).toLocaleDateString(locale, {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}${hit.accountName ? ` · ${hit.accountName}` : ''}${
                        hit.tags.length ? ` · ${hit.tags.join(', ')}` : ''
                      }`}
                      meta={inferMatchReason(hit, term)}
                      divider={index < hits.length - 1}
                      onPress={() => router.push(`/edit-transaction/${hit.id}`)}
                      trailing={<Money value={hit.amount} size="title" />}
                      chevron
                    />
                  ))}
                </Card>
              </View>
            ))
          )}

          {(results.data?.accounts.length ?? 0) > 0 ? (
            <>
              <SectionHeader title="Accounts" hint="Open the ledger behind a balance" />
              <Card padding={0}>
                {results.data?.accounts.map((account, index) => (
                  <ListItem
                    key={account.id}
                    title={account.name}
                    subtitle={account.type.toLowerCase().replace(/_/g, ' ')}
                    icon="wallet-outline"
                    iconTone={colors.primaryStrong}
                    divider={index < (results.data?.accounts.length ?? 0) - 1}
                    trailing={<Money value={account.balance} size="title" />}
                    onPress={() => router.push(`/account-details/${account.id}`)}
                    chevron
                  />
                ))}
              </Card>
            </>
          ) : null}

          <Pressable
            onPress={() => {
              setTerm('');
              router.push('/transactions');
            }}
            style={({ pressed }) => [styles.footer, { opacity: pressed ? 0.6 : 1 }]}
            accessibilityRole="button"
            accessibilityLabel="Open Activity filters"
          >
            <Ionicons name="filter-outline" size={16} color={colors.mutedForeground} />
            <Text variant="caption" tone="muted">
              Narrow it down in Activity with filters for period, account and type
            </Text>
          </Pressable>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  footer: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.md },
});
