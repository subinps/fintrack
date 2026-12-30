import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Chip,
  Sheet,
  Text,
  useTheme,
} from '../design-system';
import { alpha, radius, space } from '../design-system/tokens';
import * as SecureStore from '../lib/secureStore';
import { useAuth } from '../context/AuthContext';
import { useGetUser } from '../hooks/useQueries';
import { useBillingStatus } from '../hooks/useBilling';

const PLUS_HIGHLIGHTS: readonly {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
}[] = [
  {
    icon: 'git-network-outline',
    title: 'MCP connectivity',
    subtitle: 'Connect Claude, ChatGPT, or 24x7 agents straight to your books.',
  },
  {
    icon: 'sparkles-outline',
    title: 'Record with your AI Agent',
    subtitle: 'Chat to log entries, scan receipts, and auto-draft transactions.',
  },
  {
    icon: 'cloud-done-outline',
    title: 'Real-time cloud sync',
    subtitle: 'Always in sync across Android and web with encrypted backups.',
  },
  {
    icon: 'people-outline',
    title: 'Shared goals & splits',
    subtitle: 'Save with partners and split group bills without double-counting.',
  },
  {
    icon: 'flash-outline',
    title: '24x7 automations & alerts',
    subtitle: 'Scheduled FinScript rules, bill reminders, and email digests.',
  },
];

export function TrialWelcomeSheet() {
  const router = useRouter();
  const { colors } = useTheme();
  const { isLocalMode } = useAuth();
  const { data: user } = useGetUser();
  const { data: billing } = useBillingStatus(!isLocalMode);
  const [visible, setVisible] = useState(false);

  const storageKey = user?.id ? `fynd_trial_welcome_seen_${user.id}` : null;

  useEffect(() => {
    if (isLocalMode || !storageKey || !billing?.billingEnabled || billing.status !== 'TRIAL') {
      return;
    }
    let cancelled = false;
    void SecureStore.getItemAsync(storageKey)
      .then((seen) => {
        if (!cancelled && seen !== '1') {
          setVisible(true);
        }
      })
      .catch(() => {
        if (!cancelled) setVisible(true);
      });
    return () => {
      cancelled = true;
    };
  }, [isLocalMode, storageKey, billing?.billingEnabled, billing?.status]);

  const dismiss = () => {
    setVisible(false);
    if (storageKey) {
      void SecureStore.setItemAsync(storageKey, '1').catch(() => undefined);
    }
  };

  if (isLocalMode || !billing?.billingEnabled || billing.status !== 'TRIAL') {
    return null;
  }

  const trialEndLabel = billing.trialEndsAt
    ? new Date(billing.trialEndsAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
    : null;

  return (
    <Sheet
      visible={visible}
      onClose={dismiss}
      title={`${billing.trialDays}-day free trial active`}
      description="Every fynd Plus, AI Agent, and MCP feature is unlocked right now."
      footer={
        <View style={{ gap: space.xs }}>
          <Button label="Start exploring" fullWidth icon="arrow-forward" onPress={dismiss} />
          <Button
            label="View plan & billing"
            variant="ghost"
            fullWidth
            onPress={() => {
              dismiss();
              router.push('/settings/billing');
            }}
          />
        </View>
      }
    >
      <View style={{ gap: space.md }}>
        <View
          style={{
            borderRadius: radius.lg,
            borderWidth: 1,
            borderColor: alpha(colors.primary, 0.3),
            padding: space.md,
            overflow: 'hidden',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: space.md,
          }}
        >
          <LinearGradient
            colors={[alpha(colors.primary, 0.2), alpha(colors.primary, 0.04)]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            pointerEvents="none"
            style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
          />
          <View style={{ flex: 1, gap: 4 }}>
            <Chip
              label="NO CARD REQUIRED"
              compact
              tone={alpha(colors.primary, 0.18)}
              toneText={colors.primaryStrong}
            />
            <Text variant="caption" style={{ color: colors.foreground, fontWeight: '500', lineHeight: 18 }}>
              {trialEndLabel ? `Free through ${trialEndLabel}. ` : `Free for ${billing.trialDays} days. `}
              You will never be auto-charged — subscribe later for ₹{billing.priceInr}/month only if you want to keep cloud sync, MCP &amp; AI.
            </Text>
          </View>
          <View
            style={{
              alignItems: 'center',
              justifyContent: 'center',
              minWidth: 64,
              paddingVertical: space.xs,
              paddingHorizontal: space.sm,
              borderRadius: radius.md,
              backgroundColor: colors.card,
              borderWidth: 1,
              borderColor: alpha(colors.primary, 0.35),
            }}
          >
            <Text variant="title" color={colors.primaryStrong}>
              {billing.trialDaysLeft}
            </Text>
            <Text variant="caption" tone="muted">
              days left
            </Text>
          </View>
        </View>

        <View style={{ gap: space.xs }}>
          {PLUS_HIGHLIGHTS.map((item) => (
            <View
              key={item.title}
              style={{
                flexDirection: 'row',
                alignItems: 'flex-start',
                gap: space.sm,
                paddingVertical: space.xs,
                paddingHorizontal: space.sm,
                borderRadius: radius.md,
                backgroundColor: alpha(colors.card, 0.7),
                borderWidth: 1,
                borderColor: colors.border,
              }}
            >
              <View
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: radius.sm,
                  backgroundColor: alpha(colors.primary, 0.14),
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginTop: 2,
                }}
              >
                <Ionicons name={item.icon} size={16} color={colors.primaryStrong} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="label">{item.title}</Text>
                <Text variant="caption" tone="muted">
                  {item.subtitle}
                </Text>
              </View>
            </View>
          ))}
        </View>
      </View>
    </Sheet>
  );
}
