import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Button,
  Card,
  Chip,
  Dialog,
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
import {
  useAddSplitExpense,
  useAddSplitMember,
  useAddSplitSettlement,
  useDeleteSplitExpense,
  useRemoveSplitMember,
  useSplitGroup,
} from '../../src/hooks/useSplits';
import { majorToMinor, minor } from '../../src/lib/money';
import { errorMessage, notify } from '../../src/lib/notify';

export default function SplitGroupScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors, locale, currency } = useTheme();
  const snackbar = useSnackbar();

  const group = useSplitGroup(id ?? null);
  const addExpense = useAddSplitExpense();
  const deleteExpense = useDeleteSplitExpense();
  const settle = useAddSplitSettlement();
  const addMember = useAddSplitMember();
  const removeMember = useRemoveSplitMember();

  const [expenseSheet, setExpenseSheet] = useState(false);
  const [memberSheet, setMemberSheet] = useState(false);
  const [busy, setBusy] = useState(false);

  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [paidById, setPaidById] = useState<string | null>(null);
  const [included, setIncluded] = useState<string[]>([]);
  const [memberName, setMemberName] = useState('');
  const [toRemove, setToRemove] = useState<{ id: string; name: string } | null>(null);

  const me = useMemo(() => group.data?.members.find((member) => member.isMe), [group.data]);

  function resetExpenseForm() {
    setDescription('');
    setAmount('');
    setPaidById(me?.id ?? group.data?.members[0]?.id ?? null);
    setIncluded((group.data?.members ?? []).filter((member) => !member.isMe).map((member) => member.id));
  }

  async function submitExpense() {
    if (!group.data) return;
    const trimmed = description.trim();
    const value = Number(amount);
    const memberIds = [me?.id, ...included].filter(Boolean) as string[];
    if (!trimmed || !Number.isFinite(value) || value <= 0) {
      notify('Add a description and an amount');
      return;
    }
    if (memberIds.length === 0) {
      notify('Pick at least one person to share with');
      return;
    }
    setBusy(true);
    try {
      await addExpense.mutateAsync({
        groupId: group.data.id,
        description: trimmed,
        amountPaise: majorToMinor(amount, currency).toString(),
        paidById: paidById ?? me?.id ?? group.data.members[0].id,
        memberIds,
      });
      setExpenseSheet(false);
      snackbar.show({ message: `${trimmed} added`, tone: 'income' });
    } catch (cause) {
      notify(errorMessage(cause, 'Could not add that expense'));
    } finally {
      setBusy(false);
    }
  }

  async function submitMember() {
    if (!group.data || !memberName.trim()) return;
    setBusy(true);
    try {
      await addMember.mutateAsync({ groupId: group.data.id, name: memberName.trim() });
      setMemberSheet(false);
      setMemberName('');
      snackbar.show({ message: 'Person added', tone: 'income' });
    } catch (cause) {
      notify(errorMessage(cause, 'Could not add that person'));
    } finally {
      setBusy(false);
    }
  }

  async function recordSettlement(transfer: { fromId: string; toId: string; amountPaise: string }) {
    if (!group.data) return;
    try {
      await settle.mutateAsync({
        groupId: group.data.id,
        fromId: transfer.fromId,
        toId: transfer.toId,
        amountPaise: transfer.amountPaise,
        note: 'Settled from the app',
      });
      snackbar.show({ message: 'Settlement recorded', tone: 'income' });
    } catch (cause) {
      notify(errorMessage(cause, 'Could not record that payment'));
    }
  }

  const title = group.data?.name ?? 'Split group';

  return (
    <Screen
      title={title}
      eyebrow={group.data ? `${group.data.members.length} people` : undefined}
      right={
        <>
          <IconButton icon="person-add-outline" label="Add a person" onPress={() => setMemberSheet(true)} />
          <IconButton icon="add" label="Add an expense" variant="solid" onPress={() => {
            resetExpenseForm();
            setExpenseSheet(true);
          }} />
        </>
      }
      refreshing={group.isRefetching}
      onRefresh={() => void group.refetch()}
    >
      {group.error ? (
        <ErrorState message="That group did not load." onRetry={() => void group.refetch()} />
      ) : group.isLoading || !group.data ? (
        <SkeletonList rows={4} />
      ) : (
        <>
          <SectionHeader title="Balances" hint="Paid, owed and net for each person" />
          <Card padding={space.lg} style={{ gap: space.md }}>
            {group.data.members.map((member) => {
              const net = minor(member.netPaise);
              const tone = net > 0n ? colors.income : net < 0n ? colors.expense : colors.mutedForeground;
              return (
                <View key={member.id} style={styles.memberRow}>
                  <View style={[styles.avatar, { backgroundColor: member.isMe ? colors.primarySoft : colors.surfaceStrong }]}>
                    <Text variant="label" color={member.isMe ? colors.primaryStrong : colors.foreground}>
                      {member.name.charAt(0).toUpperCase()}
                    </Text>
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="body">
                      {member.name}
                      {member.isMe ? ' (you)' : ''}
                    </Text>
                    <Text variant="caption" tone="muted">
                      paid{' '}
                      {new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0 }).format(
                        Number(minor(member.paidPaise)) / 100,
                      )}{' '}
                      · share{' '}
                      {new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0 }).format(
                        Number(minor(member.owedPaise)) / 100,
                      )}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 2 }}>
                    <Money value={net < 0n ? -net : net} size="title" color={tone} />
                    <Text variant="caption" color={tone}>
                      {net > 0n ? 'gets back' : net < 0n ? 'owes' : 'even'}
                    </Text>
                  </View>
                  {!member.isMe ? (
                    <Pressable
                      onPress={() => setToRemove({ id: member.id, name: member.name })}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${member.name} from the group`}
                      style={({ pressed }) => [ styles.remove, { opacity: pressed ? 0.6 : 1 } ]}
      android_ripple={{ color: colors.borderStrong, borderless: true, radius: 20 }}
    >
                      <Text variant="caption" tone="muted">
                        ×
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              );
            })}
          </Card>

          <SectionHeader title="Settle up" hint="Fewest payments to make everyone even" />
          {group.data.transfers.length === 0 ? (
            <Card padding={space.lg}>
              <Text variant="body" color={colors.income}>
                All square. Nothing to transfer.
              </Text>
            </Card>
          ) : (
            <View style={{ gap: space.sm }}>
              {group.data.transfers.map((transfer) => (
                <Card key={`${transfer.fromId}-${transfer.toId}`} padding={space.lg} style={styles.transfer}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="body">
                      {transfer.fromName} → {transfer.toName}
                    </Text>
                    <Money value={minor(transfer.amountPaise)} size="title" />
                  </View>
                  <Button
                    label="Mark settled"
                    variant="tonal"
                    size="sm"
                    onPress={() => recordSettlement(transfer)}
                  />
                </Card>
              ))}
            </View>
          )}

          <SectionHeader
            title="Expenses"
            hint={`${group.data.expenses.length} recorded · ${new Intl.NumberFormat(locale, {
              style: 'currency',
              currency,
              maximumFractionDigits: 0,
            }).format(Number(minor(group.data.totalPaise)) / 100)} total`}
          />
          {group.data.expenses.length === 0 ? (
            <EmptyState
              icon="receipt-outline"
              title="No expenses yet"
              body="Add what was paid, choose who shared it, and the balances update."
              actionLabel="Add the first expense"
              onAction={() => {
                resetExpenseForm();
                setExpenseSheet(true);
              }}
            />
          ) : (
            <Card padding={0}>
              {group.data.expenses.map((expense, index) => (
                <ListItem
                  key={expense.id}
                  title={expense.description}
                  subtitle={`${expense.paidByName} paid · ${new Date(expense.date).toLocaleDateString(locale, {
                    day: 'numeric',
                    month: 'short',
                  })}${expense.category ? ` · ${expense.category}` : ''}`}
                  divider={index < group.data!.expenses.length - 1}
                  trailing={<Money value={minor(expense.amountPaise)} size="title" />}
                  onPress={() => {
                    if (!group.data) return;
                    void deleteExpense
                      .mutateAsync({ groupId: group.data.id, expenseId: expense.id })
                      .then(() => snackbar.show({ message: `${expense.description} removed`, tone: 'default' }))
                      .catch((cause) => notify(errorMessage(cause, 'Could not remove that expense')));
                  }}
                />
              ))}
            </Card>
          )}
          <Text variant="caption" tone="muted" style={{ paddingHorizontal: space.xs }}>
            Tap an expense to remove it from the group.
          </Text>
        </>
      )}

      <Sheet
        visible={expenseSheet}
        onClose={() => setExpenseSheet(false)}
        title="Add an expense"
        description="Choose who paid and who shares it. The split is even."
        footer={
          <Button
            label={busy ? 'Adding…' : 'Add expense'}
            onPress={submitExpense}
            loading={busy}
            disabled={busy}
            size="lg"
          />
        }
      >
        <View style={{ gap: space.lg, paddingBottom: space.xl }}>
          <TextField
            label="What was it"
            placeholder="Dinner"
            value={description}
            onChangeText={setDescription}
            autoFocus
          />
          <TextField
            label="Amount"
            placeholder="0"
            keyboardType="decimal-pad"
            value={amount}
            onChangeText={setAmount}
            amount
            prefix="₹"
          />
          <View style={{ gap: space.sm }}>
            <Text variant="label" tone="muted">
              Paid by
            </Text>
            <View style={styles.chips}>
              {group.data?.members.map((member) => (
                <Chip
                  key={member.id}
                  label={member.isMe ? 'You' : member.name}
                  selected={(paidById ?? me?.id) === member.id}
                  onPress={() => setPaidById(member.id)}
                />
              ))}
            </View>
          </View>
          <View style={{ gap: space.sm }}>
            <Text variant="label" tone="muted">
              Shared with
            </Text>
            <View style={styles.chips}>
              {group.data?.members
                .filter((member) => !member.isMe)
                .map((member) => (
                  <Chip
                    key={member.id}
                    label={member.name}
                    selected={included.includes(member.id)}
                    onPress={() =>
                      setIncluded((current) =>
                        current.includes(member.id)
                          ? current.filter((value) => value !== member.id)
                          : [...current, member.id],
                      )
                    }
                  />
                ))}
            </View>
          </View>
        </View>
      </Sheet>

      <Sheet
        visible={memberSheet}
        onClose={() => setMemberSheet(false)}
        title="Add a person"
        description="They do not need an account to be on the group."
        footer={
          <Button
            label={busy ? 'Adding…' : 'Add person'}
            onPress={submitMember}
            loading={busy}
            disabled={busy}
            size="lg"
          />
        }
      >
        <View style={{ gap: space.lg, paddingBottom: space.xl }}>
          <TextField label="Name" placeholder="Asha" value={memberName} onChangeText={setMemberName} autoFocus />
        </View>
      </Sheet>

      <Dialog
        visible={toRemove !== null}
        onClose={() => setToRemove(null)}
        title={`Remove ${toRemove?.name ?? 'this person'}?`}
        message="Their shares stay in the history but they drop out of future splits."
        actions={[
          { label: 'Keep', onPress: () => setToRemove(null) },
          {
            label: 'Remove',
            variant: 'danger',
            onPress: async () => {
              if (!group.data || !toRemove) return;
              try {
                await removeMember.mutateAsync({ groupId: group.data.id, memberId: toRemove.id });
                snackbar.show({ message: `${toRemove.name} removed`, tone: 'default' });
              } catch (cause) {
                notify(errorMessage(cause, 'Could not remove that person'));
              } finally {
                setToRemove(null);
              }
            },
          },
        ]}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  memberRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  remove: { paddingHorizontal: space.xs, paddingVertical: 4 },
  transfer: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
