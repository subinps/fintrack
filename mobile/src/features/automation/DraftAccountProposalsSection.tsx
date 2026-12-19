import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Card,
  Chip,
  SectionHeader,
  Text,
  useSnackbar,
  useTheme,
} from '../../design-system';
import { alpha, radius, space } from '../../design-system/tokens';
import api from '../../lib/api';
import { generateIdempotencyKey } from '../../lib/idempotency';
import { accountCategoryKind } from '../../lib/categories';
import { relativeDay } from '../../lib/format';
import { errorMessage } from '../../lib/notify';
import { ImpactFeedbackStyle, impactHaptic } from '../../lib/haptics';
import {
  useAddAccount,
  useAddCategory,
  useGetAccounts,
  useGetCategories,
  type Account,
  type AccountInputPayload,
} from '../../hooks/useQueries';
import type { MobileSuggestedAccountSpec } from '../../services/aiAgent';
import { AutomationHistoryService } from '../../services/automationHistory';
import {
  approveDraftAccountProposal,
  DraftAccountProposalStore,
  resolveDraftProposalWithExistingAccount,
  type DraftAccountProposal,
} from '../../services/draftProposals';
import {
  EMPTY_CATEGORY_TERMS,
  termsToAccountPayload,
  type CategoryAccountTerms,
} from '../../components/CategoryAccountFields';
import { AccountPickerSheet } from '../../components/AccountPickerSheet';
import { SuggestedAccountEditor } from '../ai/SuggestedAccountEditor';
import { useDraftAccountProposals } from './useAccountProposals';

