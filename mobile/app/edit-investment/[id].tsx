import React, { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Button,
  Card,
  Chip,
  Money,
  Screen,
  SectionHeader,
  SkeletonList,
  Text,
  TextField,
  useSnackbar,
} from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import { useDeleteInvestment, useEditInvestment, useGetInvestments } from '../../src/hooks/useQueries';
import { useAlert } from '../../src/context/AlertContext';
import { decimalToMinor, minor, minorToDecimal } from '../../src/lib/money';

const TYPES = ['stock', 'mutual-fund', 'crypto', 'bond', 'etf', 'other-investment'] as const;
const label = (value: string) => value.replace(/-/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());

export default function EditInvestmentScreen() {
  const router = useRouter();
  const { showAlert } = useAlert();
  const { id } = useLocalSearchParams<{ id: string }>();
  const investmentId = Number(id);
  const snackbar = useSnackbar();

  const editInvestment = useEditInvestment();
  const deleteInvestment = useDeleteInvestment();
  const { data: investments, isLoading } = useGetInvestments();
  const investment = investments?.find((entry) => entry.id === investmentId);

  const [name, setName] = useState('');
  const [symbol, setSymbol] = useState('');
  const [units, setUnits] = useState('');
  const [balance, setBalance] = useState('');
  const [subType, setSubType] = useState('stock');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!investment) return;
    setName(investment.name);
    setSymbol(investment.symbol ?? '');
    setUnits(investment.units != null ? String(investment.units) : '');
    setBalance(minorToDecimal(minor(investment.balance)));
    setSubType(investment.subType || 'stock');
  }, [investment]);

  const save = async () => {
    if (!name.trim()) {
      setError('This holding needs a name.');
      return;
    }
    const unitCount = Number.parseFloat(units);
    if (!Number.isFinite(unitCount) || unitCount < 0) {
      setError('Units must be a number, zero or more.');
      return;
    }
    setError(null);
    try {
      await editInvestment.mutateAsync({
        id: investmentId,
        name: name.trim(),
        type: 'ASSET',
        subType,
        symbol: symbol ? symbol.toUpperCase() : undefined,
        units: unitCount,
        balance: decimalToMinor(balance || '0').toString(),
      });
      router.back();
    } catch (submitError) {
      snackbar.show({ message: 'Could not save the holding', tone: 'expense' });
    }
  };

  const confirmDelete = () => {
    showAlert('Delete holding', 'The holding and its cost basis disappear from the portfolio.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteInvestment.mutateAsync(investmentId);
            router.back();
          } catch (deleteError) {
            snackbar.show({ message: 'Could not delete the holding', tone: 'expense' });
          }
        },
      },
    ]);
  };

  if (isLoading) {
    return (
      <Screen title="Edit investment">
        <SkeletonList rows={3} />
      </Screen>
    );
  }

  return (
    <Screen
      title={investment?.name ?? 'Edit investment'}
      eyebrow="Portfolio"
      right={<Button label="Cancel" variant="ghost" size="sm" onPress={() => router.back()} />}
    >
      <Card padding={space.xl} style={{ gap: space.xs }}>
        <Text variant="eyebrow" tone="muted">
          INVESTED AMOUNT
        </Text>
        <Money value={minor(balance || '0')} size="display" animate />
        <Text variant="caption" tone="muted">
          This is your cost basis, not the live market value.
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
          error={error ?? undefined}
        />
        <TextField
          label="Symbol"
          value={symbol}
          onChangeText={(text) => setSymbol(text.toUpperCase())}
          placeholder="e.g. RELIANCE.BSE"
          autoCapitalize="characters"
        />
        <View style={{ flexDirection: 'row', gap: space.md }}>
          <View style={{ flex: 1 }}>
            <TextField label="Units" value={units} onChangeText={setUnits} keyboardType="decimal-pad" />
          </View>
          <View style={{ flex: 1 }}>
            <TextField label="Invested" value={balance} onChangeText={setBalance} keyboardType="decimal-pad" amount />
          </View>
        </View>
      </Card>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Asset class" />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs }}>
          {TYPES.map((entry) => (
            <Chip key={entry} label={label(entry)} selected={entry === subType} onPress={() => setSubType(entry)} />
          ))}
        </ScrollView>
      </View>

      <Button
        label={editInvestment.isPending ? 'Saving…' : 'Save changes'}
        fullWidth
        size="lg"
        loading={editInvestment.isPending}
        onPress={() => void save()}
      />
      <Button label="Delete holding" variant="ghost" icon="trash-outline" onPress={confirmDelete} />
    </Screen>
  );
}
