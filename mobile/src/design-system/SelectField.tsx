import React, { useEffect, useMemo, useState } from 'react';
import { Keyboard, Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { Ionicons } from '@expo/vector-icons';
import { Sheet } from './Sheet';
import { Text } from './Text';
import { TextField } from './TextField';
import { ListItem } from './ListItem';
import { Card } from './Card';
import { Button } from './Button';
import { useTheme } from './ThemeProvider';
import { alpha, radius, resolveSelectedIcon, space } from './tokens';
import { selectionHaptic } from '../lib/haptics';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  subtitle?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  tone?: string;
  labelFontFamily?: string;
}

export interface SelectFieldProps<T extends string = string> {
  label?: string;
  value: T | '';
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
  placeholder?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  error?: string;
  searchable?: boolean;
  sheetTitle?: string;
  sheetDescription?: string;
  containerStyle?: StyleProp<ViewStyle>;
  disabled?: boolean;
}

export interface MultiSelectFieldProps<T extends string = string> {
  label?: string;
  values: readonly T[];
  options: readonly SelectOption<T>[];
  onChange: (values: T[]) => void;
  placeholder?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  searchable?: boolean;
  sheetTitle?: string;
  sheetDescription?: string;
  emptyLabel?: string;
  containerStyle?: StyleProp<ViewStyle>;
  disabled?: boolean;
  /** Label for the footer confirm button when zero items are selected. */
  emptyApplyLabel?: string;
  /** Optional custom trigger (e.g. a filter chip in a horizontal bar). */
  renderTrigger?: (args: { open: () => void; count: number; summary: string }) => React.ReactNode;
}

/**
 * Outlined Material dropdown trigger backed by a searchable bottom Sheet.
 */
