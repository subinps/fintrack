import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, {
  Circle,
  Defs,
  LinearGradient as SvgGradient,
  Path,
  Polygon,
  Rect,
  Stop,
} from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { Sheet, Text, useTheme } from '../design-system';
import { alpha, radius, space } from '../design-system/tokens';
import { selectionHaptic } from '../lib/haptics';
import { persistentKv } from '../services/persistentKv';

export const PROFILE_AVATAR_IDS = [
  'initials',
  'orbit',
  'peaks',
  'wave',
  'sprout',
  'compass',
  'cat',
  'rocket',
] as const;

export type ProfileAvatarId = (typeof PROFILE_AVATAR_IDS)[number];

export const AVATAR_PRESETS: readonly {
  id: ProfileAvatarId;
  label: string;
  colors: readonly [string, string];
}[] = [
  { id: 'initials', label: 'Initials', colors: ['#10b981', '#047857'] },
  { id: 'orbit', label: 'Orbit', colors: ['#6366f1', '#1e1b4b'] },
  { id: 'peaks', label: 'Peaks', colors: ['#f59e0b', '#7c2d12'] },
  { id: 'wave', label: 'Wave', colors: ['#0ea5e9', '#0c4a6e'] },
  { id: 'sprout', label: 'Sprout', colors: ['#22c55e', '#14532d'] },
  { id: 'compass', label: 'Compass', colors: ['#14b8a6', '#134e4a'] },
  { id: 'cat', label: 'Cat', colors: ['#ec4899', '#500724'] },
  { id: 'rocket', label: 'Rocket', colors: ['#f97316', '#431407'] },
];

const STORAGE_KEY = 'fynd.profile.avatar.v1';
const validIds = new Set<string>(PROFILE_AVATAR_IDS);
const listeners = new Set<(next: ProfileAvatarId) => void>();
let cachedAvatar: ProfileAvatarId | null = null;

function isValidAvatarId(value: string | null): value is ProfileAvatarId {
  return Boolean(value && validIds.has(value));
}

export function useProfileAvatar() {
  const [avatarId, setAvatarIdState] = useState<ProfileAvatarId>(cachedAvatar ?? 'initials');

  useEffect(() => {
    let alive = true;
    const listener = (next: ProfileAvatarId) => {
      if (alive) setAvatarIdState(next);
    };
    listeners.add(listener);

    if (cachedAvatar === null) {
      void persistentKv()
        .getItem(STORAGE_KEY)
        .then((raw) => {
          const resolved: ProfileAvatarId = isValidAvatarId(raw) ? raw : 'initials';
          cachedAvatar = resolved;
          if (alive) setAvatarIdState(resolved);
          for (const cb of listeners) cb(resolved);
        })
        .catch(() => {
          cachedAvatar = 'initials';
        });
    }

    return () => {
      alive = false;
      listeners.delete(listener);
    };
  }, []);

  const setAvatarId = useCallback((next: ProfileAvatarId) => {
    cachedAvatar = next;
    setAvatarIdState(next);
    for (const cb of listeners) cb(next);
    void persistentKv().setItem(STORAGE_KEY, next).catch(() => undefined);
  }, []);

  return { avatarId, setAvatarId };
}

