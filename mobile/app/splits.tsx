import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  Button,
  Card,
  Dialog,
  EmptyState,
  ErrorState,
  IconButton,
  Money,
  Screen,
  Sheet,
  SkeletonList,
  Text,
  TextField,
  useSnackbar,
  useTheme,
} from '../src/design-system';
import { space } from '../src/design-system/tokens';
import {
  SplitGroupSummary,
  useCreateSplitGroup,
  useDeleteSplitGroup,
  useSplitGroups,
} from '../src/hooks/useSplits';
import { minor, Paise } from '../src/lib/money';
import { errorMessage, notify } from '../src/lib/notify';

export default function SplitsScreen() {
  const router = useRouter();
  const { colors, locale, currency } = useTheme();
  const snackbar = useSnackbar();
  const groups = useSplitGroups();
  const createGroup = useCreateSplitGroup();
  const deleteGroup = useDeleteSplitGroup();

  const [sheet, setSheet] = useState(false);
  const [name, setName] = useState('');
  const [people, setPeople] = useState('');
  const [busy, setBusy] = useState(false);
  const [toDelete, setToDelete] = useState<SplitGroupSummary | null>(null);

  const youOwe = (groups.data ?? []).reduce<Paise>(
    (sum, group) => (minor(group.myNetPaise) < 0n ? sum + -minor(group.myNetPaise) : sum),
    0n,
  );
  const owedToYou = (groups.data ?? []).reduce<Paise>(
    (sum, group) => (minor(group.myNetPaise) > 0n ? sum + minor(group.myNetPaise) : sum),
    0n,
  );
  const net = owedToYou - youOwe;

  async function submit() {
    const groupName = name.trim();
    const members = people
      .split(',')
      .map((person) => person.trim())
      .filter(Boolean);
    if (!groupName) {
      notify('Name the group first');
      return;
    }
    setBusy(true);
    try {
      const created = await createGroup.mutateAsync({
        name: groupName,
        members: members.map((member) => ({ name: member })),
      });
      setSheet(false);
      setName('');
      setPeople('');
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
      right={<IconButton icon="add" label="New split group" variant="solid" onPress={() => setSheet(true)} />}
      refreshing={groups.isRefetching}
      onRefresh={() => void groups.refetch()}
    >
      <Card padding={space.xl} style={{ gap: space.md }}>
        <View style={styles.heroRow}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="eyebrow" tone="muted">
              NET ACROSS GROUPS
            </Text>
            <Money value={net} size="display" color={net < 0n ? colors.expense : colors.income} animate />
          </View>
          <View style={{ gap: space.xs, alignItems: 'flex-end' }}>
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
              ? 'You are behind across these groups — settle up when you can.'
              : 'Everything is even.'}
        </Text>
      </Card>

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
                <Card padding={space.lg} style={styles.groupRow}>
                  <View style={[styles.emoji, { backgroundColor: colors.surfaceStrong }]}>
                    <Text variant="title">{group.emoji ?? group.name.charAt(0).toUpperCase()}</Text>
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="title" numberOfLines={1}>
                      {group.name}
                    </Text>
                    <Text variant="caption" tone="muted">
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
                  <View style={{ alignItems: 'flex-end', gap: 2 }}>
                    <Money value={myNet < 0n ? -myNet : myNet} size="title" color={tone} />
                    <Text variant="caption" color={tone}>
                      {myNet > 0n ? 'owed to you' : myNet < 0n ? 'you owe' : 'settled'}
                    </Text>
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
        description="You are added automatically. Add the others by name, separated by commas."
        footer={
          <Button
            label={busy ? 'Creating…' : 'Create group'}
            onPress={submit}
            loading={busy}
            disabled={busy}
            size="lg"
          />
        }
      >
        <View style={{ gap: space.lg, paddingBottom: space.xl }}>
          <TextField label="Group" placeholder="Goa trip" value={name} onChangeText={setName} autoFocus />
          <TextField
            label="People"
            placeholder="Asha, Ravi, Meera"
            value={people}
            onChangeText={setPeople}
            autoCapitalize="words"
          />
        </View>
      </Sheet>

      <Dialog
        visible={toDelete !== null}
        onClose={() => setToDelete(null)}
        title={`Delete ${toDelete?.name ?? 'this group'}?`}
        message="Expenses recorded in this group are removed with it. This cannot be undone."
        actions={[
          { label: 'Keep', onPress: () => setToDelete(null) },
          {
            label: 'Delete',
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
  heroRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  groupRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  emoji: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
