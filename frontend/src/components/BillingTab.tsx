import { useAuth } from '../context/AuthContext';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  AlertTriangle,
  Bot,
  Cable,
  Check,
  Cloud,
  CreditCard,
  Minus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Users,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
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

function formatDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function providerLabel(provider: string | null | undefined): string {
  if (!provider) return 'None';
  if (provider === 'GOOGLE_PLAY') return 'Google Play';
  if (provider === 'RAZORPAY') return 'Razorpay';
  return provider;
}

const FEATURES = [
  {
    icon: Cable,
    title: 'MCP connectivity',
    hint: 'Connect Claude, ChatGPT, and 24x7 agents directly to your books.',
    local: false,
    featured: true,
  },
  {
    icon: Bot,
    title: 'Record with your AI Agent',
    hint: 'Chat to log expenses, scan receipts, and auto-draft entries.',
    local: false,
    featured: true,
  },
  {
    icon: Cloud,
    title: 'Real-time cloud sync',
    hint: 'Web and Android stay live in sync with encrypted backups.',
    local: false,
  },
  {
    icon: Users,
    title: 'Shared goals & splits',
    hint: 'Save together and split group expenses without double-counting.',
    local: false,
  },
  {
    icon: Zap,
    title: '24x7 cloud schedules & email alerts',
    hint: 'Cloud-scheduled FinScript rules, bill reminders, and email digests.',
    local: false,
  },
  {
    icon: ShieldCheck,
    title: 'Double-entry ledger, exports & local rules',
    hint: 'Budgets, goals, reports, local FinScript, and JSON/CSV/XLSX export.',
    local: true,
  },
] as const;

