import React, { useEffect, useMemo, useState } from 'react';
import { Switch, View } from 'react-native';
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
    await persistKeywords(
      keywordList.filter((item) => item !== word),
      keywordFilterEnabled,
    );
  };

  const extraSuggested = useMemo(
    () => SUGGESTED_EXTRA_KEYWORDS.filter((kw) => !keywordList.includes(kw)),
    [keywordList],
  );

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
              : 'Off — captures every notification from selected apps'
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
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.xs }}>
              <View style={{ flex: 1 }}>
                <TextField
                  label="Add keyword"
                  value={newKeywordDraft}
                  onChangeText={setNewKeywordDraft}
                  placeholder="e.g. debited, upi, refund"
                  autoCapitalize="none"
                  returnKeyType="done"
                  onSubmitEditing={() => void handleAdd()}
                />
              </View>
              <Button
                label="Add"
                variant="tonal"
                size="sm"
                icon="add"
                disabled={!newKeywordDraft.trim()}
                onPress={() => void handleAdd()}
              />
            </View>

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
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                  {extraSuggested.map((kw) => (
                    <Chip key={kw} label={`+ ${kw}`} compact onPress={() => void handleAdd(kw)} />
                  ))}
                </View>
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
                      snackbar.show({ message: 'Keyword filter cleared — capturing all selected app alerts' }),
                    );
                  }}
                />
              ) : null}
            </View>
          </Card>
        </View>
      ) : null}
    </Screen>
  );
}
