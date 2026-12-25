import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Button,
  Card,
  Chip,
  Dialog,
  Divider,
  EmptyState,
  ErrorState,
  IconButton,
  ListItem,
  Money,
  Screen,
  SegmentedControl,
  Sheet,
  SkeletonList,
  Text,
  TextField,
  useSnackbar,
  useTheme,
} from '../src/design-system';
import { alpha, space } from '../src/design-system/tokens';
import { AccountPickerSheet } from '../src/components/AccountPickerSheet';
import { useAddAccount, useGetAccounts } from '../src/hooks/useQueries';
import {
  SplitGroupSummary,
  type SplitPostingMode,
  useCreateSplitGroup,
  useDeleteSplitGroup,
  useRespondToInvite,
  useSplitGroups,
  useSplitInvites,
} from '../src/hooks/useSplits';
import { minor, Paise } from '../src/lib/money';
import { errorMessage, notify } from '../src/lib/notify';
import { useAuth } from '../src/context/AuthContext';

interface MemberDraft {
  name: string;
  email: string;
  accountMode: 'new' | 'existing' | 'none';
  accountId: number | null;
}

const emptyMember = (): MemberDraft => ({ name: '', email: '', accountMode: 'new', accountId: null });

const POSTING_MODES: { value: SplitPostingMode; label: string; hint: string }[] = [
  { value: 'DRAFT', label: 'Draft', hint: 'Balances stay in the group until someone posts their share.' },
  { value: 'AUTO', label: 'Auto post', hint: 'Shares land in your books automatically when added.' },
  { value: 'APPROVE', label: 'Approve', hint: 'Everyone approves an expense before shares post.' },
];

