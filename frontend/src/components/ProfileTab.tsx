import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { SparkBars } from '@/components/system/FinanceLoader';
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  Database,
  Download,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Laptop,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Mail,
  Palette,
  Pencil,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import { AppearanceSettings } from '@/components/system/AppearanceSettings';
import { OnboardingWizard } from '@/components/OnboardingWizard';
import { FIELD_HELP } from '@/lib/page-help';
import { InfoButton, PageHelpButton } from '@/components/system/PageGuide';
import { useMotionPreference } from '@/hooks/useOverviewLayout';
import { extractServerError } from '@/lib/server-error';
import {
  useBillingStatus,
  useCancelRazorpaySubscription,
  useCreateRazorpayOrder,
  useStartRazorpaySubscription,
  useVerifyRazorpayPayment,
  useVerifyRazorpaySubscription,
} from '@/hooks/useBilling';
import { loadRazorpayCheckoutScript } from '@/lib/razorpay';
import { LAYOUT_STORAGE_KEY } from '@/lib/overview-layout';
import {
  PRIVACY_CHANGED_EVENT,
  WEB_MODULES_META,
  WORKSPACE_PREFS_EVENT,
  countEnabledWebModules,
  readDensityPreference,
  readPrivacyMode,
  readTextSizePreference,
  readWorkspacePrefs,
  requestOverviewCustomise,
  requestOverviewLayoutReset,
  writeDensityPreference,
  writePrivacyMode,
  writeTextSizePreference,
  writeWorkspacePrefs,
  type DensityMode,
  type TextSizeMode,
  type WebModuleId,
  type WebWorkspacePrefs,
} from '@/lib/ui-prefs';
import { Skeleton } from '@/components/ui/skeleton';
import { StorageConnectionsCard } from './StorageConnectionsCard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { useResetData } from '../hooks/useQueries';
import { detectDeviceTimeZone, getSupportedTimeZones } from '@/lib/timezone';
import { toast } from 'sonner';
import api from '../lib/api';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { format, formatDistanceToNow } from 'date-fns';

interface Session {
  id: string;
  device: string | null;
  ip: string | null;
  lastActive: string;
  createdAt?: string;
  isCurrent: boolean;
}

interface AccountMeResponse {
  id: string;
  name: string;
  email: string;
  timezone?: string;
  createdAt?: string;
  hasPassword?: boolean;
  googleConnected?: boolean;
}

const SESSION_PREVIEW = 4;

function isMobileDeviceLabel(device?: string | null): boolean {
  const lower = (device || '').toLowerCase();
  return (
    lower.includes('mobile') ||
    lower.includes('android') ||
    lower.includes('iphone') ||
    lower.includes('ipad') ||
    lower.includes('ios') ||
    lower.includes('expo') ||
    lower.includes('fynd.money app') ||
    lower.includes('pixel') ||
    lower.includes('samsung') ||
    lower.includes('oneplus') ||
    lower.includes('xiaomi') ||
    lower.includes('redmi')
  );
}

function formatCleanIp(ip?: string | null): string {
  if (!ip) return 'Unknown IP';
  const trimmed = ip.trim();
  if (trimmed.toLowerCase().startsWith('::ffff:')) {
    return trimmed.slice(7);
  }
  if (trimmed === '::1') return '127.0.0.1';
  return trimmed;
}

