import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';
import { Text, useTheme } from '../design-system';
import { alpha, radius, space } from '../design-system/tokens';

export type GuideMood = 'wave' | 'smile' | 'thinking' | 'sparkle' | 'party';

interface GuideCharacterProps {
  mood?: GuideMood;
  name?: string;
  message: string;
  hint?: string;
}

function MascotFace({ mood, color }: { mood: GuideMood; color: string }) {
  return (
    <Svg width={36} height={36} viewBox="0 0 36 36" fill="none">
      {/* Left eye */}
      {mood === 'party' || mood === 'wave' ? (
        <Path
          d="M11 16.5C11.5 14.8 14 14.8 14.5 16.5"
          stroke={color}
          strokeWidth={2.2}
          strokeLinecap="round"
        />
      ) : (
        <Circle cx={12.5} cy={15.5} r={2} fill={color} />
      )}
      {/* Right eye */}
      {mood === 'party' ? (
        <Path
          d="M21.5 16.5C22 14.8 24.5 14.8 25 16.5"
          stroke={color}
          strokeWidth={2.2}
          strokeLinecap="round"
        />
      ) : (
        <Circle cx={23.5} cy={15.5} r={2} fill={color} />
      )}
      {/* Mouth */}
      {mood === 'thinking' ? (
        <Path d="M14.5 23H21.5" stroke={color} strokeWidth={2.1} strokeLinecap="round" />
      ) : mood === 'sparkle' ? (
        <Path
          d="M13.5 21.5C15.2 24.2 20.8 24.2 22.5 21.5"
          stroke={color}
          strokeWidth={2.2}
          strokeLinecap="round"
        />
      ) : (
        <Path
          d="M13 21.5C14.8 24.8 21.2 24.8 23 21.5"
          stroke={color}
          strokeWidth={2.2}
          strokeLinecap="round"
        />
      )}
      {/* Little sparkle dot for sparkle/party */}
      {mood === 'sparkle' || mood === 'party' ? (
        <Circle cx={27.5} cy={9.5} r={1.8} fill={color} opacity={0.85} />
      ) : null}
    </Svg>
  );
}

/**
 * Friendly animated onboarding guide mascot paired with a clean tonal speech bubble.
 * Uses calm motion and respects the user's reduce-motion preference.
 */
export function GuideCharacter({
  mood = 'smile',
  name = 'Fynd',
  message,
  hint,
}: GuideCharacterProps) {
  const { colors, dark, reduceMotion } = useTheme();
  const bob = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) {
      bob.value = 0;
      return;
    }
    bob.value = withRepeat(
      withSequence(
        withTiming(-3, { duration: 1500, easing: Easing.inOut(Easing.ease) }),
        withTiming(0, { duration: 1500, easing: Easing.inOut(Easing.ease) }),
      ),
      -1,
      false,
    );
  }, [reduceMotion, bob]);

  const orbStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: bob.value }],
  }));

  return (
    <Animated.View
      entering={reduceMotion ? undefined : FadeIn.duration(220)}
      style={styles.row}
    >
      <Animated.View
        style={[
          styles.avatar,
          {
            backgroundColor: colors.primarySolid,
          },
          orbStyle,
        ]}
      >
        <View
          style={[
            styles.halo,
            { backgroundColor: alpha(colors.primary, dark ? 0.24 : 0.16) },
          ]}
        />
        <MascotFace mood={mood} color={colors.onPrimary} />
      </Animated.View>

      <View
        style={[
          styles.bubble,
          {
            backgroundColor: dark ? colors.surface : colors.card,
          },
        ]}
      >
        <Text variant="caption" color={colors.primaryStrong} weight="700">
          {name}
        </Text>
        <Text variant="body" style={styles.message}>
          {message}
        </Text>
        {hint ? (
          <Text variant="caption" tone="muted">
            {hint}
          </Text>
        ) : null}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.sm + 2,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    marginTop: 2,
  },
  halo: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 12,
    transform: [{ scale: 1.12 }],
    zIndex: -1,
  },
  bubble: {
    flex: 1,
    minWidth: 0,
    borderRadius: radius.md,
    borderTopLeftRadius: 4,
    borderCurve: 'continuous',
    paddingHorizontal: space.md,
    paddingVertical: space.sm + 2,
    gap: 2,
  },
  message: {
    lineHeight: 20,
  },
});
