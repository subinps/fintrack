import React, { useMemo, useState } from 'react';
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
  Text,
  TextField,
  useSnackbar,
  useTheme,
} from '../src/design-system';
import { space } from '../src/design-system/tokens';
import { useAddAccount, useGetCategories } from '../src/hooks/useQueries';
import { decimalToMinor } from '../src/lib/money';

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
  const { name: initialName, type: initialType } = useLocalSearchParams<{ name?: string; type?: string }>();
  const addAccount = useAddAccount();
  const { data: dynamicCategories } = useGetCategories();
  const snackbar = useSnackbar();
  const { colors } = useTheme();

  const [name, setName] = useState(initialName ? String(initialName) : '');
  const [balance, setBalance] = useState('');
  const [type, setType] = useState<string>(
    initialType && TYPES.includes(initialType as (typeof TYPES)[number]) ? initialType : 'ASSET',
  );
  const [subType, setSubType] = useState(() => (DEFAULT_CATEGORIES.ASSET ?? [])[0] ?? 'Savings');
  const [showCategories, setShowCategories] = useState(false);
  const [customCategory, setCustomCategory] = useState('');
  const [error, setError] = useState<string | null>(null);

  const categories = useMemo(() => {
    const defaults = DEFAULT_CATEGORIES[type] ?? [];
    const dynamic = (dynamicCategories ?? []).filter((entry) => entry.type === type).map((entry) => entry.name);
    return Array.from(new Set([...defaults, ...dynamic])).sort((a, b) => a.localeCompare(b));
  }, [type, dynamicCategories]);

  const save = async () => {
    if (!name.trim()) {
      setError('Give the account a name you will recognise, like HDFC Savings.');
      return;
    }
    setError(null);
    try {
      await addAccount.mutateAsync({
        name: name.trim(),
        type,
        subType,
        openingBalance: decimalToMinor(balance || '0').toString(),
      });
      router.back();
    } catch (submitError) {
      snackbar.show({ message: 'Could not create the account', tone: 'expense' });
    }
  };

  return (
    <Screen title="New account" eyebrow="Chart of accounts" right={<Button label="Cancel" variant="ghost" size="sm" onPress={() => router.back()} />}>
      <Card padding={space.lg} style={{ gap: space.md }}>
        <TextField
          label="Account name"
          value={name}
          onChangeText={(text) => {
            setName(text);
            setError(null);
          }}
          placeholder="e.g. HDFC Savings"
          autoFocus
          error={error ?? undefined}
        />
        <TextField
          label="Opening balance"
          value={balance}
          onChangeText={setBalance}
          placeholder="0.00"
          keyboardType="decimal-pad"
          amount
          hint="Leave empty to start from zero."
        />
      </Card>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Type" hint="Decides how the balance counts in reports" />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs }}>
          {TYPES.map((entry) => (
            <Chip
              key={entry}
              label={entry}
              selected={entry === type}
              onPress={() => {
                setType(entry);
                setSubType((DEFAULT_CATEGORIES[entry] ?? [])[0] ?? '');
              }}
            />
          ))}
        </ScrollView>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Category" hint="Optional, but it makes the chart readable" />
        <Card padding={0}>
          <ListItem
            title={subType || 'Choose a category'}
            subtitle={subType ? 'Tap to change' : `${categories.length} suggestions for ${type.toLowerCase()}`}
            icon="pricetags-outline"
            chevron
            onPress={() => setShowCategories(true)}
          />
        </Card>
      </View>

      <Button
        label={addAccount.isPending ? 'Saving…' : 'Create account'}
        fullWidth
        size="lg"
        loading={addAccount.isPending}
        onPress={() => void save()}
      />
      <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
        You can add transactions to this account straight away.
      </Text>

      <Sheet
        visible={showCategories}
        onClose={() => setShowCategories(false)}
        title="Category"
        description={`Matches the ${type.toLowerCase()} account types the web app offers.`}
      >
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
