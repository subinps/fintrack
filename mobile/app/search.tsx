import React, { useState } from 'react';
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

export default function SearchScreen() {
  const router = useRouter();
  const { colors, locale, currency } = useTheme();
  const [term, setTerm] = useState('');
  const results = useSearch(term);
  const tooShort = term.trim().length < 2;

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
            hint={`${results.data?.totals.transactions ?? 0} matched`}
          />
          {(results.data?.transactions.length ?? 0) === 0 ? (
            <EmptyState
              icon="search-outline"
              title={`Nothing matched “${term.trim()}”`}
              body="Try a shorter word, a tag, or an account name."
              actionLabel="Add new entry"
              onAction={() => router.push('/add-transaction')}
            />
          ) : (
            <Card padding={0}>
              {results.data?.transactions.map((hit, index) => (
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
                  divider={index < (results.data?.transactions.length ?? 0) - 1}
                  onPress={() => router.push(`/edit-transaction/${hit.id}`)}
                  trailing={<Money value={hit.amount} size="title" />}
                  chevron
                />
              ))}
            </Card>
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
