import React, { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  Button,
  Card,
  Chip,
  Money,
  Screen,
  SectionHeader,
  Text,
  TextField,
  useSnackbar,
} from '../src/design-system';
import { space } from '../src/design-system/tokens';
import { useAddInvestment } from '../src/hooks/useQueries';
import { decimalToMinor, minorToDecimal } from '../src/lib/money';

const TYPES = ['stock', 'mutual-fund', 'crypto', 'bond', 'etf', 'other-investment'] as const;

const label = (value: string) => value.replace(/-/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());

export default function AddInvestmentScreen() {
  const router = useRouter();
  const snackbar = useSnackbar();
  const addInvestment = useAddInvestment();

  const [name, setName] = useState('');
  const [symbol, setSymbol] = useState('');
  const [units, setUnits] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [subType, setSubType] = useState<string>('stock');
  const [error, setError] = useState<string | null>(null);

  const invested = useMemo(() => {
    const unitCount = Number.parseFloat(units);
    const price = Number.parseFloat(purchasePrice);
    if (!Number.isFinite(unitCount) || !Number.isFinite(price)) return 0n;
    return decimalToMinor((unitCount * price).toFixed(2));
  }, [units, purchasePrice]);

  const save = async () => {
    const unitCount = Number.parseFloat(units);
    const price = Number.parseFloat(purchasePrice);
    if (!name.trim()) {
      setError('Name the holding, for example Nifty 50 Index Fund.');
      return;
    }
    if (!Number.isFinite(unitCount) || unitCount <= 0) {
      setError('Enter how many units or shares you hold.');
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      setError('Enter the price you paid per unit.');
      return;
    }
    setError(null);
    try {
      await addInvestment.mutateAsync({
        name: name.trim(),
        type: 'ASSET',
        subType,
        symbol: symbol ? symbol.toUpperCase() : undefined,
        units: unitCount,
        // POST /accounts expects openingBalance in major units (rupees), unlike transaction splits.
        openingBalance: minorToDecimal(invested),
      });
      router.back();
    } catch (submitError) {
      snackbar.show({ message: 'Could not save the holding', tone: 'expense' });
    }
  };

  return (
    <Screen
      title="New investment"
      eyebrow="Portfolio"
      right={<Button label="Cancel" variant="ghost" size="sm" onPress={() => router.back()} />}
    >
      <Card padding={space.xl} style={{ gap: space.xs }}>
        <Text variant="eyebrow" tone="muted">
          INVESTED VALUE
        </Text>
        <Money value={invested} size="display" animate />
        <Text variant="caption" tone="muted">
          Units × buy price, stored to the paise.
        </Text>
      </Card>

      <Card padding={space.lg} style={{ gap: space.md }}>
        <TextField
          label="Name"
          value={name}
          onChangeText={(text) => {
            setName(text);
            setError(null);
          }}
          placeholder="e.g. Parag Parikh Flexi Cap"
          autoFocus
          error={error ?? undefined}
        />
        <TextField
          label="Symbol"
          value={symbol}
          onChangeText={(text) => setSymbol(text.toUpperCase())}
          placeholder="e.g. RELIANCE.BSE"
          autoCapitalize="characters"
          hint="Optional. With a symbol, live prices update this holding."
        />
        <View style={{ flexDirection: 'row', gap: space.md }}>
          <View style={{ flex: 1 }}>
            <TextField label="Units" value={units} onChangeText={setUnits} keyboardType="decimal-pad" placeholder="0" />
          </View>
          <View style={{ flex: 1 }}>
            <TextField
              label="Buy price"
              value={purchasePrice}
              onChangeText={setPurchasePrice}
              keyboardType="decimal-pad"
              placeholder="0.00"
              amount
            />
          </View>
        </View>
      </Card>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Asset class" hint="Groups the holding inside the portfolio" />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs }}>
          {TYPES.map((entry) => (
            <Chip key={entry} label={label(entry)} selected={entry === subType} onPress={() => setSubType(entry)} />
          ))}
        </ScrollView>
      </View>

      <Button
        label={addInvestment.isPending ? 'Saving…' : 'Add to portfolio'}
        fullWidth
        size="lg"
        loading={addInvestment.isPending}
        onPress={() => void save()}
      />
      <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
        Prices refresh from the market feed; the buy price stays as your cost basis.
      </Text>
    </Screen>
  );
}
