import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  IconButton,
  ListItem,
  Money,
  Screen,
  Sheet,
  SkeletonList,
  SwipeableRow,
  Text,
  TextField,
  useSnackbar,
  useTheme,
} from '../src/design-system';
import { alpha, radius, space } from '../src/design-system/tokens';
import {
  useGetAccounts,
  useGetArchivedAccounts,
  useGetCategories,
  useRestoreAccount,
  useUpdateCategory,
  type Account,
  type Category,
} from '../src/hooks/useQueries';
import { useAccountDeletion } from '../src/features/account/AccountDeleteFlow';
import { minor, sumPaise } from '../src/lib/money';
import { categoryLabel, featureFor } from '../src/lib/categories';

const TYPES = ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'] as const;
type AccountType = (typeof TYPES)[number];

const LABELS: Record<AccountType, string> = {
  ASSET: 'Assets',
  LIABILITY: 'Liabilities',
  EQUITY: 'Equity',
  INCOME: 'Income',
  EXPENSE: 'Expenses',
};

const TYPE_ICONS: Record<AccountType, keyof typeof Ionicons.glyphMap> = {
  ASSET: 'wallet-outline',
  LIABILITY: 'card-outline',
  EQUITY: 'pie-chart-outline',
  INCOME: 'trending-up-outline',
  EXPENSE: 'receipt-outline',
};

const kindLabel = (subType?: string) => (subType ? categoryLabel(subType) : '');

