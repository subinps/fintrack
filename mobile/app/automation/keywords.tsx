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
  DEFAULT_NOTIFICATION_KEYWORDS,
  findMatchingKeyword,
  loadNotificationFilterSettings,
  parseKeywordList,
  saveNotificationFilterSettings,
} from '../../src/services/notificationFilter';

const SUGGESTED_EXTRA_KEYWORDS = ['refund', 'card', 'neft', 'imps', 'emi', 'atm'] as const;

export default function KeywordFilterSettingsScreen() {
  const { colors } = useTheme();
  const snackbar = useSnackbar();

  const [keywordList, setKeywordList] = useState<string[]>([...DEFAULT_NOTIFICATION_KEYWORDS]);
  const [keywordFilterEnabled, setKeywordFilterEnabled] = useState(true);
  const [newKeywordDraft, setNewKeywordDraft] = useState('');
  const [sampleAlertText, setSampleAlertText] = useState('');

  useEffect(() => {
    void loadNotificationFilterSettings().then((saved) => {
      setKeywordList(saved.keywords);
      setKeywordFilterEnabled(saved.keywordFilterEnabled);
    });
  }, []);

  const persistKeywords = async (nextList: string[], nextEnabled: boolean) => {
    const saved = await saveNotificationFilterSettings({
      keywords: nextList,
      keywordFilterEnabled: nextEnabled,
    });
    setKeywordList(saved.keywords);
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

  const extraSuggested = useMemo(
    () => SUGGESTED_EXTRA_KEYWORDS.filter((kw) => !keywordList.includes(kw)),
    [keywordList],
  );

  const sampleMatch = useMemo(() => {
    if (!sampleAlertText.trim()) return null;
    if (!keywordFilterEnabled || keywordList.length === 0) return '__all__';
    return findMatchingKeyword(sampleAlertText, keywordList);
  }, [sampleAlertText, keywordFilterEnabled, keywordList]);

  return (
    <Screen
      title="Keyword Filters"
      eyebrow="Alert matching"
      subtitle="Only capture notifications containing any active keyword"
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
                  contentContainerStyle={{ flexDirection: 'row', gap: space.xs }}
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
          {sampleAlertText.trim() ? (
            <Chip
              label={
                sampleMatch === '__all__'
                  ? 'Filter off - all selected app alerts capture'
                  : sampleMatch
                    ? `Matched keyword: "${sampleMatch}"`
                    : 'Blocked - no active keyword matched'
              }
              icon={sampleMatch ? 'checkmark-circle-outline' : 'close-circle-outline'}
              compact
              tone={sampleMatch ? colors.income : colors.expense}
            />
          ) : (
            <Text variant="caption" tone="muted">
              Check right here whether an alert text passes your keyword filter before waiting for a live notification.
            </Text>
          )}
        </Card>
      </View>
    </Screen>
  );
}
