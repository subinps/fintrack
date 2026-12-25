import { ThemeProvider, useTheme } from 'next-themes';
import { Toaster } from '@/components/ui/sonner';
import { Suspense, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { applyRouteMeta } from './lib/page-meta';
import { useHashScroll } from './hooks/useHashScroll';
import { lazyWithRetry } from './lib/lazy-retry';
import { prefersReducedMotion } from './lib/ui-prefs';
import { applyAccent, readStoredAccent, readStoredCustomHex } from './components/system/accent';
import { AuthProvider, useAuth } from './context/AuthContext';

const LoginPage = lazyWithRetry(() => import('./pages/LoginPage').then((m) => ({ default: m.LoginPage })));
const VerifyEmailPage = lazyWithRetry(() => import('./pages/VerifyEmailPage').then((m) => ({ default: m.VerifyEmailPage })));
const ForgotPasswordPage = lazyWithRetry(() => import('./pages/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage })));
const ResetPasswordPage = lazyWithRetry(() => import('./pages/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage })));
const EmailVerifiedPage = lazyWithRetry(() => import('./pages/EmailVerifiedPage').then((m) => ({ default: m.EmailVerifiedPage })));
const GoogleAuthPage = lazyWithRetry(() => import('./pages/GoogleAuthPage').then((m) => ({ default: m.GoogleAuthPage })));
const TermsPage = lazyWithRetry(() => import('./pages/TermsPage').then((m) => ({ default: m.TermsPage })));
const PrivacyPage = lazyWithRetry(() => import('./pages/PrivacyPage').then((m) => ({ default: m.PrivacyPage })));
const DeleteAccountPage = lazyWithRetry(() => import('./pages/DeleteAccountPage').then((m) => ({ default: m.DeleteAccountPage })));
const LandingPage = lazyWithRetry(() => import('./pages/LandingPage').then((m) => ({ default: m.LandingPage })));
const Dashboard = lazyWithRetry(() => import('./pages/Dashboard').then((m) => ({ default: m.Dashboard })));
const ApiDocsPage = lazyWithRetry(() => import('./pages/ApiDocsPage').then((m) => ({ default: m.ApiDocsPage })));
const FinScriptManualPage = lazyWithRetry(() => import('./pages/FinScriptManualPage').then((m) => ({ default: m.FinScriptManualPage })));
const GuidePage = lazyWithRetry(() => import('./pages/GuidePage').then((m) => ({ default: m.GuidePage })));
const AdminApp = lazyWithRetry(() => import('./pages/admin/AdminApp'));
const NotFoundPage = lazyWithRetry(() => import('./pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage })));

function AppContent() {
  const { user, isLoading } = useAuth();

  // Keep the focused field above the on-screen keyboard — but only on
  // coarse-pointer devices where a keyboard actually shrinks the visual
  // viewport. Desktop tabbing, reduced motion and modal dialogs
  // that manage their own scroll are left alone.
  useEffect(() => {
    const handleFocus = (e: FocusEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA') return;
      if (!window.matchMedia('(pointer: coarse)').matches) return;
      if (target.closest('[role="dialog"], [role="alertdialog"]')) return;
      const viewport = window.visualViewport;
      const keyboardLikely = viewport ? viewport.height < window.innerHeight * 0.85 : true;
      if (!keyboardLikely) return;
      setTimeout(() => {
        target.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
      }, 300);
    };
    document.addEventListener('focusin', handleFocus);
    return () => document.removeEventListener('focusin', handleFocus);
  }, []);

  if (isLoading) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-4">
          <div className="h-12 w-12 animate-spin rounded-full border-4 border-primary border-t-transparent" />
          <p className="text-sm text-muted-foreground">Loading fynd.money...</p>
        </div>
      </div>
    );
  }

  return (
    <Suspense
      fallback={
        <div className="flex min-h-[100dvh] items-center justify-center bg-background">
          <div className="flex flex-col items-center gap-4">
            <div className="h-12 w-12 animate-spin rounded-full border-4 border-primary border-t-transparent" />
            <p className="text-sm text-muted-foreground">Loading fynd.money...</p>
          </div>
        </div>
      }
    >
      <Routes>
        <Route path="/login" element={!user ? <LoginPage /> : <Navigate to="/" />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/email-verified" element={<EmailVerifiedPage />} />
        <Route path="/auth/google" element={<GoogleAuthPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/delete-account" element={<DeleteAccountPage />} />
        <Route path="/landing" element={<LandingPage />} />
        <Route path="/welcome" element={<LandingPage />} />
        <Route path="/api-docs" element={<ApiDocsPage />} />
        <Route path="/finscript" element={<FinScriptManualPage />} />
        <Route path="/guide" element={<GuidePage />} />
        <Route path="/docs" element={<GuidePage />} />
        <Route path="/faq" element={<GuidePage />} />
        <Route path="/" element={user ? <Dashboard /> : <LandingPage />} />
        <Route path="/admin/*" element={user ? <AdminApp /> : <Navigate to="/login" />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}

/** Per-route titles/meta, scroll reset on navigation, and hash scrolling (H15, L25, P2-10). */
function RouteEffects() {
  const { pathname, hash } = useLocation();
  useHashScroll();

  useEffect(() => {
    applyRouteMeta(pathname);
  }, [pathname]);

  useEffect(() => {
    if (!hash) window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [pathname, hash]);

  return null;
}

/** A custom accent re-derives its tokens whenever light and dark swap. */
function AppearanceSync() {
  const { resolvedTheme } = useTheme();
  useEffect(() => {
    if (readStoredAccent() === 'custom' && resolvedTheme) {
      applyAccent('custom', readStoredCustomHex(), resolvedTheme === 'dark');
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta && resolvedTheme) {
      meta.setAttribute('content', resolvedTheme === 'dark' ? '#06070A' : '#ECEFF4');
    }
  }, [resolvedTheme]);
  return null;
}

export default function App() {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <AppearanceSync />
      <BrowserRouter>
        <AuthProvider>
          <RouteEffects />
          <AppContent />
        </AuthProvider>
      </BrowserRouter>
      <Toaster />
    </ThemeProvider>
  );
}
