import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import {
  AppBar,
  Button,
  Card,
  Chip,
  IconButton,
  Text,
  useSnackbar,
  useTheme,
} from '../src/design-system';
import { alpha, radius, space } from '../src/design-system/tokens';
import { useAuth } from '../src/context/AuthContext';
import { getActiveAiParserInfo, type ActiveAiParserInfo } from '../src/services/aiParser';
import { getActiveAiConfig, type AiEngineConfig } from '../src/services/aiProviders';
import {
  executeMobilePendingAction,
  runMobileAgentTurn,
  type MobileExecutedTool,
  type MobilePendingAction,
} from '../src/services/aiAgent';
import { errorMessage } from '../src/lib/notify';

interface ChatBubble {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  executedTools?: MobileExecutedTool[];
  pendingActions?: MobilePendingAction[];
  resolvedActionIds?: string[];
  skippedActionIds?: string[];
}

const STARTER_PROMPTS = [
  'Record ₹240 coffee expense',
  'What is my net worth breakdown?',
  'How much is safe to spend?',
  'Show my recent transactions',
] as const;

export default function AiAgentScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const snackbar = useSnackbar();
  const queryClient = useQueryClient();
  const { isLocalMode } = useAuth();
  const scrollRef = useRef<ScrollView>(null);

  const [engineInfo, setEngineInfo] = useState<ActiveAiParserInfo | null>(null);
  const [engineConfig, setEngineConfig] = useState<AiEngineConfig | null>(null);
  const [messages, setMessages] = useState<ChatBubble[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Ask FinTrack AI to record expenses, query balances, check budgets, or summarize spending using your own API key or offline local model.',
    },
  ]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [runningActionId, setRunningActionId] = useState<string | null>(null);

  const refreshEngine = useCallback(() => {
    void Promise.all([getActiveAiParserInfo(), getActiveAiConfig()]).then(([info, cfg]) => {
      setEngineInfo(info);
      setEngineConfig(cfg);
    });
  }, []);

  useFocusEffect(
    useCallback(() => {
      refreshEngine();
    }, [refreshEngine]),
  );

  useEffect(() => {
    const timer = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    return () => clearTimeout(timer);
  }, [messages.length, sending]);

  const invalidateLedger = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['transactions'] });
    void queryClient.invalidateQueries({ queryKey: ['accounts'] });
    void queryClient.invalidateQueries({ queryKey: ['budgets'] });
    void queryClient.invalidateQueries({ queryKey: ['splits'] });
    void queryClient.invalidateQueries({ queryKey: ['networth'] });
    void queryClient.invalidateQueries({ queryKey: ['goals'] });
  }, [queryClient]);

  const handleSend = async (overrideText?: string) => {
    const prompt = (overrideText ?? draft).trim();
    if (!prompt || sending) return;

    const userMsg: ChatBubble = {
      id: `user_${Date.now()}`,
      role: 'user',
      content: prompt,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    if (!overrideText) setDraft('');
    setSending(true);

    try {
      const apiMessages = nextHistory
        .filter((m) => m.id !== 'welcome')
        .map((m) => ({ role: m.role, content: m.content }));
      const result = await runMobileAgentTurn(apiMessages);

      if (result.executedTools.some((t) => t.access === 'write:transactions' && !t.isError)) {
        invalidateLedger();
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `assistant_${Date.now()}`,
          role: 'assistant',
          content: result.reply,
          executedTools: result.executedTools,
          pendingActions: result.pendingActions,
          resolvedActionIds: [],
          skippedActionIds: [],
        },
      ]);
    } catch (error) {
      const msg = errorMessage(error, 'Could not reach AI engine');
      setMessages((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          role: 'assistant',
          content: msg,
        },
      ]);
      snackbar.show({ message: msg, tone: 'expense' });
    } finally {
      setSending(false);
    }
  };

  const handleApproveAction = async (bubbleId: string, action: MobilePendingAction) => {
    if (runningActionId) return;
    setRunningActionId(action.id);
    try {
      const executed = await executeMobilePendingAction(action);
      if (executed.isError) {
        snackbar.show({ message: `Tool error: ${JSON.stringify(executed.result)}`, tone: 'expense' });
      } else {
        invalidateLedger();
        snackbar.show({ message: `${action.tool} saved`, tone: 'income' });
      }
      setMessages((prev) =>
        prev.map((bubble) =>
          bubble.id === bubbleId
            ? {
                ...bubble,
                executedTools: [...(bubble.executedTools ?? []), executed],
                resolvedActionIds: [...(bubble.resolvedActionIds ?? []), action.id],
              }
            : bubble,
        ),
      );
    } catch (error) {
      snackbar.show({ message: errorMessage(error, 'Could not run action'), tone: 'expense' });
    } finally {
      setRunningActionId(null);
    }
  };

  const handleSkipAction = (bubbleId: string, actionId: string) => {
    setMessages((prev) =>
      prev.map((bubble) =>
        bubble.id === bubbleId
          ? { ...bubble, skippedActionIds: [...(bubble.skippedActionIds ?? []), actionId] }
          : bubble,
      ),
    );
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <AppBar
        title="FinTrack AI"
        subtitle={engineInfo?.label ?? 'In-house assistant'}
        onBack={() => router.back()}
        actions={
          <IconButton
            icon="options-outline"
            label="Configure AI engine"
            onPress={() => router.push('/automation/settings')}
          />
        }
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 12}
      >
        <View style={styles.statusStrip}>
          <Chip
            label={engineInfo?.ready ? engineInfo.label : engineInfo?.label ?? 'Configure AI'}
            icon={engineConfig?.provider === 'local' ? 'phone-portrait-outline' : 'sparkles-outline'}
            selected={Boolean(engineInfo?.ready)}
            compact
            onPress={() => router.push('/automation/settings')}
          />
          <Chip
            label={isLocalMode ? 'Offline SQLite' : 'Server MCP'}
            icon={isLocalMode ? 'shield-checkmark-outline' : 'git-network-outline'}
            compact
          />
          <Chip
            label={
              engineConfig?.writePolicy === 'AUTO'
                ? engineConfig.writeMode === 'DIRECT'
                  ? 'Auto Post'
                  : 'Auto Draft'
                : 'Ask before write'
            }
            compact
            onPress={() => router.push('/automation/settings')}
          />
        </View>

        {!engineInfo?.ready ? (
          <Card padding={space.md} style={{ marginHorizontal: space.lg, marginBottom: space.sm, gap: space.xs }}>
            <Text variant="label">Set up your AI engine</Text>
            <Text variant="caption" tone="muted">
              {engineInfo?.setupHint || 'Add any API key (Gemini, OpenAI, Claude, OpenRouter, Ollama) or download an offline model.'}
            </Text>
            <Button
              label="Configure AI & Models"
              size="sm"
              variant="tonal"
              icon="settings-outline"
              onPress={() => router.push('/automation/settings')}
            />
          </Card>
        ) : null}

        <ScrollView
          ref={scrollRef}
          style={styles.flex}
          contentContainerStyle={styles.chatContent}
          keyboardShouldPersistTaps="handled"
        >
          {messages.length === 1 ? (
            <View style={styles.starters}>
              <Text variant="eyebrow" tone="muted">
                TRY ASKING
              </Text>
              <View style={styles.starterChips}>
                {STARTER_PROMPTS.map((item) => (
                  <Chip
                    key={item}
                    label={item}
                    compact
                    onPress={() => void handleSend(item)}
                  />
                ))}
              </View>
            </View>
          ) : null}

          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <View
                key={msg.id}
                style={[styles.bubbleWrap, isUser ? styles.bubbleRight : styles.bubbleLeft]}
              >
                <Card
                  padding={space.md}
                  style={[
                    styles.bubbleCard,
                    {
                      backgroundColor: isUser ? colors.primarySolid : colors.card,
                    },
                  ]}
                >
                  <Text
                    variant="body"
                    color={isUser ? colors.onPrimary : colors.foreground}
                  >
                    {msg.content}
                  </Text>

                  {msg.executedTools && msg.executedTools.length > 0 ? (
                    <View style={styles.toolChips}>
                      {msg.executedTools.map((tool, index) => (
                        <Chip
                          key={`${tool.id}-${index}`}
                          label={tool.isError ? `${tool.tool} (error)` : tool.tool}
                          icon={tool.isError ? 'alert-circle-outline' : 'checkmark-circle-outline'}
                          compact
                          tone={tool.isError ? colors.expense : colors.income}
                        />
                      ))}
                    </View>
                  ) : null}

                  {msg.pendingActions?.map((action) => {
                    const done = msg.resolvedActionIds?.includes(action.id);
                    const skipped = msg.skippedActionIds?.includes(action.id);
                    return (
                      <View
                        key={action.id}
                        style={[
                          styles.pendingBox,
                          {
                            backgroundColor: alpha(colors.primary, 0.08),
                            borderColor: alpha(colors.primary, 0.3),
                          },
                        ]}
                      >
                        <Text variant="label">{action.tool}</Text>
                        <Text variant="caption" tone="muted">
                          {JSON.stringify(action.arguments)}
                        </Text>
                        {done ? (
                          <Chip label="Saved to ledger" icon="checkmark-circle" compact selected />
                        ) : skipped ? (
                          <Text variant="caption" tone="muted">
                            Skipped
                          </Text>
                        ) : (
                          <View style={styles.pendingButtons}>
                            <Button
                              label={engineConfig?.writeMode === 'DIRECT' ? 'Approve & Post' : 'Save Draft'}
                              size="sm"
                              icon="checkmark"
                              loading={runningActionId === action.id}
                              disabled={Boolean(runningActionId)}
                              onPress={() => void handleApproveAction(msg.id, action)}
                            />
                            <Button
                              label="Skip"
                              size="sm"
                              variant="ghost"
                              disabled={Boolean(runningActionId)}
                              onPress={() => handleSkipAction(msg.id, action.id)}
                            />
                          </View>
                        )}
                      </View>
                    );
                  })}
                </Card>
              </View>
            );
          })}

          {sending ? (
            <View style={[styles.bubbleWrap, styles.bubbleLeft]}>
              <Card padding={space.md} style={styles.thinkingCard}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text variant="caption" tone="muted">
                  Thinking & checking tools…
                </Text>
              </Card>
            </View>
          ) : null}
        </ScrollView>

        <View
          style={[
            styles.composer,
            {
              backgroundColor: colors.surface,
              borderTopColor: colors.border,
              paddingBottom: Math.max(insets.bottom, space.sm),
            },
          ]}
        >
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Record an expense or ask about your money…"
            placeholderTextColor={colors.mutedForeground}
            multiline
            style={[
              styles.input,
              {
                color: colors.foreground,
                backgroundColor: colors.card,
                borderColor: colors.border,
              },
            ]}
            returnKeyType="send"
            onSubmitEditing={() => void handleSend()}
          />
          <IconButton
            icon="send"
            label="Send message"
            onPress={() => void handleSend()}
            disabled={!draft.trim() || sending}
          />
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  statusStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xs,
    paddingHorizontal: space.lg,
    paddingBottom: space.sm,
  },
  chatContent: {
    paddingHorizontal: space.lg,
    paddingBottom: space.lg,
    gap: space.sm,
  },
  starters: {
    gap: space.xs,
    marginBottom: space.xs,
  },
  starterChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xs,
  },
  bubbleWrap: {
    width: '100%',
    flexDirection: 'row',
  },
  bubbleLeft: {
    justifyContent: 'flex-start',
  },
  bubbleRight: {
    justifyContent: 'flex-end',
  },
  bubbleCard: {
    maxWidth: '88%',
    gap: space.xs,
  },
  toolChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xs,
    marginTop: space.xs,
  },
  pendingBox: {
    marginTop: space.xs,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: space.sm,
    gap: space.xs,
  },
  pendingButtons: {
    flexDirection: 'row',
    gap: space.xs,
    marginTop: space.xs,
  },
  thinkingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space.xs,
    paddingHorizontal: space.md,
    paddingTop: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1,
    minHeight: 42,
    maxHeight: 110,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    fontSize: 15,
  },
});
