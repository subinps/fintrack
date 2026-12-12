import React, { useState } from 'react';
import { Share, Switch, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  InfoButton,
  ListItem,
  NeedsServer,
  Screen,
  SectionHeader,
  Sheet,
  SkeletonList,
  Text,
  TextField,
  useSnackbar,
  useTheme,
} from '../src/design-system';
import { space } from '../src/design-system/tokens';
import {
  useClearMcpAudit,
  useCreateMcpToken,
  useDeleteMcpToken,
  useMcpAudit,
  useMcpSettings,
  useMcpSetup,
  useMcpTokens,
  useRevokeMcpToken,
  useUpdateMcpSettings,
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

export default function ConnectAiScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const { isLocalMode } = useAuth();
  const snackbar = useSnackbar();
  const { showAlert } = useAlert();
  const online = !isLocalMode;

  const tokens = useMcpTokens(online);
  const setup = useMcpSetup(online);
  const audit = useMcpAudit(10, online);
  const settings = useMcpSettings(online);
  const accounts = useGetAccounts();

  const createToken = useCreateMcpToken();
  const updateToken = useUpdateMcpToken();
  const revokeToken = useRevokeMcpToken();
  const deleteToken = useDeleteMcpToken();
  const updateSettings = useUpdateMcpSettings();
  const clearAudit = useClearMcpAudit();

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<McpToken | null>(null);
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
        snackbar.show({ message: 'Key permissions updated', tone: 'income' });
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
      snackbar.show({ message: editing ? 'Could not update the token' : 'Could not create the token', tone: 'expense' });
    }
  };

  const share = async (value: string, label: string) => {
    await Share.share({ message: value, title: label });
  };

  const confirmRevoke = (id: string, tokenName: string) => {
    showAlert('Revoke token', `${tokenName} loses access immediately. You can delete it afterwards to free DB space.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Revoke',
        style: 'destructive',
        onPress: () => revokeToken.mutate(id),
      },
    ]);
  };

  const confirmDelete = (id: string, tokenName: string) => {
    showAlert('Delete token permanently', `Remove ${tokenName} from the database? Any client using it stops working immediately.`, [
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

  const confirmClearLogs = () => {
    const count = settings.data?.auditCount ?? audit.data?.length ?? 0;
    showAlert('Clear MCP logs', `Delete all ${count} stored MCP activity log${count === 1 ? '' : 's'} from your database?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear logs',
        style: 'destructive',
        onPress: () => {
          clearAudit.mutate(undefined, {
            onSuccess: (res) =>
              snackbar.show({
                message: `Cleared ${res.deletedCount} log${res.deletedCount === 1 ? '' : 's'}`,
                tone: 'income',
              }),
            onError: () => snackbar.show({ message: 'Could not clear MCP logs', tone: 'expense' }),
          });
        },
      },
    ]);
  };

  const toggleLogging = (next: boolean) => {
    updateSettings.mutate(
      { auditEnabled: next },
      {
        onSuccess: () =>
          snackbar.show({
            message: next ? 'MCP logging enabled' : 'MCP logging disabled',
            tone: 'income',
          }),
        onError: () => snackbar.show({ message: 'Could not update logging setting', tone: 'expense' }),
      },
    );
  };

  const rows = tokens.data ?? [];
  const auditEnabled = settings.data?.auditEnabled ?? true;
  const auditCount = settings.data?.auditCount ?? audit.data?.length ?? 0;

  if (isLocalMode) {
    return (
      <Screen title="Connect AI" eyebrow="In-house & MCP access">
        <Card padding={space.lg} style={{ gap: space.sm }}>
          <Text variant="title">In-House FinTrack AI works offline</Text>
          <Text variant="body" tone="muted">
            Use an offline GGUF model (via llama.rn) or your own API key (Gemini, OpenAI, Claude, Groq, OpenRouter) to record transactions and query your local ledger directly on this phone.
          </Text>
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button
              label="Open FinTrack AI"
              icon="sparkles-outline"
              onPress={() => router.push('/ai-agent')}
              style={{ flex: 1 }}
            />
            <Button
              label="Configure AI"
              variant="outline"
              icon="options-outline"
              onPress={() => router.push('/automation/settings')}
              style={{ flex: 1 }}
            />
          </View>
        </Card>
        <NeedsServer
          feature="External MCP access"
          title="External MCP clients need a server address"
          body="MCP tokens let Claude Desktop or ChatGPT reach this ledger over HTTP. In local mode the ledger lives on this phone, so external clients cannot connect — use the in-house FinTrack AI above instead."
          offlineNotes={[
            'Everything you record, plan and report on still works without a server.',
            'Automation and In-House AI run directly on your device ledger.',
            'Export a JSON backup any time in Settings, then import it into a server account.',
          ]}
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
      eyebrow="MCP access"
      right={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          <InfoButton topic="connectAi" size="xs" />
          <Button label="New token" variant="tonal" size="sm" icon="add" onPress={openCreate} />
        </View>
      }
    >
      <Card padding={space.lg} style={{ gap: space.sm }}>
        <Text variant="title">In-House FinTrack AI</Text>
        <Text variant="body" tone="muted">
          Chat with FinTrack directly using Gemini, OpenAI, Claude, any OpenAI-compatible key, or an offline local model to record entries via MCP tools.
        </Text>
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button
            label="Open FinTrack AI"
            icon="sparkles-outline"
            onPress={() => router.push('/ai-agent')}
            style={{ flex: 1 }}
          />
          <Button
            label="AI Settings"
            variant="outline"
            icon="options-outline"
            onPress={() => router.push('/automation/settings')}
            style={{ flex: 1 }}
          />
        </View>
      </Card>

      <Card padding={space.lg} style={{ gap: space.sm }}>
        <Text variant="title">Let an external agent read your books</Text>
        <Text variant="body" tone="muted">
          Connect Claude Desktop, Cursor, or any MCP client via OAuth 2.1 (Password or Google Sign-In) or a Personal Access Token.
        </Text>
        {setup.data ? (
          <View style={{ gap: space.xs }}>
            <Text variant="caption" tone="muted">
              Endpoint
            </Text>
            <Button
              label={setup.data.url}
              variant="outline"
              size="sm"
              icon="share-outline"
              onPress={() => void share(setup.data!.url, 'MCP endpoint')}
            />
            <Text variant="caption" tone="muted">
              {setup.data.tools.length} tools exposed · OAuth 2.1 (Password or Google) or Bearer PAT
            </Text>
          </View>
        ) : null}
      </Card>

      {created ? (
        <View style={{ gap: space.sm }}>
          <Chip label="Shown once" tone={colors.surfaceStrong} toneText={colors.warning} />
          <Text variant="title">Copy this token now</Text>
          <Text variant="body" tone="muted">
            It is not stored in readable form. Paste it into your MCP client config.
          </Text>
          <Text variant="body" selectable style={{ letterSpacing: 0.5 }}>
            {created.token}
          </Text>
          <Button
            label="Share token"
            variant="tonal"
            icon="share-outline"
            onPress={() => void share(created.token, 'MCP token')}
          />
          <Button
            label="Share client config"
            variant="tonal"
            icon="code-slash-outline"
            onPress={() =>
              void share(
                typeof created.setup.claudeDesktop === 'string'
                  ? created.setup.claudeDesktop
                  : JSON.stringify(created.setup.claudeDesktop, null, 2),
                'MCP client config',
              )
            }
          />
          <Button label="Done" variant="ghost" onPress={() => setCreated(null)} />
        </View>
      ) : null}

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Access tokens" hint="Edit permissions, revoke, or delete" />
        {tokens.isLoading ? (
          <SkeletonList rows={3} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon="hardware-chip-outline"
            title="No tokens yet"
            body="Issue a read-only token first; add write access only when an agent needs to draft transactions."
            actionLabel="Create token"
            onAction={openCreate}
          />
        ) : (
          <Card padding={0}>
            {rows.map((token, index) => {
              const revoked = Boolean(token.revokedAt);
              const allowCount = token.accountAllowList?.length ?? 0;
              return (
                <ListItem
                  key={token.id}
                  title={revoked ? `${token.name} (Revoked)` : token.name}
                  subtitle={`${token.prefix}… · ${token.scopes.includes('write:transactions') ? (token.writeMode === 'DRAFT' ? 'drafts' : 'direct') : 'read only'}${allowCount ? ` · ${allowCount} acct` : ''}`}
                  meta={token.lastUsedAt ? `Last used ${new Date(token.lastUsedAt).toLocaleDateString('en-IN')}` : 'Never used'}
                  icon="key-outline"
                  iconTone={revoked ? colors.mutedForeground : colors.primary}
                  trailing={
                    <View style={{ flexDirection: 'row', gap: 4 }}>
                      {!revoked ? (
                        <>
                          <Button label="Edit" variant="ghost" size="sm" onPress={() => openEdit(token)} />
                          <Button
                            label="Revoke"
                            variant="ghost"
                            size="sm"
                            accent={colors.warning}
                            onPress={() => confirmRevoke(token.id, token.name)}
                          />
                        </>
                      ) : null}
                      <Button
                        label="Delete"
                        variant="ghost"
                        size="sm"
                        accent={colors.expense}
                        onPress={() => confirmDelete(token.id, token.name)}
                      />
                    </View>
                  }
                  divider={index < rows.length - 1}
                />
              );
            })}
          </Card>
        )}
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Recent calls" hint="Control logging to save DB space" />
        <Card padding={space.md} style={{ gap: space.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
            <View style={{ flex: 1 }}>
              <Text variant="body">Log MCP tool calls</Text>
              <Text variant="caption" tone="muted">
                {auditEnabled
                  ? `${auditCount} log${auditCount === 1 ? '' : 's'} stored in DB`
                  : `Paused · ${auditCount} stored in DB`}
              </Text>
            </View>
            <Switch
              value={auditEnabled}
              onValueChange={toggleLogging}
              disabled={settings.isLoading || updateSettings.isPending}
              trackColor={{ false: colors.surfaceStrong, true: colors.primary }}
            />
          </View>
          <Button
            label={auditCount > 0 ? `Clear all logs (${auditCount})` : 'Clear all logs'}
            variant="outline"
            size="sm"
            icon="trash-outline"
            accent={colors.expense}
            disabled={auditCount === 0 || clearAudit.isPending}
            onPress={confirmClearLogs}
          />
        </Card>

        {audit.isLoading ? (
          <SkeletonList rows={3} />
        ) : (audit.data ?? []).length === 0 ? (
          <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
            {auditEnabled ? 'No tool calls recorded yet.' : 'Logging is paused — new tool calls are not saved.'}
          </Text>
        ) : (
          <Card padding={0}>
            {(audit.data ?? []).map((entry, index) => (
              <ListItem
                key={entry.id}
                title={entry.tool}
                subtitle={entry.summary ?? entry.error ?? '—'}
                meta={`${new Date(entry.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} · ${entry.durationMs ?? 0} ms`}
                icon={entry.status === 'OK' ? 'checkmark-circle-outline' : entry.status === 'DENIED' ? 'lock-closed-outline' : 'alert-circle-outline'}
                iconTone={entry.status === 'OK' ? colors.income : entry.status === 'DENIED' ? colors.mutedForeground : colors.expense}
                divider={index < (audit.data ?? []).length - 1}
              />
            ))}
          </Card>
        )}
      </View>

      <Sheet
        visible={showForm}
        onClose={() => {
          setShowForm(false);
          setEditing(null);
        }}
        title={editing ? 'Edit key permissions' : 'New access token'}
        description={
          editing
            ? 'Changes apply immediately on the next MCP call.'
            : 'Start read-only. Write access can draft rather than post.'
        }
      >
        <View style={{ gap: space.md }}>
          <TextField label="Name" value={name} onChangeText={setName} placeholder="e.g. Claude Desktop" autoFocus />
          <View style={{ gap: space.xs }}>
            <Text variant="caption" tone="muted">
              Access
            </Text>
            <View style={{ flexDirection: 'row', gap: space.xs }}>
              <Chip label="Read only" selected={scope === 'read'} onPress={() => setScope('read')} />
              <Chip label="Read + write" selected={scope === 'write:transactions'} onPress={() => setScope('write:transactions')} />
            </View>
          </View>
          {scope === 'write:transactions' ? (
            <View style={{ gap: space.xs }}>
              <Text variant="caption" tone="muted">
                Writes land as
              </Text>
              <View style={{ flexDirection: 'row', gap: space.xs }}>
                <Chip label="Drafts" selected={writeMode === 'DRAFT'} onPress={() => setWriteMode('DRAFT')} />
                <Chip label="Direct" selected={writeMode === 'DIRECT'} onPress={() => setWriteMode('DIRECT')} />
              </View>
            </View>
          ) : null}
          <View style={{ gap: space.xs }}>
            <Text variant="caption" tone="muted">
              Expires
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
              {editing ? <Chip label="Keep" selected={expiry === 'keep'} onPress={() => setExpiry('keep')} /> : null}
              <Chip label="30 days" selected={expiry === '30'} onPress={() => setExpiry('30')} />
              <Chip label="90 days" selected={expiry === '90'} onPress={() => setExpiry('90')} />
              <Chip label="1 year" selected={expiry === '365'} onPress={() => setExpiry('365')} />
              <Chip label="Never" selected={expiry === 'never'} onPress={() => setExpiry('never')} />
            </View>
          </View>
          {(accounts.data ?? []).length > 0 ? (
            <View style={{ gap: space.xs }}>
              <Text variant="caption" tone="muted">
                Limit to accounts (empty = all)
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                {(accounts.data ?? []).map((acct) => {
                  const selected = allowList.includes(acct.id);
                  return (
                    <Chip
                      key={acct.id}
                      label={acct.name}
                      compact
                      selected={selected}
                      onPress={() =>
                        setAllowList((prev) =>
                          prev.includes(acct.id) ? prev.filter((id) => id !== acct.id) : [...prev, acct.id],
                        )
                      }
                    />
                  );
                })}
              </View>
            </View>
          ) : null}
          <Button
            label={editing ? 'Save permissions' : 'Create token'}
            fullWidth
            loading={createToken.isPending || updateToken.isPending}
            onPress={() => void submitForm()}
          />
        </View>
      </Sheet>
    </Screen>
  );
}
