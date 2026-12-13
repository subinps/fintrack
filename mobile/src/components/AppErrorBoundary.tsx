import React from 'react';
import { Platform, ScrollView, Share, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, Text, useTheme } from '../design-system';
import { fontFamily, radius, space } from '../design-system/tokens';

interface ErrorDetails {
  error: Error;
  componentStack?: string | null;
  source?: 'render' | 'global' | 'promise';
}

interface BoundaryState {
  details: ErrorDetails | null;
}

export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode; onGoHome?: () => void },
  BoundaryState
> {
  state: BoundaryState = { details: null };
  private uninstallGlobal: (() => void) | null = null;

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { details: { error, source: 'render' } };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[AppErrorBoundary]', error, info.componentStack);
    this.setState({
      details: {
        error,
        componentStack: info.componentStack ?? null,
        source: 'render',
      },
    });
  }

  componentDidMount() {
    if (!__DEV__) return;
    const errorUtils = (globalThis as {
      ErrorUtils?: {
        getGlobalHandler?: () => ((error: unknown, isFatal?: boolean) => void) | undefined;
        setGlobalHandler?: (handler: (error: unknown, isFatal?: boolean) => void) => void;
      };
    }).ErrorUtils;
    if (errorUtils?.setGlobalHandler) {
      const prev = errorUtils.getGlobalHandler?.();
      const next = (rawError: unknown, isFatal?: boolean) => {
        const err = rawError instanceof Error ? rawError : new Error(String(rawError));
        this.setState({ details: { error: err, source: 'global' } });
        prev?.(rawError, isFatal);
      };
      errorUtils.setGlobalHandler(next);
      this.uninstallGlobal = () => {
        if (prev) errorUtils.setGlobalHandler?.(prev);
      };
    }
  }

  componentWillUnmount() {
    this.uninstallGlobal?.();
  }

  reset = () => {
    this.setState({ details: null });
  };

  render() {
    if (!this.state.details) {
      return this.props.children;
    }
    return (
      <CrashFallback
        details={this.state.details}
        onRetry={this.reset}
        onGoHome={() => {
          this.reset();
          this.props.onGoHome?.();
        }}
      />
    );
  }
}

export function CrashFallback({
  details,
  onRetry,
  onGoHome,
}: {
  details: ErrorDetails;
  onRetry: () => void;
  onGoHome?: () => void;
}) {
  const { colors } = useTheme();
  const isDev = typeof __DEV__ !== 'undefined' ? __DEV__ : true;
  const fullText = [
    `${details.error.name || 'Error'}: ${details.error.message || 'Unknown error'}`,
    details.error.stack ? `\nStack:\n${details.error.stack}` : '',
    details.componentStack ? `\nComponent stack:${details.componentStack}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
        <View style={[styles.badge, { backgroundColor: `${colors.expense}1F`, borderColor: colors.expense }]}>
          <Ionicons name="bug-outline" size={20} color={colors.expense} />
          <Text variant="label" color={colors.expense}>
            {isDev ? `DEV CRASH (${details.source ?? 'error'})` : 'Something went wrong'}
          </Text>
        </View>

        <Text variant="h2">{details.error.name || 'Unexpected error'}</Text>
        <Text variant="body" tone="muted">
          {isDev
            ? details.error.message || 'An unhandled error interrupted this screen.'
            : 'This screen hit an unexpected error. Try reloading or returning home.'}
        </Text>

        {isDev ? (
          <Card padding={space.md} variant="tonal" style={{ gap: space.xs }}>
            <Text variant="eyebrow" tone="muted">
              ERROR DETAILS (DEV ONLY)
            </Text>
            <ScrollView horizontal style={{ maxHeight: 260 }}>
              <Text style={[styles.mono, { color: colors.foreground }]} selectable>
                {fullText}
              </Text>
            </ScrollView>
          </Card>
        ) : null}

        <View style={styles.actions}>
          <Button label="Try again" icon="refresh-outline" fullWidth onPress={onRetry} />
          {onGoHome ? (
            <Button label="Back to Home" variant="outline" icon="home-outline" fullWidth onPress={onGoHome} />
          ) : null}
          {isDev ? (
            <Button
              label="Share error trace"
              variant="ghost"
              icon="share-outline"
              fullWidth
              onPress={() => {
                void Share.share({
                  title: `Fynd Money ${Platform.OS} crash`,
                  message: fullText,
                });
              }}
            />
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  container: { padding: space.xl, gap: space.md },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: space.xs,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  mono: {
    fontFamily: fontFamily.mono,
    fontSize: 12,
    lineHeight: 17,
  },
  actions: { gap: space.sm, marginTop: space.sm },
});
