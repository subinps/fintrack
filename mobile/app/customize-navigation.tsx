import React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Card,
  ChoiceCard,
  ListItem,
  Screen,
  SectionHeader,
  useTheme,
} from '../src/design-system';
import { space } from '../src/design-system/tokens';
import { countEnabledModules, MODULES_META } from '../src/lib/modulesLayout';
import { HUB_GROUP_META, visibleTabIds } from '../src/lib/navigationLayout';
import { OVERVIEW_CARD_META } from '../src/lib/overviewLayout';

export default function CustomizeNavigationHubScreen() {
  const router = useRouter();
  const { colors, tabLayout, hubLayout, overviewLayout, enabledModules } = useTheme();

  const visibleTabs = visibleTabIds(tabLayout);
  const activeModules = countEnabledModules(enabledModules);
  const visibleHubGroups = hubLayout.groupOrder.filter(
    (id) => !hubLayout.hiddenGroups.includes(id),
  ).length;
  const totalHubGroups = Object.keys(HUB_GROUP_META).length;
  const visibleHomeCards = overviewLayout.order.filter(
    (id) => !overviewLayout.hidden.includes(id),
  ).length;
  const totalHomeCards = Object.keys(OVERVIEW_CARD_META).length;

  return (
    <Screen
      title="Modules & Layout"
      eyebrow="Navigation"
      subtitle="Choose which tools, tabs, and Home cards appear"
    >
      <ChoiceCard
        title="Guided workspace setup"
        subtitle="Walk through theme, text scale, density & modules step by step"
        icon="sparkles-outline"
        tone={colors.primary}
        onPress={() => router.push('/setup-modules?fromSettings=1&wizard=1')}
        trailing={<Ionicons name="chevron-forward" size={18} color={colors.primaryStrong} />}
      />

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Customize areas" icon="apps-outline" iconTone={colors.primary} />
        <Card padding={0}>
          <ListItem
            title="Feature modules"
            subtitle={`${activeModules} of ${MODULES_META.length} active · Apply workspace presets`}
            icon="cube-outline"
            iconTone={colors.investments}
            chevron
            divider
            onPress={() => router.push('/customize/modules')}
          />
          <ListItem
            title="Bottom tab bar"
            subtitle={`${visibleTabs.length} visible tabs · Pin or reorder bar shortcuts`}
            icon="albums-outline"
            iconTone={colors.primary}
            chevron
            divider
            onPress={() => router.push('/customize/tabs')}
          />
          <ListItem
            title="More & Hub directory"
            subtitle={`${visibleHubGroups} of ${totalHubGroups} groups visible`}
            icon="grid-outline"
            iconTone={colors.income}
            chevron
            divider
            onPress={() => router.push('/customize/hub')}
          />
          <ListItem
            title="Home dashboard cards"
            subtitle={`${visibleHomeCards} of ${totalHomeCards} cards shown on Overview`}
            icon="home-outline"
            iconTone={colors.warning}
            chevron
            onPress={() => router.push('/customize/home')}
          />
        </Card>
      </View>
    </Screen>
  );
}
