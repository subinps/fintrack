import React from 'react';
import { Redirect } from 'expo-router';

/**
 * Legacy onboarding route kept only as a redirect to the unified interactive setup flow.
 */
export default function LegacyLedgerOnboardingRedirect() {
  return <Redirect href="/setup-modules" />;
}