export default function SplitsScreen() {
  const router = useRouter();
  const { isLocalMode } = useAuth();
  const { quickAdd } = useLocalSearchParams<{ quickAdd?: string }>();
  const { colors, locale, currency } = useTheme();
  const snackbar = useSnackbar();
  const groups = useSplitGroups();
  const invites = useSplitInvites(!isLocalMode);
  const respondInvite = useRespondToInvite();
  const accountsQuery = useGetAccounts();
  const addAccount = useAddAccount();
  const createGroup = useCreateSplitGroup();
  const deleteGroup = useDeleteSplitGroup();

  const [sheet, setSheet] = useState(false);
  const [quickPickSheet, setQuickPickSheet] = useState(false);
  const handledQuickAddRef = useRef(false);
  const [name, setName] = useState('');
  const [groupErrors, setGroupErrors] = useState<{ name?: string; form?: string }>({});
  const [postingMode, setPostingMode] = useState<SplitPostingMode>('DRAFT');
  const [rows, setRows] = useState<MemberDraft[]>([emptyMember()]);
  const [pickRowIndex, setPickRowIndex] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionGroup, setActionGroup] = useState<SplitGroupSummary | null>(null);
  const [toDelete, setToDelete] = useState<SplitGroupSummary | null>(null);

  useEffect(() => {
    if (quickAdd !== '1' || handledQuickAddRef.current || groups.isLoading) return;
    handledQuickAddRef.current = true;
    const list = groups.data ?? [];
    if (list.length >= 1) {
      setQuickPickSheet(true);
    } else {
      setSheet(true);
    }
  }, [quickAdd, groups.isLoading, groups.data]);

  const accounts = useMemo(() => accountsQuery.data ?? [], [accountsQuery.data]);
  const accountById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const availablePostingModes = useMemo(
    () => (isLocalMode ? POSTING_MODES.filter((m) => m.value !== 'APPROVE') : POSTING_MODES),
    [isLocalMode],
  );

  const youOwe = (groups.data ?? []).reduce<Paise>(
    (sum, group) => (minor(group.myNetPaise) < 0n ? sum + -minor(group.myNetPaise) : sum),
    0n,
  );
  const owedToYou = (groups.data ?? []).reduce<Paise>(
    (sum, group) => (minor(group.myNetPaise) > 0n ? sum + minor(group.myNetPaise) : sum),
    0n,
  );
  const net = owedToYou - youOwe;

  const updateRow = (index: number, patch: Partial<MemberDraft>) =>
    setRows((current) => current.map((row, idx) => (idx === index ? { ...row, ...patch } : row)));

  const resetForm = () => {
    setName('');
    setGroupErrors({});
    setPostingMode('DRAFT');
    setRows([emptyMember()]);
  };

  async function submit() {
    const groupName = name.trim();
    if (!groupName) {
      setGroupErrors({ name: 'Name the group first' });
      return;
    }
    const filled = rows.filter((row) => row.name.trim() || (!isLocalMode && row.email.trim()));
    if (!isLocalMode && filled.some((row) => !row.name.trim() && row.email.trim())) {
      setGroupErrors({ form: 'Give every invited person a name' });
      return;
    }
    const badEmail = isLocalMode
      ? undefined
      : filled.find((row) => row.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email.trim()));
    if (badEmail) {
      setGroupErrors({ form: `${badEmail.email.trim()} is not an email address` });
      return;
    }
    if (!isLocalMode && postingMode === 'APPROVE' && filled.some((row) => !row.email.trim())) {
      setGroupErrors({ form: 'Approve-first mode requires every member to have a registered fynd.money email' });
      return;
    }
    setGroupErrors({});

    setBusy(true);
    try {
      const created = await createGroup.mutateAsync({
        name: groupName,
        postingMode,
        members: filled.map((row) => ({
          name: row.name.trim(),
          email: isLocalMode ? null : row.email.trim() || null,
          accountId: row.accountMode === 'existing' ? row.accountId : null,
          createAccount: row.accountMode === 'new',
        })),
      });
      setSheet(false);
      resetForm();
      snackbar.show({ message: `${groupName} created`, tone: 'income' });
      router.push(`/splits/${created.id}`);
    } catch (cause) {
      notify(errorMessage(cause, 'Could not create that group'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen
      title="Splits"
      eyebrow="Shared money, settled"
      info="splits"
      right={<IconButton icon="add" label="New split group" variant="solid" onPress={() => setSheet(true)} />}
      refreshing={groups.isRefetching || (!isLocalMode && invites.isRefetching)}
      onRefresh={() => {
        void groups.refetch();
        if (!isLocalMode) void invites.refetch();
      }}
    >
      <Card
        entering
        padding={space.xl}
        style={{
          gap: space.md,
          overflow: 'hidden',
          borderColor: alpha(net < 0n ? colors.expense : colors.income, 0.22),
        }}
      >
        <LinearGradient
          colors={[
            alpha(net < 0n ? colors.expense : colors.income, 0.14),
            alpha(colors.primary, 0.05),
            'transparent',
          ]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.heroRow}>
          <View style={{ flex: 1, minWidth: 140, gap: 2 }}>
            <Text variant="eyebrow" tone="muted">
              NET ACROSS GROUPS
            </Text>
            <Money value={net} size="display" color={net < 0n ? colors.expense : colors.income} animate />
          </View>
          <View style={{ gap: space.xs, alignItems: 'flex-end', flexShrink: 0 }}>
            <Text variant="caption" tone="muted">
              You are owed
            </Text>
            <Money value={owedToYou} size="title" color={colors.income} />
            <Text variant="caption" tone="muted">
              You owe
            </Text>
            <Money value={youOwe} size="title" color={colors.expense} />
          </View>
        </View>
        <Text variant="caption" tone="muted">
          {net > 0n
            ? 'Friends are holding money for you across these groups.'
            : net < 0n
              ? 'You are behind across these groups - settle up when you can.'
              : 'Everything is even.'}
        </Text>
        {(groups.data?.length ?? 0) > 0 ? (
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Button
                label="Add shared expense"
                icon="add-circle-outline"
                size="md"
                fullWidth
                onPress={() => {
                  const list = groups.data ?? [];
                  if (list.length === 1) router.push(`/splits/${list[0].id}?add=1`);
                  else setQuickPickSheet(true);
                }}
              />
            </View>
            <Button
              label="New group"
              variant="outline"
              icon="people-outline"
              size="md"
              onPress={() => setSheet(true)}
            />
          </View>
        ) : null}
      </Card>

      {!isLocalMode && (invites.data?.length ?? 0) > 0 ? (
        <View style={{ gap: space.sm }}>
          <Text variant="eyebrow" tone="muted">
            PENDING INVITATIONS ({invites.data!.length})
          </Text>
          {invites.data!.map((inv) => (
            <Card key={inv.memberId} padding={space.md} style={{ gap: space.sm }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <View style={[styles.emoji, { backgroundColor: colors.primarySoft }]}>
                  <Text variant="title">{inv.emoji ?? inv.groupName.charAt(0).toUpperCase()}</Text>
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="body">{inv.groupName}</Text>
                  <Text variant="caption" tone="muted">
                    Invited by {inv.invitedByName}
                  </Text>
                </View>
              </View>
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                <View style={{ flex: 1 }}>
                  <Button
                    label="Accept"
                    size="sm"
                    fullWidth
                    loading={respondInvite.isPending}
                    onPress={async () => {
                      try {
                        const res = await respondInvite.mutateAsync({ groupId: inv.groupId, accept: true });
                        if (res?.joined) {
                          router.push(`/splits/${inv.groupId}`);
                        }
                      } catch {
                        // error feedback handled in mutation onError
                      }
                    }}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Button
                    label="Decline"
                    variant="outline"
                    size="sm"
                    fullWidth
                    loading={respondInvite.isPending}
                    onPress={async () => {
                      try {
                        await respondInvite.mutateAsync({ groupId: inv.groupId, accept: false });
                      } catch {
                        // error feedback handled in mutation onError
                      }
                    }}
                  />
                </View>
              </View>
            </Card>
          ))}
        </View>
      ) : null}

      {groups.error ? (
        <ErrorState message="Your groups did not load." onRetry={() => void groups.refetch()} />
      ) : groups.isLoading ? (
        <SkeletonList rows={3} />
      ) : (groups.data?.length ?? 0) === 0 ? (
        <EmptyState
          icon="people-outline"
          title="No split groups"
          body="Track trips, flatmates or shared dinners: add who paid and the app works out who owes whom."
          actionLabel="Create a group"
          onAction={() => setSheet(true)}
        />
      ) : (
        <View style={{ gap: space.sm }}>
          {groups.data?.map((group) => {
            const myNet = minor(group.myNetPaise);
            const tone = myNet > 0n ? colors.income : myNet < 0n ? colors.expense : colors.mutedForeground;
            return (
              <Pressable
                key={group.id}
                onPress={() => router.push(`/splits/${group.id}`)}
                onLongPress={() => setToDelete(group)}
                accessibilityRole="button"
                accessibilityLabel={`${group.name}, ${
                  myNet === 0n ? 'settled' : `${myNet > 0n ? 'owed to you' : 'you owe'}`
                }`}
                style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
              >
                <Card padding={space.lg} style={{ gap: space.md }}>
                  <View style={styles.groupRow}>
                    <View style={[styles.emoji, { backgroundColor: colors.surfaceStrong }]}>
                      <Text variant="title">{group.emoji ?? group.name.charAt(0).toUpperCase()}</Text>
                    </View>
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Text variant="title" numberOfLines={2}>
                        {group.name}
                      </Text>
                      <Text variant="caption" tone="muted" numberOfLines={2}>
                        {group.memberCount} {group.memberCount === 1 ? 'person' : 'people'} ·{' '}
                        {group.expenseCount} {group.expenseCount === 1 ? 'expense' : 'expenses'} ·{' '}
                        {new Intl.NumberFormat(locale, {
                          style: 'currency',
                          currency,
                          maximumFractionDigits: 0,
                        }).format(Number(minor(group.totalPaise)) / 100)}{' '}
                        total
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 2, flexShrink: 0 }}>
                      <Money value={myNet < 0n ? -myNet : myNet} size="title" color={tone} />
                      <Text variant="caption" color={tone}>
                        {myNet > 0n ? 'owed to you' : myNet < 0n ? 'you owe' : 'settled'}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.groupActions}>
                    <Chip
                      label="+ Expense"
                      compact
                      selected
                      onPress={() => router.push(`/splits/${group.id}?add=1`)}
                    />
                    <IconButton
                      icon="ellipsis-vertical"
                      label={`More options for ${group.name}`}
                      onPress={() => setActionGroup(group)}
                    />
                  </View>
                </Card>
              </Pressable>
            );
          })}
        </View>
      )}

      <Sheet
        visible={sheet}
        onClose={() => setSheet(false)}
        title="New split group"
        description={
          isLocalMode
            ? 'You are added automatically. Add the people you split costs with to track balances offline on this device.'
            : 'You are added automatically. fynd.money users get a group invite; new emails get invited to join fynd.money first, then receive the group invite.'
        }
        footer={
          <View style={{ gap: space.xs }}>
            {groupErrors.form ? (
              <Text variant="caption" color={colors.expense} accessibilityLiveRegion="polite">
                {groupErrors.form}
              </Text>
            ) : null}
            <Button
              label={busy ? 'Creating…' : 'Create group'}
              onPress={submit}
              loading={busy}
              disabled={busy}
              size="lg"
            />
          </View>
        }
      >
        <View style={{ gap: space.lg, paddingBottom: space.xl }}>
          <TextField
            label="Group"
            placeholder="Goa trip"
            value={name}
            onChangeText={(next) => {
              setName(next);
              if (groupErrors.name && next.trim()) {
                setGroupErrors((prev) => ({ ...prev, name: undefined }));
              }
            }}
            error={groupErrors.name}
            autoFocus
          />

          <View style={{ gap: space.xs }}>
            <Text variant="caption" tone="muted">
              POSTING MODE
            </Text>
            <SegmentedControl<SplitPostingMode>
              value={postingMode}
              onChange={setPostingMode}
              dense
              accessibilityLabel="Posting mode"
              options={availablePostingModes.map((m) => ({ value: m.value, label: m.label }))}
            />
            <Text variant="caption" tone="muted">
              {availablePostingModes.find((m) => m.value === postingMode)?.hint}
              {!isLocalMode && postingMode === 'APPROVE'
                ? ' Requires all members to have a registered fynd.money account.'
                : ''}
            </Text>
          </View>

          <View style={{ gap: space.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text variant="caption" tone="muted">
                PEOPLE
              </Text>
              <Button
                label="Add person"
                variant="ghost"
                size="sm"
                icon="add"
                onPress={() => setRows((cur) => [...cur, emptyMember()])}
              />
            </View>
            {rows.map((row, index) => {
              const linked = row.accountId !== null ? accountById.get(row.accountId) : undefined;
              return (
                <Card key={index} padding={space.md} style={{ gap: space.sm }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                    <View style={{ flex: 1 }}>
                      <TextField
                        label={`Person ${index + 1}`}
                        placeholder="e.g. Asha"
                        value={row.name}
                        onChangeText={(text) => updateRow(index, { name: text })}
                        autoCapitalize="words"
                      />
                    </View>
                    {rows.length > 1 ? (
                      <IconButton
                        icon="trash-outline"
                        label={`Remove person ${index + 1}`}
                        variant="ghost"
                        onPress={() => setRows((cur) => cur.filter((_, i) => i !== index))}
                      />
                    ) : null}
                  </View>
                  {!isLocalMode ? (
                    <TextField
                      label={postingMode === 'APPROVE' ? 'Email (required, fynd.money account)' : 'Email (optional, to invite)'}
                      placeholder="asha@example.com"
                      value={row.email}
                      onChangeText={(text) => updateRow(index, { email: text })}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoCorrect={false}
                      spellCheck={false}
                      autoComplete="email"
                    />
                  ) : null}
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                    <Chip
                      label="New person account"
                      compact
                      selected={row.accountMode === 'new'}
                      onPress={() => updateRow(index, { accountMode: 'new', accountId: null })}
                    />
                    <Chip
                      label={linked ? `Use ${linked.name}` : 'Pick account'}
                      compact
                      selected={row.accountMode === 'existing'}
                      onPress={() => {
                        updateRow(index, { accountMode: 'existing' });
                        setPickRowIndex(index);
                      }}
                    />
                    <Chip
                      label="Group only"
                      compact
                      selected={row.accountMode === 'none'}
                      onPress={() => updateRow(index, { accountMode: 'none', accountId: null })}
                    />
                  </View>
                </Card>
              );
            })}
          </View>
        </View>
      </Sheet>

      <AccountPickerSheet
        visible={pickRowIndex !== null}
        accounts={accounts}
        title="Account tracking this person"
        types={['ASSET', 'LIABILITY']}
        selectedId={pickRowIndex !== null ? rows[pickRowIndex]?.accountId ?? null : null}
        onClose={() => setPickRowIndex(null)}
        onPick={(account) => {
          if (pickRowIndex !== null) {
            updateRow(pickRowIndex, { accountMode: 'existing', accountId: account.id });
          }
          setPickRowIndex(null);
        }}
        onCreate={async (input) => {
          try {
            return await addAccount.mutateAsync({ ...input, subType: input.subType ?? 'Receivable' });
          } catch {
            return null;
          }
        }}
      />

      <Sheet
        visible={quickPickSheet}
        onClose={() => setQuickPickSheet(false)}
        title="Add shared expense"
        description="Choose which group this expense belongs to, or start a new one."
        footer={
          <Button
            label="Create new group"
            variant="outline"
            icon="people-outline"
            fullWidth
            onPress={() => {
              setQuickPickSheet(false);
              setSheet(true);
            }}
          />
        }
      >
        <Card padding={0}>
          {(groups.data ?? []).map((group, idx) => (
            <ListItem
              key={group.id}
              title={group.name}
              subtitle={`${group.memberCount} ${group.memberCount === 1 ? 'person' : 'people'} · ${group.expenseCount} expenses`}
              icon="people-outline"
              iconTone={colors.primary}
              chevron
              divider={idx < (groups.data?.length ?? 0) - 1}
              onPress={() => {
                setQuickPickSheet(false);
                router.push(`/splits/${group.id}?add=1`);
              }}
            />
          ))}
        </Card>
      </Sheet>

      <Sheet
        visible={actionGroup !== null}
        onClose={() => setActionGroup(null)}
        title={actionGroup?.name ?? 'Group options'}
        description="Manage this split group."
      >
        {actionGroup ? (
          <View style={{ gap: space.sm, paddingBottom: space.xl }}>
            <Card padding={0}>
              <ListItem
                title="Open group"
                icon="people-outline"
                divider
                chevron
                onPress={() => {
                  const target = actionGroup;
                  setActionGroup(null);
                  router.push(`/splits/${target.id}`);
                }}
              />
              <ListItem
                title="Add shared expense"
                icon="add-circle-outline"
                chevron
                onPress={() => {
                  const target = actionGroup;
                  setActionGroup(null);
                  router.push(`/splits/${target.id}?add=1`);
                }}
              />
            </Card>
            <Divider />
            <Button
              label={actionGroup.isOwner ? 'Delete group' : 'Remove group'}
              variant="ghost"
              icon="trash-outline"
              accent={colors.expense}
              fullWidth
              onPress={() => {
                const target = actionGroup;
                setActionGroup(null);
                setToDelete(target);
              }}
            />
          </View>
        ) : null}
      </Sheet>

      <Dialog
        visible={toDelete !== null}
        onClose={() => setToDelete(null)}
        title={
          toDelete?.isOwner === false
            ? `Remove ${toDelete?.name ?? 'this group'}?`
            : `Delete ${toDelete?.name ?? 'this group'}?`
        }
        message={
          toDelete?.isOwner === false
            ? 'Removes this group from your list. Any transactions already posted to your ledger stay untouched in your books.'
            : 'Expenses, shares and settlements in this group are removed. Any transactions already posted to your ledger stay untouched in your books.'
        }
        actions={[
          { label: 'Keep', onPress: () => setToDelete(null) },
          {
            label: toDelete?.isOwner === false ? 'Remove' : 'Delete',
            variant: 'danger',
            onPress: async () => {
              if (!toDelete) return;
              try {
                await deleteGroup.mutateAsync(toDelete.id);
                snackbar.show({ message: `${toDelete.name} deleted`, tone: 'default' });
              } catch (cause) {
                notify(errorMessage(cause, 'Could not delete that group'));
              } finally {
                setToDelete(null);
              }
            },
          },
        ]}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  heroRow: { flexDirection: 'row', alignItems: 'flex-start', flexWrap: 'wrap', gap: space.md },
  groupRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  groupActions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.xs, paddingLeft: 56 },
  emoji: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
});
