import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  ListItem,
  Screen,
  SectionHeader,
  SkeletonList,
  SwipeableRow,
  Text,
  TextField,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import { useAddCategory, useDeleteCategory, useGetCategories } from '../../src/hooks/useQueries';
import { featureFor } from '../../src/lib/categories';

const TYPES = ['ASSET', 'LIABILITY', 'INCOME', 'EXPENSE'] as const;
type CategoryType = (typeof TYPES)[number];

export default function CategoriesScreen() {
  const { colors } = useTheme();
  const snackbar = useSnackbar();
  const { data: categories, isLoading, isError, isRefetching, refetch } = useGetCategories();
  const addCategory = useAddCategory();
  const deleteCategory = useDeleteCategory();

  const [type, setType] = useState<CategoryType>('ASSET');
  const [draft, setDraft] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);

  const rows = useMemo(
    () =>
      (categories ?? [])
        .filter((category) => category.type === type)
        .map((category) => {
          const key = category.key ?? category.name;
          const feature = featureFor(category.type, key);
          return { ...category, key, feature, locked: Boolean(category.isSystem) || Boolean(feature) };
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
    [categories, type],
  );

  const handleAdd = async () => {
    if (!draft.trim()) {
      setNameError('Enter a category name.');
      return;
    }
    setNameError(null);
    const createdName = draft.trim();
    const createdType = type;
    try {
      const created = (await addCategory.mutateAsync({ name: createdName, type: createdType })) as { id?: number } | undefined;
      setDraft('');
      snackbar.show({
        message: `${createdName} added`,
        tone: 'income',
        actionLabel: created?.id ? 'Undo' : undefined,
        onAction: created?.id
          ? () => {
              void deleteCategory.mutateAsync(created.id!).then(() => {
                snackbar.show({ message: `${createdName} removed` });
              });
            }
          : undefined,
      });
    } catch (error) {
      const message = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      snackbar.show({ message: message || 'Could not add that category', tone: 'expense' });
    }
  };

  const handleDelete = async (category: { id: number; name: string; type: string }) => {
    try {
      await deleteCategory.mutateAsync(category.id);
      snackbar.show({
        message: `${category.name} removed`,
        actionLabel: 'Undo',
        onAction: () => {
          void addCategory.mutateAsync({ name: category.name, type: category.type }).then(() => {
            snackbar.show({ message: `${category.name} restored`, tone: 'income' });
          });
        },
      });
    } catch (error) {
      const message = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      snackbar.show({ message: message || 'Could not remove that category', tone: 'expense' });
    }
  };

  return (
    <Screen
      title="Categories"
      eyebrow="Chart of accounts"
      info="chartOfAccounts"
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
    >
      <View style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
          {TYPES.map((entry) => (
            <Chip key={entry} label={entry} selected={entry === type} onPress={() => setType(entry)} />
          ))}
        </View>
        <Card padding={space.lg} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <TextField
              value={draft}
              onChangeText={(next) => {
                setDraft(next);
                if (nameError && next.trim()) setNameError(null);
              }}
              error={nameError ?? undefined}
              placeholder={`New ${type.toLowerCase()} category`}
              onSubmitEditing={() => void handleAdd()}
              returnKeyType="done"
            />
          </View>
          <Button
            label="Add"
            icon="add"
            size="md"
            loading={addCategory.isPending}
            onPress={() => void handleAdd()}
          />
        </Card>
      </View>

      {isError ? (
        <ErrorState message="Could not load categories." onRetry={() => void refetch()} />
      ) : isLoading ? (
        <SkeletonList rows={6} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon="pricetags-outline"
          title={`No ${type.toLowerCase()} categories`}
          body="Add one above and it becomes available when you classify a transaction."
        />
      ) : (
        <View style={{ gap: space.sm }}>
          <SectionHeader
            title={`${type[0]}${type.slice(1).toLowerCase()}`}
            hint={rows.some((row) => row.locked) ? 'Swipe to remove; fixed rows belong to a feature' : 'Swipe left to remove'}
          />
          <Card padding={0}>
            {rows.map((category, index) => (
              <SwipeableRow
                key={category.id}
                enabled={!category.locked}
                actions={[
                  {
                    label: 'Delete',
                    icon: 'trash-outline',
                    tone: colors.expense,
                    onPress: () => void handleDelete(category),
                  },
                ]}
              >
                <ListItem
                  title={category.name}
                  icon={category.locked ? 'lock-closed-outline' : 'pricetag-outline'}
                  iconTone={colors.mutedForeground}
                  divider={index < rows.length - 1}
                  trailing={
                    category.locked ? (
                      <Text variant="caption" tone="muted">
                        {category.feature ?? 'Fixed'}
                      </Text>
                    ) : (
                      <Button
                        label="Remove"
                        variant="ghost"
                        size="sm"
                        accent={colors.expense}
                        onPress={() => void handleDelete(category)}
                      />
                    )
                  }
                />
              </SwipeableRow>
            ))}
          </Card>
          <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
            Removing a category leaves the transactions that already used it untouched. Fixed rows are read by a feature
            such as Investments or Credit cards, so they stay put.
          </Text>
        </View>
      )}
    </Screen>
  );
}