function AvatarGlyph({
  avatarId,
  gradientId,
  accentStart,
  accentEnd,
}: {
  avatarId: ProfileAvatarId;
  gradientId: string;
  accentStart: string;
  accentEnd: string;
}) {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 64 64">
      <Defs>
        <SvgGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
          <Stop offset="0%" stopColor={accentStart} stopOpacity="1" />
          <Stop offset="100%" stopColor={accentEnd} stopOpacity="1" />
        </SvgGradient>
      </Defs>
      <Rect x="0" y="0" width="64" height="64" rx="32" fill={`url(#${gradientId})`} />

      {avatarId === 'orbit' ? (
        <>
          <Circle cx="32" cy="32" r="11" fill="#e0e7ff" />
          <Circle cx="36" cy="28" r="3" fill="#ffffff" opacity="0.6" />
          <Path
            d="M12 39 C16 25, 48 16, 52 25 C56 34, 24 47, 12 39 Z"
            stroke="#c7d2fe"
            strokeWidth="2.8"
            fill="none"
          />
          <Circle cx="49" cy="24" r="3.4" fill="#a5b4fc" />
        </>
      ) : null}

      {avatarId === 'peaks' ? (
        <>
          <Circle cx="44" cy="20" r="6" fill="#fef3c7" opacity="0.92" />
          <Polygon points="8,50 26,22 44,50" fill="#fde68a" opacity="0.92" />
          <Polygon points="28,50 42,30 56,50" fill="#fffbeb" opacity="0.72" />
          <Path d="M19 33 L26 22 L33 33 L29 31 L26 34 L23 31 Z" fill="#ffffff" />
        </>
      ) : null}

      {avatarId === 'wave' ? (
        <>
          <Circle cx="45" cy="19" r="5" fill="#e0f2fe" opacity="0.85" />
          <Path
            d="M0 36 Q16 24, 32 36 T64 36 L64 64 L0 64 Z"
            fill="#bae6fd"
            opacity="0.72"
          />
          <Path
            d="M0 44 Q16 34, 32 44 T64 44 L64 64 L0 64 Z"
            fill="#f0f9ff"
            opacity="0.92"
          />
        </>
      ) : null}

      {avatarId === 'sprout' ? (
        <>
          <Path
            d="M32 50 L32 30"
            stroke="#dcfce7"
            strokeWidth="3.6"
            strokeLinecap="round"
          />
          <Path
            d="M32 36 C19 36, 15 24, 17 18 C25 18, 32 23, 32 36 Z"
            fill="#bbf7d0"
          />
          <Path
            d="M32 31 C45 31, 49 19, 47 13 C39 13, 32 18, 32 31 Z"
            fill="#f0fdf4"
          />
          <Path d="M22 49 Q32 45, 42 49" stroke="#86efac" strokeWidth="2.8" strokeLinecap="round" fill="none" />
        </>
      ) : null}

      {avatarId === 'compass' ? (
        <>
          <Circle cx="32" cy="32" r="20" stroke="#99f6e4" strokeWidth="2" fill="none" opacity="0.7" />
          <Polygon points="32,12 38,32 32,29 26,32" fill="#f0fdfa" />
          <Polygon points="32,52 38,32 32,35 26,32" fill="#5eead4" opacity="0.9" />
          <Circle cx="32" cy="32" r="3" fill="#0f766e" />
        </>
      ) : null}

      {avatarId === 'cat' ? (
        <>
          <Polygon points="18,28 20,14 31,22" fill="#fce7f3" />
          <Polygon points="46,28 44,14 33,22" fill="#fce7f3" />
          <Circle cx="32" cy="34" r="15" fill="#fdf2f8" />
          <Circle cx="26.5" cy="32" r="2.2" fill="#831843" />
          <Circle cx="37.5" cy="32" r="2.2" fill="#831843" />
          <Polygon points="32,36 29.5,38.5 34.5,38.5" fill="#ec4899" />
          <Path d="M28 41 Q32 44, 36 41" stroke="#831843" strokeWidth="1.8" strokeLinecap="round" fill="none" />
        </>
      ) : null}

      {avatarId === 'rocket' ? (
        <>
          <Path
            d="M32 13 C41 21, 42 33, 39 42 L25 42 C22 33, 23 21, 32 13 Z"
            fill="#fff7ed"
          />
          <Circle cx="32" cy="28" r="4.2" fill="#fb923c" />
          <Polygon points="24,35 17,44 26,42" fill="#fed7aa" />
          <Polygon points="40,35 47,44 38,42" fill="#fed7aa" />
          <Path d="M28 44 Q32 54, 36 44 Z" fill="#fdba74" />
        </>
      ) : null}
    </Svg>
  );
}