export function SelectField<T extends string = string>({
  label,
  value,
  options,
  onChange,
  placeholder = 'Select…',
  icon,
  error,
  searchable = false,
  sheetTitle,
  sheetDescription,
  containerStyle,
  disabled = false,
}: SelectFieldProps<T>) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const selected = useMemo(() => options.find((opt) => opt.value === value), [options, value]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) => opt.label.toLowerCase().includes(q) || opt.subtitle?.toLowerCase().includes(q),
    );
  }, [options, query]);

  return (
    <View style={[{ gap: space.xs }, containerStyle]}>
      {label ? (
        <Text variant="caption" tone="muted">
          {label}
        </Text>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label ?? placeholder}${selected ? `, ${selected.label}` : ''}`}
        disabled={disabled}
        android_ripple={{ color: colors.borderStrong }}
        onPress={() => {
          Keyboard.dismiss();
          void selectionHaptic();
          setQuery('');
          setOpen(true);
        }}
          style={({ pressed }) => [
          styles.trigger,
          {
            borderColor: error ? colors.expense : open ? colors.primary : colors.border,
            backgroundColor: open ? alpha(colors.primary, 0.06) : colors.surface,
            opacity: disabled ? 0.5 : pressed ? 0.88 : 1,
          },
        ]}
      >
        {selected?.icon || icon ? (
          <Ionicons
            name={selected?.icon ?? icon ?? 'chevron-down'}
            size={18}
            color={selected?.tone ?? colors.mutedForeground}
          />
        ) : null}
        <Text
          variant="body"
          color={selected ? colors.foreground : colors.mutedForeground}
          numberOfLines={1}
          style={styles.value}
        >
          {selected ? selected.label : placeholder}
        </Text>
        <Ionicons name="chevron-down" size={16} color={colors.mutedForeground} />
      </Pressable>
      {error ? (
        <Text variant="caption" tone="expense">
          {error}
        </Text>
      ) : null}

      <Sheet
        visible={open}
        onClose={() => setOpen(false)}
        title={sheetTitle ?? label ?? 'Choose an option'}
        description={sheetDescription}
        scroll={false}
        height={options.length > 7 ? '72%' : undefined}
      >
        <View style={[styles.sheetBody, options.length > 7 ? styles.sheetFill : null]}>
          {searchable ? (
            <TextField
              placeholder="Search…"
              value={query}
              onChangeText={setQuery}
              icon="search-outline"
              autoCorrect={false}
            />
          ) : null}
          <ScrollView
            style={options.length > 7 ? styles.sheetFill : styles.list}
            keyboardShouldPersistTaps="always"
            removeClippedSubviews={false}
            showsVerticalScrollIndicator={false}
          >
            <Card padding={0}>
              {filtered.map((opt, index) => {
                const active = opt.value === value;
                return (
                  <ListItem
                    key={opt.value}
                    title={opt.label}
                    titleStyle={opt.labelFontFamily ? { fontFamily: opt.labelFontFamily } : undefined}
                    subtitle={opt.subtitle}
                    icon={
                      opt.icon
                        ? (resolveSelectedIcon(
                            opt.icon,
                            active,
                            (Ionicons as { glyphMap?: Record<string, unknown> }).glyphMap,
                          ) as keyof typeof Ionicons.glyphMap)
                        : active
                          ? 'checkmark-circle'
                          : 'ellipse-outline'
                    }
                    iconTone={active ? colors.primary : opt.tone ?? colors.mutedForeground}
                    trailing={active ? <Ionicons name="checkmark" size={18} color={colors.primaryStrong} /> : undefined}
                    divider={index < filtered.length - 1}
                    onPress={() => {
                      Keyboard.dismiss();
                      onChange(opt.value);
                      setOpen(false);
                    }}
                  />
                );
              })}
              {filtered.length === 0 ? (
                <View style={styles.empty}>
                  <Text variant="caption" tone="muted">
                    No matches found
                  </Text>
                </View>
              ) : null}
            </Card>
          </ScrollView>
        </View>
      </Sheet>
    </View>
  );
}

/**
 * Searchable multi-select dropdown backed by a bottom Sheet with checkbox rows,
 * selected-count badge, "Clear all" and "Apply" footer.
 */
export function MultiSelectField<T extends string = string>({
  label,
  values,
  options,
  onChange,
  placeholder = 'Any',
  icon,
  searchable = true,
  sheetTitle,
  sheetDescription,
  emptyLabel = 'No options available',
  containerStyle,
  disabled = false,
  emptyApplyLabel = 'Show all',
  renderTrigger,
}: MultiSelectFieldProps<T>) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState<T[]>([...values]);

  useEffect(() => {
    if (open) {
      setDraft([...values]);
      setQuery('');
    }
  }, [open, values]);

  const selectedLabels = useMemo(() => {
    const map = new Map(options.map((opt) => [opt.value, opt.label]));
    return values.map((v) => map.get(v) ?? v);
  }, [options, values]);

  const summary = useMemo(() => {
    if (selectedLabels.length === 0) return placeholder;
    if (selectedLabels.length === 1) return selectedLabels[0];
    return `${selectedLabels[0]} +${selectedLabels.length - 1}`;
  }, [placeholder, selectedLabels]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) => opt.label.toLowerCase().includes(q) || opt.subtitle?.toLowerCase().includes(q),
    );
  }, [options, query]);

  const draftSet = useMemo(() => new Set(draft), [draft]);

  const toggleValue = (val: T) => {
    void selectionHaptic();
    setDraft((prev) => (prev.includes(val) ? prev.filter((item) => item !== val) : [...prev, val]));
  };

  const openPicker = () => {
    if (disabled) return;
    Keyboard.dismiss();
    void selectionHaptic();
    setOpen(true);
  };

  return (
    <View style={[{ gap: space.xs }, containerStyle]}>
      {label && !renderTrigger ? (
        <Text variant="caption" tone="muted">
          {label}
        </Text>
      ) : null}
      {renderTrigger ? (
        renderTrigger({ open: openPicker, count: values.length, summary })
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label ?? placeholder}${values.length > 0 ? `, ${values.length} selected` : ''}`}
          disabled={disabled}
          android_ripple={{ color: colors.borderStrong }}
          onPress={openPicker}
          style={({ pressed }) => [
            styles.trigger,
            {
              borderColor: open || values.length > 0 ? colors.primary : colors.border,
              backgroundColor: values.length > 0 ? alpha(colors.primary, 0.08) : colors.surface,
              opacity: disabled ? 0.5 : pressed ? 0.88 : 1,
            },
          ]}
        >
          {icon ? (
            <Ionicons
              name={icon}
              size={18}
              color={values.length > 0 ? colors.primaryStrong : colors.mutedForeground}
            />
          ) : null}
          <Text
            variant="body"
            color={values.length > 0 ? colors.foreground : colors.mutedForeground}
            numberOfLines={1}
            style={styles.value}
          >
            {summary}
          </Text>
          {values.length > 0 ? (
            <View style={[styles.countBadge, { backgroundColor: colors.primary }]}>
              <Text variant="caption" weight="600" color={colors.onPrimary}>
                {values.length}
              </Text>
            </View>
          ) : null}
          <Ionicons name="chevron-down" size={16} color={colors.mutedForeground} />
        </Pressable>
      )}

      <Sheet
        visible={open}
        onClose={() => setOpen(false)}
        title={sheetTitle ?? label ?? 'Select options'}
        description={sheetDescription}
        scroll={false}
        height={options.length > 6 ? '76%' : undefined}
        footer={
          <View style={styles.footerRow}>
            <Button
              label={draft.length > 0 ? `Clear (${draft.length})` : 'Clear'}
              variant="ghost"
              disabled={draft.length === 0}
              onPress={() => {
                void selectionHaptic();
                setDraft([]);
              }}
              style={styles.footerBtn}
            />
            <Button
              label={draft.length > 0 ? `Apply (${draft.length})` : emptyApplyLabel}
              onPress={() => {
                Keyboard.dismiss();
                onChange(draft);
                setOpen(false);
              }}
              style={styles.footerBtn}
            />
          </View>
        }
      >
        <View style={[styles.sheetBody, options.length > 6 ? styles.sheetFill : null]}>
          {searchable ? (
            <TextField
              placeholder="Search…"
              value={query}
              onChangeText={setQuery}
              icon="search-outline"
              autoCorrect={false}
            />
          ) : null}
          <ScrollView
            style={options.length > 6 ? styles.sheetFill : styles.list}
            keyboardShouldPersistTaps="always"
            removeClippedSubviews={false}
            showsVerticalScrollIndicator={false}
          >
            <Card padding={0}>
              {filtered.map((opt, index) => {
                const active = draftSet.has(opt.value);
                return (
                  <ListItem
                    key={opt.value}
                    title={opt.label}
                    titleStyle={opt.labelFontFamily ? { fontFamily: opt.labelFontFamily } : undefined}
                    subtitle={opt.subtitle}
                    icon={
                      opt.icon
                        ? (resolveSelectedIcon(
                            opt.icon,
                            active,
                            (Ionicons as { glyphMap?: Record<string, unknown> }).glyphMap,
                          ) as keyof typeof Ionicons.glyphMap)
                        : active
                          ? 'checkbox'
                          : 'square-outline'
                    }
                    iconTone={active ? colors.primaryStrong : opt.tone ?? colors.mutedForeground}
                    trailing={
                      <Ionicons
                        name={active ? 'checkmark-circle' : 'ellipse-outline'}
                        size={20}
                        color={active ? colors.primaryStrong : colors.borderStrong}
                      />
                    }
                    divider={index < filtered.length - 1}
                    onPress={() => toggleValue(opt.value)}
                  />
                );
              })}
              {filtered.length === 0 ? (
                <View style={styles.empty}>
                  <Text variant="caption" tone="muted">
                    {options.length === 0 ? emptyLabel : 'No matches found'}
                  </Text>
                </View>
              ) : null}
            </Card>
          </ScrollView>
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 52,
    paddingHorizontal: space.lg,
    borderWidth: 1,
    borderRadius: radius.sm,
  },
  value: { flex: 1 },
  countBadge: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 6,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetBody: { gap: space.md },
  sheetFill: { flex: 1, minHeight: 0 },
  list: { maxHeight: 360 },
  empty: { padding: space.lg, alignItems: 'center' },
  footerRow: { flexDirection: 'row', gap: space.sm },
  footerBtn: { flex: 1 },
});
