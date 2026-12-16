import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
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
import { accountCategoryKind } from '../../src/lib/categories';
import {
  CategoryAccountFields,
  EMPTY_CATEGORY_TERMS,
  termsFromAccount,
  termsToAccountPayload,
  type CategoryAccountTerms,
} from '../../src/components/CategoryAccountFields';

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

  const nameRef = useRef('');
  const balanceRef = useRef('');
  const seededIdRef = useRef<number | null>(null);
  const [seededValues, setSeededValues] = useState<{ key: string; name: string; balance: string }>({
    key: 'init',
    name: '',
    balance: '',
  });
  const [type, setType] = useState<string>('ASSET');
  const [subType, setSubType] = useState('');
  const [categoryTerms, setCategoryTerms] = useState<CategoryAccountTerms>(EMPTY_CATEGORY_TERMS);
  const [showCategories, setShowCategories] = useState(false);
  const [customCategory, setCustomCategory] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!account || seededIdRef.current === account.id) return;
    seededIdRef.current = account.id;
    const initialBalance = minorToDecimal(minor(account.balance));
    nameRef.current = account.name;
    balanceRef.current = initialBalance;
    setSeededValues({ key: `acct-${account.id}`, name: account.name, balance: initialBalance });
    setType(account.type);
    setSubType(account.subType ?? '');
    setCategoryTerms(termsFromAccount(account));
  }, [account]);

  const categories = useMemo(() => {
    const defaults = DEFAULT_CATEGORIES[type] ?? [];
    const dynamic = (dynamicCategories ?? []).filter((entry) => entry.type === type).map((entry) => entry.name);
    return Array.from(new Set([...defaults, ...dynamic])).sort((a, b) => a.localeCompare(b));
  }, [type, dynamicCategories]);

  const filteredCategories = useMemo(() => {
    const q = customCategory.trim().toLowerCase();
    return q ? categories.filter((c) => c.toLowerCase().includes(q)) : categories;
  }, [categories, customCategory]);

  const save = async () => {
    const trimmedName = nameRef.current.trim();
    if (!trimmedName) {
      setError('An account needs a name.');
      return;
    }
    setError(null);
    const kind = accountCategoryKind(type, subType);
    const categoryPayload = termsToAccountPayload(kind, categoryTerms, {
      editMode: true,
      openingBalance: balanceRef.current,
    });
    try {
      await editAccount.mutateAsync({ id: accountId, name: trimmedName, type, subType, ...categoryPayload });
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
      <Card key={seededValues.key} padding={space.lg} style={{ gap: space.md }}>
        <TextField
          label="Account name"
          defaultValue={seededValues.name}
          onChangeText={(text) => {
            nameRef.current = text;
            if (error) setError(null);
          }}
          error={error ?? undefined}
        />
        <TextField
          label="Opening balance"
          defaultValue={seededValues.balance}
          onChangeText={(text) => {
            balanceRef.current = text;
          }}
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
                setCategoryTerms(EMPTY_CATEGORY_TERMS);
              }}
            />
          ))}
        </ScrollView>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Ledger group" />
        <Card padding={0}>
          <ListItem
            title={subType || 'Choose a group'}
            subtitle={subType ? 'Tap to change' : 'Not set'}
            icon="pricetags-outline"
            iconTone={colors.mutedForeground}
            chevron
            onPress={() => {
              Keyboard.dismiss();
              setShowCategories(true);
            }}
          />
        </Card>
      </View>

      <CategoryAccountFields
        type={type}
        subType={subType}
        terms={categoryTerms}
        onChange={setCategoryTerms}
        openingBalance={seededValues.balance}
        editMode
      />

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

      <Sheet visible={showCategories} onClose={() => setShowCategories(false)} title="Ledger group" height="72%" scroll={false}>
        {showCategories ? (
          <View style={{ flex: 1, minHeight: 0, gap: space.md }}>
            <TextField
              value={customCategory}
              onChangeText={setCustomCategory}
              placeholder="Search or add your own…"
              icon="search-outline"
              onSubmitEditing={() => {
                if (customCategory.trim()) {
                  setSubType(customCategory.trim());
                  setCustomCategory('');
                  setShowCategories(false);
                }
              }}
            />
            <ScrollView
              style={{ flex: 1, minHeight: 0 }}
              keyboardShouldPersistTaps="always"
              removeClippedSubviews={false}
              showsVerticalScrollIndicator={false}
            >
              <Card padding={0}>
                {filteredCategories.map((category, index) => (
                  <ListItem
                    key={category}
                    title={category}
                    icon={subType === category ? 'checkmark-circle' : 'ellipse-outline'}
                    iconTone={subType === category ? colors.primary : colors.mutedForeground}
                    divider={index < filteredCategories.length - 1}
                    onPress={() => {
                      Keyboard.dismiss();
                      setSubType(category);
                      setCustomCategory('');
                      setShowCategories(false);
                    }}
                  />
                ))}
              </Card>
            </ScrollView>
            {customCategory.trim() && !filteredCategories.some((c) => c.toLowerCase() === customCategory.trim().toLowerCase()) ? (
              <Button
                label={`Use “${customCategory.trim()}”`}
                icon="add"
                fullWidth
                onPress={() => {
                  setSubType(customCategory.trim());
                  setCustomCategory('');
                  setShowCategories(false);
                }}
              />
            ) : null}
          </View>
        ) : null}
      </Sheet>
    </Screen>
  );
}