export function BillingTab() {
  const { user } = useAuth();
  const billingQuery = useBillingStatus(Boolean(user));
  const startSubscription = useStartRazorpaySubscription();
  const cancelSubscription = useCancelRazorpaySubscription();
  const createOrder = useCreateRazorpayOrder();
  const verifyPayment = useVerifyRazorpayPayment();
  const verifySubscription = useVerifyRazorpaySubscription();
  const billing = billingQuery.data;

  const priceInr = billing?.priceInr ?? 89;
  const trialDays = billing?.trialDays ?? 30;
  const trialDaysLeft = billing?.trialDaysLeft ?? 0;
  const trialProgress = trialDays > 0 ? Math.max(6, Math.min(100, Math.round(((trialDays - trialDaysLeft) / trialDays) * 100))) : 0;
  const trialEndLabel = formatDate(billing?.trialEndsAt);
  const periodEndLabel = formatDate(billing?.currentPeriodEnd);

  const isHostedBilling = Boolean(billing?.billingEnabled);
  const isActive = billing?.status === 'ACTIVE';
  const isTrial = billing?.status === 'TRIAL';
  const isPastDue = billing?.status === 'PAST_DUE';
  const isExpired = billing?.status === 'EXPIRED';
  const isExempt = billing?.status === 'EXEMPT';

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
          description: `fynd Plus (₹${priceInr}/month auto-renew)`,
          prefill: { name: user?.name ?? undefined, email: user?.email ?? undefined },
          theme: { color: '#C8783A' },
          handler: async (response) => {
            try {
              if (response.razorpay_subscription_id && response.razorpay_payment_id && response.razorpay_signature) {
                await verifySubscription.mutateAsync({
                  razorpay_payment_id: response.razorpay_payment_id,
                  razorpay_subscription_id: response.razorpay_subscription_id,
                  razorpay_signature: response.razorpay_signature,
                });
                toast.success('Subscription active! fynd Plus renews monthly until you cancel.');
              } else {
                toast.info('Payment received. Refreshing subscription status...');
              }
              void billingQuery.refetch();
            } catch (err) {
              toast.error(extractServerError(err, 'Subscription verification failed. Contact support if charged.').message);
            }
          },
          modal: { ondismiss: () => toast.info('Subscription checkout cancelled.') },
        });
        rzp.on('payment.failed', (failure) => {
          toast.error(failure?.error?.description || 'Subscription payment failed. Please try another method.');
        });
        rzp.open();
        return;
      }
      if (res.shortUrl) {
        window.open(res.shortUrl, '_blank', 'noopener,noreferrer');
        toast.info(`Complete your ₹${priceInr}/month subscription in the Razorpay checkout tab.`);
      } else {
        toast.info('Subscription created. Refresh after completing payment.');
      }
      void billingQuery.refetch();
    } catch (error) {
      toast.error(extractServerError(error, 'Could not start subscription').message);
    }
  };

  const handleStandardCheckout = async () => {
    try {
      const loaded = await loadRazorpayCheckoutScript();
      if (!loaded || !window.Razorpay) {
        toast.error('Could not load Razorpay checkout. Check your connection and try again.');
        return;
      }
      const order = await createOrder.mutateAsync({ amount: priceInr * 100, currency: 'INR' });
      const key = import.meta.env.VITE_RAZORPAY_KEY_ID || order.key_id;
      const rzp = new window.Razorpay({
        key,
        amount: order.amount,
        currency: order.currency,
        name: 'fynd.money',
        description: 'fynd Plus (30 days)',
        order_id: order.order_id,
        prefill: { name: user?.name ?? undefined, email: user?.email ?? undefined },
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
            toast.success('Payment verified! fynd Plus is active for 30 days.');
            void billingQuery.refetch();
          } catch (err) {
            toast.error(extractServerError(err, 'Payment verification failed. Contact support if charged.').message);
          }
        },
        modal: { ondismiss: () => toast.info('Payment cancelled.') },
      });
      rzp.on('payment.failed', (failure) => {
        toast.error(failure?.error?.description || 'Payment failed. Please try another method.');
      });
      rzp.open();
    } catch (error) {
      toast.error(extractServerError(error, 'Could not start checkout').message);
    }
  };

  const handleCancelSubscription = async () => {
    if (!window.confirm('Cancel your fynd Plus subscription at the end of the current billing period? You can still view, export, or switch to Local Mode anytime.')) {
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

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
            Membership
          </p>
          <h2 className="mt-1 text-2xl font-semibold tracking-[-0.025em] text-foreground">
            Plan &amp; Billing
          </h2>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={billingQuery.isFetching}
          onClick={() => void billingQuery.refetch()}
          className="gap-1.5 text-muted-foreground"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${billingQuery.isFetching ? 'animate-spin' : ''}`} />
          Refresh status
        </Button>
      </div>

      {/* Main Two-Column Layout */}
      <div className="grid gap-6 lg:grid-cols-[1.35fr_0.95fr] lg:items-start">
        {/* Left: Membership Pass + Unlocked Features */}
        <div className="space-y-5">
          {/* Signature Membership Pass */}
          <div className="relative overflow-hidden rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/10 via-card to-card p-6 shadow-panel">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-20 -top-20 h-56 w-56 rounded-full bg-primary/15 blur-3xl"
            />
            <div className="relative space-y-5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      isExpired || isPastDue ? 'bg-destructive' : isTrial ? 'bg-primary' : 'bg-success'
                    }`}
                  />
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                    {!billing
                      ? 'Checking plan'
                      : !isHostedBilling
                        ? 'Self-hosted instance'
                        : isExempt
                          ? 'Exempt access'
                          : isActive
                            ? 'fynd Plus'
                            : isTrial
                              ? 'fynd Plus Trial'
                              : isPastDue
                                ? 'Payment pending'
                                : 'Read-only mode'}
                  </span>
                </div>
                {billing ? (
                  <Badge variant={isExpired || isPastDue ? 'destructive' : isTrial ? 'secondary' : 'outline'}>
                    {!isHostedBilling
                      ? 'Free forever'
                      : isExempt
                        ? 'Exempt'
                        : isActive
                          ? 'Active'
                          : isPastDue
                            ? 'Past due'
                            : isTrial
                              ? `${trialDaysLeft}d left`
                              : 'Expired'}
                  </Badge>
                ) : null}
              </div>

              <div>
                <h3 className="text-xl font-semibold tracking-[-0.02em] text-foreground">
                  {!billing || !isHostedBilling
                    ? 'Everything unlocked, free'
                    : isExempt
                      ? 'Full exempt access'
                      : isActive
                        ? 'Your fynd Plus is active'
                        : isExpired
                          ? 'Unlock writes & cloud sync'
                          : isPastDue
                            ? 'Keep your sync running'
                            : 'Automate money on every device'}
                </h3>
                <div className="mt-2 flex items-baseline gap-2.5">
                  <span className="font-mono text-4xl font-bold tracking-[-0.03em] text-foreground">
                    {!isHostedBilling || isExempt
                      ? '₹0'
                      : isTrial
                        ? `${trialDaysLeft} days`
                        : `₹${priceInr}`}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {!isHostedBilling || isExempt
                      ? 'always free'
                      : isTrial
                        ? `left of ${trialDays}-day free trial`
                        : billing?.canSubscribeWeb || isActive
                          ? '/ month · renews monthly'
                          : 'for 30 days · one-time'}
                  </span>
                </div>
                <p className="mt-2 max-w-lg text-sm text-muted-foreground">
                  {!billing || !isHostedBilling
                    ? 'Self-hosted fynd.money instances have no trial, paywall, or billing data collected.'
                    : isExempt
                      ? 'This account has full exempt access to all fynd Plus features.'
                      : isActive
                        ? `Full cloud sync, MCP, and AI Agent access${periodEndLabel ? ` through ${periodEndLabel}` : ''}.`
                        : isTrial
                          ? `Trial ends ${trialEndLabel ?? `in ${trialDaysLeft} days`}. Every cloud, MCP, and AI Agent feature is unlocked.`
                          : isPastDue
                            ? 'Your latest renewal payment is pending. Update your payment method to keep editing.'
                            : 'Your trial has ended. Reading and JSON/CSV/XLSX exports remain open; subscribe to resume syncing.'}
                </p>
              </div>

              {isTrial ? (
                <div className="space-y-3">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-foreground/10">
                    <div
                      className="h-full rounded-full bg-primary transition-all"
                      style={{ width: `${trialProgress}%` }}
                    />
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="rounded-xl border border-border/70 bg-background/60 px-3 py-2">
                      <p className="text-xs font-semibold text-foreground">Today · Free trial active</p>
                      <p className="text-[11.5px] text-muted-foreground">No card on file. All Plus features unlocked.</p>
                    </div>
                    <div className="rounded-xl border border-border/70 bg-background/60 px-3 py-2">
                      <p className="text-xs font-semibold text-foreground">
                        {trialEndLabel ?? `In ${trialDaysLeft} days`} · Trial ends
                      </p>
                      <p className="text-[11.5px] text-muted-foreground">Reading &amp; exports stay free if you do not subscribe.</p>
                    </div>
                  </div>
                </div>
              ) : null}

              {isPastDue ? (
                <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>Please complete payment to restore full write access across web and mobile.</span>
                </div>
              ) : null}

              {isHostedBilling && !isExempt ? (
                <div className="space-y-3 border-t border-border/70 pt-4">
                  <p className="text-[13px] font-medium leading-snug text-foreground">
                    {isActive
                      ? `Auto-renews at ₹${priceInr}/month via ${providerLabel(billing?.provider)}${periodEndLabel ? ` on ${periodEndLabel}` : ''}. Cancel anytime.`
                      : isTrial
                        ? billing?.canSubscribeWeb
                          ? `Subscribing now charges ₹${priceInr} today and renews monthly via Razorpay. Wait until ${trialEndLabel ?? 'trial end'} to use your full free trial.`
                          : billing?.canPayOneTimeWeb
                            ? `One-time payment of ₹${priceInr} adds 30 days of access and does not auto-renew.`
                            : `After ${trialEndLabel ?? 'your trial'}, fynd Plus is ₹${priceInr}/month only if you subscribe.`
                        : billing?.canSubscribeWeb
                          ? `Charge today: ₹${priceInr}. Auto-renews monthly via Razorpay until canceled.`
                          : billing?.canPayOneTimeWeb
                            ? `Charge today: ₹${priceInr} for 30 days of access (does not auto-renew).`
                            : `fynd Plus is ₹${priceInr}/month. Manage your subscription on Android or configure checkout.`}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-6 text-xs">
                      <div>
                        <p className="text-muted-foreground">Rate</p>
                        <p className="font-medium text-foreground">₹{priceInr}/mo</p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">Provider</p>
                        <p className="font-medium text-foreground">{providerLabel(billing?.provider)}</p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">{isTrial ? 'Ends' : 'Renews'}</p>
                        <p className="font-medium text-foreground">
                          {isTrial ? (trialEndLabel ?? '-') : (periodEndLabel ?? 'Paused')}
                        </p>
                      </div>
                    </div>

                  {!isActive ? (
                    billing?.canSubscribeWeb ? (
                      <Button
                        disabled={startSubscription.isPending || verifySubscription.isPending}
                        onClick={() => void handleSubscribeWeb()}
                      >
                        <CreditCard className="mr-2 h-4 w-4" />
                        {startSubscription.isPending
                          ? 'Opening checkout...'
                          : verifySubscription.isPending
                            ? 'Verifying...'
                            : `Subscribe ₹${priceInr}/mo`}
                      </Button>
                    ) : billing?.canPayOneTimeWeb ? (
                      <Button
                        disabled={createOrder.isPending || verifyPayment.isPending}
                        onClick={() => void handleStandardCheckout()}
                      >
                        <CreditCard className="mr-2 h-4 w-4" />
                        {createOrder.isPending
                          ? 'Starting checkout...'
                          : verifyPayment.isPending
                            ? 'Verifying...'
                            : `Pay ₹${priceInr} (30 days)`}
                      </Button>
                    ) : (
                      <span className="text-xs text-muted-foreground">Checkout not configured.</span>
                    )
                  ) : billing?.provider === 'RAZORPAY' ? (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={cancelSubscription.isPending}
                      onClick={() => void handleCancelSubscription()}
                    >
                      {cancelSubscription.isPending ? 'Cancelling...' : 'Cancel subscription'}
                    </Button>
                  ) : billing?.provider === 'GOOGLE_PLAY' ? (
                    <span className="text-xs text-muted-foreground">Manage in Google Play Store</span>
                  ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          {/* Unlocked Features List */}
          <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-panel">
            <div className="flex items-center justify-between border-b border-border/70 px-5 py-3.5">
              <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Sparkles className="h-4 w-4 text-primary" />
                Included in fynd Plus
              </span>
              <span className="text-xs text-muted-foreground">₹{priceInr}/month</span>
            </div>
            <div className="divide-y divide-border/60">
              {FEATURES.filter((f) => !f.local).map((f) => {
                const Icon = f.icon;
                return (
                  <div key={f.title} className="flex items-center gap-3.5 px-5 py-3.5">
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                        'featured' in f && f.featured
                          ? 'bg-primary/15 text-primary'
                          : 'bg-surface text-muted-foreground'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-medium text-foreground">{f.title}</p>
                        {'featured' in f && f.featured ? (
                          <span className="rounded-sm bg-primary/12 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-primary">
                            Key
                          </span>
                        ) : null}
                      </div>
                      <p className="text-xs text-muted-foreground">{f.hint}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Local vs Plus Matrix + Guarantees */}
        <div className="space-y-5">
          <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-panel">
            <div className="grid grid-cols-[1fr_52px_52px] items-center border-b border-border/70 bg-surface/50 px-5 py-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              <span>Local vs Plus</span>
              <span className="text-center">Local</span>
              <span className="text-center text-primary">Plus</span>
            </div>
            <div className="divide-y divide-border/60">
              {FEATURES.map((f) => (
                <div key={f.title} className="grid grid-cols-[1fr_52px_52px] items-center px-5 py-3 text-xs">
                  <span className="truncate font-medium text-foreground">{f.title}</span>
                  <span className="flex justify-center">
                    {f.local ? (
                      <Check className="h-4 w-4 text-success" />
                    ) : (
                      <Minus className="h-4 w-4 text-muted-foreground/50" />
                    )}
                  </span>
                  <span className="flex justify-center">
                    <Check className="h-4 w-4 text-primary" />
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2.5 rounded-2xl border border-border bg-card p-5 text-xs text-muted-foreground shadow-panel">
            <p className="text-sm font-semibold text-foreground">Guarantees</p>
            <div className="space-y-2 pt-1">
              <p className="flex items-start gap-2">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                <span>Cancel anytime; auto-renewal stops at the end of your current cycle.</span>
              </p>
              <p className="flex items-start gap-2">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                <span>Reading and JSON/CSV/XLSX exports never lock even after expiry.</span>
              </p>
              <p className="flex items-start gap-2">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                <span>Processed by Razorpay (web) or Google Play (Android). Zero card storage.</span>
              </p>
              <p className="flex items-start gap-2">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                <span>Local Mode on Android and self-hosted servers stay free forever.</span>
              </p>
            </div>
            <div className="flex items-center gap-3 border-t border-border/60 pt-3 text-[11.5px]">
              <a href="/terms" className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                Terms of Use
              </a>
              <span aria-hidden="true" className="text-border">·</span>
              <a href="/privacy" className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                Privacy Policy
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
