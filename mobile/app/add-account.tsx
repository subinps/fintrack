import React, { useMemo, useRef, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Button,
  Card,
  Chip,
  ListItem,
  Screen,
  SectionHeader,
  Sheet,
  Text,
  TextField,
  useSnackbar,
  useTheme,
} from '../src/design-system';
import { space } from '../src/design-system/tokens';
import { useAddAccount, useDeleteAccount, useGetCategories } from '../src/hooks/useQueries';
import { decimalToMinor, minorToDecimal } from '../src/lib/money';
import { accountCategoryKind } from '../src/lib/categories';
import {
  CategoryAccountFields,
  EMPTY_CATEGORY_TERMS,
  termsToAccountPayload,
  type CategoryAccountTerms,
} from '../src/components/CategoryAccountFields';

const TYPES = ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'] as const;

const DEFAULT_CATEGORIES: Record<string, string[]> = {
  ASSET: [
    'Savings',
    'Current',
    'Wallet',
    'Cash',
    'Stock',
    'Mutual Fund',
    'Crypto',
    'ETF',
    'Bond',
    'Other Investment',
    'Receivable',
    'Property',
    'Vehicle',
    'Gold',
    'Other Asset',
  ],
  LIABILITY: ['Credit Card', 'Loan', 'Mortgage', 'Payable', 'Overdraft', 'Other Liability'],
  INCOME: ['Salary', 'Freelance', 'Business', 'Dividend', 'Interest', 'Rental', 'Refund', 'Gift', 'Bonus', 'Grant', 'Other Income'],
  EXPENSE: [
    'Food',
    'Groceries',
    'Rent',
    'Utilities',
    'Transportation',
    'Entertainment',
    'Health',
    'Shopping',
    'Travel',
    'Education',
    'Insurance',
    'Tax',
    'Donation',
    'Subscriptions',
    'Personal Care',
    'Home',
    'Kids',
    'Pets',
    'Other Expense',
  ],
  EQUITY: ['Opening Balance', 'Capital', 'Retained Earnings'],
};

