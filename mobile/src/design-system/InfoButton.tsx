import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';
import { Sheet } from './Sheet';
import { Button } from './Button';
import { alpha } from './tokens';
import { radius, space } from './tokens';
import { FEATURE_HELP, type FeatureHelpItem, type FeatureHelpKey } from '../lib/featureHelp';
import { openDocsGuide } from '../lib/docsUrl';
import { selectionHaptic } from '../lib/haptics';

export interface InfoButtonProps {
  /** Key into FEATURE_HELP or custom structured help item. */
  topic: FeatureHelpKey | FeatureHelpItem;
  size?: 'xs' | 'sm';
  label?: string;
}

/**
 * Compact circular "i" button that opens an accessible bottom sheet explaining
 * a concept, setting, or calculation with live examples.
 */
export function InfoButton({ topic, size = 'sm', label }: InfoButtonProps) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);

  const help: FeatureHelpItem = typeof topic === 'string' ? FEATURE_HELP[topic] : topic;
  const dim = size === 'xs' ? 22 : 26;
  const iconSize = size === 'xs' ? 13 : 15;

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label ?? `About ${help.title}`}
        hitSlop={0}
        onPress={() => {
          void selectionHaptic();
          setOpen(true);
        }}
        style={({ pressed }) => [
          styles.touchWrap,
          { opacity: pressed ? 0.72 : 1 },
        ]}
      >
        <View
          style={[
            styles.trigger,
            {
              width: dim,
              height: dim,
              borderRadius: dim / 2,
              backgroundColor: colors.surfaceStrong,
              borderColor: colors.border,
            },
          ]}
        >
          <Ionicons name="information" size={iconSize} color={colors.primaryStrong} />
        </View>
      </Pressable>

      <Sheet
        visible={open}
        onClose={() => setOpen(false)}
        title={help.title}
        scroll
        footer={
          <View style={{ gap: space.sm }}>
            <Button
              label="Read the full guide"
              variant="outline"
              icon="book-outline"
              fullWidth
              onPress={() => {
                setOpen(false);
                void openDocsGuide(help.guideId);
              }}
            />
            <Button label="Got it" variant="tonal" fullWidth onPress={() => setOpen(false)} />
          </View>
        }
      >
        <View style={{ gap: space.md, paddingBottom: space.md }}>
          <Text variant="body" style={{ lineHeight: 22 }}>
            {help.summary}
          </Text>

          {help.example ? (
            <View
              style={[
                styles.callout,
                {
                  backgroundColor: colors.primarySoft,
                  borderColor: alpha(colors.primary, 0.35),
                },
              ]}
            >
              <View style={styles.calloutHead}>
                <Ionicons name="bulb-outline" size={15} color={colors.primaryStrong} />
                <Text variant="caption" weight="600" color={colors.primaryStrong}>
                  EXAMPLE
                </Text>
              </View>
              <Text variant="caption" color={colors.foreground} style={{ lineHeight: 19 }}>
                {help.example}
              </Text>
            </View>
          ) : null}

          {help.bullets && help.bullets.length > 0 ? (
            <View style={{ gap: space.sm }}>
              {help.bullets.map((item, idx) => (
                <View key={item} style={styles.bulletRow}>
                  <View style={[styles.numBadge, { backgroundColor: colors.surfaceStrong }]}>
                    <Text variant="caption" weight="600" color={colors.primaryStrong}>
                      {idx + 1}
                    </Text>
                  </View>
                  <Text variant="body" style={{ flex: 1, lineHeight: 21 }}>
                    {item}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}

          {help.tip ? (
            <View style={[styles.tipRow, { borderTopColor: colors.border }]}>
              <Ionicons name="sparkles-outline" size={15} color={colors.income} style={{ marginTop: 2 }} />
              <Text variant="caption" tone="muted" style={{ flex: 1, lineHeight: 19 }}>
                {help.tip}
              </Text>
            </View>
          ) : null}
        </View>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  touchWrap: {
    minWidth: 48,
    minHeight: 48,
    marginHorizontal: -10,
    marginVertical: -11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trigger: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  callout: {
    borderRadius: radius.md,
    borderWidth: 1,
    padding: space.md,
    gap: space.xs,
  },
  calloutHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.sm,
  },
  numBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  tipRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.md,
  },
});