function getInitials(name?: string | null): string {
  const parts = (name || 'U').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export type ProfileSectionTab = 'workspace' | 'appearance' | 'account' | 'data';

export function ProfileTab({
  onOpenOverview,
  initialSection,
  sectionTrigger,
}: {
  onOpenOverview?: () => void;
  initialSection?: ProfileSectionTab;
  sectionTrigger?: number;
} = {}) {
  const { user, logout, refreshUser } = useAuth();
  const { motion, setMotion } = useMotionPreference();
  const resetData = useResetData();
  const queryClient = useQueryClient();
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const [activeTab, setActiveTab] = useState<ProfileSectionTab>(initialSection ?? 'workspace');
  const sectionTabsRef = useRef<HTMLDivElement | null>(null);
  const sectionMountedRef = useRef(false);
  const [workspacePrefs, setWorkspacePrefs] = useState<WebWorkspacePrefs>(() => readWorkspacePrefs());
  const [density, setDensityState] = useState<DensityMode>(() => readDensityPreference());
  const [textSize, setTextSizeState] = useState<TextSizeMode>(() => readTextSizePreference());
  const [privacyMode, setPrivacyModeState] = useState<boolean>(() => readPrivacyMode());
  const [setupWizardOpen, setSetupWizardOpen] = useState(false);

  useEffect(() => {
    if (initialSection) {
      setActiveTab(initialSection);
    }
  }, [initialSection, sectionTrigger]);

  // Switching section keeps the old scroll position, which left the new
  // section's first card sliced under the sticky top bar at 320px. Bring
  // the section tabs back into view; html scroll-padding-top in index.css
  // reserves clearance equal to the top bar plus a gap.
  useEffect(() => {
    if (!sectionMountedRef.current) {
      sectionMountedRef.current = true;
      return;
    }
    sectionTabsRef.current?.scrollIntoView({ block: 'start', behavior: 'auto' });
  }, [activeTab]);

  useEffect(() => {
    const onWorkspace = (event: Event) => {
      const detail = (event as CustomEvent<WebWorkspacePrefs>).detail;
      setWorkspacePrefs(detail ?? readWorkspacePrefs());
    };
    const onPrivacy = (event: Event) => {
      const detail = (event as CustomEvent<boolean>).detail;
      setPrivacyModeState(typeof detail === 'boolean' ? detail : readPrivacyMode());
    };
    window.addEventListener(WORKSPACE_PREFS_EVENT, onWorkspace);
    window.addEventListener(PRIVACY_CHANGED_EVENT, onPrivacy);
    return () => {
      window.removeEventListener(WORKSPACE_PREFS_EVENT, onWorkspace);
      window.removeEventListener(PRIVACY_CHANGED_EVENT, onPrivacy);
    };
  }, []);

  const updateWorkspace = (next: WebWorkspacePrefs) => {
    setWorkspacePrefs(next);
    writeWorkspacePrefs(next);
  };

  const toggleModule = (id: WebModuleId, enabled: boolean) => {
    updateWorkspace({
      ...workspacePrefs,
      modules: { ...workspacePrefs.modules, [id]: enabled },
    });
  };

  const applyWorkspacePreset = (preset: 'essential' | 'everyday' | 'complete') => {
    const modules: Record<WebModuleId, boolean> =
      preset === 'essential'
        ? {
            budgets: true,
            investments: false,
            debts: false,
            shared: false,
            recurring: false,
            insights: false,
            tax: false,
            ai: true,
          }
        : preset === 'everyday'
          ? {
              budgets: true,
              investments: false,
              debts: true,
              shared: true,
              recurring: true,
              insights: true,
              tax: false,
              ai: true,
            }
          : {
              budgets: true,
              investments: true,
              debts: true,
              shared: true,
              recurring: true,
              insights: true,
              tax: true,
              ai: true,
            };
    updateWorkspace({ ...workspacePrefs, modules });
    toast.success(
      preset === 'essential'
        ? 'Switched to Simple Essentials'
        : preset === 'everyday'
          ? 'Switched to Everyday Personal'
          : 'All modules enabled',
    );
  };

  const chooseDensity = (next: DensityMode) => {
    setDensityState(next);
    writeDensityPreference(next);
    toast.success(`Layout set to ${next}`);
  };

  const chooseTextSize = (next: TextSizeMode) => {
    setTextSizeState(next);
    writeTextSizePreference(next);
    toast.success(`Text size set to ${next}`);
  };

  const togglePrivacy = (next: boolean) => {
    setPrivacyModeState(next);
    writePrivacyMode(next);
  };
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordLoading, setPasswordLoading] = useState(false);

  const [editNameOpen, setEditNameOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [updateProfileLoading, setUpdateProfileLoading] = useState(false);
  const [timezoneSaving, setTimezoneSaving] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);

  const [revokePasswordOpen, setRevokePasswordOpen] = useState(false);
  const [revokePassword, setRevokePassword] = useState('');
  const [showAllSessions, setShowAllSessions] = useState(false);

  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [pendingImportFile, setPendingImportFile] = useState<File | null>(null);

  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resetAuthMethod, setResetAuthMethod] = useState<'password' | 'otp'>('password');
  const [resetPassword, setResetPassword] = useState('');
  const [resetOtp, setResetOtp] = useState('');
  const [resetChallengeToken, setResetChallengeToken] = useState<string | null>(null);
  const [resetOtpSentTo, setResetOtpSentTo] = useState<string | null>(null);
  const [resetOtpError, setResetOtpError] = useState<string | null>(null);
  const [sendingResetOtp, setSendingResetOtp] = useState(false);

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteAuthMethod, setDeleteAuthMethod] = useState<'password' | 'otp'>('password');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteOtp, setDeleteOtp] = useState('');
  const [deleteChallengeToken, setDeleteChallengeToken] = useState<string | null>(null);
  const [deleteOtpSentTo, setDeleteOtpSentTo] = useState<string | null>(null);
  const [deleteOtpError, setDeleteOtpError] = useState<string | null>(null);
  const [sendingDeleteOtp, setSendingDeleteOtp] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  const [landing, setLanding] = useState(() => {
    try {
      return localStorage.getItem('fynd:landing') || 'overview';
    } catch {
      return 'overview';
    }
  });

  const chooseLanding = (value: string) => {
    setLanding(value);
    try {
      localStorage.setItem('fynd:landing', value);
    } catch {
      // Private browsing can refuse storage; the choice still applies for this session.
    }
    toast.success('Start screen updated');
  };

  const { data: accountInfo } = useQuery<AccountMeResponse>({
    queryKey: ['auth-me'],
    queryFn: async () => {
      const res = await api.get('/auth/me');
      return res.data;
    },
  });
  const { data: authCapabilities } = useQuery<{ smtpConfigured?: boolean; emailOtpAvailable?: boolean }>({
    queryKey: ['auth-capabilities'],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const res = await api.get('/auth/capabilities');
      return res.data;
    },
  });
  const emailOtpAvailable = authCapabilities?.emailOtpAvailable ?? authCapabilities?.smtpConfigured ?? true;
  const hasPassword = accountInfo?.hasPassword !== false;
  const googleConnected = Boolean(accountInfo?.googleConnected ?? user?.googleConnected);
  const currentTimezone = accountInfo?.timezone ?? user?.timezone ?? 'Asia/Kolkata';
  const deviceTimezone = detectDeviceTimeZone();
  const timezoneOptions = getSupportedTimeZones([currentTimezone, deviceTimezone]);
  const joinedRaw = accountInfo?.createdAt ?? user?.createdAt;
  const joinedLabel = joinedRaw ? format(new Date(joinedRaw), 'MMM d, yyyy') : null;

  const {
    data: sessions,
    isLoading: sessionsLoading,
    isError: sessionsError,
    isFetching: sessionsFetching,
    refetch: refetchSessions,
  } = useQuery<Session[]>({
    queryKey: ['sessions'],
    queryFn: async () => {
      const res = await api.get('/auth/sessions');
      return res.data;
    },
  });

  const currentSession = sessions?.find((s) => s.isCurrent);
  const otherSessions = sessions?.filter((s) => !s.isCurrent) || [];
  const mobileSessions = otherSessions.filter((s) => isMobileDeviceLabel(s.device));
  const desktopSessions = otherSessions.filter((s) => !isMobileDeviceLabel(s.device));
  const shownDesktop = showAllSessions ? desktopSessions : desktopSessions.slice(0, SESSION_PREVIEW);
  const shownMobile = showAllSessions ? mobileSessions : mobileSessions.slice(0, SESSION_PREVIEW);

  const revokeSession = useMutation({
    mutationFn: async (sessionId: string) => {
      await api.delete(`/auth/sessions/${sessionId}`);
    },
    onSuccess: () => {
      toast.success('Device signed out');
      queryClient.invalidateQueries({ queryKey: ['sessions'] });
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.error || 'Failed to revoke session');
    },
  });

  const revokeOthers = useMutation({
    mutationFn: async (payload: { password?: string; confirm?: string }) => {
      await api.delete('/auth/sessions/others', { data: payload });
    },
    onSuccess: () => {
      toast.success('All other devices signed out');
      setRevokePasswordOpen(false);
      setRevokePassword('');
      queryClient.invalidateQueries({ queryKey: ['sessions'] });
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.error || 'Failed to revoke sessions');
    },
  });

  const confirmRevokeOthers = (e: React.FormEvent) => {
    e.preventDefault();
    if (hasPassword) {
      if (!revokePassword.trim()) return;
      revokeOthers.mutate({ password: revokePassword });
      return;
    }
    revokeOthers.mutate({ confirm: 'REVOKE' });
  };

  const handleSendResetOtp = async () => {
    setSendingResetOtp(true);
    setResetOtpError(null);
    try {
      const res = await api.post('/auth/reset-data/send-otp');
      setResetChallengeToken(res.data.challengeToken);
      setResetOtpSentTo(res.data.maskedEmail || user?.email || 'your email');
      setResetOtp('');
      toast.success(res.data.message || 'Verification code sent to your email');
    } catch (error: any) {
      const msg = error?.response?.data?.error || 'Could not send verification code';
      setResetOtpError(msg);
      toast.error(msg);
    } finally {
      setSendingResetOtp(false);
    }
  };

  const handleResetData = async () => {
    if (resetConfirmText.trim().toUpperCase() !== 'RESET') return;
    if (resetAuthMethod === 'password') {
      if (!resetPassword.trim()) {
        toast.error('Enter your current password to confirm');
        return;
      }
    } else if (!resetChallengeToken || resetOtp.replace(/\s+/g, '').length !== 6) {
      toast.error('Enter the 6-digit verification code sent to your email');
      return;
    }

    try {
      await resetData.mutateAsync(
        resetAuthMethod === 'password'
          ? { password: resetPassword }
          : { otp: resetOtp.replace(/\s+/g, ''), challengeToken: resetChallengeToken! },
      );
      toast.success('All financial data has been reset');
      setResetConfirmText('');
      setResetPassword('');
      setResetOtp('');
      setResetChallengeToken(null);
      setResetOtpSentTo(null);
      setResetOtpError(null);
      setResetDialogOpen(false);
    } catch (error: any) {
      toast.error(error?.response?.data?.error || 'Failed to reset data');
    }
  };

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editName.trim()) {
      toast.error('Name cannot be empty');
      return;
    }
    setUpdateProfileLoading(true);
    try {
      await api.put('/auth/me', { name: editName.trim() });
      await Promise.all([
        refreshUser(),
        queryClient.invalidateQueries({ queryKey: ['auth-me'] }),
      ]);
      toast.success('Profile updated');
      setEditNameOpen(false);
    } catch (error: any) {
      toast.error(error?.response?.data?.error || 'Failed to update profile');
    } finally {
      setUpdateProfileLoading(false);
    }
  };

  const billingQuery = useBillingStatus(Boolean(user));
  const startSubscription = useStartRazorpaySubscription();
  const cancelSubscription = useCancelRazorpaySubscription();
  const createOrder = useCreateRazorpayOrder();
  const verifyPayment = useVerifyRazorpayPayment();
  const verifySubscription = useVerifyRazorpaySubscription();
  const billing = billingQuery.data;

  const handleStandardCheckout = async () => {
    try {
      const loaded = await loadRazorpayCheckoutScript();
      if (!loaded || !window.Razorpay) {
        toast.error('Could not load Razorpay checkout. Check your connection and try again.');
        return;
      }
      const amountPaise = (billing?.priceInr ?? 89) * 100;
      const order = await createOrder.mutateAsync({ amount: amountPaise, currency: 'INR' });
      const key = import.meta.env.VITE_RAZORPAY_KEY_ID || order.key_id;
      const rzp = new window.Razorpay({
        key,
        amount: order.amount,
        currency: order.currency,
        name: 'fynd.money',
        description: 'Cloud Mode (30 days)',
        order_id: order.order_id,
        prefill: {
          name: user?.name ?? undefined,
          email: user?.email ?? undefined,
        },
        theme: { color: '#C8783A' },
        handler: async (response) => {
          try {
            if (!response.razorpay_order_id) {
              toast.error('Payment response missing order ID. Contact support if charged.');
              return;
            }
            await verifyPayment.mutateAsync({
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            });
            toast.success('Payment verified! Cloud Mode is active for 30 days.');
            void billingQuery.refetch();
          } catch (err) {
            toast.error(extractServerError(err, 'Payment verification failed. Contact support if charged.').message);
          }
        },
        modal: {
          ondismiss: () => {
            toast.info('Payment cancelled.');
          },
        },
      });
      rzp.on('payment.failed', (failure) => {
        toast.error(failure?.error?.description || 'Payment failed. Please try another method.');
      });
      rzp.open();
    } catch (error) {
      toast.error(extractServerError(error, 'Could not start checkout').message);
    }
  };

  const handleSubscribeWeb = async () => {
    try {
      const res = await startSubscription.mutateAsync();
      const loaded = await loadRazorpayCheckoutScript();
      if (loaded && window.Razorpay && res.subscriptionId) {
        const key = import.meta.env.VITE_RAZORPAY_KEY_ID || res.keyId;
        const rzp = new window.Razorpay({
          key,
          subscription_id: res.subscriptionId,
          name: 'fynd.money',
          description: `Cloud Mode (₹${billing?.priceInr ?? 89}/month auto-renew)`,
          prefill: {
            name: user?.name ?? undefined,
            email: user?.email ?? undefined,
          },
          theme: { color: '#C8783A' },
          handler: async (response) => {
            try {
              if (response.razorpay_subscription_id && response.razorpay_payment_id && response.razorpay_signature) {
                await verifySubscription.mutateAsync({
                  razorpay_payment_id: response.razorpay_payment_id,
                  razorpay_subscription_id: response.razorpay_subscription_id,
                  razorpay_signature: response.razorpay_signature,
                });
                toast.success('Subscription active! Cloud Mode renews monthly until you cancel.');
              } else {
                toast.info('Payment received. Refreshing subscription status...');
              }
              void billingQuery.refetch();
            } catch (err) {
              toast.error(extractServerError(err, 'Subscription verification failed. Contact support if charged.').message);
            }
          },
          modal: {
            ondismiss: () => {
              toast.info('Subscription checkout cancelled.');
            },
          },
        });
        rzp.on('payment.failed', (failure) => {
          toast.error(failure?.error?.description || 'Subscription payment failed. Please try another method.');
        });
        rzp.open();
        return;
      }
      if (res.shortUrl) {
        window.open(res.shortUrl, '_blank', 'noopener,noreferrer');
        toast.info(`Complete your ₹${billing?.priceInr ?? 89}/month subscription in the Razorpay checkout tab.`);
      } else {
        toast.info('Subscription created. Refresh after completing payment.');
      }
      void billingQuery.refetch();
    } catch (error) {
      toast.error(extractServerError(error, 'Could not start subscription').message);
    }
  };

  const handleCancelSubscription = async () => {
    if (!window.confirm('Cancel your Cloud Mode subscription at the end of the current billing period? You can still view, export, or switch to Local Mode anytime.')) {
      return;
    }
    try {
      await cancelSubscription.mutateAsync();
      toast.success('Subscription set to cancel at the end of the current billing cycle.');
      void billingQuery.refetch();
    } catch (error) {
      toast.error(extractServerError(error, 'Could not cancel subscription').message);
    }
  };

  const handleUpdateTimezone = async (nextTimezone: string) => {
    const trimmed = nextTimezone.trim();
    if (!trimmed || trimmed === currentTimezone) return;
    setTimezoneSaving(true);
    try {
      await api.put('/auth/me', { timezone: trimmed });
      await Promise.all([
        refreshUser(),
        queryClient.invalidateQueries({ queryKey: ['auth-me'] }),
      ]);
      toast.success(`Timezone set to ${trimmed}`);
    } catch (error: any) {
      toast.error(error?.response?.data?.error || 'Failed to update timezone');
    } finally {
      setTimezoneSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      toast.error('Password must be at least 8 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("Passwords don't match");
      return;
    }
    setPasswordLoading(true);
    try {
      await api.post('/auth/set-password', hasPassword ? { currentPassword, newPassword } : { newPassword });
      toast.success(hasPassword ? 'Password updated successfully' : 'Password created successfully');
      queryClient.invalidateQueries({ queryKey: ['auth-me'] });
      setPasswordOpen(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (error: any) {
      toast.error(error?.response?.data?.error || 'Failed to update password');
    } finally {
      setPasswordLoading(false);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const response = await api.get('/user/export', { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `fynd_money_backup_${new Date().toISOString().split('T')[0]}.json`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      toast.success('Backup downloaded');
    } catch {
      toast.error('Failed to export data');
    } finally {
      setExporting(false);
    }
  };

  const confirmImport = async () => {
    if (!pendingImportFile) return;
    const file = pendingImportFile;
    setImporting(true);
    const toastId = toast.loading('Importing backup...');
    try {
      const formData = new FormData();
      formData.append('file', file);
      await api.post('/user/import', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      await queryClient.invalidateQueries();
      toast.success('Data imported successfully', { id: toastId });
      setPendingImportFile(null);
    } catch (error: any) {
      toast.error(error?.response?.data?.error || 'Failed to import data', { id: toastId });
    } finally {
      setImporting(false);
    }
  };

  const handleSendDeleteOtp = async () => {
    setSendingDeleteOtp(true);
    setDeleteOtpError(null);
    try {
      const res = await api.post('/auth/delete-account/send-otp');
      setDeleteChallengeToken(res.data.challengeToken);
      setDeleteOtpSentTo(res.data.maskedEmail || user?.email || 'your email');
      setDeleteOtp('');
      toast.success(res.data.message || 'Verification code sent to your email');
    } catch (error: any) {
      const msg = error?.response?.data?.error || 'Could not send verification code';
      setDeleteOtpError(msg);
      toast.error(msg);
    } finally {
      setSendingDeleteOtp(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmText.trim().toUpperCase() !== 'DELETE') return;
    if (deleteAuthMethod === 'password') {
      if (!deletePassword.trim()) {
        toast.error('Enter your current password to confirm');
        return;
      }
    } else if (!deleteChallengeToken || deleteOtp.replace(/\s+/g, '').length !== 6) {
      toast.error('Enter the 6-digit verification code sent to your email');
      return;
    }

    setDeletingAccount(true);
    try {
      await api.delete('/auth/delete-account', {
        data:
          deleteAuthMethod === 'password'
            ? { password: deletePassword }
            : {
                otp: deleteOtp.replace(/\s+/g, ''),
                challengeToken: deleteChallengeToken,
              },
      });
      toast.success('Account deleted permanently');
      setDeleteDialogOpen(false);
      await logout({ clearLocalCache: true, skipServerLogout: true });
    } catch (error: any) {
      toast.error(error?.response?.data?.error || 'Failed to delete account');
    } finally {
      setDeletingAccount(false);
    }
  };

  if (!user) {
    return (
      <Card>
        <CardContent className="p-6">
          <div className="flex items-center space-x-4">
            <Skeleton className="h-16 w-16 rounded-full" />
            <div className="space-y-2">
              <Skeleton className="h-5 w-[220px]" />
              <Skeleton className="h-4 w-[180px]" />
            </div>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Profile Hero Banner */}
      <div className="relative overflow-hidden rounded-panel border border-border bg-card p-6 shadow-panel">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-primary/10 blur-3xl"
        />
        <div className="relative flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
          <div className="flex items-start gap-4 sm:items-center sm:gap-5">
            <Avatar className="h-16 w-16 shrink-0 border-2 border-primary/30 bg-primary-soft shadow-xs">
              <AvatarFallback className="bg-primary-soft font-mono text-lg font-semibold text-primary-strong">
                {getInitials(user.name)}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-xl font-semibold tracking-[-0.02em] text-foreground">
                  {user.name || 'User'}
                </h2>
                <Dialog open={editNameOpen} onOpenChange={setEditNameOpen}>
                  <DialogTrigger asChild>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-9 gap-1.5 rounded-full px-3 text-xs text-muted-foreground hover:text-primary"
                      onClick={() => setEditName(user.name || '')}
                      aria-label="Edit display name"
                    >
                      <Pencil className="h-3 w-3" />
                      Edit
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Edit display name</DialogTitle>
                      <DialogDescription>This name appears on your dashboard and shared groups.</DialogDescription>
                    </DialogHeader>
                    <form onSubmit={handleUpdateProfile} className="space-y-4">
                      <div className="space-y-2">
                        <Label htmlFor="name">Display Name</Label>
                        <Input
                          id="name"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          placeholder="e.g. Subin P S"
                          required
                          autoFocus
                        />
                      </div>
                      <DialogFooter>
                        <Button type="button" variant="ghost" onClick={() => setEditNameOpen(false)}>
                          Cancel
                        </Button>
                        <Button type="submit" disabled={updateProfileLoading}>
                          {updateProfileLoading ? 'Saving...' : 'Save changes'}
                        </Button>
                      </DialogFooter>
                    </form>
                  </DialogContent>
                </Dialog>
              </div>

              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Mail className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{user.email}</span>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Badge variant="outline" className="border-success/30 bg-success/10 px-2.5 py-0.5 text-success">
                  <CheckCircle2 className="mr-1 h-3 w-3" />
                  Verified
                </Badge>
                <button
                  type="button"
                  onClick={() => setActiveTab('workspace')}
                  className="inline-flex min-h-9 items-center gap-1 rounded-full border border-border bg-surface px-3 py-0.5 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                >
                  <LayoutGrid className="h-3 w-3 text-primary" />
                  {countEnabledWebModules(workspacePrefs)}/{WEB_MODULES_META.length} modules
                </button>
                <button
                  type="button"
                  onClick={() => togglePrivacy(!privacyMode)}
                  className={`inline-flex min-h-9 items-center gap-1 rounded-full border px-3 py-0.5 text-xs font-medium transition-colors ${
                    privacyMode
                      ? 'border-primary/40 bg-primary-soft text-primary-strong'
                      : 'border-border bg-surface text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {privacyMode ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                  {privacyMode ? 'Balances hidden' : 'Privacy mode'}
                </button>
                {googleConnected && (
                  <Badge variant="outline" className="border-primary/30 bg-primary/5 px-2.5 py-0.5 text-primary">
                    Google Linked
                  </Badge>
                )}
                {!hasPassword && (
                  <Badge variant="outline" className="border-warning/30 bg-warning/10 px-2.5 py-0.5 text-warning">
                    No password set
                  </Badge>
                )}
                {joinedLabel && (
                  <span className="text-xs text-muted-foreground">Member since {joinedLabel}</span>
                )}
              </div>
            </div>
          </div>

          {/* Quick Actions & Summary */}
          <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-end">
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={handleExport}
                disabled={exporting}
              >
                {exporting ? <SparkBars size="xs" bars={3} /> : <Download className="h-3.5 w-3.5" />}
                Backup
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="gap-1.5 text-muted-foreground hover:text-foreground"
                onClick={() => void logout()}
              >
                <LogOut className="h-3.5 w-3.5" />
                Log out
              </Button>
            </div>
            {sessions && !sessionsError && (
              <button
                type="button"
                onClick={() => setActiveTab('account')}
                className="inline-flex min-h-9 items-center text-xs text-muted-foreground transition-colors hover:text-primary"
              >
                {sessions.length} active {sessions.length === 1 ? 'session' : 'sessions'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div ref={sectionTabsRef}>
      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as 'workspace' | 'appearance' | 'account' | 'data')}
        className="space-y-6"
      >
        <TabsList className="grid h-auto w-full grid-cols-2 gap-1 rounded-panel border border-border bg-surface p-1 sm:grid-cols-4">
          <TabsTrigger value="workspace" className="gap-2 rounded-control py-2.5 text-xs sm:text-sm">
            <SlidersHorizontal className="h-4 w-4" />
            <span>Workspace</span>
          </TabsTrigger>
          <TabsTrigger value="appearance" className="gap-2 rounded-control py-2.5 text-xs sm:text-sm">
            <Palette className="h-4 w-4" />
            <span>Appearance</span>
          </TabsTrigger>
          <TabsTrigger value="account" className="gap-2 rounded-control py-2.5 text-xs sm:text-sm">
            <Shield className="h-4 w-4" />
            <span>Account</span>
          </TabsTrigger>
          <TabsTrigger value="data" className="gap-2 rounded-control py-2.5 text-xs sm:text-sm">
            <Database className="h-4 w-4" />
            <span>Backup &amp; reset</span>
          </TabsTrigger>
        </TabsList>

        {/* TAB 0: WORKSPACE & MODULES */}
        <TabsContent value="workspace" className="space-y-5">
          <Card className="border-border shadow-panel">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base font-semibold">
                    <LayoutGrid className="h-4 w-4 text-primary" />
                    Workspace & Active Modules
                  </CardTitle>
                  <CardDescription>
                    Hide features you don&apos;t use to keep your sidebar, search, and fynd.money workspace clean and focused.
                  </CardDescription>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    onClick={() => applyWorkspacePreset('essential')}
                  >
                    Simple Essentials
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    onClick={() => applyWorkspacePreset('everyday')}
                  >
                    Everyday
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    onClick={() => applyWorkspacePreset('complete')}
                  >
                    All Features
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              {WEB_MODULES_META.map((mod) => {
                const enabled = workspacePrefs.modules[mod.id] !== false;
                return (
                  <div
                    key={mod.id}
                    className={`flex items-start justify-between gap-3 rounded-xl border p-3.5 transition-colors ${
                      enabled
                        ? 'border-primary/25 bg-primary/[0.03]'
                        : 'border-border bg-surface/50 opacity-80'
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-medium text-foreground">{mod.label}</p>
                      <p className="text-xs text-muted-foreground">{mod.description}</p>
                    </div>
                    <Switch
                      checked={enabled}
                      onCheckedChange={(val) => toggleModule(mod.id, val)}
                      aria-label={`Toggle ${mod.label}`}
                    />
                  </div>
                );
              })}
            </CardContent>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            <Card className="border-border shadow-panel">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base font-semibold">
                  <Bot className="h-4 w-4 text-primary" />
                  Quick Controls & Privacy
                </CardTitle>
                <CardDescription>
                  Tailor floating shortcuts and balance visibility across your browser session.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface/60 p-3.5">
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium text-foreground">Floating fynd.money AI button</p>
                    <p className="text-xs text-muted-foreground">
                      Show quick-open AI drawer button in the bottom-right corner across pages.
                    </p>
                  </div>
                  <Switch
                    checked={workspacePrefs.showFloatingAi}
                    disabled={!workspacePrefs.modules.ai}
                    onCheckedChange={(val) => updateWorkspace({ ...workspacePrefs, showFloatingAi: val })}
                    aria-label="Toggle floating AI button"
                  />
                </div>

                <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface/60 p-3.5">
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium text-foreground">Privacy mode (blur amounts)</p>
                    <p className="text-xs text-muted-foreground">
                      Blurs rupee totals on screen until hovered - handy when screen sharing.
                    </p>
                  </div>
                  <Switch
                    checked={privacyMode}
                    onCheckedChange={togglePrivacy}
                    aria-label="Toggle privacy mode"
                  />
                </div>
              </CardContent>
            </Card>

            <Card className="border-border shadow-panel">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base font-semibold">
                  <LayoutDashboard className="h-4 w-4 text-primary" />
                  Where fynd.money opens
                </CardTitle>
                <CardDescription>Default landing screen after sign-in.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-2 sm:grid-cols-2">
                {[
                  { id: 'overview', label: 'Overview', hint: 'Net worth & monthly pulse' },
                  { id: 'transactions', label: 'Transactions', hint: 'Full ledger & drafts' },
                  { id: 'income-expense', label: 'Income & Expenses', hint: 'Cash in vs out' },
                  { id: 'budgets', label: 'Budgets', hint: 'Monthly targets' },
                  { id: 'shared', label: 'Shared Splits', hint: 'Groups & settlements' },
                  { id: 'ai-agent', label: 'fynd.money AI', hint: 'Chat & memories' },
                ].map((option) => {
                  const selected = landing === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => chooseLanding(option.id)}
                      aria-pressed={selected}
                      className={`flex min-h-[44px] items-center justify-between gap-2 rounded-control border px-3 py-2 text-left transition-colors ${
                        selected
                          ? 'border-primary/40 bg-primary/5'
                          : 'border-border bg-surface/60 hover:border-border-strong'
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-small font-medium text-foreground">{option.label}</span>
                        <span className="block truncate text-[11px] text-muted-foreground">{option.hint}</span>
                      </span>
                      {selected && <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />}
                    </button>
                  );
                })}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* TAB 1: ACCOUNT & DEVICES */}
        <TabsContent value="account" className="space-y-6">
          {/* Plan & Billing Card */}
          <Card className="border-border shadow-panel">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base font-semibold">
                  <Sparkles className="h-4 w-4 text-primary" />
                  Plan &amp; Billing
                </CardTitle>
                {billing ? (
                  <Badge variant={billing.status === 'EXPIRED' ? 'destructive' : billing.status === 'TRIAL' ? 'secondary' : 'outline'}>
                    {!billing.billingEnabled
                      ? 'Self-hosted · Free'
                      : billing.status === 'EXEMPT'
                        ? 'Exempt'
                        : billing.status === 'ACTIVE'
                          ? 'Cloud Active'
                          : billing.status === 'PAST_DUE'
                            ? 'Past due'
                            : billing.status === 'TRIAL'
                              ? `Trial · ${billing.trialDaysLeft}d left`
                              : 'Trial expired'}
                  </Badge>
                ) : null}
              </div>
              <CardDescription>
                {!billing || !billing.billingEnabled
                  ? 'Self-hosted instances are always free with no trial or paywall.'
                  : billing.status === 'EXEMPT'
                    ? 'This account has exempt Cloud Mode access.'
                    : billing.status === 'ACTIVE'
                      ? `Cloud Mode (₹${billing.priceInr}/month) is active.${billing.currentPeriodEnd ? ` Current period ends ${new Date(billing.currentPeriodEnd).toLocaleDateString()}.` : ''}`
                      : billing.status === 'TRIAL'
                        ? `Your ${billing.trialDays}-day free Cloud Mode trial ends in ${billing.trialDaysLeft} ${billing.trialDaysLeft === 1 ? 'day' : 'days'}. After that, Cloud Mode is ₹${billing.priceInr}/month.`
                        : billing.status === 'PAST_DUE'
                          ? 'Your latest payment is pending. Update your payment method to keep Cloud Mode active.'
                          : `Your ${billing.trialDays}-day free trial has ended. You can still read and export your data, or subscribe for ₹${billing.priceInr}/month to continue syncing.`}
              </CardDescription>
            </CardHeader>
            {billing?.billingEnabled && billing.status !== 'EXEMPT' ? (
              <CardContent className="flex flex-wrap items-center gap-2">
                {billing.status !== 'ACTIVE' ? (
                  billing.canSubscribeWeb ? (
                    <Button
                      size="sm"
                      disabled={startSubscription.isPending || verifySubscription.isPending}
                      onClick={() => void handleSubscribeWeb()}
                    >
                      {startSubscription.isPending
                        ? 'Opening checkout...'
                        : verifySubscription.isPending
                          ? 'Verifying...'
                          : `Subscribe ₹${billing.priceInr}/mo (Auto-renew)`}
                    </Button>
                  ) : billing.canPayOneTimeWeb ? (
                    <Button
                      size="sm"
                      disabled={createOrder.isPending || verifyPayment.isPending}
                      onClick={() => void handleStandardCheckout()}
                    >
                      {createOrder.isPending
                        ? 'Starting checkout...'
                        : verifyPayment.isPending
                          ? 'Verifying...'
                          : `Pay ₹${billing.priceInr} (30 days)`}
                    </Button>
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      Online checkout is not configured yet on this server.
                    </span>
                  )
                ) : billing.provider === 'RAZORPAY' ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={cancelSubscription.isPending}
                    onClick={() => void handleCancelSubscription()}
                  >
                    {cancelSubscription.isPending ? 'Cancelling...' : 'Cancel subscription'}
                  </Button>
                ) : null}
                <span className="text-xs text-muted-foreground">
                  Local Mode on Android is always free.
                </span>
              </CardContent>
            ) : null}
          </Card>

          {/* Timezone Card */}
          <Card className="border-border shadow-panel">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base font-semibold">
                <Globe className="h-4 w-4 text-primary" />
                Timezone
              </CardTitle>
              <CardDescription>
                Keeps dates consistent across web, phone, and AI entries so &quot;today&quot; always matches your local time.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1 space-y-1">
                <Label htmlFor="profile-timezone" className="text-xs text-muted-foreground">
                  Account timezone
                </Label>
                <select
                  id="profile-timezone"
                  value={currentTimezone}
                  disabled={timezoneSaving}
                  onChange={(e) => void handleUpdateTimezone(e.target.value)}
                  className="h-9 w-full max-w-md rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs focus:border-primary focus:outline-none disabled:opacity-60"
                >
                  {timezoneOptions.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
              </div>
              {deviceTimezone !== currentTimezone && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={timezoneSaving}
                  onClick={() => void handleUpdateTimezone(deviceTimezone)}
                  className="shrink-0 sm:self-end"
                >
                  {timezoneSaving ? 'Updating...' : `Use device (${deviceTimezone})`}
                </Button>
              )}
            </CardContent>
          </Card>

          {/* Authentication Card */}
          <Card className="border-border shadow-panel">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base font-semibold">
                <KeyRound className="h-4 w-4 text-primary" />
                Sign-in & Authentication
              </CardTitle>
              <CardDescription>Manage how you unlock your fynd.money books.</CardDescription>
            </CardHeader>
            <CardContent className="divide-y divide-border/70">
              <div className="flex flex-col justify-between gap-3 py-3 sm:flex-row sm:items-center">
                <div className="space-y-0.5">
                  <p className="text-sm font-medium text-foreground">Password</p>
                  <p className="text-xs text-muted-foreground">
                    {hasPassword
                      ? 'Email & password sign-in is active on this account.'
                      : 'Signed up with Google. Add a password to sign in with email too.'}
                  </p>
                </div>
                <Dialog open={passwordOpen} onOpenChange={setPasswordOpen}>
                  <DialogTrigger asChild>
                    <Button variant={hasPassword ? 'outline' : 'default'} size="sm">
                      {hasPassword ? 'Change password' : 'Create password'}
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>{hasPassword ? 'Change Password' : 'Create Password'}</DialogTitle>
                      <DialogDescription>
                        {hasPassword
                          ? 'Enter your current password and choose a new one (min 8 characters).'
                          : 'Create a password so you can sign in with email and password as well as Google.'}
                      </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={handleChangePassword} className="space-y-4">
                      {hasPassword && (
                        <div className="space-y-2">
                          <Label htmlFor="current">Current Password</Label>
                          <Input
                            id="current"
                            type="password"
                            value={currentPassword}
                            onChange={(e) => setCurrentPassword(e.target.value)}
                            required
                          />
                        </div>
                      )}
                      <div className="space-y-2">
                        <Label htmlFor="new">{hasPassword ? 'New Password' : 'Password'}</Label>
                        <Input
                          id="new"
                          type="password"
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          required
                          minLength={8}
                          maxLength={72}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="confirm">Confirm Password</Label>
                        <Input
                          id="confirm"
                          type="password"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          required
                          minLength={8}
                          maxLength={72}
                        />
                      </div>
                      <DialogFooter>
                        <Button type="button" variant="ghost" onClick={() => setPasswordOpen(false)}>
                          Cancel
                        </Button>
                        <Button type="submit" disabled={passwordLoading}>
                          {passwordLoading ? 'Saving...' : hasPassword ? 'Update password' : 'Create password'}
                        </Button>
                      </DialogFooter>
                    </form>
                  </DialogContent>
                </Dialog>
              </div>

              <div className="flex flex-col justify-between gap-3 pt-3 sm:flex-row sm:items-center">
                <div className="space-y-0.5">
                  <p className="text-sm font-medium text-foreground">Google Sign-In</p>
                  <p className="text-xs text-muted-foreground">
                    {googleConnected
                      ? 'Your Google account is linked to this profile.'
                      : 'Sign in using the same email address with Google anytime to link automatically.'}
                  </p>
                </div>
                <Badge
                  variant="outline"
                  className={
                    googleConnected
                      ? 'w-fit border-success/30 bg-success/10 text-success'
                      : 'w-fit border-border bg-surface text-muted-foreground'
                  }
                >
                  {googleConnected ? 'Connected' : 'Not linked'}
                </Badge>
              </div>
            </CardContent>
          </Card>

          {/* Active Sessions Card */}
          <Card className="border-border shadow-panel">
            <CardHeader className="pb-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base font-semibold">
                    <Smartphone className="h-4 w-4 text-primary" />
                    Active Devices & Sessions
                  </CardTitle>
                  <CardDescription>
                    Devices signed in to your account. Revoke anything you don&apos;t recognise.
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => void refetchSessions()}
                    disabled={sessionsFetching}
                    aria-label="Refresh sessions"
                  >
                    <RefreshCw className={`h-4 w-4 ${sessionsFetching ? 'animate-spin' : ''}`} />
                  </Button>
                  {otherSessions.length > 0 && (
                    <Dialog open={revokePasswordOpen} onOpenChange={setRevokePasswordOpen}>
                      <DialogTrigger asChild>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setRevokePassword('');
                            setRevokePasswordOpen(true);
                          }}
                          className="border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"
                        >
                          Sign out others
                        </Button>
                      </DialogTrigger>
                      <DialogContent>
                        <DialogHeader>
                          <DialogTitle>Sign out all other devices?</DialogTitle>
                          <DialogDescription>
                            {hasPassword
                              ? 'Enter your password to revoke access on all other web and mobile sessions.'
                              : 'This will immediately log out all other web and mobile devices while keeping this session active.'}
                          </DialogDescription>
                        </DialogHeader>
                        <form onSubmit={confirmRevokeOthers} className="space-y-4">
                          {hasPassword && (
                            <div className="space-y-2">
                              <Label htmlFor="revoke-password">Password</Label>
                              <Input
                                id="revoke-password"
                                type="password"
                                value={revokePassword}
                                onChange={(e) => setRevokePassword(e.target.value)}
                                required
                                autoFocus
                              />
                            </div>
                          )}
                          <DialogFooter>
                            <Button type="button" variant="ghost" onClick={() => setRevokePasswordOpen(false)}>
                              Cancel
                            </Button>
                            <Button type="submit" variant="destructive" disabled={revokeOthers.isPending}>
                              {revokeOthers.isPending ? 'Signing out...' : 'Sign out other devices'}
                            </Button>
                          </DialogFooter>
                        </form>
                      </DialogContent>
                    </Dialog>
                  )}
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-5">
              {sessionsLoading ? (
                <div className="space-y-3">
                  <Skeleton className="h-20 w-full rounded-xl" />
                  <Skeleton className="h-16 w-full rounded-xl" />
                </div>
              ) : sessionsError ? (
                <div className="flex flex-col items-center gap-2 py-4 text-center">
                  <p className="text-sm text-destructive">Could not load active sessions.</p>
                  <Button type="button" variant="outline" size="sm" onClick={() => void refetchSessions()}>
                    Retry
                  </Button>
                </div>
              ) : !sessions || sessions.length === 0 ? (
                <p className="py-4 text-center text-sm text-muted-foreground">No active session records found.</p>
              ) : (
                <>
                  {currentSession && (
                    <div className="space-y-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Current Device
                      </p>
                      <div className="flex items-center justify-between gap-4 rounded-xl border border-primary/25 bg-primary/5 p-4">
                        <div className="flex min-w-0 items-center gap-3.5">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
                            {isMobileDeviceLabel(currentSession.device) ? (
                              <Smartphone className="h-5 w-5" />
                            ) : (
                              <Laptop className="h-5 w-5" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="truncate font-semibold text-foreground">
                                {currentSession.device || 'Web Browser'}
                              </p>
                              <Badge className="bg-primary-solid text-primary-foreground hover:bg-primary-solid">
                                This device
                              </Badge>
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                              <Globe className="h-3 w-3 shrink-0" />
                              <span className="font-mono">{formatCleanIp(currentSession.ip)}</span>
                              <span>·</span>
                              <span className="font-medium text-success">Active now</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {desktopSessions.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Web & Desktop ({desktopSessions.length})
                      </p>
                      <div className="space-y-2">
                        {shownDesktop.map((session) => (
                          <SessionRow
                            key={session.id}
                            session={session}
                            isMobile={false}
                            isPending={revokeSession.isPending && revokeSession.variables === session.id}
                            onRevoke={() => revokeSession.mutate(session.id)}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {mobileSessions.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Mobile Devices ({mobileSessions.length})
                      </p>
                      <div className="space-y-2">
                        {shownMobile.map((session) => (
                          <SessionRow
                            key={session.id}
                            session={session}
                            isMobile
                            isPending={revokeSession.isPending && revokeSession.variables === session.id}
                            onRevoke={() => revokeSession.mutate(session.id)}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {otherSessions.length > SESSION_PREVIEW && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowAllSessions((v) => !v)}
                      aria-expanded={showAllSessions}
                      className="w-full text-muted-foreground"
                    >
                      {showAllSessions
                        ? 'Show fewer sessions'
                        : `Show all ${otherSessions.length} other sessions`}
                    </Button>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 2: APPEARANCE & PREFERENCES */}
        <TabsContent value="appearance" className="space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-foreground">Preferences &amp; visual style</h2>
            <PageHelpButton pageKey="profile" label="Account & appearance" />
          </div>

          <AppearanceSettings />

          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-panel border border-border bg-card p-5 shadow-panel">
              <div className="mb-4 flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-primary-strong">
                  <Type className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <h3 className="text-body font-semibold text-foreground">Text size &amp; layout density</h3>
                  <p className="text-caption text-muted-foreground">Tune readability and spacing across tables and cards.</p>
                </div>
              </div>

              <div className="space-y-4">
                <div>
                  <p className="eyebrow mb-2">Layout density</p>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { id: 'comfortable' as const, label: 'Comfortable', hint: 'Open spacing' },
                      { id: 'compact' as const, label: 'Compact', hint: 'More rows on screen' },
                    ].map((option) => {
                      const selected = density === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          onClick={() => chooseDensity(option.id)}
                          aria-pressed={selected}
                          className={`flex min-h-[44px] items-center justify-between gap-2 rounded-control border px-3 py-2 text-left transition-colors ${
                            selected
                              ? 'border-primary/40 bg-primary/5'
                              : 'border-border bg-surface/60 hover:border-border-strong'
                          }`}
                        >
                          <span className="min-w-0">
                            <span className="block text-small font-medium text-foreground">{option.label}</span>
                            <span className="block truncate text-[11px] text-muted-foreground">{option.hint}</span>
                          </span>
                          {selected && <Check className="h-4 w-4 shrink-0 text-primary" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <p className="eyebrow mb-2">Text size</p>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'small' as const, label: 'Small', hint: '15px base' },
                      { id: 'default' as const, label: 'Default', hint: '16px base' },
                      { id: 'large' as const, label: 'Large', hint: '17px base' },
                    ].map((option) => {
                      const selected = textSize === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          onClick={() => chooseTextSize(option.id)}
                          aria-pressed={selected}
                          className={`flex min-h-[44px] flex-col justify-center rounded-control border px-3 py-2 text-left transition-colors ${
                            selected
                              ? 'border-primary/40 bg-primary/5'
                              : 'border-border bg-surface/60 hover:border-border-strong'
                          }`}
                        >
                          <span className="text-small font-medium text-foreground">{option.label}</span>
                          <span className="text-[11px] text-muted-foreground">{option.hint}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-panel border border-border bg-card p-5 shadow-panel">
              <div>
                <div className="mb-4 flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-primary-strong">
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="text-body font-semibold text-foreground">Motion & overview layout</h3>
                    <p className="text-caption text-muted-foreground">Calmer animations and custom card arrangement.</p>
                  </div>
                </div>

                <div className="grid gap-2" role="group" aria-label="Motion">
                  {[
                    { id: 'system' as const, label: 'Follow device setting', hint: 'Use your OS reduced-motion preference' },
                    { id: 'reduced' as const, label: 'Reduce motion', hint: 'Disable panel and chart transitions' },
                  ].map((option) => {
                    const selected = motion === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => setMotion(option.id)}
                        aria-pressed={selected}
                        className={`flex min-h-[44px] items-center justify-between gap-3 rounded-control border px-3 py-2 text-left transition-colors duration-feedback ease-vault ${
                          selected ? 'border-primary/40 bg-primary/5' : 'border-border bg-surface/60 hover:border-border-strong'
                        }`}
                      >
                        <span className="min-w-0">
                          <span className="block text-small font-medium text-foreground">{option.label}</span>
                          <span className="block truncate text-caption text-muted-foreground">{option.hint}</span>
                        </span>
                        {selected && <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-4 space-y-2 border-t border-border/70 pt-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1.5"
                    onClick={() => setSetupWizardOpen(true)}
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    Guided ledger setup &amp; templates
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1.5"
                    onClick={() => {
                      requestOverviewCustomise();
                      onOpenOverview?.();
                    }}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                    Customise overview cards
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      try {
                        window.localStorage.removeItem(LAYOUT_STORAGE_KEY);
                      } catch {
                        /* storage disabled */
                      }
                      requestOverviewLayoutReset();
                      toast.success('Overview layout reset');
                    }}
                  >
                    Reset layout
                  </Button>
                </div>
                <p className="text-caption text-muted-foreground">
                  Layout choices are stored locally in this browser.
                </p>
              </div>
            </div>
          </div>
        </TabsContent>

        {/* TAB 3: DATA, BACKUP & DANGER ZONE */}
        <TabsContent value="data" className="space-y-6">
          {/* Receipt storage connections */}
          <StorageConnectionsCard />
          {/* Backup & Restore */}
          <Card className="border-border shadow-panel">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base font-semibold">
                <Database className="h-4 w-4 text-primary" />
                Backup & Restore
              </CardTitle>
              <CardDescription>
                Download your accounts, categories, and transactions as portable JSON or restore from a backup file.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={handleExport}
                disabled={exporting}
                className="flex items-start gap-3 rounded-xl border border-border bg-surface/60 p-4 text-left transition-colors hover:border-primary/40 hover:bg-primary/5 disabled:opacity-60"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary-strong">
                  {exporting ? <SparkBars size="xs" bars={3} /> : <Download className="h-5 w-5" />}
                </span>
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    {exporting ? 'Preparing backup...' : 'Download backup file'}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Saves all your accounts, categories, and transactions to your device.
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                disabled={importing}
                className="flex items-start gap-3 rounded-xl border border-border bg-surface/60 p-4 text-left transition-colors hover:border-primary/40 hover:bg-primary/5 disabled:opacity-60"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary-strong">
                  {importing ? <SparkBars size="xs" bars={3} /> : <Upload className="h-5 w-5" />}
                </span>
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    {importing ? 'Restoring backup...' : 'Restore from backup'}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Brings back accounts and transactions from a fynd.money backup file.
                  </p>
                </div>
              </button>
              <input
                ref={importInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) setPendingImportFile(file);
                }}
              />
            </CardContent>
          </Card>

          {/* Danger Zone */}
          <Card className="border-destructive/30 shadow-panel">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base font-semibold text-destructive">
                <AlertTriangle className="h-4 w-4" />
                Danger Zone
              </CardTitle>
              <CardDescription>
                Permanent actions. Export a JSON backup above before resetting or deleting.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-col justify-between gap-3 rounded-xl border border-destructive/20 bg-destructive/[0.03] p-4 sm:flex-row sm:items-center">
                <div className="space-y-0.5">
                  <p className="text-sm font-semibold text-foreground">Reset all financial data</p>
                  <p className="text-xs text-muted-foreground">
                    Wipes all accounts, transactions, budgets, goals, recurring rules, and shared groups. Your login stays active.
                  </p>
                </div>
                <Button
                  variant="outline"
                  className="shrink-0 border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"
                  onClick={() => {
                    setResetConfirmText('');
                    setResetPassword('');
                    setResetOtp('');
                    setResetChallengeToken(null);
                    setResetOtpSentTo(null);
                    setResetOtpError(null);
                    setResetAuthMethod(hasPassword ? 'password' : 'otp');
                    setResetDialogOpen(true);
                  }}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Reset Data
                </Button>
              </div>

              <div className="flex flex-col justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/[0.06] p-4 sm:flex-row sm:items-center">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-1.5">
                    <p className="text-sm font-semibold text-foreground">Delete account permanently</p>
                    <InfoButton
                      label={FIELD_HELP.accountDeletion.label}
                      summary={FIELD_HELP.accountDeletion.summary}
                      guideHref={FIELD_HELP.accountDeletion.guideHref}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Erases your profile, personal records, sessions, and caches while keeping shared groups intact for others.
                  </p>
                </div>
                <Button
                  variant="destructive"
                  className="shrink-0"
                  onClick={() => {
                    setDeleteConfirmText('');
                    setDeletePassword('');
                    setDeleteOtp('');
                    setDeleteChallengeToken(null);
                    setDeleteOtpSentTo(null);
                    setDeleteOtpError(null);
                    setDeleteAuthMethod(hasPassword ? 'password' : 'otp');
                    setDeleteDialogOpen(true);
                  }}
                >
                  Delete Account
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
      </div>

      {/* Import Confirmation Dialog */}
      <AlertDialog open={Boolean(pendingImportFile)} onOpenChange={(open) => !open && setPendingImportFile(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Import fynd.money backup?</AlertDialogTitle>
            <AlertDialogDescription>
              Importing <span className="font-medium text-foreground">{pendingImportFile?.name}</span> will create new
              accounts and transactions without checking for duplicates.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={importing}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); void confirmImport(); }} disabled={importing}>
              {importing ? 'Importing...' : 'Import Backup'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Reset Data Confirmation Dialog (Password or Email OTP) */}
      <AlertDialog open={resetDialogOpen} onOpenChange={setResetDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reset all financial data?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes all accounts, transactions, budgets, goals, recurring schedules, and shared split
              groups. Your user account and login stay intact.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-3 py-1">
            <SensitiveVerificationBlock
              idPrefix="reset"
              email={user.email}
              hasPassword={hasPassword}
              emailOtpAvailable={emailOtpAvailable}
              method={resetAuthMethod}
              onMethodChange={(next) => {
                setResetAuthMethod(next);
                setResetOtpError(null);
              }}
              password={resetPassword}
              onPasswordChange={setResetPassword}
              otp={resetOtp}
              onOtpChange={setResetOtp}
              challengeToken={resetChallengeToken}
              otpSentTo={resetOtpSentTo}
              otpError={resetOtpError}
              sendingOtp={sendingResetOtp}
              busy={resetData.isPending}
              onSendOtp={() => void handleSendResetOtp()}
            />

            <div className="space-y-1.5">
              <Label htmlFor="reset-confirm">Confirm reset</Label>
              <Input
                id="reset-confirm"
                value={resetConfirmText}
                onChange={(e) => setResetConfirmText(e.target.value)}
                placeholder="Type RESET to confirm"
                autoComplete="off"
                className="font-mono"
              />
            </div>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={resetData.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void handleResetData();
              }}
              disabled={
                resetData.isPending ||
                resetConfirmText.trim().toUpperCase() !== 'RESET' ||
                (resetAuthMethod === 'password'
                  ? !resetPassword.trim()
                  : !resetChallengeToken || resetOtp.length !== 6)
              }
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {resetData.isPending ? 'Resetting...' : 'Reset All Data'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Account Confirmation Dialog (Password or Email OTP) */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete your account permanently?</AlertDialogTitle>
            <AlertDialogDescription>
              This cannot be undone. Every record, session, and credential will be erased permanently. Verify with{' '}
              {hasPassword ? (emailOtpAvailable ? 'your password or an email OTP' : 'your password') : 'an email OTP'} and type{' '}
              <span className="font-mono font-semibold text-foreground">DELETE</span>.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-3 py-1">
            <SensitiveVerificationBlock
              idPrefix="delete"
              email={user.email}
              hasPassword={hasPassword}
              emailOtpAvailable={emailOtpAvailable}
              method={deleteAuthMethod}
              onMethodChange={(next) => {
                setDeleteAuthMethod(next);
                setDeleteOtpError(null);
              }}
              password={deletePassword}
              onPasswordChange={setDeletePassword}
              otp={deleteOtp}
              onOtpChange={setDeleteOtp}
              challengeToken={deleteChallengeToken}
              otpSentTo={deleteOtpSentTo}
              otpError={deleteOtpError}
              sendingOtp={sendingDeleteOtp}
              busy={deletingAccount}
              onSendOtp={() => void handleSendDeleteOtp()}
            />

            <div className="space-y-1.5">
              <Label htmlFor="delete-confirm">Confirm deletion</Label>
              <Input
                id="delete-confirm"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="Type DELETE to confirm"
                autoComplete="off"
                className="font-mono"
              />
            </div>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingAccount}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void handleDeleteAccount();
              }}
              disabled={
                deletingAccount ||
                deleteConfirmText.trim().toUpperCase() !== 'DELETE' ||
                (deleteAuthMethod === 'password'
                  ? !deletePassword.trim()
                  : !deleteChallengeToken || deleteOtp.length !== 6)
              }
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deletingAccount ? 'Deleting...' : 'Delete Forever'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <OnboardingWizard open={setupWizardOpen} onOpenChange={setSetupWizardOpen} />
    </div>
  );
}

function SensitiveVerificationBlock({
  idPrefix,
  email,
  hasPassword,
  emailOtpAvailable = true,
  method,
  onMethodChange,
  password,
  onPasswordChange,
  otp,
  onOtpChange,
  challengeToken,
  otpSentTo,
  otpError,
  sendingOtp,
  busy,
  onSendOtp,
}: {
  idPrefix: string;
  email: string;
  hasPassword: boolean;
  emailOtpAvailable?: boolean;
  method: 'password' | 'otp';
  onMethodChange: (next: 'password' | 'otp') => void;
  password: string;
  onPasswordChange: (value: string) => void;
  otp: string;
  onOtpChange: (value: string) => void;
  challengeToken: string | null;
  otpSentTo: string | null;
  otpError: string | null;
  sendingOtp: boolean;
  busy: boolean;
  onSendOtp: () => void;
}) {
  return (
    <div className="space-y-3">
      {hasPassword && emailOtpAvailable ? (
        <div className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-surface/60 p-1">
          <button
            type="button"
            onClick={() => onMethodChange('password')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              method === 'password'
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Password
          </button>
          <button
            type="button"
            onClick={() => onMethodChange('otp')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              method === 'otp'
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Email OTP
          </button>
        </div>
      ) : !hasPassword ? (
        <p className="rounded-lg border border-border bg-surface/60 px-3 py-2 text-xs text-muted-foreground">
          {emailOtpAvailable
            ? 'Signed in via Google with no password set. Verify via email OTP, or create a password in Account & Security.'
            : 'Email (SMTP) is not configured on this server. Create a password in Account & Security first to confirm this action.'}
        </p>
      ) : null}

      {(method === 'password' || !emailOtpAvailable) && hasPassword ? (
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-password`}>Current password</Label>
          <Input
            id={`${idPrefix}-password`}
            type="password"
            value={password}
            onChange={(e) => onPasswordChange(e.target.value)}
            placeholder="Enter your password"
            autoComplete="current-password"
          />
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface/60 p-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-foreground">
                {challengeToken ? `Code sent to ${otpSentTo || email}` : 'Email verification'}
              </p>
              <p className="text-[11px] text-muted-foreground">
                {challengeToken ? 'Expires in 10 minutes' : `Send a 6-digit OTP to ${email}`}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onSendOtp}
              disabled={sendingOtp || busy}
            >
              {sendingOtp ? (
                <>
                  <SparkBars size="xs" bars={3} className="mr-1.5" />
                  Sending...
                </>
              ) : challengeToken ? (
                'Resend OTP'
              ) : (
                'Send Email OTP'
              )}
            </Button>
          </div>

          {otpError && (
            <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {otpError}
            </p>
          )}

          {challengeToken && (
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}-otp`}>6-digit email verification code</Label>
              <Input
                id={`${idPrefix}-otp`}
                value={otp}
                onChange={(e) => onOtpChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="Enter 6-digit code"
                inputMode="numeric"
                maxLength={6}
                autoComplete="one-time-code"
                className="font-mono tracking-[0.25em]"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function SessionRow({
  session,
  isMobile,
  isPending,
  onRevoke,
}: {
  session: Session;
  isMobile: boolean;
  isPending: boolean;
  onRevoke: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-surface/40 p-3.5 transition-colors hover:border-border">
      <div className="flex min-w-0 items-center gap-3.5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-secondary text-muted-foreground">
          {isMobile ? <Smartphone className="h-4 w-4" /> : <Laptop className="h-4 w-4" />}
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-foreground">{session.device || 'Unknown Device'}</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Globe className="h-3 w-3 shrink-0" />
            <span className="font-mono">{formatCleanIp(session.ip)}</span>
            <span>·</span>
            <span>{formatDistanceToNow(new Date(session.lastActive))} ago</span>
          </div>
        </div>
      </div>
      <Button
        variant="ghost"
        size="sm"
        onClick={onRevoke}
        disabled={isPending}
        className="shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
      >
        {isPending ? <SparkBars size="xs" bars={3} /> : 'Revoke'}
      </Button>
    </div>
  );
}
