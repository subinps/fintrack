import React, { useState } from 'react';
import { Share, View } from 'react-native';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ListItem,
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
  useCreateMcpToken,
  useMcpAudit,
  useMcpSetup,
  useMcpTokens,
  useRevokeMcpToken,
  type McpScope,
  type McpTokenCreated,
  type McpWriteMode,
} from '../src/hooks/useMcp';
import { useAlert } from '../src/context/AlertContext';

export default function ConnectAiScreen() {
  const { colors } = useTheme();
  const snackbar = useSnackbar();
  const { showAlert } = useAlert();
  const tokens = useMcpTokens();
  const setup = useMcpSetup();
  const audit = useMcpAudit(10);
  const createToken = useCreateMcpToken();
  const revokeToken = useRevokeMcpToken();

  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('Claude Desktop');
  const [scope, setScope] = useState<McpScope>('read');
  const [writeMode, setWriteMode] = useState<McpWriteMode>('DRAFT');
  const [created, setCreated] = useState<McpTokenCreated | null>(null);

  const issue = async () => {
    try {
      const token = await createToken.mutateAsync({ name: name.trim() || 'MCP client', scopes: [scope], writeMode });
      setCreated(token);
      setShowForm(false);
    } catch (error) {
      snackbar.show({ message: 'Could not create the token', tone: 'expense' });
    }
  };

  const share = async (value: string, label: string) => {
    await Share.share({ message: value, title: label });
  };

  const confirmRevoke = (id: string, tokenName: string) => {
    showAlert('Revoke token', `${tokenName} loses access immediately. You can issue a new one any time.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Revoke',
        style: 'destructive',
        onPress: () => revokeToken.mutate(id),
      },
    ]);
  };

  const rows = (tokens.data ?? []).filter((token) => !token.revokedAt);

  return (
    <Screen
      title="Connect AI"
      eyebrow="MCP access"
      right={<Button label="New token" variant="tonal" size="sm" icon="add" onPress={() => setShowForm(true)} />}
    >
      <Card padding={space.lg} style={{ gap: space.sm }}>
        <Text variant="title">Let an agent read your books</Text>
        <Text variant="body" tone="muted">
          Personal access tokens let Claude Desktop, Claude Code or any MCP client read — and with write access,
          draft — transactions in this account. Revoke one and it stops working on the next call.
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
              {setup.data.tools.length} tools exposed · auth via Bearer token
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
        <SectionHeader title="Active tokens" hint="One per client is enough" />
        {tokens.isLoading ? (
          <SkeletonList rows={3} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon="hardware-chip-outline"
            title="No tokens yet"
            body="Issue a read-only token first; add write access only when an agent needs to draft transactions."
            actionLabel="Create token"
            onAction={() => setShowForm(true)}
          />
        ) : (
          <Card padding={0}>
            {rows.map((token, index) => (
              <ListItem
                key={token.id}
                title={token.name}
                subtitle={`${token.prefix}… · ${token.scopes.join(', ')} · ${token.writeMode === 'DRAFT' ? 'drafts only' : 'direct writes'}`}
                meta={token.lastUsedAt ? `Last used ${new Date(token.lastUsedAt).toLocaleDateString('en-IN')}` : 'Never used'}
                icon="key-outline"
                iconTone={colors.primary}
                trailing={
                  <Button
                    label="Revoke"
                    variant="ghost"
                    size="sm"
                    accent={colors.expense}
                    onPress={() => confirmRevoke(token.id, token.name)}
                  />
                }
                divider={index < rows.length - 1}
              />
            ))}
          </Card>
        )}
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Recent calls" hint="What the agents actually did" />
        {audit.isLoading ? (
          <SkeletonList rows={3} />
        ) : (audit.data ?? []).length === 0 ? (
          <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
            No tool calls recorded yet.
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
        onClose={() => setShowForm(false)}
        title="New access token"
        description="Start read-only. Write access can draft rather than post."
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
          <Button label="Create token" fullWidth loading={createToken.isPending} onPress={() => void issue()} />
        </View>
      </Sheet>
    </Screen>
  );
}
