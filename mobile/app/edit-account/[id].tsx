import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Button,
  Card,
  Chip,
  ListItem,
  Screen,
  SectionHeader,
  Sheet,
  SkeletonList,
  Text,
  TextField,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import { useDeleteAccount, useEditAccount, useGetAccounts, useGetCategories } from '../../src/hooks/useQueries';
import { useAlert } from '../../src/context/AlertContext';
import { decimalToMinor, minor, minorToDecimal, type Paise } from '../../src/lib/money';

const TYPES = ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'] as const;

const DEFAULT_CATEGORIES: Record<string, string[]> = {
  ASSET: ['Savings', 'Current', 'Wallet', 'Cash', 'Stock', 'Mutual Fund', 'Crypto', 'ETF', 'Bond', 'Other Investment', 'Receivable', 'Property', 'Vehicle', 'Gold', 'Other Asset'],
  LIABILITY: ['Credit Card', 'Loan', 'Mortgage', 'Payable', 'Overdraft', 'Other Liability'],
  INCOME: ['Salary', 'Freelance', 'Business', 'Dividend', 'Interest', 'Rental', 'Refund', 'Gift', 'Bonus', 'Grant', 'Other Income'],
  EXPENSE: ['Food', 'Groceries', 'Rent', 'Utilities', 'Transportation', 'Entertainment', 'Health', 'Shopping', 'Travel', 'Education', 'Insurance', 'Tax', 'Donation', 'Subscriptions', 'Personal Care', 'Home', 'Kids', 'Pets', 'Other Expense'],
  EQUITY: ['Opening Balance', 'Capital', 'Retained Earnings'],
};

export default function EditAccountScreen() {
  const router = useRouter();
  const { showAlert } = useAlert();
  const { id } = useLocalSearchParams<{ id: string }>();
  const accountId = Number(id);
  const { colors } = useTheme();
  const snackbar = useSnackbar();

  const editAccount = useEditAccount();
  const deleteAccount = useDeleteAccount();
  const { data: accounts, isLoading } = useGetAccounts();
  const { data: dynamicCategories } = useGetCategories();

  const account = accounts?.find((entry) => entry.id === accountId);

  const [name, setName] = useState('');
  const [balance, setBalance] = useState('');
  const [type, setType] = useState<string>('ASSET');
  const [subType, setSubType] = useState('');
  const [showCategories, setShowCategories] = useState(false);
  const [customCategory, setCustomCategory] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!account) return;
    setName(account.name);
    setBalance(minorToDecimal(minor(account.balance)));
    setType(account.type);
    setSubType(account.subType ?? '');
  }, [account]);

  const categories = useMemo(() => {
    const defaults = DEFAULT_CATEGORIES[type] ?? [];
    const dynamic = (dynamicCategories ?? []).filter((entry) => entry.type === type).map((entry) => entry.name);
    return Array.from(new Set([...defaults, ...dynamic])).sort((a, b) => a.localeCompare(b));
  }, [type, dynamicCategories]);

  const save = async () => {
    if (!name.trim()) {
      setError('An account needs a name.');
      return;
    }
    setError(null);
    try {
      await editAccount.mutateAsync({ id: accountId, name: name.trim(), type, subType });
      router.back();
    } catch (submitError) {
      snackbar.show({ message: 'Could not save the account', tone: 'expense' });
    }
  };

  const confirmDelete = () => {
    showAlert('Delete account', 'This removes the account and every transaction attached to it.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteAccount.mutateAsync(accountId);
            router.back();
          } catch (deleteError) {
            snackbar.show({ message: 'Could not delete the account', tone: 'expense' });
          }
        },
      },
    ]);
  };

  if (isLoading) {
    return (
      <Screen title="Edit account">
        <SkeletonList rows={3} />
      </Screen>
    );
  }

  return (
    <Screen
      title={account?.name ?? 'Edit account'}
      eyebrow="Chart of accounts"
      right={<Button label="Cancel" variant="ghost" size="sm" onPress={() => router.back()} />}
    >
      <Card padding={space.lg} style={{ gap: space.md }}>
        <TextField
          label="Account name"
          value={name}
          onChangeText={(text) => {
            setName(text);
            setError(null);
          }}
          error={error ?? undefined}
        />
        <TextField
          label="Opening balance"
          value={balance}
          onChangeText={setBalance}
          keyboardType="decimal-pad"
          amount
          hint="Changing this does not rewrite past ledger entries."
        />
      </Card>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Type" />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs }}>
          {TYPES.map((entry) => (
            <Chip
              key={entry}
              label={entry}
              selected={entry === type}
              onPress={() => {
                setType(entry);
                setSubType('');
              }}
            />
          ))}
        </ScrollView>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Category" />
        <Card padding={0}>
          <ListItem
            title={subType || 'Choose a category'}
            subtitle={subType ? 'Tap to change' : 'Not set'}
            icon="pricetags-outline"
            iconTone={colors.mutedForeground}
            chevron
            onPress={() => setShowCategories(true)}
          />
        </Card>
      </View>

      <Button
        label={editAccount.isPending ? 'Saving…' : 'Save changes'}
        fullWidth
        size="lg"
        loading={editAccount.isPending}
        onPress={() => void save()}
      />
      <Button
        label="Delete account"
        variant="ghost"
        icon="trash-outline"
        accent={colors.expense}
        onPress={confirmDelete}
      />
      <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
        The balance above is the posted balance from the ledger, not an editable field for history.
      </Text>

      <Sheet visible={showCategories} onClose={() => setShowCategories(false)} title="Category">
        <View style={{ gap: space.md }}>
          <TextField
            value={customCategory}
            onChangeText={setCustomCategory}
            placeholder="Add your own…"
            icon="add"
            onSubmitEditing={() => {
              if (customCategory.trim()) {
                setSubType(customCategory.trim());
                setCustomCategory('');
                setShowCategories(false);
              }
            }}
          />
          <Card padding={0}>
            {categories.map((category, index) => (
              <ListItem
                key={category}
                title={category}
                icon={subType === category ? 'checkmark-circle' : 'ellipse-outline'}
                iconTone={subType === category ? colors.primary : colors.mutedForeground}
                divider={index < categories.length - 1}
                onPress={() => {
                  setSubType(category);
                  setShowCategories(false);
                }}
              />
            ))}
          </Card>
        </View>
      </Sheet>
    </Screen>
  );
}
