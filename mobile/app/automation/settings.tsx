import React, { useCallback, useEffect, useState } from 'react';
import { Switch, View } from 'react-native';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ListItem,
  Screen,
  SectionHeader,
  SkeletonList,
  Text,
  TextField,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import { NotificationStore, type AppInfo } from '../../src/services/notificationStore';
import * as SecureStore from '../../src/lib/secureStore';
import { getGeminiApiKey, setGeminiApiKey } from '../../src/services/gemini';
import { useTransactionAutomation } from '../../src/hooks/useTransactionAutomation';
import { useInstalledApps, type InstalledApp } from '../../src/hooks/useInstalledApps';

export default function AutomationSettingsScreen() {
  const { colors } = useTheme();
  const snackbar = useSnackbar();
  const { hasPermission, requestPermission, isProcessing } = useTransactionAutomation();
  const [showSystemApps, setShowSystemApps] = useState(false);
  const { apps: installedApps, isLoading: isLoadingApps } = useInstalledApps(showSystemApps);

  const [whitelisted, setWhitelisted] = useState<AppInfo[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [geminiKey, setGeminiKey] = useState('');
  const [keywords, setKeywords] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [apps, key, savedKeywords] = await Promise.all([
        NotificationStore.getWhitelistedApps(),
        getGeminiApiKey(),
        SecureStore.getItemAsync('notification_keywords'),
      ]);
      setWhitelisted(apps);
      if (key) setGeminiKey(key);
      if (savedKeywords) setKeywords(savedKeywords);
    } catch (error) {
      snackbar.show({ message: 'Could not read the automation settings', tone: 'expense' });
    }
  }, [snackbar]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const toggleWhitelist = async (app: InstalledApp | AppInfo, enable: boolean) => {
    if (enable) {
      await NotificationStore.addWhitelistedApp({
        packageName: app.packageName,
        appName: app.appName,
        lastSeen: new Date().toISOString(),
      });
    } else {
      await NotificationStore.removeWhitelistedApp(app.packageName);
    }
    await loadData();
  };

  const saveSettings = async () => {
    setIsSaving(true);
    try {
      await setGeminiApiKey(geminiKey.trim());
      await SecureStore.setItemAsync('notification_keywords', keywords);
      snackbar.show({ message: 'Automation settings saved' });
    } catch (error) {
      snackbar.show({ message: 'Could not save the settings', tone: 'expense' });
    } finally {
      setIsSaving(false);
    }
  };

  const filteredApps = installedApps.filter(
    (app) =>
      app.appName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      app.packageName.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  return (
    <Screen
      title="Automation"
      eyebrow="Notifications to ledger"
      right={
        <Button
          label="Save"
          variant="tonal"
          size="sm"
          icon="checkmark"
          loading={isSaving}
          onPress={() => void saveSettings()}
        />
      }
    >
      <View style={{ gap: space.sm }}>
        <SectionHeader
          title="AI parser"
          hint="The Gemini key turns notification text into a transaction draft"
        />
        <Card padding={space.lg} style={{ gap: space.md }}>
          <TextField
            label="Gemini API key"
            value={geminiKey}
            onChangeText={setGeminiKey}
            placeholder="Paste your key"
            secureTextEntry
            autoCapitalize="none"
            hint="Stored on this device only, never sent to FinTrack."
          />
          <TextField
            label="Trigger keywords"
            value={keywords}
            onChangeText={setKeywords}
            placeholder="spent, debited, credited…"
            multiline
            numberOfLines={4}
            hint="Comma separated. A notification must contain one to be parsed."
          />
        </Card>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Permissions" />
        <Card padding={0}>
          <ListItem
            title="Notification access"
            subtitle={hasPermission ? 'Active' : 'Required to read notifications'}
            icon="notifications-outline"
            iconTone={hasPermission ? colors.income : colors.warning}
            trailing={
              isProcessing ? (
                <Chip label="Checking" />
              ) : hasPermission ? (
                <Chip label="On" tone={colors.surfaceStrong} toneText={colors.income} />
              ) : (
                <Button label="Enable" variant="tonal" size="sm" onPress={() => void requestPermission()} />
              )
            }
          />
        </Card>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Apps to read" hint="Only whitelisted apps are parsed" />
        <Card padding={space.lg} style={{ gap: space.md }}>
          <TextField
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search apps"
            icon="search"
          />
          <ListItem
            title="Show system apps"
            subtitle="Include pre-installed applications"
            icon="layers-outline"
            iconTone={colors.mutedForeground}
            trailing={
              <Switch
                value={showSystemApps}
                onValueChange={setShowSystemApps}
                trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                thumbColor={colors.onPrimary}
              />
            }
          />
        </Card>

        {isLoadingApps ? (
          <SkeletonList rows={5} />
        ) : filteredApps.length === 0 ? (
          <EmptyState
            icon="apps-outline"
            title={searchQuery ? 'No app matches' : 'No apps found'}
            body={
              searchQuery
                ? 'Try a shorter search term.'
                : 'Allow notification access so FinTrack can list the apps on this device.'
            }
          />
        ) : (
          <Card padding={0}>
            {filteredApps.map((app, index) => {
              const enabled = whitelisted.some((entry) => entry.packageName === app.packageName);
              return (
                <ListItem
                  key={app.packageName}
                  title={app.appName}
                  subtitle={app.packageName}
                  icon="cube-outline"
                  iconTone={enabled ? colors.income : colors.mutedForeground}
                  divider={index < filteredApps.length - 1}
                  trailing={
                    <Switch
                      value={enabled}
                      onValueChange={(value) => void toggleWhitelist(app, value)}
                      trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                      thumbColor={colors.onPrimary}
                    />
                  }
                />
              );
            })}
          </Card>
        )}
        <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
          {whitelisted.length} apps whitelisted. Review every run in the automation log.
        </Text>
        <Button
          label="Open automation log"
          variant="outline"
          icon="list-outline"
          fullWidth
          onPress={() => void 0}
        />
      </View>
    </Screen>
  );
}
