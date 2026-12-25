import React, { useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Button,
  Card,
  Chip,
  ListItem,
  Money,
  Screen,
  SectionHeader,
  Text,
  TextField,
  useSnackbar,
  useTheme,
} from '../src/design-system';
import { space } from '../src/design-system/tokens';
import { useAddInvestment, useDeleteInvestment } from '../src/hooks/useQueries';
import { useLookupSymbol, useSearchTickers } from '../src/hooks/useMarketData';
import { decimalToMinor, minorToDecimal } from '../src/lib/money';

const TYPES = ['stock', 'mutual-fund', 'crypto', 'bond', 'etf', 'other-investment'] as const;

const label = (value: string) => value.replace(/-/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());

export default function AddInvestmentScreen() {
  const router = useRouter();
  const snackbar = useSnackbar();
  const addInvestment = useAddInvestment();
  const deleteInvestment = useDeleteInvestment();
  const lookupSymbol = useLookupSymbol();

  const [name, setName] = useState('');
  const [symbol, setSymbol] = useState('');
  const [units, setUnits] = useState('');
  const [investedAmount, setInvestedAmount] = useState('');
  const [livePrice, setLivePrice] = useState<number | null>(null);
  const [subType, setSubType] = useState<string>('stock');
  const [lookupMeta, setLookupMeta] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [search, setSearch] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const tickerSearch = useSearchTickers(searchTerm);
  const matches = tickerSearch.data ?? [];

  useEffect(() => {
    const timer = setTimeout(() => setSearchTerm(search), 250);
    return () => clearTimeout(timer);
  }, [search]);

  const runLookup = async (raw?: string) => {
    const cleaned = (raw ?? symbol).trim().toUpperCase();
    if (!cleaned) {
      setError('Enter a ticker symbol first, e.g. RELIANCE.NS.');
      return;
    }
    setError(null);
    setLookupMeta(null);
    try {
      const profile = await lookupSymbol.mutateAsync(cleaned);
      if (!name.trim() && profile.name) setName(profile.name);
      setLivePrice(profile.price ?? null);
      const kind = (profile.instrumentType ?? '').toUpperCase();
      if (kind === 'ETF') setSubType('etf');
      else if (kind === 'MUTUALFUND') setSubType('mutual-fund');
      else if (kind === 'CRYPTOCURRENCY') setSubType('crypto');
      else if (kind === 'EQUITY') setSubType('stock');
      const bits = [profile.exchange, profile.currency, profile.price !== null ? `Last ${profile.price.toFixed(2)}` : null].filter(Boolean);
      setLookupMeta(bits.length > 0 ? bits.join(' · ') : `Resolved ${profile.symbol}`);
    } catch (lookupError: unknown) {
      const msg = (lookupError as { response?: { data?: { error?: string } }; message?: string })?.response?.data?.error
        || (lookupError as Error)?.message
        || `Could not find "${cleaned}".`;
      snackbar.show({ message: msg, tone: 'expense' });
    }
  };

  const chooseTicker = (match: { symbol: string; name: string | null }) => {
    setSymbol(match.symbol);
    setSearch(match.symbol);
    setSearchTerm(match.symbol);
    if (!name.trim() && match.name) setName(match.name);
    void runLookup(match.symbol);
  };

  const handleLookup = async () => {
    await runLookup();
  };

  const invested = useMemo(() => {
    const amt = Number.parseFloat(investedAmount);
    if (!Number.isFinite(amt) || amt <= 0) return 0n;
    return decimalToMinor(amt.toFixed(2));
  }, [investedAmount]);

  const computedPricePerUnit = useMemo(() => {
    const unitCount = Number.parseFloat(units);
    const amt = Number.parseFloat(investedAmount);
    if (!Number.isFinite(unitCount) || unitCount <= 0 || !Number.isFinite(amt) || amt <= 0) return '';
    return (amt / unitCount).toFixed(2);
  }, [units, investedAmount]);

  const save = async () => {
    const unitCount = Number.parseFloat(units);
    const amt = Number.parseFloat(investedAmount);
    if (!name.trim()) {
      setError('Name the holding, for example Nifty 50 Index Fund.');
      return;
    }
    if (!Number.isFinite(unitCount) || unitCount <= 0) {
      setError('Enter how many units or shares you hold.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Enter the total amount you invested.');
      return;
    }
    setError(null);
    try {
      const created = (await addInvestment.mutateAsync({
        name: name.trim(),
        type: 'ASSET',
        subType,
        symbol: symbol ? symbol.toUpperCase() : undefined,
        units: unitCount,
        ...(livePrice !== null ? { lastMarketPrice: livePrice } : {}),
        // POST /accounts expects openingBalance in major units (rupees), unlike transaction splits.
        openingBalance: minorToDecimal(invested),
      })) as { id?: number } | undefined;
      const savedName = name.trim();
      snackbar.show({
        message: `${savedName} added`,
        tone: 'income',
        actionLabel: created?.id ? 'Undo' : undefined,
        onAction: created?.id
          ? () => {
              void deleteInvestment.mutateAsync(created.id!).then(() => {
                snackbar.show({ message: `${savedName} removed` });
              });
            }
          : undefined,
      });
      router.back();
    } catch (submitError) {
      snackbar.show({ message: 'Could not save the holding', tone: 'expense' });
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.background }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={{ flex: 1 }}>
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
          label="Find a ticker"
          value={search}
          onChangeText={setSearch}
          placeholder="Type a name: reliance, hdfc bank, bitcoin"
          autoCapitalize="none"
          hint="Matches come from Yahoo Finance; picking one fills the name, symbol and last price."
        />
        {search.trim().length >= 2 ? (
          <Card padding={space.xs}>
            {tickerSearch.isFetching && matches.length === 0 ? (
              <Text variant="caption" tone="muted" style={{ padding: space.md }}>
                Searching Yahoo Finance…
              </Text>
            ) : matches.length === 0 ? (
              <Text variant="caption" tone="muted" style={{ padding: space.md }}>
                {tickerSearch.isError
                  ? 'Yahoo Finance is unreachable right now - type the symbol below.'
                  : `Nothing matches “${search.trim()}”. Try the full company name.`}
              </Text>
            ) : (
              matches.map((match, index) => (
                <ListItem
                  key={match.symbol}
                  title={match.name ?? match.symbol}
                  subtitle={[match.symbol, match.exchange, match.instrumentType?.toLowerCase().replace(/_/g, ' ')]
                    .filter(Boolean)
                    .join(' · ')}
                  icon="trending-up-outline"
                  iconTone={colors.primaryStrong}
                  divider={index < matches.length - 1}
                  chevron
                  onPress={() => chooseTicker(match)}
                  accessibilityLabel={`Use ${match.symbol}`}
                />
              ))
            )}
          </Card>
        ) : null}
        <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <TextField
              label="Symbol"
              value={symbol}
              onChangeText={(text) => {
                setSymbol(text.toUpperCase());
                setLivePrice(null);
                setLookupMeta(null);
              }}
              placeholder="e.g. RELIANCE.NS"
              autoCapitalize="characters"
              hint={lookupMeta ?? 'Optional. Look up or refresh live Yahoo Finance quotes.'}
            />
          </View>
          <Button
            label={lookupSymbol.isPending ? 'Looking…' : 'Lookup'}
            variant="tonal"
            size="sm"
            loading={lookupSymbol.isPending}
            onPress={() => void runLookup()}
            style={{ marginBottom: space.lg }}
          />
        </View>
        <View style={{ flexDirection: 'row', gap: space.md }}>
          <View style={{ flex: 1 }}>
            <TextField
              label="Invested amount"
              value={investedAmount}
              onChangeText={setInvestedAmount}
              keyboardType="decimal-pad"
              placeholder="0.00"
              prefix="₹"
            />
          </View>
          <View style={{ flex: 1 }}>
            <TextField
              label="Quantity (units)"
              value={units}
              onChangeText={setUnits}
              keyboardType="decimal-pad"
              placeholder="0"
            />
          </View>
        </View>
        <TextField
          label="Purchase price / unit (computed)"
          value={computedPricePerUnit}
          placeholder="Auto (Amount / Quantity)"
          prefix="₹"
          editable={false}
          hint="Computed from invested amount divided by quantity; later purchases update the average."
        />
      </Card>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Asset class" hint="Groups the holding inside the portfolio" />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
          {TYPES.map((entry) => (
            <Chip key={entry} label={label(entry)} selected={entry === subType} onPress={() => setSubType(entry)} />
          ))}
        </View>
      </View>

      <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
        Prices refresh from the market feed; the buy price stays as your cost basis.
      </Text>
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
          label={addInvestment.isPending ? 'Saving…' : 'Add to portfolio'}
          fullWidth
          size="lg"
          loading={addInvestment.isPending}
          onPress={() => void save()}
        />
      </View>
    </KeyboardAvoidingView>
  );
}
