import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import Animated, {
  Extrapolation,
  FadeInDown,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Defs, LinearGradient as SvgGradient, Path, Stop } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { FyndMark } from '../../src/components/FyndLogo';
import axios from 'axios';
import {
  Button,
  Card,
  Chip,
  Dialog,
  Text,
  TextField,
  effectiveFontScale,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { alpha, radius, space } from '../../src/design-system/tokens';
import api, { getApiBaseUrl, setApiBaseUrl } from '../../src/lib/api';
import { useAuth } from '../../src/context/AuthContext';
import { GoogleAuthCancelledError, signInWithGoogleBrowser } from '../../src/services/googleAuth';
import { selectionHaptic } from '../../src/lib/haptics';
import { FloatingSphereOrb } from '../../src/features/auth/LiquidOrbStage';

interface Slide {
  id: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
  accentKey: 'primary' | 'income' | 'equity' | 'investments';
  highlights: readonly { icon: keyof typeof Ionicons.glyphMap; label: string }[];
}

const SLIDES: Slide[] = [
  {
    id: 'ledger',
    eyebrow: 'LOCAL FREE · CLOUD SYNC',
    title: 'fynd.money finds where your money went.',
    subtitle: 'Local Mode on this phone is always free. Cloud Mode includes a 1-month free trial, then ₹89/month.',
    icon: 'wallet-outline',
    accentKey: 'primary',
    highlights: [
      { icon: 'checkmark-done-outline', label: 'Always balanced' },
      { icon: 'flash-outline', label: 'Quick 5-sec entry' },
    ],
  },
  {
    id: 'budgets',
    eyebrow: 'PLAN & SAVE',
    title: 'Know what is safe to spend',
    subtitle: 'Monthly spending limits, leftover carry-over and savings goals show your real daily headroom.',
    icon: 'compass-outline',
    accentKey: 'income',
    highlights: [
      { icon: 'layers-outline', label: 'Unspent carry-over' },
      { icon: 'flag-outline', label: 'Goal progress' },
    ],
  },
  {
    id: 'ai',
    eyebrow: 'OPTIONAL AUTO-CAPTURE',
    title: 'Turn receipts & alerts into entries',
    subtitle: 'Share payment screenshots or bank alerts to draft entries automatically. Skip typing whenever you want.',
    icon: 'chatbubble-ellipses-outline',
    accentKey: 'equity',
    highlights: [
      { icon: 'share-social-outline', label: 'Share screenshots' },
      { icon: 'lock-closed-outline', label: 'Private & optional' },
    ],
  },
  {
    id: 'wealth',
    eyebrow: 'GROW & SHARE',
    title: 'Investments, loans & trip splits',
    subtitle: 'Track stocks, EMIs, and shared bills with friends. Hide anything you do not use.',
    icon: 'trending-up-outline',
    accentKey: 'investments',
    highlights: [
      { icon: 'people-outline', label: 'Easy bill splits' },
      { icon: 'eye-off-outline', label: 'Hide unused tools' },
    ],
  },
];

function FeaturePreviewCard({ slideId }: { slideId: string }) {
  const { colors } = useTheme();

  if (slideId === 'ledger') {
    return (
      <Card padding={space.xl} style={[styles.previewCard, { borderColor: alpha(colors.primary, 0.32) }]}>
        <View style={styles.previewRow}>
          <View>
            <Text variant="eyebrow" tone="muted">
              NET WORTH
            </Text>
            <Text variant="h1" tabular>
              ₹18,45,200
            </Text>
          </View>
          <Chip label="+12.4%" icon="arrow-up" compact tone={colors.income} />
        </View>
        <Svg height={68} width="100%" viewBox="0 0 260 68" style={{ marginVertical: space.xs }}>
          <Defs>
            <SvgGradient id="welcomeLine" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.primary} stopOpacity="0.32" />
              <Stop offset="1" stopColor={colors.primary} stopOpacity="0" />
            </SvgGradient>
          </Defs>
          <Path
            d="M 4 54 C 48 48, 72 34, 118 38 C 160 42, 198 16, 256 10 L 256 66 L 4 66 Z"
            fill="url(#welcomeLine)"
          />
          <Path
            d="M 4 54 C 48 48, 72 34, 118 38 C 160 42, 198 16, 256 10"
            stroke={colors.primary}
            strokeWidth={3}
            fill="none"
            strokeLinecap="round"
          />
        </Svg>
        <View style={styles.splitMetrics}>
          <View style={styles.metricCol}>
            <Text variant="caption" tone="muted">
              Assets
            </Text>
            <Text variant="title" tabular color={colors.assets}>
              ₹20,10,000
            </Text>
          </View>
          <View style={styles.metricCol}>
            <Text variant="caption" tone="muted">
              Liabilities
            </Text>
            <Text variant="title" tabular color={colors.liabilities}>
              ₹1,64,800
            </Text>
          </View>
        </View>
      </Card>
    );
  }

  if (slideId === 'budgets') {
    return (
      <Card padding={space.xl} style={[styles.previewCard, { borderColor: alpha(colors.income, 0.32) }]}>
        <View style={styles.previewRow}>
          <View>
            <Text variant="eyebrow" tone="muted">
              SAFE DAILY SPEND
            </Text>
            <Text variant="h1" tabular color={colors.income}>
              ₹1,420
            </Text>
          </View>
          <Chip label="14 days left" compact tone={colors.income} />
        </View>
        {[
          { name: 'Food & Dining', used: 0.62, text: '₹9,300 / ₹15,000', tone: colors.primary },
          { name: 'Transport', used: 0.41, text: '₹2,460 / ₹6,000', tone: colors.income },
          { name: 'Emergency Goal', used: 0.78, text: '₹1,56,000 / ₹2L', tone: colors.savings },
        ].map((row) => (
          <View key={row.name} style={{ gap: 5 }}>
            <View style={styles.previewRow}>
              <Text variant="label">{row.name}</Text>
              <Text variant="caption" tabular tone="muted">
                {row.text}
              </Text>
            </View>
            <View style={[styles.miniTrack, { backgroundColor: colors.surfaceStrong }]}>
              <View style={[styles.miniFill, { width: `${row.used * 100}%`, backgroundColor: row.tone }]} />
            </View>
          </View>
        ))}
      </Card>
    );
  }

  if (slideId === 'ai') {
    return (
      <Card padding={space.xl} style={[styles.previewCard, { borderColor: alpha(colors.equity, 0.32) }]}>
        <View style={[styles.notifMock, { backgroundColor: colors.surfaceStrong, borderColor: colors.border }]}>
          <View style={[styles.notifDot, { backgroundColor: colors.equity }]} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="caption" tone="muted">
              BANK SMS · JUST NOW
            </Text>
            <Text variant="label" numberOfLines={2}>
              Paid ₹340.00 to Swiggy via HDFC UPI *8421
            </Text>
          </View>
        </View>
        <View style={styles.arrowRow}>
          <Ionicons name="sparkles" size={16} color={colors.equity} />
          <Text variant="caption" color={colors.equity}>
            Drafted automatically into your ledger
          </Text>
        </View>
        <View style={[styles.parsedEntry, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.previewRow}>
            <Text variant="title">Swiggy</Text>
            <Text variant="title" tabular color={colors.expense}>
              -₹340.00
            </Text>
          </View>
          <View style={{ flexDirection: 'row', gap: space.xs, flexWrap: 'wrap' }}>
            <Chip label="Food & Dining" compact tone={colors.warning} />
            <Chip label="HDFC Savings" compact tone={colors.primary} />
            <Chip label="Auto-drafted" icon="sparkles-outline" compact tone={colors.equity} />
          </View>
        </View>
      </Card>
    );
  }

  return (
    <Card padding={space.xl} style={[styles.previewCard, { borderColor: alpha(colors.investments, 0.32) }]}>
      <View style={[styles.parsedEntry, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.previewRow}>
          <View>
            <Text variant="eyebrow" tone="muted">
              PORTFOLIO
            </Text>
            <Text variant="title">Parag Parikh Flexi Cap</Text>
          </View>
          <Chip label="+14.8%" icon="trending-up" compact tone={colors.income} />
        </View>
        <Text variant="caption" tone="muted">
          124.5 units · Live NAV valuation · Risk: Diversified
        </Text>
      </View>
      <View style={[styles.parsedEntry, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.previewRow}>
          <View>
            <Text variant="eyebrow" tone="muted">
              TRIP SPLIT · GOA
            </Text>
            <Text variant="title">You are owed ₹2,450</Text>
          </View>
          <Chip label="2 transfers" compact tone={colors.investments} />
        </View>
      </View>
    </Card>
  );
}

const CarouselDot = React.memo(function CarouselDot({
  index,
  active,
  pageWidth,
  scrollX,
  accentColor,
  mutedColor,
  onPress,
}: {
  index: number;
  active: boolean;
  pageWidth: number;
  scrollX: SharedValue<number>;
  accentColor: string;
  mutedColor: string;
  onPress: () => void;
}) {
  const animStyle = useAnimatedStyle(() => {
    const inputRange = [(index - 1) * pageWidth, index * pageWidth, (index + 1) * pageWidth];
    const scaleX = interpolate(scrollX.value, inputRange, [1, 2.75, 1], Extrapolation.CLAMP);
    const opacity = interpolate(scrollX.value, inputRange, [0.35, 1, 0.35], Extrapolation.CLAMP);
    return {
      opacity,
      transform: [{ scaleX }],
    };
  }, [index, pageWidth]);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Slide ${index + 1}`}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      hitSlop={14}
      style={styles.dotHit}
    >
      <Animated.View
        style={[
          styles.dot,
          { backgroundColor: active ? accentColor : mutedColor },
          animStyle,
        ]}
      />
    </Pressable>
  );
});

export default function WelcomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { colors, dark, wide, reduceMotion, setMode, textScale } = useTheme();
  const { signIn } = useAuth();
  const snackbar = useSnackbar();

  const scrollRef = useRef<Animated.ScrollView>(null);
  const [page, setPage] = useState(0);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState(true);
  const [showServerDialog, setShowServerDialog] = useState(false);

  const loadCapabilities = useCallback(async () => {
    try {
      const res = await api.get('/auth/capabilities', { timeout: 5000 });
      if (typeof res.data?.googleEnabled === 'boolean') {
        setGoogleEnabled(res.data.googleEnabled);
      }
    } catch {
      // Keep default button visible if the server cannot be reached yet.
    }
  }, []);

  useEffect(() => {
    void loadCapabilities();
  }, [loadCapabilities]);
  const [customUrl, setCustomUrl] = useState(api.defaults.baseURL || '');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<'success' | 'error' | null>(null);
  const scrollX = useSharedValue(0);

  const onCarouselScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      'worklet';
      scrollX.value = event.contentOffset.x;
    },
  });

  const activeSlide = SLIDES[page] ?? SLIDES[0];
  const slideAccent = colors[activeSlide.accentKey];
  const pageWidth = Math.max(280, width);
  const compactHeight = height < 700;

  const handleScrollEnd = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const idx = Math.round(event.nativeEvent.contentOffset.x / pageWidth);
    if (idx >= 0 && idx < SLIDES.length && idx !== page) {
      setPage(idx);
      void selectionHaptic();
    }
  };

  const goToPage = (next: number) => {
    scrollRef.current?.scrollTo({ x: next * pageWidth, animated: !reduceMotion });
    setPage(next);
    void selectionHaptic();
  };

  const handleGoogleSignIn = async () => {
    setGoogleLoading(true);
    try {
      const session = await signInWithGoogleBrowser();
      await signIn(session.accessToken, session.refreshToken, session.user);
    } catch (error: unknown) {
      if (error instanceof GoogleAuthCancelledError) return;
      snackbar.show({
        message: (error as Error)?.message || 'Google sign-in is not available right now.',
        tone: 'expense',
      });
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleSaveServerUrl = async () => {
    try {
      await setApiBaseUrl(customUrl || null);
      setShowServerDialog(false);
      void loadCapabilities();
      snackbar.show({ message: 'Server URL saved', tone: 'income' });
    } catch (err: unknown) {
      snackbar.show({
        message: (err as Error)?.message || 'Enter a valid http:// or https:// URL.',
        tone: 'expense',
      });
    }
  };

  const handleTestUrl = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const trimmed = customUrl.trim().replace(/\/+$/, '');
      const base = trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`;
      const res = await axios.get(`${base}/health`, { timeout: 5000 });
      setTestResult(res.status === 200 ? 'success' : 'error');
    } catch {
      setTestResult('error');
    } finally {
      setTesting(false);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <LinearGradient
        colors={
          dark
            ? [alpha(slideAccent, 0.24), alpha(colors.primary, 0.06), colors.background]
            : [alpha(slideAccent, 0.16), alpha(colors.primary, 0.04), colors.background]
        }
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.9, y: 0.65 }}
        style={StyleSheet.absoluteFill}
      />

      <FloatingSphereOrb
        size={140}
        variant="subtle"
        color={slideAccent}
        durationMs={3800}
        style={{ position: 'absolute', top: insets.top + 48, right: -38, opacity: dark ? 0.42 : 0.34 }}
      />
      <FloatingSphereOrb
        size={64}
        variant="subtle"
        color={slideAccent}
        delayMs={600}
        durationMs={3200}
        style={{ position: 'absolute', bottom: insets.bottom + 185, left: -18, opacity: dark ? 0.36 : 0.28 }}
      />

      {/* Top brand bar */}
      <View style={[styles.topBar, { paddingTop: Math.max(insets.top, space.md) + space.sm }]}>
        <View style={[styles.brandRow, { flexShrink: 1, minWidth: 0 }]}>
          <View style={[styles.mark, { backgroundColor: colors.primarySolid }]}>
            <FyndMark size={18} color={colors.onPrimary} />
          </View>
          <Text variant="title" numberOfLines={1} style={{ letterSpacing: -0.3, flexShrink: 1 }}>
            fynd.money
          </Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, flexShrink: 0 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={dark ? 'Switch to light preview' : 'Switch to dark preview'}
            onPress={() => {
              void selectionHaptic();
              setMode(dark ? 'light' : 'dark');
            }}
            hitSlop={8}
            style={[styles.iconPill, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <Ionicons name={dark ? 'sunny-outline' : 'moon-outline'} size={16} color={colors.primaryStrong} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Server settings"
            onPress={async () => {
              setCustomUrl((await getApiBaseUrl()) || api.defaults.baseURL || '');
              setTestResult(null);
              setShowServerDialog(true);
            }}
            hitSlop={8}
            style={[styles.iconPill, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <Ionicons name="server-outline" size={16} color={colors.mutedForeground} />
          </Pressable>
          {page < SLIDES.length - 1 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Skip tour"
              hitSlop={6}
              onPress={() => goToPage(SLIDES.length - 1)}
              style={[styles.skipBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
            >
              <Text variant="label" tone="muted">
                Skip
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* Feature showcase carousel */}
      <Animated.ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={handleScrollEnd}
        onScroll={onCarouselScroll}
        scrollEventThrottle={16}
        style={{ flex: 1 }}
      >
        {SLIDES.map((slide) => (
          <View
            key={slide.id}
            style={[
              styles.slide,
              { width: pageWidth, paddingHorizontal: wide ? space.giant : space.lg },
            ]}
          >
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{
                flexGrow: 1,
                justifyContent: 'center',
                paddingVertical: space.md,
              }}
            >
            <View style={{ width: '100%', maxWidth: 480, alignSelf: 'center', gap: compactHeight ? space.md : space.lg }}>
              <FeaturePreviewCard slideId={slide.id} />
              <View style={{ gap: space.xs }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                  <View
                    style={[
                      styles.slideBadge,
                      { backgroundColor: alpha(colors[slide.accentKey], 0.16) },
                    ]}
                  >
                    <Ionicons name={slide.icon} size={14} color={colors[slide.accentKey]} />
                  </View>
                  <Text variant="eyebrow" color={colors[slide.accentKey]}>
                    {slide.eyebrow}
                  </Text>
                </View>
                <Text variant={compactHeight || textScale >= 1.3 ? 'h2' : 'h1'} style={{ letterSpacing: -0.8 }}>
                  {slide.title}
                </Text>
                <Text variant="body" tone="muted">
                  {slide.subtitle}
                </Text>
                {effectiveFontScale(textScale) < 1.5 ? (
                <View style={styles.highlightRow}>
                  {slide.highlights.map((item) => (
                    <View
                      key={item.label}
                      style={[
                        styles.highlightPill,
                        { backgroundColor: colors.card, borderColor: colors.border },
                      ]}
                    >
                      <Ionicons name={item.icon} size={13} color={colors[slide.accentKey]} />
                      <Text variant="caption" color={colors.foreground}>
                        {item.label}
                      </Text>
                    </View>
                  ))}
                </View>
                ) : null}
              </View>
            </View>
            </ScrollView>
          </View>
        ))}
      </Animated.ScrollView>

      {/* Animated pagination pills + Next button for discoverable tour navigation */}
      <View style={[styles.dots, { justifyContent: 'space-between', paddingHorizontal: wide ? space.giant : space.lg, maxWidth: 480, width: '100%', alignSelf: 'center' }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          {SLIDES.map((slide, idx) => (
            <CarouselDot
              key={slide.id}
              index={idx}
              active={idx === page}
              pageWidth={pageWidth}
              scrollX={scrollX}
              accentColor={slideAccent}
              mutedColor={colors.mutedForeground}
              onPress={() => goToPage(idx)}
            />
          ))}
        </View>
        {page < SLIDES.length - 1 ? (
          <Button
            label="Next"
            variant="ghost"
            size="sm"
            iconRight="arrow-forward"
            onPress={() => goToPage(page + 1)}
          />
        ) : (
          <Button
            label="Done"
            variant="tonal"
            size="sm"
            iconRight="checkmark"
            onPress={() => router.push('/auth/login')}
          />
        )}
      </View>

      {/* Bottom native auth action dock */}
      <Animated.View
        entering={reduceMotion ? undefined : FadeInDown.duration(240)}
        style={[
          styles.dock,
          {
            paddingBottom: Math.max(insets.bottom, space.md) + space.sm,
            backgroundColor: alpha(colors.card, 0.94),
            borderTopColor: colors.border,
          },
        ]}
      >
        <Animated.ScrollView
          style={{ maxHeight: 360 }}
          bounces={false}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ width: '100%', maxWidth: 480, alignSelf: 'center', gap: space.sm }}
        >
          {googleEnabled ? (
            <Button
              label={googleLoading ? 'Connecting Google…' : 'Continue with Google'}
              icon="logo-google"
              size="lg"
              fullWidth
              loading={googleLoading}
              disabled={googleLoading}
              onPress={() => void handleGoogleSignIn()}
            />
          ) : null}

          <View style={styles.twoCol}>
            <View style={styles.dockHalf}>
              <Button
                label="Use offline"
                variant="tonal"
                icon="phone-portrait-outline"
                fullWidth
                onPress={() => router.push('/auth/local-setup')}
              />
            </View>
            <View style={styles.dockHalf}>
              <Button
                label="Email sign in"
                variant="outline"
                icon="mail-outline"
                fullWidth
                onPress={() => router.push('/auth/login')}
              />
            </View>
          </View>
          <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
            Local Mode stays free forever on this phone with no sync. Cloud Mode includes a 1-month free trial, then ₹89/month. Available in English right now; Hindi and more languages are coming soon.
          </Text>

          <Pressable
            accessibilityRole="link"
            onPress={() => router.push('/auth/register')}
            style={styles.createLink}
          >
            <Text variant="label" tone="muted">
              New to fynd.money?{' '}
              <Text variant="label" color={colors.primaryStrong}>
                Create account
              </Text>
            </Text>
          </Pressable>
        </Animated.ScrollView>
      </Animated.View>

      <Dialog
        visible={showServerDialog}
        title="Server settings"
        message="Point the app at your self-hosted or hosted fynd.money server."
        icon="server-outline"
        onClose={() => setShowServerDialog(false)}
        actions={[
          { label: 'Cancel', variant: 'ghost', onPress: () => setShowServerDialog(false) },
          { label: 'Save', variant: 'filled', onPress: () => void handleSaveServerUrl() },
        ]}
      >
        <View style={{ gap: space.md }}>
          <TextField
            label="API URL"
            value={customUrl}
            onChangeText={setCustomUrl}
            placeholder="https://your-api.com/api"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
          />
          <Button
            label={testing ? 'Testing…' : 'Test connection'}
            variant="tonal"
            size="sm"
            loading={testing}
            onPress={() => void handleTestUrl()}
          />
          {testResult ? (
            <Text variant="caption" tone={testResult === 'success' ? 'income' : 'expense'}>
              {testResult === 'success' ? 'Server is reachable.' : 'Could not reach server.'}
            </Text>
          ) : null}
        </View>
      </Dialog>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.lg,
    paddingBottom: space.xs,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  mark: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  iconPill: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipBtn: {
    paddingHorizontal: space.md,
    height: 44,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  slide: {
    justifyContent: 'center',
    paddingVertical: space.sm,
  },
  previewCard: {
    borderWidth: 1,
    gap: space.md,
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  splitMetrics: { flexDirection: 'row', gap: space.md },
  metricCol: { flex: 1, gap: 2 },
  miniTrack: { height: 7, borderRadius: radius.pill, overflow: 'hidden' },
  miniFill: { height: 7, borderRadius: radius.pill },
  notifMock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  notifDot: { width: 8, height: 8, borderRadius: 4 },
  arrowRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingLeft: space.xs },
  parsedEntry: {
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    gap: space.sm,
  },
  dots: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    paddingVertical: space.md,
  },
  slideBadge: {
    width: 24,
    height: 24,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  highlightRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xs,
    marginTop: space.xs,
  },
  highlightPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: space.sm + 2,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  dotHit: {
    paddingHorizontal: 6,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  dock: {
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  twoCol: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  dockHalf: { flexGrow: 1, flexBasis: 140 },
  createLink: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingVertical: space.xs },
});
