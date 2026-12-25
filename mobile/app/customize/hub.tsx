import React from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import {
  Button,
  Card,
  Chip,
  IconButton,
  Screen,
  SectionHeader,
  Text,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import {
  HUB_GROUP_META,
  HUB_SCREENS,
  moveHubGroup,
  toggleHubGroupVisibility,
  toggleHubScreenVisibility,
} from '../../src/lib/navigationLayout';
import { selectionHaptic } from '../../src/lib/haptics';

export default function CustomizeHubScreen() {
  const { colors, hubLayout, setHubLayout, resetHubLayout } = useTheme();
  const snackbar = useSnackbar();

  return (
    <Screen
      title="More & Hub Menu"
      eyebrow="Navigation"
      subtitle="Reorder categories or hide individual tools"
    >
      <SectionHeader
        title="Feature groups"
        hint="Tap any chip inside a group to show or hide that screen"
      />

      {hubLayout.groupOrder.map((groupId, index) => {
        const meta = HUB_GROUP_META[groupId];
        const groupVisible = !hubLayout.hiddenGroups.includes(groupId);
        const screens = HUB_SCREENS.filter((item) => item.groupId === groupId);
        return (
          <Card key={groupId} padding={space.md} style={{ gap: space.sm }}>
            <View style={styles.groupHeader}>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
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
                accessibilityLabel={`Show ${HUB_GROUP_META[groupId].title}`}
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
    </Screen>
  );
}

const styles = StyleSheet.create({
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
