import React from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
  Chip,
  IconButton,
  Screen,
  Text,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { radius, space } from '../../src/design-system/tokens';
import {
  LOCKED_TAB_IDS,
  MAX_VISIBLE_TABS,
  TAB_META,
  moveTabInLayout,
  toggleTabVisibility,
  visibleTabIds,
} from '../../src/lib/navigationLayout';
import { selectionHaptic } from '../../src/lib/haptics';

export default function CustomizeTabsScreen() {
  const { colors, tabLayout, setTabLayout, resetTabLayout } = useTheme();
  const snackbar = useSnackbar();
  const visibleTabs = visibleTabIds(tabLayout);

  return (
    <Screen
      title="Bottom Tab Bar"
      eyebrow="Navigation"
      subtitle="Reorder tabs or promote Investments and Debts"
    >
      <Card padding={space.md} style={{ gap: space.sm }}>
        <Text variant="eyebrow" tone="muted">
          LIVE BOTTOM BAR PREVIEW ({visibleTabs.length}/{MAX_VISIBLE_TABS})
        </Text>
        <View style={[styles.previewBar, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          {visibleTabs.map((id) => {
            const meta = TAB_META[id];
            return (
              <View key={id} style={styles.previewTab}>
                <Ionicons name={meta.icon} size={18} color={colors.primaryStrong} />
                <Text variant="caption" numberOfLines={1} tone="muted">
                  {meta.label}
                </Text>
              </View>
            );
          })}
        </View>
        <Text variant="caption" tone="muted">
          Keep up to {MAX_VISIBLE_TABS} visible tabs on the bar. Home and Hub stay pinned.
        </Text>
      </Card>

      <Card padding={0}>
        {tabLayout.order.map((tabId, index) => {
          const meta = TAB_META[tabId];
          const visible = !tabLayout.hidden.includes(tabId);
          const locked = LOCKED_TAB_IDS.has(tabId);
          const atLimit = !visible && visibleTabs.length >= MAX_VISIBLE_TABS;
          return (
            <View
              key={tabId}
              style={[
                styles.row,
                index < tabLayout.order.length - 1
                  ? { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }
                  : null,
              ]}
            >
              <Ionicons name={meta.icon} size={20} color={visible ? colors.primary : colors.mutedForeground} />
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                  <Text variant="body">{meta.label}</Text>
                  {locked ? <Chip label="Pinned" compact /> : null}
                </View>
                <Text variant="caption" tone="muted" numberOfLines={1}>
                  {meta.description}
                </Text>
              </View>
              <IconButton
                icon="chevron-up"
                label={`Move ${meta.label} earlier`}
                disabled={index === 0}
                onPress={() => {
                  void selectionHaptic();
                  setTabLayout((cur) => moveTabInLayout(cur, tabId, -1));
                }}
              />
              <IconButton
                icon="chevron-down"
                label={`Move ${meta.label} later`}
                disabled={index === tabLayout.order.length - 1}
                onPress={() => {
                  void selectionHaptic();
                  setTabLayout((cur) => moveTabInLayout(cur, tabId, 1));
                }}
              />
              <Switch
                accessibilityLabel={`Show ${meta.label} tab`}
                value={visible}
                disabled={locked || atLimit}
                onValueChange={() => {
                  void selectionHaptic();
                  if (atLimit) {
                    snackbar.show({ message: `You can keep up to ${MAX_VISIBLE_TABS} tabs on the bar` });
                    return;
                  }
                  setTabLayout((cur) => toggleTabVisibility(cur, tabId));
                }}
                trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                thumbColor={colors.onPrimary}
              />
            </View>
          );
        })}
      </Card>

      <Button
        label="Reset default tabs"
        variant="outline"
        icon="refresh-outline"
        onPress={() => {
          resetTabLayout();
          snackbar.show({ message: 'Bottom tabs reset to default' });
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  previewBar: {
    flexDirection: 'row',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    paddingVertical: space.sm,
    paddingHorizontal: space.xs,
  },
  previewTab: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.md,
    paddingHorizontal: space.md,
  },
});
