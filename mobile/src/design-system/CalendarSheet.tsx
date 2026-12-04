import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Sheet } from './Sheet';
import { Text, fontScaleFactor } from './Text';
import { Chip } from './Chip';
import { Button, IconButton } from './Button';
import { useTheme } from './ThemeProvider';
import { fontFamily, radius, space } from './tokens';
import { selectionHaptic } from '../lib/haptics';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export function toLocalIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseLocalIsoDate(iso: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return new Date();
  const parsed = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

export interface CalendarSheetProps {
  visible: boolean;
  /** YYYY-MM-DD in local time. */
  value: string;
  onSelect: (isoDate: string) => void;
  onClose: () => void;
  title?: string;
}

/**
 * Custom themed calendar bottom sheet replacing Android's unstyled system date dialog.
 */
export function CalendarSheet({
  visible,
  value,
  onSelect,
  onClose,
  title = 'Select date',
}: CalendarSheetProps) {
  const { colors } = useTheme();
  const selectedDate = useMemo(() => parseLocalIsoDate(value), [value]);
  const [cursorYear, setCursorYear] = useState(selectedDate.getFullYear());
  const [cursorMonth, setCursorMonth] = useState(selectedDate.getMonth());
  const [pickingMonth, setPickingMonth] = useState(false);

  useEffect(() => {
    if (!visible) return;
    const d = parseLocalIsoDate(value);
    setCursorYear(d.getFullYear());
    setCursorMonth(d.getMonth());
    setPickingMonth(false);
  }, [visible, value]);

  const todayIso = toLocalIsoDate(new Date());
  const yesterdayIso = toLocalIsoDate(new Date(Date.now() - 86_400_000));
  const monthStartIso = toLocalIsoDate(new Date(new Date().getFullYear(), new Date().getMonth(), 1));

  const cells = useMemo(() => {
    const firstDayOfWeek = new Date(cursorYear, cursorMonth, 1).getDay();
    const daysInMonth = new Date(cursorYear, cursorMonth + 1, 0).getDate();
    const items: (null | { day: number; iso: string })[] = [];
    for (let i = 0; i < firstDayOfWeek; i++) items.push(null);
    for (let day = 1; day <= daysInMonth; day++) {
      items.push({
        day,
        iso: toLocalIsoDate(new Date(cursorYear, cursorMonth, day)),
      });
    }
    while (items.length % 7 !== 0) items.push(null);
    return items;
  }, [cursorYear, cursorMonth]);

  const weeks = useMemo(() => {
    const rows: (typeof cells)[] = [];
    for (let i = 0; i < cells.length; i += 7) {
      rows.push(cells.slice(i, i + 7));
    }
    return rows;
  }, [cells]);

  const stepMonth = (delta: number) => {
    void selectionHaptic();
    const next = new Date(cursorYear, cursorMonth + delta, 1);
    setCursorYear(next.getFullYear());
    setCursorMonth(next.getMonth());
  };

  const pick = (iso: string) => {
    void selectionHaptic();
    onSelect(iso);
    onClose();
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={title} scroll={false}>
      <View style={styles.container}>
        <View style={styles.quickRow}>
          <Chip label="Today" compact selected={value === todayIso} onPress={() => pick(todayIso)} />
          <Chip label="Yesterday" compact selected={value === yesterdayIso} onPress={() => pick(yesterdayIso)} />
          <Chip label="1st of month" compact selected={value === monthStartIso} onPress={() => pick(monthStartIso)} />
        </View>

        <View style={[styles.monthHeader, { borderColor: colors.border, backgroundColor: colors.surfaceStrong }]}>
          <IconButton
            icon="chevron-back"
            label="Previous month"
            variant="ghost"
            size={38}
            onPress={() => (pickingMonth ? setCursorYear((y) => y - 1) : stepMonth(-1))}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Switch month or year"
            onPress={() => {
              void selectionHaptic();
              setPickingMonth((open) => !open);
            }}
            style={({ pressed }) => [styles.monthTitleBtn, { opacity: pressed ? 0.7 : 1 }]}
          >
            <Text variant="title">
              {pickingMonth ? String(cursorYear) : `${MONTHS[cursorMonth]} ${cursorYear}`}
            </Text>
            <Ionicons name={pickingMonth ? 'chevron-up' : 'chevron-down'} size={15} color={colors.mutedForeground} />
          </Pressable>
          <IconButton
            icon="chevron-forward"
            label="Next month"
            variant="ghost"
            size={38}
            onPress={() => (pickingMonth ? setCursorYear((y) => y + 1) : stepMonth(1))}
          />
        </View>

        {pickingMonth ? (
          <View style={styles.monthGrid}>
            {SHORT_MONTHS.map((label, idx) => {
              const active = idx === cursorMonth;
              return (
                <Pressable
                  key={label}
                  accessibilityRole="button"
                  accessibilityLabel={`${MONTHS[idx]} ${cursorYear}`}
                  onPress={() => {
                    void selectionHaptic();
                    setCursorMonth(idx);
                    setPickingMonth(false);
                  }}
                  style={({ pressed }) => [
                    styles.monthCell,
                    {
                      backgroundColor: active ? colors.primarySolid : colors.surfaceStrong,
                      borderColor: active ? colors.primarySolid : colors.border,
                      opacity: pressed ? 0.85 : 1,
                    },
                  ]}
                >
                  <Text variant="label" color={active ? colors.onPrimary : colors.foreground}>
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : (
          <View style={styles.calendar}>
            <View style={styles.weekRow}>
              {WEEKDAYS.map((day) => (
                <View key={day} style={styles.dayCell}>
                  <Text variant="caption" tone="muted">
                    {day}
                  </Text>
                </View>
              ))}
            </View>
            {weeks.map((week, wIdx) => (
              <View key={wIdx} style={styles.weekRow}>
                {week.map((cell, cIdx) => {
                  if (!cell) return <View key={`empty-${wIdx}-${cIdx}`} style={styles.dayCell} />;
                  const isSelected = cell.iso === value;
                  const isToday = cell.iso === todayIso;
                  return (
                    <Pressable
                      key={cell.iso}
                      accessibilityRole="button"
                      accessibilityLabel={cell.iso}
                      accessibilityState={{ selected: isSelected }}
                      onPress={() => pick(cell.iso)}
                      style={({ pressed }) => [
                        styles.dayCell,
                        styles.dayButton,
                        isSelected
                          ? { backgroundColor: colors.primarySolid }
                          : isToday
                            ? { backgroundColor: colors.primarySoft, borderWidth: 1, borderColor: colors.primary }
                            : null,
                        pressed && !isSelected ? { backgroundColor: colors.surfaceStrong } : null,
                      ]}
                    >
                      <Text
                        style={[
                          styles.dayText,
                          {
                            color: isSelected ? colors.onPrimary : isToday ? colors.primaryStrong : colors.foreground,
                            fontFamily: isSelected || isToday ? fontFamily.semibold : fontFamily.mono,
                          },
                        ]}
                      >
                        {cell.day}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </View>
        )}
      </View>
    </Sheet>
  );
}

export interface TimePickerSheetProps {
  visible: boolean;
  value: Date;
  onSelect: (date: Date) => void;
  onClose: () => void;
  title?: string;
}

/**
 * Custom themed time picker sheet for reminder times (replaces the unstyled Android spinner).
 */
export function TimePickerSheet({
  visible,
  value,
  onSelect,
  onClose,
  title = 'Reminder time',
}: TimePickerSheetProps) {
  const { colors } = useTheme();
  const [hour24, setHour24] = useState(value.getHours());
  const [minute, setMinute] = useState(value.getMinutes());

  useEffect(() => {
    if (!visible) return;
    setHour24(value.getHours());
    setMinute(value.getMinutes());
  }, [visible, value]);

  const isPm = hour24 >= 12;
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;

  const stepHour = (delta: number) => {
    void selectionHaptic();
    setHour24((h) => (h + delta + 24) % 24);
  };

  const stepMinute = (delta: number) => {
    void selectionHaptic();
    setMinute((m) => (m + delta + 60) % 60);
  };

  const togglePeriod = () => {
    void selectionHaptic();
    setHour24((h) => (h + 12) % 24);
  };

  const save = () => {
    const next = new Date(value);
    next.setHours(hour24, minute, 0, 0);
    onSelect(next);
    onClose();
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={title} scroll={false}>
      <View style={styles.timeWrap}>
        <View style={styles.timeSteppers}>
          <View style={styles.timeCol}>
            <IconButton icon="chevron-up" label="Increase hour" onPress={() => stepHour(1)} />
            <View style={[styles.timeBox, { backgroundColor: colors.surfaceStrong, borderColor: colors.border }]}>
              <Text style={[styles.timeDigit, { color: colors.foreground }]}>
                {String(hour12).padStart(2, '0')}
              </Text>
            </View>
            <IconButton icon="chevron-down" label="Decrease hour" onPress={() => stepHour(-1)} />
          </View>

          <Text style={[styles.timeColon, { color: colors.mutedForeground }]}>:</Text>

          <View style={styles.timeCol}>
            <IconButton icon="chevron-up" label="Increase minute" onPress={() => stepMinute(5)} />
            <View style={[styles.timeBox, { backgroundColor: colors.surfaceStrong, borderColor: colors.border }]}>
              <Text style={[styles.timeDigit, { color: colors.foreground }]}>
                {String(minute).padStart(2, '0')}
              </Text>
            </View>
            <IconButton icon="chevron-down" label="Decrease minute" onPress={() => stepMinute(-5)} />
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isPm ? 'PM, tap to switch to AM' : 'AM, tap to switch to PM'}
            onPress={togglePeriod}
            style={({ pressed }) => [
              styles.periodBox,
              {
                backgroundColor: colors.primarySoft,
                borderColor: colors.primary,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Text variant="title" color={colors.primaryStrong}>
              {isPm ? 'PM' : 'AM'}
            </Text>
          </Pressable>
        </View>

        <View style={styles.quickRow}>
          {[
            { label: '9:00 AM', h: 9, m: 0 },
            { label: '1:00 PM', h: 13, m: 0 },
            { label: '8:00 PM', h: 20, m: 0 },
            { label: '9:30 PM', h: 21, m: 30 },
          ].map((preset) => (
            <Chip
              key={preset.label}
              label={preset.label}
              compact
              selected={hour24 === preset.h && minute === preset.m}
              onPress={() => {
                setHour24(preset.h);
                setMinute(preset.m);
              }}
            />
          ))}
        </View>

        <Button label="Set reminder time" size="lg" fullWidth onPress={save} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  container: { gap: space.md },
  quickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  monthHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.xs,
    paddingVertical: space.xxs,
  },
  monthTitleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    minHeight: 40,
    paddingHorizontal: space.md,
  },
  monthGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
  },
  monthCell: {
    width: '31.5%',
    minHeight: 44,
    borderRadius: radius.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calendar: { gap: space.xs },
  weekRow: { flexDirection: 'row', alignItems: 'center' },
  dayCell: {
    flex: 1,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayButton: {
    borderRadius: radius.pill,
  },
  dayText: {
    fontSize: 14 * fontScaleFactor(),
    lineHeight: 18 * fontScaleFactor(),
  },
  timeWrap: { gap: space.lg },
  timeSteppers: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.md,
  },
  timeCol: { alignItems: 'center', gap: space.xs },
  timeBox: {
    width: 72,
    height: 64,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timeDigit: {
    fontFamily: fontFamily.monoSemibold,
    fontSize: 28 * fontScaleFactor(),
    lineHeight: 34 * fontScaleFactor(),
  },
  timeColon: {
    fontFamily: fontFamily.monoSemibold,
    fontSize: 26 * fontScaleFactor(),
  },
  periodBox: {
    minWidth: 64,
    height: 52,
    borderRadius: radius.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: space.xs,
  },
});
