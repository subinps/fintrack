import React, { useMemo, useState } from 'react';
import { ScrollView, Share, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  InfoButton,
  ListItem,
  MultiSelectField,
  NeedsServer,
  Screen,
  SectionHeader,
  SegmentedControl,
  Sheet,
  SkeletonList,
  Text,
  TextField,
  useSnackbar,
  useTheme,
  type SelectOption,
} from '../src/design-system';
import { alpha, radius, space } from '../src/design-system/tokens';
import {
  useCreateMcpToken,
  useDeleteMcpToken,
  useMcpSettings,
  useMcpSetup,
  useMcpTokens,
  useRevokeMcpToken,
  useUpdateMcpToken,
  type McpScope,
  type McpToken,
  type McpTokenCreated,
  type McpWriteMode,
} from '../src/hooks/useMcp';
import { useGetAccounts } from '../src/hooks/useQueries';
import { useAlert } from '../src/context/AlertContext';
import { useAuth } from '../src/context/AuthContext';

type ExpiryChoice = 'keep' | '30' | '90' | '365' | 'never';

function describeTokenAccess(token: McpToken): string {
  if (token.revokedAt) return `${token.prefix}… · Revoked`;
  const mode = token.scopes.includes('write:transactions')
    ? token.writeMode === 'DRAFT'
      ? 'Draft writes'
      : 'Direct writes'
    : 'Read only';
  const allowCount = token.accountAllowList?.length ?? 0;
  const scopePart = allowCount > 0 ? ` · ${allowCount} acct` : '';
  return `${token.prefix}… · ${mode}${scopePart}`;
}

