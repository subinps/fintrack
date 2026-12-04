import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import {
  Button,
  Card,
  Chip,
  EmptyState,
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

const TYPES = ['ASSET', 'LIABILITY', 'INCOME', 'EXPENSE'] as const;
type CategoryType = (typeof TYPES)[number];

export default function CategoriesScreen() {
  const { colors } = useTheme();
  const snackbar = useSnackbar();
  const { data: categories, isLoading } = useGetCategories();
  const addCategory = useAddCategory();
  const deleteCategory = useDeleteCategory();

  const [type, setType] = useState<CategoryType>('ASSET');
  const [draft, setDraft] = useState('');

  const rows = useMemo(
    () => (categories ?? []).filter((category) => category.type === type).sort((a, b) => a.name.localeCompare(b.name)),
    [categories, type],
  );

  const handleAdd = async () => {
    if (!draft.trim()) return;
    try {
      await addCategory.mutateAsync({ name: draft.trim(), type });
      setDraft('');
      snackbar.show({ message: `${draft.trim()} added` });
    } catch (error) {
      snackbar.show({ message: 'Could not add that category', tone: 'expense' });
    }
  };

  return (
    <Screen title="Categories" eyebrow="Chart of accounts">
      <View style={{ gap: space.md }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs }}>
          {TYPES.map((entry) => (
            <Chip key={entry} label={entry} selected={entry === type} onPress={() => setType(entry)} />
          ))}
        </ScrollView>
        <Card padding={space.lg} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <TextField
              value={draft}
              onChangeText={setDraft}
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
            disabled={!draft.trim()}
            onPress={() => void handleAdd()}
          />
        </Card>
      </View>

      {isLoading ? (
        <SkeletonList rows={6} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon="pricetags-outline"
          title={`No ${type.toLowerCase()} categories`}
          body="Add one above and it becomes available when you classify a transaction."
        />
      ) : (
        <View style={{ gap: space.sm }}>
          <SectionHeader title={`${type[0]}${type.slice(1).toLowerCase()}`} hint="Swipe left to remove" />
          <Card padding={0}>
            {rows.map((category, index) => (
              <SwipeableRow
                key={category.id}
                actions={[
                  {
                    label: 'Delete',
                    icon: 'trash-outline',
                    tone: colors.expense,
                    onPress: () => deleteCategory.mutate(category.id),
                  },
                ]}
              >
                <ListItem
                  title={category.name}
                  icon="pricetag-outline"
                  iconTone={colors.mutedForeground}
                  divider={index < rows.length - 1}
                  trailing={
                    <Button
                      label="Remove"
                      variant="ghost"
                      size="sm"
                      accent={colors.expense}
                      onPress={() => deleteCategory.mutate(category.id)}
                    />
                  }
                />
              </SwipeableRow>
            ))}
          </Card>
          <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
            Removing a category leaves the transactions that already used it untouched.
          </Text>
        </View>
      )}
    </Screen>
  );
}
