import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Keyboard, KeyboardAvoidingView, Platform, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  IconButton,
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
import { useEditAccount, useGetAccounts, useGetCategories } from '../../src/hooks/useQueries';
import { useAccountDeletion } from '../../src/features/account/AccountDeleteFlow';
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
  const navigation = useNavigation();
  const allowExitRef = useRef(false);
  const { id } = useLocalSearchParams<{ id: string }>();
  const accountId = Number(id);
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const snackbar = useSnackbar();

  const editAccount = useEditAccount();
  const { confirmDelete: confirmAccountDelete, hardDeleteSheet } = useAccountDeletion(() => {
    allowExitRef.current = true;
    router.replace('/(tabs)/accounts');
  });
  const { data: accounts, isLoading, isError, refetch } = useGetAccounts();
  const { data: dynamicCategories } = useGetCategories();

  const account = accounts?.find((entry) => entry.id === accountId);
  const editBlocked = isLoading || isError || !account;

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
  const [moreOpen, setMoreOpen] = useState(false);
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

  const isDirty = Boolean(
    account &&
      (nameRef.current.trim() !== account.name ||
        balanceRef.current.trim() !== seededValues.balance ||
        type !== account.type ||
        subType !== (account.subType ?? '')),
  );

  useEffect(() => {
    const sub = navigation.addListener('beforeRemove', (e) => {
      if (allowExitRef.current || !isDirty || editAccount.isPending) return;
      e.preventDefault();
      Alert.alert(
        'Discard changes?',
        'You have unsaved edits to this account.',
        [
          { text: 'Keep editing', style: 'cancel' },
          {
            text: 'Discard',
            style: 'destructive',
            onPress: () => {
              allowExitRef.current = true;
              navigation.dispatch(e.data.action);
            },
          },
        ],
      );
    });
    return sub;
  }, [navigation, isDirty, editAccount.isPending]);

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
    const prev = account
      ? {
          name: account.name,
          type: account.type,
          subType: account.subType ?? '',
          ...termsToAccountPayload(accountCategoryKind(account.type, account.subType ?? ''), termsFromAccount(account), {
            editMode: true,
            openingBalance: minorToDecimal(minor(account.balance)),
          }),
        }
      : null;
    try {
      await editAccount.mutateAsync({ id: accountId, name: trimmedName, type, subType, ...categoryPayload });
      snackbar.show({
        message: `${trimmedName} saved`,
        tone: 'income',
        actionLabel: prev ? 'Undo' : undefined,
        onAction: prev
          ? () => {
              void editAccount.mutateAsync({ id: accountId, ...prev }).then(() => {
                snackbar.show({ message: 'Changes undone', tone: 'income' });
              });
            }
          : undefined,
      });
      allowExitRef.current = true;
      router.back();
    } catch (submitError) {
      snackbar.show({ message: 'Could not save the account', tone: 'expense' });
    }
  };

  const confirmDelete = () => {
    if (account) confirmAccountDelete(account);
  };

  if (isLoading) {
    return (
      <Screen title="Edit account">
        <SkeletonList rows={3} />
      </Screen>
    );
  }

  if (isError) {
    return (
      <Screen title="Edit account">
        <ErrorState message="Could not load account details." onRetry={() => void refetch()} />
      </Screen>
    );
  }

  if (!account) {
    return (
      <Screen title="Edit account">
        <EmptyState
          icon="wallet-outline"
          title="Account not found"
          body="This account could not be loaded or may have been removed."
          actionLabel="Go back"
          onAction={() => router.back()}
        />
      </Screen>
    );
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.background }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={{ flex: 1 }}>
        <Screen
          title={account.name}
          eyebrow="Account settings"
          right={
            <IconButton
              icon="ellipsis-vertical"
              label="More actions"
              disabled={editBlocked}
              onPress={() => setMoreOpen(true)}
            />
          }
        >
      <Card key={seededValues.key} padding={space.lg} style={{ gap: space.md }}>
        <TextField
          label="Account name"
          defaultValue={seededValues.name}
          selectTextOnFocus
          onChangeText={(text) => {
            nameRef.current = text;
            if (error) setError(null);
          }}
          error={error ?? undefined}
        />
        <TextField
          label="Opening balance"
          defaultValue={seededValues.balance}
          selectTextOnFocus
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
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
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
        </View>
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

      <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
        The balance above is the posted balance from the ledger, not an editable field for history.
      </Text>

      <Sheet visible={moreOpen} onClose={() => setMoreOpen(false)} title="More actions">
        <Card padding={0}>
          <ListItem
            title="View transactions"
            subtitle="Open the history for this account"
            icon="book-outline"
            iconTone={colors.primaryStrong}
            divider
            onPress={() => {
              setMoreOpen(false);
              router.push({ pathname: '/ledger/[id]', params: { id: account.id } });
            }}
          />
          <ListItem
            title="Delete account"
            subtitle="Archive or permanently delete this account"
            icon="trash-outline"
            iconTone={colors.expense}
            titleStyle={{ color: colors.expense }}
            onPress={() => {
              setMoreOpen(false);
              confirmDelete();
            }}
          />
        </Card>
      </Sheet>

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
      {hardDeleteSheet}
    </Screen>
      </View>
      <View
        style={{
          borderTopWidth: 1,
          borderTopColor: colors.border,
          backgroundColor: colors.surface,
          paddingHorizontal: space.lg,
          paddingTop: space.sm,
          paddingBottom: Math.max(insets.bottom, space.sm),
          gap: space.xs,
        }}
      >
        {error ? (
          <Text variant="caption" color={colors.expense} accessibilityLiveRegion="polite">
            {error}
          </Text>
        ) : null}
        <Button
          label={editAccount.isPending ? 'Saving…' : 'Save changes'}
          fullWidth
          size="lg"
          loading={editAccount.isPending}
          disabled={editBlocked || editAccount.isPending}
          onPress={() => void save()}
        />
      </View>
    </KeyboardAvoidingView>
  );
}
