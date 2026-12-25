import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useAuth } from '../src/context/AuthContext';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ListItem,
  Money,
  Screen,
  SectionHeader,
  Sheet,
  Text,
  useSnackbar,
  useTheme,
} from '../src/design-system';
import { space } from '../src/design-system/tokens';
import { useGetAccounts } from '../src/hooks/useQueries';
import { useImportCommit, useImportPreview, type ImportPreview } from '../src/hooks/useFinance';
import { decimalToMinor, minor } from '../src/lib/money';
import { formatDate } from '../src/lib/format';

export default function StatementImportScreen() {
  const { isLocalMode } = useAuth();
  const { colors, locale } = useTheme();
  const snackbar = useSnackbar();
  const { data: accounts } = useGetAccounts();
  const preview = useImportPreview();
  const commit = useImportCommit();

  const [accountId, setAccountId] = useState<number | null>(null);
  const [showAccounts, setShowAccounts] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [result, setResult] = useState<ImportPreview | null>(null);

  const account = accounts?.find((entry) => entry.id === accountId);
  const bankAccounts = useMemo(
    () => (accounts ?? []).filter((entry) => entry.type === 'ASSET' || entry.type === 'LIABILITY'),
    [accounts],
  );

  const pickFile = async () => {
    if (!accountId) {
      setShowAccounts(true);
      snackbar.show({ message: 'Choose the account the statement belongs to' });
      return;
    }
    const picked = await DocumentPicker.getDocumentAsync({
      type: isLocalMode
        ? ['text/csv', 'text/plain', 'application/x-ofx', '*/*']
        : ['text/csv', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/plain', 'application/x-ofx', '*/*'],
      copyToCacheDirectory: true,
    });
    if (picked.canceled) return;
    const file = picked.assets[0];
    setFileName(file.name);
    setResult(null);
    try {
      const data = await preview.mutateAsync({
        file: file as unknown as File,
        accountId,
        mode: 'ledger',
      });
      setResult(data);
      snackbar.show({ message: `${data.rows.length} rows read from ${file.name}` });
    } catch (error) {
      snackbar.show({
        message: isLocalMode
          ? 'Could not read that file. Try CSV or OFX.'
          : 'Could not read that file. Try CSV, Excel or OFX.',
        tone: 'expense',
      });
    }
  };

  const saveRows = async () => {
    if (!accountId || !result) return;
    const usable = result.rows.filter((row) => !row.error && !row.duplicate && !row.match);
    if (usable.length === 0) {
      snackbar.show({ message: 'Nothing new to import - every row is a duplicate or unmatched' });
      return;
    }
    try {
      await commit.mutateAsync({
        accountId,
        mode: 'ledger',
        skipDuplicates: true,
        rows: usable.map((row) => ({
          date: row.date,
          description: row.description,
          amount: row.amount,
          matchSplitId: row.match?.splitId ?? null,
          externalId: row.externalId ?? null,
        })),
      });
      snackbar.show({ message: `${usable.length} rows imported` });
      setResult(null);
      setFileName(null);
    } catch (error) {
      snackbar.show({ message: 'The import stopped part way. Check the rows and retry.', tone: 'expense' });
    }
  };

  const usableCount = result
    ? result.rows.filter((row) => !row.error && !row.duplicate && !row.match).length
    : 0;

  return (
    <Screen
      title="Statement import"
      eyebrow={isLocalMode ? 'CSV or OFX' : 'CSV, Excel or OFX'}
      info="imports"
      right={
        <Button
          label={account ? account.name : 'Account'}
          variant="ghost"
          size="sm"
          icon="wallet-outline"
          onPress={() => setShowAccounts(true)}
        />
      }
    >
      <Card padding={space.lg} style={{ gap: space.md }}>
        <Text variant="body" tone="muted">
          Export a statement from your bank, then pick it here. fynd.money reads the columns, flags duplicates and
          lets you commit only what is new.
        </Text>
        <Button
          label={preview.isPending ? 'Reading…' : fileName ? 'Choose another file' : 'Choose statement file'}
          icon="cloud-upload-outline"
          variant="tonal"
          fullWidth
          loading={preview.isPending}
          onPress={() => void pickFile()}
        />
        {fileName ? (
          <Chip label={fileName} icon="document-outline" tone={colors.primarySoft} toneText={colors.primary} />
        ) : null}
      </Card>

      {result ? (
        <>
          <View style={{ gap: space.sm }}>
            <SectionHeader title="What we read" hint={`${result.source} · ${result.rows.length} rows`} />
            <Card padding={space.lg} style={{ gap: space.sm }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text variant="caption" tone="muted">
                  Total in file
                </Text>
                <Money value={decimalToMinor(result.summary.sum)} size="title" />
              </View>
              <View style={{ flexDirection: 'row', gap: space.xs, flexWrap: 'wrap' }}>
                <Chip label={`${result.summary.duplicates} duplicates`} tone={colors.surfaceStrong} toneText={colors.warning} />
                <Chip label={`${result.summary.matched} matched`} tone={colors.surfaceStrong} toneText={colors.income} />
                <Chip label={`${result.summary.invalid} invalid`} tone={colors.surfaceStrong} toneText={colors.expense} />
                <Chip label={`${usableCount} new`} />
              </View>
            </Card>
          </View>

          <View style={{ gap: space.sm }}>
            <SectionHeader title="Rows" hint="Duplicates and matched rows are skipped on commit" />
            <Card padding={0}>
              {result.rows.slice(0, 40).map((row, index) => {
                const amount = decimalToMinor(row.amount);
                const skipped = !!row.error || !!row.duplicate || !!row.match;
                return (
                  <ListItem
                    key={`${row.index}-${row.date}`}
                    title={row.description || `Row ${row.index + 1}`}
                    subtitle={[formatDate(row.date, locale), row.duplicate ? 'Duplicate' : row.match ? 'Matches ledger' : row.error ?? 'New'].join(' · ')}
                    icon={skipped ? 'remove-circle-outline' : 'add-circle-outline'}
                    iconTone={skipped ? colors.mutedForeground : colors.income}
                    trailing={<Money value={amount} size="body" tone={amount >= 0n ? 'income' : 'expense'} />}
                    divider={index < Math.min(result.rows.length, 40) - 1}
                  />
                );
              })}
            </Card>
            {result.rows.length > 40 ? (
              <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
                Showing the first 40 of {result.rows.length} rows. All valid rows are imported.
              </Text>
            ) : null}
          </View>

          <Button
            label={commit.isPending ? 'Importing…' : `Import ${usableCount} new rows`}
            fullWidth
            size="lg"
            icon="checkmark-done"
            loading={commit.isPending}
            disabled={usableCount === 0}
            onPress={() => void saveRows()}
          />
          <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
            Each row becomes a ledger entry on {account?.name ?? 'the chosen account'}.
          </Text>
        </>
      ) : !preview.isPending ? (
        <EmptyState
          icon="document-attach-outline"
          title="No file chosen"
          body="Pick a statement to see its rows, duplicates and matches before anything is written."
          actionLabel="Choose a file"
          onAction={() => void pickFile()}
        />
      ) : null}

      <Sheet visible={showAccounts} onClose={() => setShowAccounts(false)} title="Statement account">
        <Card padding={0}>
          {bankAccounts.map((entry, index) => (
            <ListItem
              key={entry.id}
              title={entry.name}
              subtitle={entry.type.toLowerCase()}
              icon="wallet-outline"
              iconTone={entry.id === accountId ? colors.primary : colors.mutedForeground}
              trailing={<Money value={minor(entry.balance)} size="body" />}
              divider={index < bankAccounts.length - 1}
              onPress={() => {
                setAccountId(entry.id);
                setShowAccounts(false);
              }}
            />
          ))}
        </Card>
      </Sheet>
    </Screen>
  );
}