function ProposalCard({
  proposal,
  accounts,
  onPickExisting,
}: {
  proposal: DraftAccountProposal;
  accounts: Account[];
  onPickExisting: (proposal: DraftAccountProposal) => void;
}) {
  const { colors, locale } = useTheme();
  const snackbar = useSnackbar();
  const queryClient = useQueryClient();
  const categoriesQuery = useGetCategories();
  const addCategory = useAddCategory();
  const addAccount = useAddAccount();

  const [specs, setSpecs] = useState<MobileSuggestedAccountSpec[]>(proposal.accounts);
  const [termsByIdx, setTermsByIdx] = useState<Record<number, CategoryAccountTerms>>({});
  const [editingAccounts, setEditingAccounts] = useState(!proposal.pendingTransaction);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setSpecs(proposal.accounts);
  }, [proposal.accounts]);

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['accounts'] });
    void queryClient.invalidateQueries({ queryKey: ['categories'] });
    void queryClient.invalidateQueries({ queryKey: ['transactions'] });
    void queryClient.invalidateQueries({ queryKey: ['networth'] });
    void queryClient.invalidateQueries({ queryKey: ['budgets'] });
  };

  const handleApprove = async () => {
    if (submitting || specs.some((s) => !s.name.trim())) return;
    setSubmitting(true);
    try {
      const extraPayloadByIdx: Record<number, Record<string, unknown>> = {};
      specs.forEach((spec, idx) => {
        const terms = termsByIdx[idx] ?? EMPTY_CATEGORY_TERMS;
        const kind = accountCategoryKind(spec.type, spec.subType?.trim() || '');
        const openingStr =
          spec.openingBalance !== undefined && Number.isFinite(spec.openingBalance)
            ? String(spec.openingBalance)
            : '';
        extraPayloadByIdx[idx] = termsToAccountPayload(kind, terms, {
          openingBalance: openingStr,
        });
      });

      const res = await approveDraftAccountProposal({
        proposal,
        editedAccounts: specs,
        extraPayloadByIdx,
        existingAccounts: accounts,
        transactionStatus: proposal.pendingTransaction ? 'COMPLETED' : 'DRAFT',
        createAccount: async (payload) => {
          const created = await addAccount.mutateAsync(payload as unknown as AccountInputPayload);
          return created as Account;
        },
        createDraftTransaction: async (txPayload) => {
          const created = await api.post('/transactions', txPayload, {
            headers: { 'Idempotency-Key': generateIdempotencyKey('draft-approve') },
          });
          return created.data;
        },
      });

      if (res.draftedTransactionId && proposal.sourceLogId) {
        await AutomationHistoryService.linkTransactionToLog(
          proposal.sourceLogId,
          res.draftedTransactionId,
        );
      }

      void impactHaptic(ImpactFeedbackStyle.Medium);
      invalidateAll();
      const createdNames = res.createdAccounts.map((a) => a.name).join(', ');
      snackbar.show({
        message: res.draftedTransactionId
          ? `Entry posted${createdNames ? ` · created ${createdNames}` : ''}`
          : `Created account: ${createdNames}`,
        tone: 'income',
      });
    } catch (error) {
      snackbar.show({
        message: errorMessage(error, 'Could not create suggested account'),
        tone: 'expense',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDismiss = async () => {
    await DraftAccountProposalStore.removeProposal(proposal.id);
    snackbar.show({ message: 'Account proposal dismissed' });
  };

  const tx = proposal.pendingTransaction;
  const draftAccountNames = specs.map((s) => s.name.trim()).filter(Boolean).join(', ');
  const primaryLabel = tx
    ? `Approve & Post ₹${Number(tx.amount).toLocaleString('en-IN')}`
    : specs.length > 1
      ? 'Create Accounts'
      : 'Create Account';

  return (
    <Card padding={space.lg} style={styles.card}>
      <View style={styles.headerRow}>
        <View
          style={[
            styles.badgeIcon,
            { backgroundColor: alpha(tx ? colors.income : colors.primary, 0.14) },
          ]}
        >
          <Ionicons
            name={tx ? 'document-text-outline' : 'sparkles-outline'}
            size={18}
            color={tx ? colors.income : colors.primaryStrong}
          />
        </View>
        <View style={styles.headerText}>
          <Text variant="title" numberOfLines={1}>
            {tx ? tx.description : 'Draft Account'}
          </Text>
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {relativeDay(proposal.createdAt, locale)}
            {proposal.sourceApp ? ` · ${proposal.sourceApp}` : ''}
            {tx ? ` · ${tx.kind.toLowerCase()}` : ''}
          </Text>
        </View>
        {tx ? (
          <Text
            variant="title"
            tabular
            color={tx.kind === 'INCOME' ? colors.income : tx.kind === 'EXPENSE' ? colors.expense : colors.foreground}
          >
            {tx.kind === 'EXPENSE' ? '-' : tx.kind === 'INCOME' ? '+' : ''}₹{Number(tx.amount).toLocaleString('en-IN')}
          </Text>
        ) : (
          <Chip label={specs.length > 1 ? `${specs.length} accounts` : specs[0]?.type ?? 'NEW'} compact selected />
        )}
      </View>

      {proposal.notificationText ? (
        <View
          style={[
            styles.alertQuote,
            { backgroundColor: alpha(colors.muted, 0.55), borderColor: colors.border },
          ]}
        >
          <Ionicons name="notifications-outline" size={14} color={colors.mutedForeground} />
          <Text variant="caption" tone="muted" numberOfLines={3} style={{ flex: 1 }}>
            {proposal.notificationText}
          </Text>
        </View>
      ) : null}

      {draftAccountNames ? (
        <View
          style={[
            styles.txPreview,
            { backgroundColor: alpha(colors.primary, 0.08), borderColor: alpha(colors.primary, 0.22) },
          ]}
        >
          <Ionicons name="wallet-outline" size={15} color={colors.primaryStrong} />
          <Text variant="caption" style={{ flex: 1 }}>
            Approving also creates draft account{specs.length > 1 ? 's' : ''}:{' '}
            <Text variant="caption" weight="600" color={colors.primaryStrong}>
              {draftAccountNames}
            </Text>
          </Text>
        </View>
      ) : null}

      {editingAccounts ? (
        <View style={styles.editorsStack}>
          {specs.map((spec, idx) => (
            <View
              key={`${proposal.id}-${idx}`}
              style={[
                styles.editorBox,
                { backgroundColor: alpha(colors.background, 0.5), borderColor: colors.border },
              ]}
            >
              <SuggestedAccountEditor
                spec={spec}
                dynamicCategories={categoriesQuery.data ?? []}
                terms={termsByIdx[idx] ?? EMPTY_CATEGORY_TERMS}
                disabled={submitting}
                onChange={(patch) =>
                  setSpecs((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)))
                }
                onTermsChange={(nextTerms) =>
                  setTermsByIdx((prev) => ({ ...prev, [idx]: nextTerms }))
                }
                onCreateCategory={async (name, type) => {
                  await addCategory.mutateAsync({ name, type });
                  snackbar.show({ message: `Category "${name}" added`, tone: 'income' });
                }}
              />
            </View>
          ))}
        </View>
      ) : null}

      <View style={styles.actionsRow}>
        <Button
          label={primaryLabel}
          size="sm"
          icon="checkmark-circle-outline"
          loading={submitting}
          disabled={submitting || specs.some((s) => !s.name.trim())}
          onPress={() => void handleApprove()}
        />
        {tx ? (
          <Button
            label={editingAccounts ? 'Hide accounts' : 'Edit accounts'}
            size="sm"
            variant="outline"
            icon="create-outline"
            disabled={submitting}
            onPress={() => setEditingAccounts((prev) => !prev)}
          />
        ) : null}
        {tx && accounts.length > 0 ? (
          <Button
            label="Use existing"
            size="sm"
            variant="outline"
            icon="swap-horizontal-outline"
            disabled={submitting}
            onPress={() => onPickExisting(proposal)}
          />
        ) : null}
        <Button
          label="Dismiss"
          size="sm"
          variant="ghost"
          disabled={submitting}
          onPress={() => void handleDismiss()}
        />
      </View>
    </Card>
  );
}

export function DraftAccountProposalsSection({
  title = 'Drafts With New Accounts',
}: {
  title?: string;
}) {
  const { proposals } = useDraftAccountProposals();
  const accountsQuery = useGetAccounts();
  const queryClient = useQueryClient();
  const snackbar = useSnackbar();
  const [pickerProposal, setPickerProposal] = useState<DraftAccountProposal | null>(null);

  const accounts = useMemo(() => accountsQuery.data ?? [], [accountsQuery.data]);

  const pickerAllowedTypes = useMemo(() => {
    const types = pickerProposal?.accounts.map((a) => a.type) ?? [];
    if (types.some((t) => t === 'ASSET' || t === 'LIABILITY')) {
      return ['ASSET', 'LIABILITY'] as const;
    }
    if (types.includes('EXPENSE')) return ['EXPENSE'] as const;
    if (types.includes('INCOME')) return ['INCOME'] as const;
    return undefined;
  }, [pickerProposal]);

  if (proposals.length === 0) return null;

  const handlePickExisting = async (account: Account) => {
    const target = pickerProposal;
    setPickerProposal(null);
    if (!target) return;
    try {
      const res = await resolveDraftProposalWithExistingAccount({
        proposal: target,
        selectedAccount: account,
        existingAccounts: accounts,
        transactionStatus: target.pendingTransaction ? 'COMPLETED' : 'DRAFT',
        createDraftTransaction: async (txPayload) => {
          const created = await api.post('/transactions', txPayload, {
            headers: { 'Idempotency-Key': generateIdempotencyKey('draft-approve') },
          });
          return created.data;
        },
      });
      if (res.draftedTransactionId && target.sourceLogId) {
        await AutomationHistoryService.linkTransactionToLog(
          target.sourceLogId,
          res.draftedTransactionId,
        );
      }
      void queryClient.invalidateQueries({ queryKey: ['transactions'] });
      void queryClient.invalidateQueries({ queryKey: ['accounts'] });
      void queryClient.invalidateQueries({ queryKey: ['networth'] });
      snackbar.show({
        message: res.draftedTransactionId
          ? `Entry posted using ${account.name}`
          : `Linked to ${account.name}`,
        tone: 'income',
      });
    } catch (error) {
      snackbar.show({
        message: errorMessage(error, 'Could not stage draft with selected account'),
        tone: 'expense',
      });
    }
  };

  return (
    <View style={styles.section}>
      <SectionHeader
        title={`${title} (${proposals.length})`}
        hint="Approve the entry once to create its draft account(s) and post it"
      />
      {proposals.map((proposal) => (
        <ProposalCard
          key={proposal.id}
          proposal={proposal}
          accounts={accounts}
          onPickExisting={(item) => setPickerProposal(item)}
        />
      ))}

      <AccountPickerSheet
        visible={pickerProposal !== null}
        accounts={accounts}
        onClose={() => setPickerProposal(null)}
        title="Map alert to existing account"
        types={pickerAllowedTypes ? [...pickerAllowedTypes] : undefined}
        onPick={(account) => {
          void handlePickExisting(account);
        }}
        onCreate={async (input) => {
          const created = (await api.post<Account>('/accounts', input)).data;
          void queryClient.invalidateQueries({ queryKey: ['accounts'] });
          return created;
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: space.sm,
  },
  card: {
    gap: space.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  badgeIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  alertQuote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.xs,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
  },
  txPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
  },
  editorsStack: {
    gap: space.sm,
  },
  editorBox: {
    borderRadius: radius.md,
    borderWidth: 1,
    padding: space.sm,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    flexWrap: 'wrap',
  },
});
