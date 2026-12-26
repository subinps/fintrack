import React, { useEffect, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, View } from 'react-native';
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
  Money,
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
import { useEditInvestment, useGetInvestments } from '../../src/hooks/useQueries';
import { useAccountDeletion } from '../../src/features/account/AccountDeleteFlow';
import { useLookupSymbol, useSearchTickers } from '../../src/hooks/useMarketData';
import { useAlert } from '../../src/context/AlertContext';
import { currencySymbol, decimalToMinor, minor, minorToDecimal } from '../../src/lib/money';

const TYPES = ['stock', 'mutual-fund', 'crypto', 'bond', 'etf', 'other-investment'] as const;
const label = (value: string) => value.replace(/-/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());

export default function EditInvestmentScreen() {
  const router = useRouter();
  const { showAlert } = useAlert();
  const { id } = useLocalSearchParams<{ id: string }>();
  const investmentId = Number(id);
  const snackbar = useSnackbar();

  const { colors, currency, locale } = useTheme();
  const navigation = useNavigation();
  const allowExitRef = useRef(false);
  const insets = useSafeAreaInsets();
  const editInvestment = useEditInvestment();
  const { confirmDelete: confirmAccountDelete, hardDeleteSheet } = useAccountDeletion(() => {
    allowExitRef.current = true;
    router.replace('/(tabs)/accounts');
  });
  const lookupSymbol = useLookupSymbol();
  const { data: investments, isLoading, isError, refetch } = useGetInvestments();
  const investment = investments?.find((entry) => entry.id === investmentId);
  const editBlocked = isLoading || isError || !investment;

  const [name, setName] = useState('');
  const [symbol, setSymbol] = useState('');
  const [units, setUnits] = useState('');
  const [balance, setBalance] = useState('');
  const [subType, setSubType] = useState('stock');
  const [lookupMeta, setLookupMeta] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const tickerSearch = useSearchTickers(searchTerm);
  const matches = tickerSearch.data ?? [];
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setSearchTerm(search), 250);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!investment) return;
    setName(investment.name);
    setSymbol(investment.symbol ?? '');
    setSearch(investment.symbol ?? '');
    setSearchTerm(investment.symbol ?? '');
    setUnits(investment.units != null ? String(investment.units) : '');
    setBalance(minorToDecimal(minor(investment.balance), currency));
    setSubType(investment.subType || 'stock');
  }, [investment, currency]);

  const isDirty = Boolean(
    investment &&
      (name !== investment.name ||
        symbol !== (investment.symbol ?? '') ||
        units !== (investment.units != null ? String(investment.units) : '') ||
        balance !== minorToDecimal(minor(investment.balance), currency) ||
        subType !== (investment.subType || 'stock')),
  );

  useEffect(() => {
    const sub = navigation.addListener('beforeRemove', (e) => {
      if (allowExitRef.current || !isDirty || editInvestment.isPending) return;
      e.preventDefault();
      Alert.alert(
        'Discard changes?',
        'You have unsaved edits to this holding.',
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
  }, [navigation, isDirty, editInvestment.isPending]);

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
    const prev = investment
      ? {
          id: investmentId,
          name: investment.name,
          type: 'ASSET' as const,
          subType: investment.subType || 'stock',
          symbol: investment.symbol ?? undefined,
          units: investment.units ?? 0,
          balance: minorToDecimal(minor(investment.balance), currency),
        }
      : null;
    try {
      await editInvestment.mutateAsync({
        id: investmentId,
        name: name.trim(),
        type: 'ASSET',
        subType,
        symbol: symbol ? symbol.toUpperCase() : undefined,
        units: unitCount,
        balance: decimalToMinor(balance || '0', currency).toString(),
      });
      const savedName = name.trim();
      snackbar.show({
        message: `${savedName} saved`,
        tone: 'income',
        actionLabel: prev ? 'Undo' : undefined,
        onAction: prev
          ? () => {
              void editInvestment.mutateAsync(prev).then(() => {
                snackbar.show({ message: 'Changes undone', tone: 'income' });
              });
            }
          : undefined,
      });
      allowExitRef.current = true;
      router.back();
    } catch (submitError) {
      snackbar.show({ message: 'Could not save the holding', tone: 'expense' });
    }
  };

  const confirmDelete = () => {
    if (investment) confirmAccountDelete(investment);
  };

  if (isLoading) {
    return (
      <Screen title="Edit investment">
        <SkeletonList rows={3} />
      </Screen>
    );
  }

  if (isError) {
    return (
      <Screen title="Edit investment">
        <ErrorState message="Could not load holding details." onRetry={() => void refetch()} />
      </Screen>
    );
  }

  if (!investment) {
    return (
      <Screen title="Edit investment">
        <EmptyState
          icon="trending-up-outline"
          title="Holding not found"
          body="This holding could not be loaded or may have been removed."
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
          title={investment.name}
          eyebrow="Portfolio"
          right={
            <IconButton
              icon="ellipsis-vertical"
              label="More actions"
              disabled={editBlocked}
              onPress={() => setMoreOpen(true)}
            />
          }
        >
      <Card padding={space.xl} style={{ gap: space.xs }}>
        <Text variant="eyebrow" tone="muted">
          INVESTED AMOUNT
        </Text>
        <Money value={decimalToMinor(balance || '0', currency)} size="display" animate />
        <Text variant="caption" tone="muted">
          This is your cost basis, not the live market value.
        </Text>
      </Card>

      <Card padding={space.lg} style={{ gap: space.md }}>
        <TextField
          label="Name"
          value={name}
          selectTextOnFocus
          onChangeText={(text) => {
            setName(text);
            setError(null);
          }}
          error={error ?? undefined}
        />
        <TextField
          label="Find a ticker"
          value={search}
          onChangeText={setSearch}
          placeholder="Type a name: reliance, hdfc bank, bitcoin"
          autoCapitalize="none"
          hint="Matches come from Yahoo Finance; picking one updates the symbol and looks up live quotes."
        />
        {search.trim().length >= 2 && search.trim().toUpperCase() !== symbol.trim().toUpperCase() ? (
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
              selectTextOnFocus
              onChangeText={(text) => {
                setSymbol(text.toUpperCase());
                setLookupMeta(null);
              }}
              placeholder="e.g. RELIANCE.NS"
              autoCapitalize="characters"
              hint={lookupMeta ?? undefined}
            />
          </View>
          <Button
            label={lookupSymbol.isPending ? 'Looking…' : 'Lookup'}
            variant="tonal"
            size="sm"
            loading={lookupSymbol.isPending}
            onPress={() => void runLookup()}
            style={{ marginBottom: lookupMeta ? space.lg : 0 }}
          />
        </View>
        <View style={{ flexDirection: 'row', gap: space.md }}>
          <View style={{ flex: 1 }}>
            <TextField label="Quantity (units)" value={units} selectTextOnFocus onChangeText={setUnits} keyboardType="decimal-pad" />
          </View>
          <View style={{ flex: 1 }}>
            <TextField label="Invested amount" value={balance} selectTextOnFocus onChangeText={setBalance} keyboardType="decimal-pad" amount />
          </View>
        </View>
        <TextField
          label="Avg purchase price / unit (computed)"
          value={(() => {
            const u = Number.parseFloat(units);
            const b = Number.parseFloat(balance);
            if (Number.isFinite(u) && u > 0 && Number.isFinite(b) && b > 0) {
              return (b / u).toFixed(2);
            }
            return investment?.averageBuyPrice ? (investment.averageBuyPrice / 100).toFixed(2) : '';
          })()}
          placeholder="Auto (Amount / Quantity)"
          prefix={currencySymbol(currency, locale)}
          editable={false}
          hint="Computed cost basis divided by units; adding more units updates this weighted average."
        />
      </Card>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Asset class" />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
          {TYPES.map((entry) => (
            <Chip key={entry} label={label(entry)} selected={entry === subType} onPress={() => setSubType(entry)} />
          ))}
        </View>
      </View>

      <Sheet visible={moreOpen} onClose={() => setMoreOpen(false)} title="More actions">
        <Card padding={0}>
          <ListItem
            title="View transactions"
            subtitle="Open the history for this holding"
            icon="book-outline"
            iconTone={colors.primaryStrong}
            divider
            onPress={() => {
              setMoreOpen(false);
              router.push({ pathname: '/ledger/[id]', params: { id: investment.id } });
            }}
          />
          <ListItem
            title="Delete holding"
            subtitle="Archive or permanently delete this holding"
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
          label={editInvestment.isPending ? 'Saving…' : 'Save changes'}
          fullWidth
          size="lg"
          loading={editInvestment.isPending}
          disabled={editBlocked || editInvestment.isPending}
          onPress={() => void save()}
        />
      </View>
    </KeyboardAvoidingView>
  );
}
