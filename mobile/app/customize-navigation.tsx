import React, { useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
  Chip,
  IconButton,
  ListItem,
  Screen,
  SectionHeader,
  SegmentedControl,
  Text,
  useSnackbar,
  useTheme,
} from '../src/design-system';
import { radius, space } from '../src/design-system/tokens';
import { useRouter } from 'expo-router';
import {
  countEnabledModules,
  MODULE_PRESETS,
  MODULES_META,
  type ModuleId,
} from '../src/lib/modulesLayout';
import {
  HUB_GROUP_META,
  HUB_SCREENS,
  LOCKED_TAB_IDS,
  MAX_VISIBLE_TABS,
  TAB_META,
  moveHubGroup,
  moveTabInLayout,
  toggleHubGroupVisibility,
  toggleHubScreenVisibility,
  toggleTabVisibility,
  visibleTabIds,
} from '../src/lib/navigationLayout';
import { OVERVIEW_CARD_META, moveOverviewCard, toggleOverviewCardVisibility } from '../src/lib/overviewLayout';
import { selectionHaptic } from '../src/lib/haptics';

type Scope = 'MODULES' | 'TABS' | 'HUB' | 'OVERVIEW';

export default function CustomizeNavigationScreen() {
  const router = useRouter();
  const {
    colors,
    tabLayout,
    setTabLayout,
    resetTabLayout,
    hubLayout,
    setHubLayout,
    resetHubLayout,
    overviewLayout,
    setOverviewLayout,
    resetOverviewLayout,
    enabledModules,
    setModuleEnabled,
    applyModulesSelection,
  } = useTheme();
  const snackbar = useSnackbar();
  const [scope, setScope] = useState<Scope>('MODULES');

  const visibleTabs = visibleTabIds(tabLayout);

  return (
    <Screen title="Tabs & screens" eyebrow="Navigation">
      <SegmentedControl<Scope>
        variant="tabs"
        value={scope}
        onChange={setScope}
        dense
        accessibilityLabel="Customize navigation area"
        options={[
          { value: 'MODULES', label: 'Modules' },
          { value: 'TABS', label: 'Tabs' },
          { value: 'HUB', label: 'Hub' },
          { value: 'OVERVIEW', label: 'Home' },
        ]}
      />

      {scope === 'MODULES' ? (
        <View style={{ gap: space.md }}>
          <Card variant="tonal" padding={space.md} style={{ gap: space.xs }}>
            <Text variant="title">Simplify what you see</Text>
            <Text variant="caption" tone="muted">
              Disable modules you do not use right now to remove clutter from Home, bottom tabs and Hub tools. Your existing data stays safe.
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginTop: space.xs }}>
              {MODULE_PRESETS.map((preset) => (
                <Chip
                  key={preset.id}
                  label={preset.label}
                  compact
                  onPress={() => {
                    void selectionHaptic();
                    applyModulesSelection({ ...preset.modules }, true);
                    snackbar.show({ message: `Applied "${preset.label}" workspace` });
                  }}
                />
              ))}
            </View>
          </Card>

          <SectionHeader
            title="Feature modules"
            hint={`${countEnabledModules(enabledModules)} of ${MODULES_META.length} active`}
            action={
              <Button
                label="Setup view"
                size="sm"
                variant="ghost"
                onPress={() => router.push('/setup-modules?fromSettings=1')}
              />
            }
          />
          <Card padding={0}>
            {MODULES_META.map((mod, idx) => {
              const on = enabledModules[mod.id];
              return (
                <ListItem
                  key={mod.id}
                  title={mod.title}
                  subtitle={mod.subtitle}
                  meta={mod.includes}
                  icon={mod.icon}
                  iconTone={on ? colors[mod.toneKey] : colors.mutedForeground}
                  dimmed={!on}
                  divider={idx < MODULES_META.length - 1}
                  onPress={() => {
                    void selectionHaptic();
                    setModuleEnabled(mod.id as ModuleId, !on);
                  }}
                  trailing={
                    <Switch
                      value={on}
                      onValueChange={(next) => {
                        void selectionHaptic();
                        setModuleEnabled(mod.id as ModuleId, next);
                      }}
                      trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                      thumbColor={colors.onPrimary}
                    />
                  }
                />
              );
            })}
          </Card>
        </View>
      ) : scope === 'TABS' ? (
        <View style={{ gap: space.md }}>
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
              Reorder tabs or promote Investments and Debts directly onto the bar (up to {MAX_VISIBLE_TABS} visible). Home and Hub stay pinned.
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
                    index < tabLayout.order.length - 1 ? { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border } : null,
                  ]}
                >
                  <Ionicons name={meta.icon} size={20} color={visible ? colors.primary : colors.mutedForeground} />
                  <View style={{ flex: 1, gap: 2 }}>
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
        </View>
      ) : scope === 'HUB' ? (
        <View style={{ gap: space.md }}>
          <SectionHeader
            title="Feature groups"
            hint="Reorder categories on the Hub tab or hide groups and individual screens"
          />
          {hubLayout.groupOrder.map((groupId, index) => {
            const meta = HUB_GROUP_META[groupId];
            const groupVisible = !hubLayout.hiddenGroups.includes(groupId);
            const screens = HUB_SCREENS.filter((item) => item.groupId === groupId);
            return (
              <Card key={groupId} padding={space.md} style={{ gap: space.sm }}>
                <View style={styles.groupHeader}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="title">{meta.title}</Text>
                    <Text variant="caption" tone="muted">
                      {meta.hint}
                    </Text>
                  </View>
                  <IconButton
                    icon="chevron-up"
                    label={`Move ${meta.title} up`}
                    disabled={index === 0}
                    onPress={() => {
                      void selectionHaptic();
                      setHubLayout((cur) => moveHubGroup(cur, groupId, -1));
                    }}
                  />
                  <IconButton
                    icon="chevron-down"
                    label={`Move ${meta.title} down`}
                    disabled={index === hubLayout.groupOrder.length - 1}
                    onPress={() => {
                      void selectionHaptic();
                      setHubLayout((cur) => moveHubGroup(cur, groupId, 1));
                    }}
                  />
                  <Switch
                    value={groupVisible}
                    onValueChange={() => {
                      void selectionHaptic();
                      setHubLayout((cur) => toggleHubGroupVisibility(cur, groupId));
                    }}
                    trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                    thumbColor={colors.onPrimary}
                  />
                </View>

                {groupVisible ? (
                  <View style={[styles.screenChips, { borderTopColor: colors.border }]}>
                    {screens.map((item) => {
                      const shown = !hubLayout.hiddenScreens.includes(item.id);
                      return (
                        <Chip
                          key={item.id}
                          label={item.title}
                          icon={shown ? 'checkmark-circle' : 'eye-off-outline'}
                          compact
                          selected={shown}
                          onPress={() => {
                            void selectionHaptic();
                            setHubLayout((cur) => toggleHubScreenVisibility(cur, item.id));
                          }}
                        />
                      );
                    })}
                  </View>
                ) : null}
              </Card>
            );
          })}

          <Button
            label="Reset hub layout"
            variant="outline"
            icon="refresh-outline"
            onPress={() => {
              resetHubLayout();
              snackbar.show({ message: 'Hub groups and screens reset' });
            }}
          />
        </View>
      ) : (
        <View style={{ gap: space.md }}>
          <SectionHeader
            title="Overview cards"
            hint="Reorder or hide cards shown on your Home screen"
          />
          <Card padding={0}>
            {overviewLayout.order.map((cardId, index) => {
              const meta = OVERVIEW_CARD_META[cardId];
              const visible = !overviewLayout.hidden.includes(cardId);
              return (
                <ListItem
                  key={cardId}
                  title={meta.title}
                  subtitle={meta.subtitle}
                  divider={index < overviewLayout.order.length - 1}
                  trailing={
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                      <IconButton
                        icon="chevron-up"
                        label={`Move ${meta.title} up`}
                        disabled={index === 0}
                        onPress={() => {
                          void selectionHaptic();
                          setOverviewLayout((cur) => moveOverviewCard(cur, cardId, -1));
                        }}
                      />
                      <IconButton
                        icon="chevron-down"
                        label={`Move ${meta.title} down`}
                        disabled={index === overviewLayout.order.length - 1}
                        onPress={() => {
                          void selectionHaptic();
                          setOverviewLayout((cur) => moveOverviewCard(cur, cardId, 1));
                        }}
                      />
                      <Switch
                        value={visible}
                        onValueChange={() => {
                          void selectionHaptic();
                          setOverviewLayout((cur) => toggleOverviewCardVisibility(cur, cardId));
                        }}
                        trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                        thumbColor={colors.onPrimary}
                      />
                    </View>
                  }
                />
              );
            })}
          </Card>

          <Button
            label="Reset home cards"
            variant="outline"
            icon="refresh-outline"
            onPress={() => {
              resetOverviewLayout();
              snackbar.show({ message: 'Home cards reset to default' });
            }}
          />
        </View>
      )}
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
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
  screenChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xs,
    paddingTop: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