export default function AddAccountScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { name: initialName, type: initialType, subType: initialSubType } = useLocalSearchParams<{
    name?: string;
    type?: string;
    subType?: string;
  }>();
  const addAccount = useAddAccount();
  const deleteAccount = useDeleteAccount();
  const { data: dynamicCategories } = useGetCategories();
  const snackbar = useSnackbar();
  const { colors } = useTheme();

  const resolvedInitialType =
    initialType && TYPES.includes(initialType as (typeof TYPES)[number]) ? initialType : 'ASSET';
  const defaultName = initialName ? String(initialName) : '';
  const nameRef = useRef(defaultName);
  const [openingBalance, setOpeningBalance] = useState('');
  const [type, setType] = useState<string>(resolvedInitialType);
  const [subType, setSubType] = useState(
    () => initialSubType || (DEFAULT_CATEGORIES[resolvedInitialType] ?? [])[0] || 'Savings',
  );
  const [categoryTerms, setCategoryTerms] = useState<CategoryAccountTerms>(EMPTY_CATEGORY_TERMS);
  const [showCategories, setShowCategories] = useState(false);
  const [customCategory, setCustomCategory] = useState('');
  const [error, setError] = useState<string | null>(null);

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
      setError('Give the account a name you will recognise, like HDFC Savings.');
      return;
    }
    setError(null);
    try {
      const rawOpening = openingBalance.trim();
      const opening = rawOpening === '-' || rawOpening === '.' || rawOpening === '-.' ? '' : rawOpening;
      const kind = accountCategoryKind(type, subType);
      const categoryPayload = termsToAccountPayload(kind, categoryTerms, { openingBalance: opening });
      const created = (await addAccount.mutateAsync({
        name: trimmedName,
        type,
        subType,
        // POST /accounts expects openingBalance in major units (rupees), unlike transaction splits.
        openingBalance: opening ? minorToDecimal(decimalToMinor(opening)) : undefined,
        ...categoryPayload,
      })) as { id?: number } | undefined;
      snackbar.show({
        message: `${trimmedName} created`,
        tone: 'income',
        actionLabel: created?.id ? 'Undo' : undefined,
        onAction: created?.id
          ? () => {
              void deleteAccount.mutateAsync(created.id!).then(() => {
                snackbar.show({ message: `${trimmedName} deleted` });
              });
            }
          : undefined,
      });
      router.back();
    } catch (submitError) {
      snackbar.show({ message: 'Could not create the account', tone: 'expense' });
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.background }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={{ flex: 1 }}>
    <Screen title="New account" eyebrow="Accounts" right={<Button label="Cancel" variant="ghost" size="sm" onPress={() => router.back()} />}>
      <Card padding={space.lg} style={{ gap: space.md }}>
        <TextField
          label="Account name"
          defaultValue={defaultName}
          onChangeText={(text) => {
            nameRef.current = text;
            if (error) setError(null);
          }}
          placeholder="e.g. HDFC Savings"
          autoFocus
          error={error ?? undefined}
        />
        <View style={{ gap: space.xs }}>
          <TextField
            label="Opening balance"
            value={openingBalance}
            onChangeText={(text) => {
              // Keep optional leading minus sign and numeric/decimal characters only.
              const cleaned = text.replace(/(?!^)-|[^0-9.-]/g, '');
              setOpeningBalance(cleaned);
            }}
            placeholder="0.00"
            keyboardType="decimal-pad"
            amount
            hint={
              type === 'LIABILITY'
                ? 'Leave empty for zero. Tap − for a credit/overpaid card balance.'
                : 'Leave empty for zero. Tap − if the account starts overdrawn.'
            }
          />
          <View style={{ flexDirection: 'row', gap: space.xs }}>
            <Chip
              label="+ Positive"
              compact
              selected={!openingBalance.trim().startsWith('-')}
              onPress={() =>
                setOpeningBalance((cur) => cur.trim().replace(/^-+/, ''))
              }
            />
            <Chip
              label="− Negative"
              compact
              selected={openingBalance.trim().startsWith('-')}
              onPress={() =>
                setOpeningBalance((cur) => {
                  const trimmed = cur.trim();
                  if (trimmed.startsWith('-')) return trimmed;
                  return trimmed ? `-${trimmed}` : '-';
                })
              }
            />
          </View>
        </View>
      </Card>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Type" hint="Decides how the balance counts in reports" />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
          {TYPES.map((entry) => (
            <Chip
              key={entry}
              label={entry}
              selected={entry === type}
              onPress={() => {
                setType(entry);
                setSubType((DEFAULT_CATEGORIES[entry] ?? [])[0] ?? '');
                setCategoryTerms(EMPTY_CATEGORY_TERMS);
              }}
            />
          ))}
        </View>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Ledger group" hint="Optional, but it makes your chart easy to browse" />
        <Card padding={0}>
          <ListItem
            title={subType || 'Choose a group'}
            subtitle={subType ? 'Tap to change' : `${categories.length} suggestions for ${type.toLowerCase()}`}
            icon="pricetags-outline"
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
        openingBalance={openingBalance}
        onOpeningBalanceChange={setOpeningBalance}
      />

      <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
        You can add transactions to this account straight away.
      </Text>

      <Sheet
        visible={showCategories}
        onClose={() => setShowCategories(false)}
        title="Ledger group"
        description={`Matches the ${type.toLowerCase()} account types the web app offers.`}
        height="72%"
        scroll={false}
      >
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
          label={addAccount.isPending ? 'Saving…' : 'Create account'}
          fullWidth
          size="lg"
          loading={addAccount.isPending}
          onPress={() => void save()}
        />
      </View>
    </KeyboardAvoidingView>
  );
}