export default function ConnectAiScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const { isLocalMode } = useAuth();
  const snackbar = useSnackbar();
  const { showAlert } = useAlert();
  const online = !isLocalMode;

  const tokens = useMcpTokens(online);
  const setup = useMcpSetup(online);
  const settings = useMcpSettings(online);
  const accounts = useGetAccounts();

  const accountOptions = useMemo<SelectOption[]>(
    () =>
      (accounts.data ?? []).map((acct) => ({
        value: String(acct.id),
        label: acct.name,
        subtitle: acct.subType || acct.type,
        icon: acct.type === 'LIABILITY' ? 'card-outline' : acct.type === 'EXPENSE' ? 'cart-outline' : acct.type === 'INCOME' ? 'trending-up-outline' : 'wallet-outline',
      })),
    [accounts.data],
  );

  const createToken = useCreateMcpToken();
  const updateToken = useUpdateMcpToken();
  const revokeToken = useRevokeMcpToken();
  const deleteToken = useDeleteMcpToken();

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<McpToken | null>(null);
  const [selectedToken, setSelectedToken] = useState<McpToken | null>(null);
  const [name, setName] = useState('Claude Desktop');
  const [scope, setScope] = useState<McpScope>('read');
  const [writeMode, setWriteMode] = useState<McpWriteMode>('DRAFT');
  const [expiry, setExpiry] = useState<ExpiryChoice>('90');
  const [allowList, setAllowList] = useState<number[]>([]);
  const [created, setCreated] = useState<McpTokenCreated | null>(null);

  const openCreate = () => {
    setEditing(null);
    setName('Claude Desktop');
    setScope('read');
    setWriteMode('DRAFT');
    setExpiry('90');
    setAllowList([]);
    setShowForm(true);
  };

  const openEdit = (token: McpToken) => {
    setSelectedToken(null);
    setEditing(token);
    setName(token.name);
    setScope(token.scopes.includes('write:transactions') ? 'write:transactions' : 'read');
    setWriteMode(token.writeMode);
    setExpiry('keep');
    setAllowList(token.accountAllowList ?? []);
    setShowForm(true);
  };

  const submitForm = async () => {
    const scopes: McpScope[] = scope === 'write:transactions' ? ['read', 'write:transactions'] : ['read'];
    try {
      if (editing) {
        await updateToken.mutateAsync({
          id: editing.id,
          name: name.trim() || editing.name,
          scopes,
          writeMode,
          accountAllowList: allowList,
          ...(expiry === 'keep' ? {} : { expiresInDays: expiry === 'never' ? null : Number(expiry) }),
        });
        setShowForm(false);
        setEditing(null);
        snackbar.show({ message: 'Token updated', tone: 'income' });
      } else {
        const token = await createToken.mutateAsync({
          name: name.trim() || 'MCP client',
          scopes,
          writeMode,
          accountAllowList: allowList,
          ...(expiry === 'never' || expiry === 'keep' ? {} : { expiresInDays: Number(expiry) }),
        });
        setCreated(token);
        setShowForm(false);
      }
    } catch {
      snackbar.show({ message: editing ? 'Could not update token' : 'Could not create token', tone: 'expense' });
    }
  };

  const share = async (value: string, label: string) => {
    await Share.share({ message: value, title: label });
  };

  const confirmRevoke = (id: string, tokenName: string) => {
    setSelectedToken(null);
    showAlert('Revoke token', `${tokenName} loses access immediately.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Revoke',
        style: 'destructive',
        onPress: () => revokeToken.mutate(id),
      },
    ]);
  };

  const confirmDelete = (id: string, tokenName: string) => {
    setSelectedToken(null);
    showAlert('Delete token', `Permanently remove ${tokenName}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          deleteToken.mutate(id, {
            onSuccess: () => snackbar.show({ message: `${tokenName} deleted`, tone: 'income' }),
            onError: () => snackbar.show({ message: 'Could not delete token', tone: 'expense' }),
          });
        },
      },
    ]);
  };

  const rows = tokens.data ?? [];
  const auditEnabled = settings.data?.auditEnabled ?? true;
  const auditCount = settings.data?.auditCount ?? 0;

  if (isLocalMode) {
    return (
      <Screen title="Connect AI">
        <View style={{ gap: space.xs }}>
          <SectionHeader title="On-device AI" />
          <Card padding={0}>
            <ListItem
              title="fynd.money AI"
              subtitle="Chat with your local ledger"
              icon="sparkles-outline"
              iconTone={colors.primary}
              chevron
              divider
              onPress={() => router.push('/ai-agent')}
            />
            <ListItem
              title="AI Settings"
              subtitle="API key, model & rules"
              icon="options-outline"
              iconTone={colors.mutedForeground}
              chevron
              onPress={() => router.push('/automation/settings')}
            />
          </Card>
        </View>
        <NeedsServer
          feature="MCP access"
          title="External MCP needs a server"
          body="Connect a server account to use Claude Desktop, Cursor, or ChatGPT with your ledger."
          actionLabel="Open Settings"
          actionIcon="settings-outline"
          onAction={() => router.push('/settings')}
        />
      </Screen>
    );
  }

  return (
    <Screen
      title="Connect AI"
      refreshing={tokens.isRefetching || setup.isRefetching}
      onRefresh={() => {
        void Promise.all([tokens.refetch(), setup.refetch(), settings.refetch()]);
      }}
      right={
        <View style={styles.headerRight}>
          <InfoButton topic="connectAi" size="xs" />
          <Button label="New" variant="tonal" size="sm" icon="add" onPress={openCreate} />
        </View>
      }
    >
      <View style={{ gap: space.xs }}>
        <SectionHeader title="Assistant" />
        <Card padding={0}>
          <ListItem
            title="fynd.money AI"
            subtitle="Chat & scan receipts"
            icon="sparkles-outline"
            iconTone={colors.primary}
            chevron
            divider
            onPress={() => router.push('/ai-agent')}
          />
          <ListItem
            title="AI Settings"
            subtitle="Provider, model & write mode"
            icon="options-outline"
            iconTone={colors.mutedForeground}
            chevron
            onPress={() => router.push('/automation/settings')}
          />
        </Card>
      </View>

      {setup.data ? (
        <View style={{ gap: space.xs }}>
          <SectionHeader title="MCP server" />
          <Card padding={0}>
            <ListItem
              title="Endpoint"
              subtitle={setup.data.url}
              subtitleNumberOfLines={1}
              icon="link-outline"
              iconTone={colors.primary}
              trailing={
                <Button
                  label="Share"
                  variant="ghost"
                  size="sm"
                  icon="share-outline"
                  onPress={() => void share(setup.data!.url, 'MCP endpoint')}
                />
              }
              onPress={() => void share(setup.data!.url, 'MCP endpoint')}
            />
          </Card>
          <Text variant="caption" tone="muted" style={styles.sectionNote}>
            {setup.data.tools.length} tools · OAuth 2.1 or Bearer token
          </Text>
        </View>
      ) : null}

      <View style={{ gap: space.xs }}>
        <SectionHeader title="Access tokens" />
        {tokens.isError ? (
          <ErrorState message="Could not load tokens." onRetry={() => void tokens.refetch()} />
        ) : tokens.isLoading ? (
          <SkeletonList rows={3} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon="key-outline"
            title="No tokens yet"
            body="Create a token to connect Claude Desktop, Cursor, or another MCP client."
            actionLabel="New token"
            onAction={openCreate}
          />
        ) : (
          <Card padding={0}>
            {rows.map((token, index) => {
              const revoked = Boolean(token.revokedAt);
              return (
                <ListItem
                  key={token.id}
                  title={token.name}
                  subtitle={describeTokenAccess(token)}
                  subtitleNumberOfLines={1}
                  meta={
                    token.lastUsedAt
                      ? `Used ${new Date(token.lastUsedAt).toLocaleDateString('en-IN')}`
                      : 'Never used'
                  }
                  icon="key-outline"
                  iconTone={revoked ? colors.mutedForeground : colors.primary}
                  dimmed={revoked}
                  badge={revoked ? 'Revoked' : undefined}
                  badgeTone={revoked ? colors.mutedForeground : undefined}
                  chevron
                  divider={index < rows.length - 1}
                  onPress={() => setSelectedToken(token)}
                />
              );
            })}
          </Card>
        )}
      </View>

      <View style={{ gap: space.xs }}>
        <SectionHeader title="Activity" />
        <Card padding={0}>
          <ListItem
            title="Audit log"
            subtitle={auditEnabled ? `${auditCount} recorded` : `Paused · ${auditCount} saved`}
            icon="terminal-outline"
            iconTone={auditEnabled ? colors.primary : colors.mutedForeground}
            chevron
            onPress={() => router.push('/settings/mcp-audit')}
          />
        </Card>
      </View>

      <Sheet
        visible={Boolean(selectedToken)}
        onClose={() => setSelectedToken(null)}
        title={selectedToken?.name ?? 'Token'}
        description={selectedToken ? describeTokenAccess(selectedToken) : undefined}
      >
        {selectedToken ? (
          <View style={{ gap: space.xs }}>
            <Card padding={0}>
              {!selectedToken.revokedAt ? (
                <>
                  <ListItem
                    title="Edit permissions"
                    icon="create-outline"
                    iconTone={colors.primary}
                    chevron
                    divider
                    onPress={() => openEdit(selectedToken)}
                  />
                  <ListItem
                    title="Revoke access"
                    icon="ban-outline"
                    iconTone={colors.warning}
                    divider
                    onPress={() => confirmRevoke(selectedToken.id, selectedToken.name)}
                  />
                </>
              ) : null}
              <ListItem
                title="Delete permanently"
                icon="trash-outline"
                iconTone={colors.expense}
                onPress={() => confirmDelete(selectedToken.id, selectedToken.name)}
              />
            </Card>
          </View>
        ) : null}
      </Sheet>

      <Sheet
        visible={Boolean(created)}
        onClose={() => setCreated(null)}
        title="Copy token now"
        description="Shown once — paste it into your MCP client."
      >
        {created ? (
          <View style={{ gap: space.md }}>
            <View
              style={[
                styles.tokenBox,
                {
                  backgroundColor: alpha(colors.foreground, 0.05),
                  borderColor: colors.border,
                },
              ]}
            >
              <Text variant="caption" selectable style={styles.tokenText}>
                {created.token}
              </Text>
            </View>
            <View style={{ gap: space.xs }}>
              <Button
                label="Share token"
                icon="share-outline"
                fullWidth
                onPress={() => void share(created.token, 'MCP token')}
              />
              <Button
                label="Share client config"
                variant="outline"
                icon="code-slash-outline"
                fullWidth
                onPress={() =>
                  void share(
                    typeof created.setup.claudeDesktop === 'string'
                      ? created.setup.claudeDesktop
                      : JSON.stringify(created.setup.claudeDesktop, null, 2),
                    'MCP client config',
                  )
                }
              />
              <Button label="Done" variant="ghost" fullWidth onPress={() => setCreated(null)} />
            </View>
          </View>
        ) : null}
      </Sheet>

      <Sheet
        visible={showForm}
        onClose={() => {
          setShowForm(false);
          setEditing(null);
        }}
        title={editing ? 'Edit token' : 'New token'}
        description={editing ? 'Updates apply immediately.' : 'Start read-only or draft writes.'}
      >
        <View style={{ gap: space.md }}>
          <TextField label="Name" value={name} onChangeText={setName} placeholder="e.g. Claude Desktop" autoFocus />
          <View style={{ gap: space.xs }}>
            <Text variant="caption" tone="muted">
              Access
            </Text>
            <SegmentedControl<McpScope>
              value={scope}
              onChange={setScope}
              dense
              accessibilityLabel="Token access"
              options={[
                { value: 'read', label: 'Read only' },
                { value: 'write:transactions', label: 'Read + write' },
              ]}
            />
          </View>
          {scope === 'write:transactions' ? (
            <View style={{ gap: space.xs }}>
              <Text variant="caption" tone="muted">
                Write mode
              </Text>
              <SegmentedControl<McpWriteMode>
                value={writeMode}
                onChange={setWriteMode}
                dense
                accessibilityLabel="Token write mode"
                options={[
                  { value: 'DRAFT', label: 'Drafts' },
                  { value: 'DIRECT', label: 'Direct' },
                ]}
              />
            </View>
          ) : null}
          <View style={{ gap: space.xs }}>
            <Text variant="caption" tone="muted">
              Expires
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipRow}
            >
              {editing ? <Chip label="Keep" compact selected={expiry === 'keep'} onPress={() => setExpiry('keep')} /> : null}
              <Chip label="30d" compact selected={expiry === '30'} onPress={() => setExpiry('30')} />
              <Chip label="90d" compact selected={expiry === '90'} onPress={() => setExpiry('90')} />
              <Chip label="1y" compact selected={expiry === '365'} onPress={() => setExpiry('365')} />
              <Chip label="Never" compact selected={expiry === 'never'} onPress={() => setExpiry('never')} />
            </ScrollView>
          </View>
          {accountOptions.length > 0 ? (
            <MultiSelectField
              label="Limit to accounts"
              values={allowList.map(String)}
              options={accountOptions}
              onChange={(next) =>
                setAllowList(next.map(Number).filter((id) => Number.isFinite(id) && id > 0))
              }
              placeholder="All accounts"
              icon="wallet-outline"
              searchable={accountOptions.length > 5}
              sheetTitle="Allowed accounts"
              sheetDescription="Leave empty to allow access to every account."
              emptyApplyLabel="All accounts"
            />
          ) : null}
          <Button
            label={editing ? 'Save' : 'Create token'}
            fullWidth
            loading={createToken.isPending || updateToken.isPending}
            onPress={() => void submitForm()}
          />
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  sectionNote: { paddingHorizontal: space.xs },
  chipRow: { flexDirection: 'row', gap: space.xs },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  tokenBox: {
    borderRadius: radius.md,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    padding: space.md,
  },
  tokenText: { fontFamily: 'monospace', letterSpacing: 0.4 },
});