const normalizeKey = (value?: string | null) =>
  (value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

export default function ChartOfAccountsScreen() {
  const router = useRouter();
  const snackbar = useSnackbar();
  const { initialSearch } = useLocalSearchParams<{ initialSearch?: string }>();
  const { colors } = useTheme();
  const { data: accounts, isLoading, error, isRefetching, refetch } = useGetAccounts();
  const [showArchived, setShowArchived] = useState(false);
  const archivedQuery = useGetArchivedAccounts(showArchived);
  const restoreAccount = useRestoreAccount();
  const { data: categories } = useGetCategories();
  const updateCategory = useUpdateCategory();
  const { confirmDelete, hardDeleteSheet } = useAccountDeletion();

  const [query, setQuery] = useState('');
  const [type, setType] = useState<AccountType>(
    initialSearch && TYPES.includes(initialSearch as AccountType) ? (initialSearch as AccountType) : 'ASSET',
  );
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());
  const [allExpandedByDefault, setAllExpandedByDefault] = useState(true);

  const [renameTarget, setRenameTarget] = useState<{
    category: Category;
    locked: boolean;
    feature?: string;
  } | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);

  const countsByType = useMemo(() => {
    const map: Record<AccountType, number> = { ASSET: 0, LIABILITY: 0, EQUITY: 0, INCOME: 0, EXPENSE: 0 };
    for (const acc of accounts ?? []) {
      if (acc.type in map) map[acc.type as AccountType] += 1;
    }
    return map;
  }, [accounts]);

  const categoryIndex = useMemo(() => {
    const map = new Map<string, Category>();
    for (const cat of categories ?? []) {
      if (cat.type !== type) continue;
      map.set(normalizeKey(cat.name), cat);
      if (cat.key) map.set(normalizeKey(cat.key), cat);
    }
    return map;
  }, [categories, type]);

  const groups = useMemo(() => {
    const term = query.trim().toLowerCase();
    const filtered = (accounts ?? []).filter((account) => {
      if (account.type !== type) return false;
      if (!term) return true;
      return (
        account.name.toLowerCase().includes(term) ||
        (account.subType ?? '').toLowerCase().includes(term) ||
        kindLabel(account.subType).toLowerCase().includes(term)
      );
    });

    const buckets = new Map<string, { label: string; rawSubType: string; rows: Account[] }>();
    for (const account of filtered) {
      const label = kindLabel(account.subType) || 'Unclassified';
      const bucketKey = normalizeKey(label) || 'unclassified';
      const existing = buckets.get(bucketKey);
      if (existing) {
        existing.rows.push(account);
      } else {
        buckets.set(bucketKey, { label, rawSubType: account.subType ?? '', rows: [account] });
      }
    }

    return [...buckets.entries()]
      .sort(([, a], [, b]) => a.label.localeCompare(b.label))
      .map(([key, bucket]) => {
        const matchedCat =
          categoryIndex.get(key) ?? categoryIndex.get(normalizeKey(bucket.rawSubType)) ?? null;
        const feature = matchedCat ? featureFor(matchedCat.type, matchedCat.key ?? matchedCat.name) : undefined;
        const locked = Boolean(matchedCat?.isSystem) || Boolean(feature);
        return {
          key,
          label: matchedCat?.name ?? bucket.label,
          category: matchedCat,
          locked,
          feature,
          rows: [...bucket.rows].sort((a, b) => a.name.localeCompare(b.name)),
          total: sumPaise(bucket.rows.map((row) => minor(row.balance))),
        };
      });
  }, [accounts, query, type, categoryIndex]);

  const total = useMemo(() => sumPaise(groups.map((group) => group.total)), [groups]);
  const totalAccounts = useMemo(() => groups.reduce((count, group) => count + group.rows.length, 0), [groups]);
  const tone = type === 'LIABILITY' || type === 'EXPENSE' ? 'expense' : 'income';
  const searching = query.trim().length > 0;

  const isExpanded = (key: string) => {
    if (searching) return true;
    return allExpandedByDefault ? !expandedKeys.has(key) : expandedKeys.has(key);
  };

  const toggleGroup = (key: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleExpandAll = () => {
    setExpandedKeys(new Set());
    setAllExpandedByDefault((prev) => !prev);
  };

  const openRename = (group: (typeof groups)[number]) => {
    if (!group.category) return;
    setRenameTarget({ category: group.category, locked: group.locked, feature: group.feature ?? undefined });
    setRenameDraft(group.category.name);
    setRenameError(null);
  };

  const submitRename = async () => {
    if (!renameTarget) return;
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      setRenameError('Enter a category name.');
      return;
    }
    if (trimmed === renameTarget.category.name) {
      setRenameTarget(null);
      return;
    }
    setRenameError(null);
    try {
      await updateCategory.mutateAsync({ id: renameTarget.category.id, name: trimmed });
      snackbar.show({ message: `Renamed to "${trimmed}"`, tone: 'income' });
      setRenameTarget(null);
    } catch (err) {
      const message = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      setRenameError(message || 'Could not rename category.');
    }
  };

  return (
    <>
      <Screen
        title="Chart of accounts"
        eyebrow={LABELS[type]}
        info="chartOfAccounts"
        refreshing={isRefetching}
        onRefresh={() => void refetch()}
        contentStyle={{ gap: space.md, paddingBottom: 96 }}
      >
        {/* Type switcher chips with account counts */}
        <View style={styles.chipWrap}>
          {TYPES.map((entry) => (
            <Chip
              key={entry}
              label={`${LABELS[entry]} (${countsByType[entry]})`}
              selected={entry === type}
              compact
              onPress={() => {
                setType(entry);
                setExpandedKeys(new Set());
              }}
            />
          ))}
        </View>

        {/* Search + quick actions */}
        <TextField
          value={query}
          onChangeText={setQuery}
          placeholder={`Search ${LABELS[type].toLowerCase()} or categories`}
          icon="search"
          returnKeyType="search"
          clearButtonMode="while-editing"
        />

        <View style={styles.actionRow}>
          <Button
            label={allExpandedByDefault ? 'Collapse all' : 'Expand all'}
            variant="ghost"
            size="sm"
            icon={allExpandedByDefault ? 'contract-outline' : 'expand-outline'}
            onPress={toggleExpandAll}
          />
          <View style={styles.actionRight}>
            <Chip
              label="Archived"
              icon="archive-outline"
              compact
              selected={showArchived}
              onPress={() => setShowArchived((prev) => !prev)}
            />
            <Button
              label="Categories"
              variant="outline"
              size="sm"
              icon="pricetags-outline"
              onPress={() => router.push('/settings/categories' as never)}
            />
            <Button
              label="Add account"
              size="sm"
              icon="add"
              onPress={() => router.push('/add-account' as never)}
            />
          </View>
        </View>

        {/* Summary hero */}
        <Card padding={space.lg} style={styles.summaryCard}>
          <View style={{ gap: 2 }}>
            <Text variant="eyebrow" tone="muted">
              {LABELS[type].toUpperCase()}
            </Text>
            <Text variant="caption" tone="muted">
              {groups.length} {groups.length === 1 ? 'category' : 'categories'} · {totalAccounts}{' '}
              {totalAccounts === 1 ? 'account' : 'accounts'}
            </Text>
          </View>
          <Money value={total} size="h2" tone={tone} />
        </Card>

        {/* Accordion category hierarchy */}
        {error ? (
          <ErrorState message="Could not load chart of accounts." onRetry={() => void refetch()} />
        ) : isLoading ? (
          <SkeletonList rows={6} />
        ) : groups.length === 0 ? (
          <Card>
            <EmptyState
              icon="git-branch-outline"
              title={query ? 'Nothing matches' : `No ${LABELS[type].toLowerCase()} yet`}
              body={query ? 'Try a shorter search.' : 'Add an account and it appears under its category here.'}
              actionLabel={query ? undefined : 'Add account'}
              onAction={query ? undefined : () => router.push('/add-account' as never)}
            />
          </Card>
        ) : (
          <View style={{ gap: space.sm }}>
            {groups.map((group) => {
              const open = isExpanded(group.key);
              return (
                <Card key={group.key} padding={0} style={{ overflow: 'hidden' }}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded: open }}
                    accessibilityLabel={`${group.label}, ${group.rows.length} accounts`}
                    onPress={() => toggleGroup(group.key)}
                    style={({ pressed }) => [
                      styles.accordionHeader,
                      {
                        backgroundColor: pressed ? colors.surfaceStrong : colors.card,
                        borderBottomWidth: open ? StyleSheet.hairlineWidth : 0,
                        borderBottomColor: colors.border,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.chevronTile,
                        { backgroundColor: alpha(tone === 'expense' ? colors.expense : colors.income, 0.12) },
                      ]}
                    >
                      <Ionicons
                        name={open ? 'chevron-down' : 'chevron-forward'}
                        size={16}
                        color={tone === 'expense' ? colors.expense : colors.income}
                      />
                    </View>
                    <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                      <View style={styles.titleRow}>
                        <Text variant="label" numberOfLines={1} style={{ flexShrink: 1 }}>
                          {group.label}
                        </Text>
                        <View style={[styles.countPill, { backgroundColor: colors.surfaceStrong }]}>
                          <Text variant="caption" tone="muted" tabular>
                            {group.rows.length}
                          </Text>
                        </View>
                        {group.locked ? (
                          <Ionicons name="lock-closed-outline" size={12} color={colors.mutedForeground} />
                        ) : null}
                      </View>
                      {group.feature ? (
                        <Text variant="caption" tone="muted" numberOfLines={1}>
                          {group.feature}
                        </Text>
                      ) : null}
                    </View>
                    <Money
                      value={group.total}
                      size="body"
                      tone={group.total < 0n ? 'expense' : tone}
                    />
                    {group.category && !group.locked ? (
                      <IconButton
                        icon="create-outline"
                        label={`Rename ${group.label}`}
                        onPress={() => openRename(group)}
                      />
                    ) : null}
                  </Pressable>

                  {open ? (
                    <View style={{ backgroundColor: colors.surface }}>
                      {group.rows.map((account, index) => (
                        <View
                          key={account.id}
                          style={[
                            styles.childWrap,
                            { borderLeftColor: alpha(colors.primary, 0.25) },
                          ]}
                        >
                          <SwipeableRow
                            rowKey={account.id}
                            groupPosition={index === group.rows.length - 1 ? 'last' : 'middle'}
                            actions={[
                              {
                                label: 'Delete',
                                icon: 'trash-outline',
                                tone: colors.expense,
                                onPress: () => confirmDelete(account),
                              },
                            ]}
                          >
                            <View style={{ backgroundColor: colors.surface }}>
                              <ListItem
                                title={account.name}
                                subtitle={group.label}
                                icon={TYPE_ICONS[type]}
                                iconTone={tone === 'expense' ? colors.expense : colors.income}
                                trailing={<Money value={minor(account.balance)} size="body" tone={tone} />}
                                divider={index < group.rows.length - 1}
                                chevron
                                onPress={() =>
                                  router.push({ pathname: '/ledger/[id]', params: { id: account.id } } as never)
                                }
                              />
                            </View>
                          </SwipeableRow>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </Card>
              );
            })}
          </View>
        )}

        {showArchived ? (
          <View style={{ gap: space.sm, paddingTop: space.sm }}>
            <Text variant="eyebrow" tone="muted">
              ARCHIVED ACCOUNTS ({(archivedQuery.data ?? []).length})
            </Text>
            {archivedQuery.isLoading ? (
              <SkeletonList rows={2} />
            ) : (archivedQuery.data ?? []).length === 0 ? (
              <Card padding={space.md}>
                <Text variant="caption" tone="muted">
                  No archived accounts found.
                </Text>
              </Card>
            ) : (
              <Card padding={0}>
                {(archivedQuery.data ?? []).map((acc, idx, arr) => {
                  const bal = minor(acc.balance);
                  return (
                    <ListItem
                      key={acc.id}
                      title={acc.name}
                      subtitle={`${LABELS[acc.type as AccountType] ?? acc.type}${acc.subType ? ` · ${kindLabel(acc.subType)}` : ''}`}
                      icon="archive-outline"
                      iconTone={colors.mutedForeground}
                      divider={idx < arr.length - 1}
                      trailing={
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                          <Money value={bal} size="caption" tone={bal < 0n ? 'expense' : 'muted'} />
                          <IconButton
                            icon="refresh-outline"
                            label={`Restore ${acc.name}`}
                            onPress={async () => {
                              try {
                                await restoreAccount.mutateAsync(acc.id);
                                snackbar.show({ message: `Restored "${acc.name}"`, tone: 'income' });
                              } catch (err) {
                                const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
                                snackbar.show({ message: msg || 'Could not restore account', tone: 'expense' });
                              }
                            }}
                          />
                          <IconButton
                            icon="trash-outline"
                            label={`Delete ${acc.name} permanently`}
                            color={colors.expense}
                            onPress={() => confirmDelete(acc)}
                          />
                        </View>
                      }
                    />
                  );
                })}
              </Card>
            )}
          </View>
        ) : null}
      </Screen>

      <Sheet
        visible={renameTarget !== null}
        onClose={() => setRenameTarget(null)}
        title="Rename category"
        description={
          renameTarget
            ? `Renaming "${renameTarget.category.name}" automatically updates every account linked to it.`
            : undefined
        }
        footer={
          <Button
            label="Save name"
            fullWidth
            loading={updateCategory.isPending}
            onPress={() => void submitRename()}
          />
        }
      >
        <View style={{ gap: space.sm, paddingBottom: space.md }}>
          <TextField
            label="Category name"
            value={renameDraft}
            onChangeText={(text) => {
              setRenameDraft(text);
              if (renameError) setRenameError(null);
            }}
            placeholder="e.g. Subscriptions"
            autoFocus
          />
          {renameError ? (
            <Text variant="caption" tone="expense">
              {renameError}
            </Text>
          ) : null}
        </View>
      </Sheet>

      {hardDeleteSheet}
    </>
  );
}

const styles = StyleSheet.create({
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xs,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.xs,
    flexWrap: 'wrap',
  },
  actionRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
  summaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
  },
  accordionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.md,
    minHeight: 56,
  },
  chevronTile: {
    width: 28,
    height: 28,
    borderRadius: radius.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  countPill: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radius.xs,
  },
  childWrap: {
    marginLeft: space.lg,
    borderLeftWidth: 2,
  },
});
