import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, Switch, View } from 'react-native';
import {
  Button,
  Card,
  Chip,
  ListItem,
  Screen,
  SectionHeader,
  Text,
  TextField,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import {
  DEFAULT_CUSTOM_IGNORED_KEYWORDS,
  DEFAULT_NOTIFICATION_KEYWORDS,
  DEFAULT_SAFETY_IGNORED_KEYWORDS,
  loadNotificationFilterSettings,
  parseKeywordList,
  saveNotificationFilterSettings,
  shouldCaptureNotification,
} from '../../src/services/notificationFilter';

const SUGGESTED_EXTRA_KEYWORDS = ['refund', 'card', 'neft', 'imps', 'emi', 'atm'] as const;
const SUGGESTED_IGNORE_KEYWORDS = ['balance', 'limit', 'promo', 'offer', 'loan', 'statement', 'reminder'] as const;
const TEST_PACKAGE = 'com.test.bank';

export default function KeywordFilterSettingsScreen() {
  const { colors } = useTheme();
  const snackbar = useSnackbar();

  const [keywordList, setKeywordList] = useState<string[]>([...DEFAULT_NOTIFICATION_KEYWORDS]);
  const [ignoredKeywordList, setIgnoredKeywordList] = useState<string[]>([...DEFAULT_CUSTOM_IGNORED_KEYWORDS]);
  const [keywordFilterEnabled, setKeywordFilterEnabled] = useState(true);
  const [newKeywordDraft, setNewKeywordDraft] = useState('');
  const [newIgnoreDraft, setNewIgnoreDraft] = useState('');
  const [sampleAlertText, setSampleAlertText] = useState('');

  useEffect(() => {
    void loadNotificationFilterSettings().then((saved) => {
      setKeywordList(saved.keywords);
      setIgnoredKeywordList(saved.ignoredKeywords);
      setKeywordFilterEnabled(saved.keywordFilterEnabled);
    });
  }, []);

  const persistKeywords = async (
    nextList: string[],
    nextEnabled: boolean,
    nextIgnored: string[] = ignoredKeywordList,
  ) => {
    const saved = await saveNotificationFilterSettings({
      keywords: nextList,
      keywordFilterEnabled: nextEnabled,
      ignoredKeywords: nextIgnored,
    });
    setKeywordList(saved.keywords);
    setIgnoredKeywordList(saved.ignoredKeywords);
    setKeywordFilterEnabled(saved.keywordFilterEnabled);
  };

  const handleToggle = async (enabled: boolean) => {
    setKeywordFilterEnabled(enabled);
    await persistKeywords(keywordList, enabled);
    snackbar.show({
      message: enabled
        ? keywordList.length > 0
          ? 'Only alerts matching your keywords will be captured'
          : 'Add at least one keyword below to filter alerts'
        : 'All alerts from selected apps will be captured',
    });
  };

  const handleAdd = async (rawInput?: string) => {
    const additions = parseKeywordList(rawInput ?? newKeywordDraft);
    if (additions.length === 0) return;
    const merged = Array.from(new Set([...keywordList, ...additions]));
    await persistKeywords(merged, true);
    if (!rawInput) setNewKeywordDraft('');
    snackbar.show({ message: `Added ${additions.join(', ')}`, tone: 'income' });
  };

  const handleRemove = async (word: string) => {
    const nextList = keywordList.filter((item) => item !== word);
    await persistKeywords(
      nextList,
      nextList.length > 0 ? keywordFilterEnabled : false,
    );
    if (nextList.length === 0 && keywordFilterEnabled) {
      snackbar.show({ message: 'All keywords removed - filter turned off' });
    }
  };

  const handleAddIgnore = async (rawInput?: string) => {
    const additions = parseKeywordList(rawInput ?? newIgnoreDraft);
    if (additions.length === 0) return;
    const merged = Array.from(new Set([...ignoredKeywordList, ...additions]));
    await persistKeywords(keywordList, keywordFilterEnabled, merged);
    if (!rawInput) setNewIgnoreDraft('');
    snackbar.show({ message: `Ignoring alerts with: ${additions.join(', ')}` });
  };

  const handleRemoveIgnore = async (word: string) => {
    const nextIgnored = ignoredKeywordList.filter((item) => item !== word);
    await persistKeywords(keywordList, keywordFilterEnabled, nextIgnored);
  };

  const extraSuggested = useMemo(
    () => SUGGESTED_EXTRA_KEYWORDS.filter((kw) => !keywordList.includes(kw)),
    [keywordList],
  );

  const extraIgnoreSuggested = useMemo(
    () =>
      SUGGESTED_IGNORE_KEYWORDS.filter(
        (kw) => !ignoredKeywordList.includes(kw) && !DEFAULT_SAFETY_IGNORED_KEYWORDS.includes(kw),
      ),
    [ignoredKeywordList],
  );

  const sampleResult = useMemo(() => {
    if (!sampleAlertText.trim()) return null;
    return shouldCaptureNotification({
      packageName: TEST_PACKAGE,
      text: sampleAlertText,
      whitelistedPackages: [TEST_PACKAGE],
      keywords: keywordList,
      keywordFilterEnabled,
      ignoredKeywords: ignoredKeywordList,
    });
  }, [sampleAlertText, keywordFilterEnabled, keywordList, ignoredKeywordList]);

  return (
    <Screen
      title="Keyword Filters"
      eyebrow="Alert matching"
      subtitle="Only capture notifications containing any active keyword"
      info="automationParser"
    >
      <Card padding={0}>
        <ListItem
          title="Filter by keywords"
          subtitle={
            keywordFilterEnabled
              ? keywordList.length > 0
                ? `Must match at least 1 of ${keywordList.length} keywords`
                : 'Add a keyword below or turn off to capture all alerts'
              : 'Off - captures every notification from selected apps'
          }
          icon="funnel-outline"
          iconTone={keywordFilterEnabled ? colors.primary : colors.mutedForeground}
          trailing={
            <Switch
              accessibilityLabel="Filter alerts by keywords"
              value={keywordFilterEnabled}
              onValueChange={(val) => void handleToggle(val)}
              trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
              thumbColor={colors.onPrimary}
            />
          }
        />
      </Card>

      {keywordFilterEnabled ? (
        <View style={{ gap: space.md }}>
          <SectionHeader title="Manage keywords" />
          <Card padding={space.lg} style={{ gap: space.md }}>
            <TextField
              label="Add keyword"
              value={newKeywordDraft}
              onChangeText={setNewKeywordDraft}
              placeholder="e.g. debited, upi, refund"
              autoCapitalize="none"
              returnKeyType="done"
              onSubmitEditing={() => void handleAdd()}
            />
            <Button
              label="Add keyword"
              variant="tonal"
              icon="add"
              fullWidth
              disabled={!newKeywordDraft.trim()}
              onPress={() => void handleAdd()}
            />

            {keywordList.length > 0 ? (
              <View style={{ gap: space.xs }}>
                <Text variant="caption" tone="muted">
                  Active keywords (tap to remove)
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                  {keywordList.map((kw) => (
                    <Chip
                      key={kw}
                      label={kw}
                      icon="close-circle-outline"
                      selected
                      compact
                      onPress={() => void handleRemove(kw)}
                    />
                  ))}
                </View>
              </View>
            ) : null}

            {extraSuggested.length > 0 ? (
              <View style={{ gap: space.xs }}>
                <Text variant="caption" tone="muted">
                  Quick add
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ flexDirection: 'row', gap: space.xs, paddingRight: space.xl }}
                >
                  {extraSuggested.map((kw) => (
                    <Chip key={kw} label={`+ ${kw}`} compact onPress={() => void handleAdd(kw)} />
                  ))}
                </ScrollView>
              </View>
            ) : null}

            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Button
                label="Reset defaults"
                variant="ghost"
                size="sm"
                onPress={() => {
                  void persistKeywords([...DEFAULT_NOTIFICATION_KEYWORDS], true).then(() =>
                    snackbar.show({ message: 'Default keywords restored' }),
                  );
                }}
              />
              {keywordList.length > 0 ? (
                <Button
                  label="Clear all"
                  variant="ghost"
                  size="sm"
                  onPress={() => {
                    void persistKeywords([], false).then(() =>
                      snackbar.show({ message: 'Keyword filter cleared - capturing all selected app alerts' }),
                    );
                  }}
                />
              ) : null}
            </View>
          </Card>
        </View>
      ) : null}

      <View style={{ gap: space.md }}>
        <SectionHeader title="Ignored for safety & privacy" />
        <Card padding={space.lg} style={{ gap: space.md }}>
          <View style={{ gap: space.xs }}>
            <Text variant="label">Always blocked for safety (never logged)</Text>
            <Text variant="caption" tone="muted">
              Alerts containing OTPs, PINs, CVVs, passcodes, or 2FA codes are dropped immediately before queueing, logging, or sending to AI.
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ flexDirection: 'row', gap: space.xs, paddingRight: space.xl }}
            >
              {DEFAULT_SAFETY_IGNORED_KEYWORDS.map((kw) => (
                <Chip key={kw} label={kw} icon="lock-closed-outline" compact tone={colors.expense} />
              ))}
            </ScrollView>
          </View>

          <View style={{ gap: space.sm }}>
            <TextField
              label="Add ignored keyword"
              value={newIgnoreDraft}
              onChangeText={setNewIgnoreDraft}
              placeholder="e.g. statement, promo, balance"
              autoCapitalize="none"
              returnKeyType="done"
              onSubmitEditing={() => void handleAddIgnore()}
            />
            <Button
              label="Ignore keyword"
              variant="outline"
              icon="ban-outline"
              fullWidth
              disabled={!newIgnoreDraft.trim()}
              onPress={() => void handleAddIgnore()}
            />
          </View>

          {ignoredKeywordList.length > 0 ? (
            <View style={{ gap: space.xs }}>
              <Text variant="caption" tone="muted">
                Ignored by default (tap to remove)
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ flexDirection: 'row', gap: space.xs, paddingRight: space.xl }}
              >
                {ignoredKeywordList.map((kw) => (
                  <Chip
                    key={kw}
                    label={kw}
                    icon="close-circle-outline"
                    compact
                    tone={colors.warning}
                    onPress={() => void handleRemoveIgnore(kw)}
                  />
                ))}
              </ScrollView>
            </View>
          ) : (
            <Text variant="caption" tone="muted">
              No custom ignored keywords set. Built-in safety keywords stay active.
            </Text>
          )}

          {extraIgnoreSuggested.length > 0 ? (
            <View style={{ gap: space.xs }}>
              <Text variant="caption" tone="muted">
                Quick ignore
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ flexDirection: 'row', gap: space.xs, paddingRight: space.xl }}
              >
                {extraIgnoreSuggested.map((kw) => (
                  <Chip key={kw} label={`+ ${kw}`} compact onPress={() => void handleAddIgnore(kw)} />
                ))}
              </ScrollView>
            </View>
          ) : null}

          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button
              label="Reset ignored"
              variant="ghost"
              size="sm"
              onPress={() => {
                void persistKeywords(keywordList, keywordFilterEnabled, [...DEFAULT_CUSTOM_IGNORED_KEYWORDS]).then(
                  () => snackbar.show({ message: 'Default ignored keywords restored' }),
                );
              }}
            />
            {ignoredKeywordList.length > 0 ? (
              <Button
                label="Clear custom"
                variant="ghost"
                size="sm"
                onPress={() => {
                  void persistKeywords(keywordList, keywordFilterEnabled, []).then(() =>
                    snackbar.show({ message: 'Custom ignore list cleared (safety block stays on)' }),
                  );
                }}
              />
            ) : null}
          </View>
        </Card>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Test your filter" />
        <Card padding={space.lg} style={{ gap: space.sm }}>
          <TextField
            label="Sample bank or UPI alert"
            value={sampleAlertText}
            onChangeText={setSampleAlertText}
            placeholder="Paste an alert like: Rs. 450 debited via UPI to Zomato"
            multiline
          />
          {sampleResult ? (
            <Chip
              label={
                sampleResult.capture
                  ? sampleResult.matchedKeyword
                    ? `Matched keyword: "${sampleResult.matchedKeyword}"`
                    : 'Would capture (include filter off)'
                  : sampleResult.reason === 'safety_ignored'
                    ? `Blocked for safety (never logged): "${sampleResult.matchedIgnoredKeyword}"`
                    : sampleResult.reason === 'ignored_keyword'
                      ? `Ignored by your keyword: "${sampleResult.matchedIgnoredKeyword}"`
                      : sampleResult.reason === 'non_transaction'
                        ? 'Blocked - non-transaction alert'
                        : 'Blocked - no active keyword matched'
              }
              icon={sampleResult.capture ? 'checkmark-circle-outline' : 'shield-outline'}
              compact
              tone={sampleResult.capture ? colors.income : colors.expense}
            />
          ) : (
            <Text variant="caption" tone="muted">
              Check right here whether an alert is ignored for safety, blocked by your keywords, or allowed for parsing.
            </Text>
          )}
        </Card>
      </View>
    </Screen>
  );
}
