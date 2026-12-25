import React from 'react';
import { Switch, View } from 'react-native';
import {
  Button,
  Card,
  IconButton,
  ListItem,
  Screen,
  SectionHeader,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import {
  OVERVIEW_CARD_META,
  moveOverviewCard,
  toggleOverviewCardVisibility,
} from '../../src/lib/overviewLayout';
import { selectionHaptic } from '../../src/lib/haptics';

export default function CustomizeHomeScreen() {
  const { colors, overviewLayout, setOverviewLayout, resetOverviewLayout } = useTheme();
  const snackbar = useSnackbar();

  return (
    <Screen
      title="Home Cards"
      eyebrow="Overview"
      subtitle="Reorder or hide summary cards on your Home tab"
    >
      <SectionHeader
        title="Dashboard sections"
        hint="Keep only the financial summaries you check daily"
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
                    accessibilityLabel={`Show ${OVERVIEW_CARD_META[cardId].title}`}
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
    </Screen>
  );
}
