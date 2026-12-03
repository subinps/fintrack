import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text, fontScaleFactor, useTheme } from '../../design-system';
import { alpha, fontFamily, radius, space } from '../../design-system/tokens';
import { KeypadKey } from '../../lib/journal';
import { impactHaptic, selectionHaptic } from '../../lib/haptics';

const KEYS: KeypadKey[][] = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['.', '0', '00'],
];

export interface AmountKeypadProps {
  currency: string;
  decimals: boolean;
  onKey: (key: KeypadKey) => void;
  onSave: () => void;
  saveLabel: string;
  saveHint?: string;
  disabled?: boolean;
  saving?: boolean;
  /** One line above the pad: what the next key press edits ("Editing: Groceries"). */
  target?: string;
}

/**
 * The amount pad. Digits are buttons, not a TextInput, so no keyboard, no IME and no controlled
 * input round-trip per keystroke: the field cannot stutter because nothing is being typed into it.
 * 52dp keys sit in the thumb zone with the save action on the right rail.
 */
export const AmountKeypad = React.memo(function AmountKeypad({
  currency,
  decimals,
  onKey,
  onSave,
  saveLabel,
  saveHint,
  disabled,
  saving,
  target,
}: AmountKeypadProps) {
  const { colors } = useTheme();

  const press = (key: KeypadKey) => {
    void impactHaptic();
    onKey(key);
  };

  return (
    <View style={styles.wrap}>
      {target ? (
        <View style={styles.targetRow}>
          <View style={[styles.targetDot, { backgroundColor: colors.primary }]} />
          <Text variant="caption" tone="muted" numberOfLines={1} style={styles.targetText}>
            {target}
          </Text>
        </View>
      ) : null}
      <View style={styles.body}>
        <View style={styles.grid}>
          {KEYS.map((row, rowIndex) => (
            <View key={rowIndex} style={styles.row}>
              {row.map((key) => {
                const inert = key === '.' && !decimals;
                return (
                  <Pressable
                    key={key}
                    accessibilityRole="button"
                    accessibilityLabel={key === '.' ? 'decimal point' : key}
                    disabled={inert}
                    android_ripple={{ color: colors.borderStrong }}
                    onPress={() => press(key)}
                    style={({ pressed }) => [
                      styles.key,
                      {
                        backgroundColor: pressed ? colors.borderStrong : colors.surfaceStrong,
                        borderColor: colors.borderStrong,
                        opacity: inert ? 0.3 : 1,
                      },
                    ]}
                  >
                    <Text style={[styles.keyText, { color: colors.foreground }]}>{key}</Text>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>

        <View style={styles.rail}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Delete last digit"
            android_ripple={{ color: colors.borderStrong }}
            onPress={() => press('back')}
            onLongPress={() => press('clear')}
            delayLongPress={260}
            style={({ pressed }) => [
              styles.railKey,
              {
                backgroundColor: pressed ? colors.borderStrong : colors.surfaceStrong,
                borderColor: colors.borderStrong,
              },
            ]}
          >
            <Ionicons name="backspace-outline" size={22} color={colors.foreground} />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${saveLabel}${saveHint ? `, ${saveHint}` : ''}`}
            accessibilityState={{ disabled: !!disabled || !!saving }}
            disabled={!!disabled || !!saving}
            android_ripple={{ color: 'rgba(255,255,255,0.24)' }}
            onPress={() => {
              void selectionHaptic();
              onSave();
            }}
            style={({ pressed }) => [
              styles.save,
              {
                backgroundColor: disabled ? alpha(colors.primarySolid, 0.22) : colors.primarySolid,
                borderColor: disabled ? colors.border : 'transparent',
                opacity: disabled ? 1 : pressed ? 0.9 : 1,
              },
            ]}
          >
            {saving ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <>
                <Ionicons
                  name="checkmark"
                  size={26}
                  color={disabled ? colors.mutedForeground : colors.onPrimary}
                />
                <Text
                  variant="label"
                  color={disabled ? colors.mutedForeground : colors.onPrimary}
                  style={styles.saveLabel}
                >
                  {saveLabel}
                </Text>
                {saveHint ? (
                  <Text
                    style={[
                      styles.saveHint,
                      { color: disabled ? colors.mutedForeground : colors.onPrimary, opacity: 0.82 },
                    ]}
                    numberOfLines={1}
                  >
                    {saveHint}
                  </Text>
                ) : null}
              </>
            )}
          </Pressable>
        </View>
      </View>
      <Text variant="caption" tone="muted" style={styles.currencyHint}>
        Amounts are in {currency}
      </Text>
    </View>
  );
});

const KEY_HEIGHT = 52;

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: space.sm,
    paddingTop: space.xs,
    paddingBottom: space.sm,
  },
  targetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs + 2,
    paddingHorizontal: space.sm,
    paddingBottom: space.xs,
  },
  targetDot: { width: 6, height: 6, borderRadius: 3 },
  targetText: { flex: 1 },
  body: { flexDirection: 'row', gap: 6 },
  grid: { flex: 1, gap: 6 },
  row: { flexDirection: 'row', gap: 6 },
  key: {
    flex: 1,
    height: KEY_HEIGHT,
    borderRadius: radius.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  keyText: { fontFamily: fontFamily.mono, fontSize: 21 * fontScaleFactor(), lineHeight: 27 * fontScaleFactor() },
  rail: { width: 78, gap: 6 },
  railKey: {
    height: KEY_HEIGHT,
    borderRadius: radius.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  save: {
    flex: 1,
    borderRadius: radius.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: 4,
    overflow: 'hidden',
  },
  saveLabel: { fontSize: 14 * fontScaleFactor(), lineHeight: 18 * fontScaleFactor() },
  saveHint: { fontSize: 9.5 * fontScaleFactor(), lineHeight: 12 * fontScaleFactor(), fontFamily: fontFamily.mono },
  currencyHint: { paddingHorizontal: space.sm, paddingTop: 4, fontSize: 10.5 * fontScaleFactor() },
});