export function ProfileAvatar({
  avatarId,
  initials,
  size = 44,
  dotColor,
  borderColor,
  showEditBadge = false,
}: {
  avatarId: ProfileAvatarId;
  initials: string;
  size?: number;
  dotColor?: string;
  borderColor?: string;
  showEditBadge?: boolean;
}) {
  const { colors } = useTheme();
  const preset = AVATAR_PRESETS.find((item) => item.id === avatarId) ?? AVATAR_PRESETS[0];
  const gradientId = `pav-${avatarId}-${size}`;
  const isInitials = avatarId === 'initials';
  const ringBorder = borderColor ?? colors.background;

  return (
    <View style={[styles.wrap, { width: size, height: size, borderRadius: size / 2 }]}>
      <View
        style={[
          styles.disc,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            borderColor: alpha(colors.foreground, 0.14),
          },
        ]}
      >
        <AvatarGlyph
          avatarId={avatarId}
          gradientId={gradientId}
          accentStart={isInitials ? colors.primary : preset.colors[0]}
          accentEnd={isInitials ? colors.primaryStrong : preset.colors[1]}
        />
        {isInitials ? (
          <View pointerEvents="none" style={styles.initialsOverlay}>
            <Text
              variant={size >= 52 ? 'title' : 'label'}
              weight="700"
              color={colors.onPrimary}
              style={{ fontSize: Math.round(size * 0.36) }}
            >
              {initials}
            </Text>
          </View>
        ) : null}
      </View>

      {showEditBadge ? (
        <View
          style={[
            styles.editBadge,
            {
              backgroundColor: colors.card,
              borderColor: ringBorder,
            },
          ]}
        >
          <Ionicons name="pencil" size={9} color={colors.foreground} />
        </View>
      ) : dotColor ? (
        <View
          style={[
            styles.statusDot,
            {
              backgroundColor: dotColor,
              borderColor: ringBorder,
            },
          ]}
        />
      ) : null}
    </View>
  );
}

export function ProfileAvatarPickerSheet({
  visible,
  selectedId,
  initials,
  onSelect,
  onClose,
}: {
  visible: boolean;
  selectedId: ProfileAvatarId;
  initials: string;
  onSelect: (id: ProfileAvatarId) => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Choose profile icon"
      description="Pick a crisp vector avatar. Stored locally on this device."
    >
      <View style={styles.grid}>
        {AVATAR_PRESETS.map((preset) => {
          const selected = preset.id === selectedId;
          return (
            <Pressable
              key={preset.id}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={`${preset.label} avatar`}
              onPress={() => {
                void selectionHaptic();
                onSelect(preset.id);
                onClose();
              }}
              style={({ pressed }) => [
                styles.gridItem,
                {
                  backgroundColor: selected
                    ? alpha(colors.primary, 0.12)
                    : alpha(colors.foreground, 0.04),
                  borderColor: selected ? colors.primary : 'transparent',
                  opacity: pressed ? 0.72 : 1,
                },
              ]}
            >
              <ProfileAvatar avatarId={preset.id} initials={initials} size={48} />
              <Text
                variant="caption"
                weight={selected ? '700' : '500'}
                color={selected ? colors.primary : colors.foreground}
                numberOfLines={1}
              >
                {preset.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'relative',
    flexShrink: 0,
  },
  disc: {
    overflow: 'hidden',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initialsOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusDot: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    width: 11,
    height: 11,
    borderRadius: 6,
    borderWidth: 2,
  },
  editBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
    paddingBottom: space.lg,
    justifyContent: 'space-between',
  },
  gridItem: {
    width: '22.5%',
    minWidth: 68,
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    paddingVertical: space.sm + 2,
    borderRadius: radius.lg,
    borderWidth: 1.5,
  },
});
