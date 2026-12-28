import { useAuth } from '../context/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Check,
  CreditCard,
  ShieldCheck,
  Smartphone,
  Sparkles,
  RefreshCw,
  AlertTriangle,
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
  if (provider === 'RAZORPAY') return 'Razorpay (Web)';
  return provider;
}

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
                toast.success('Subscription active! fynd Plus renews monthly until you cancel.');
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
            toast.success('Payment verified! fynd Plus is active for 30 days.');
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
    <div className="mx-auto max-w-4xl space-y-5">
      {/* Plan Status Hero */}
      <Card className="relative overflow-hidden border-border shadow-panel">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-primary/10 blur-3xl"
        />
        <CardHeader className="relative pb-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                Current Plan
              </p>
              <CardTitle className="flex items-center gap-2 text-xl font-semibold tracking-[-0.02em]">
                <Sparkles className="h-5 w-5 text-primary" />
                {!billing
                  ? 'Checking plan...'
                  : !isHostedBilling
                    ? 'Self-hosted'
                    : isExempt
                      ? 'fynd Plus (Exempt)'
                      : isActive
                        ? 'fynd Plus Active'
                        : isTrial
                          ? 'fynd Plus Trial'
                          : isPastDue
                            ? 'Payment Pending'
                            : 'Trial Ended'}
              </CardTitle>
              <CardDescription className="max-w-xl">
                {!billing || !isHostedBilling
                  ? 'Self-hosted instances are always free with no trial, paywall, or billing data collected.'
                  : isExempt
                    ? 'This account has full exempt access to fynd Plus.'
                    : isActive
                      ? `fynd Plus (₹${priceInr}/month) is active.${periodEndLabel ? ` Current period ends ${periodEndLabel}.` : ''} Auto-renews monthly until you cancel.`
                      : isTrial
                        ? `Your ${trialDays}-day free trial ends in ${billing.trialDaysLeft} ${billing.trialDaysLeft === 1 ? 'day' : 'days'}${trialEndLabel ? ` (${trialEndLabel})` : ''}. After that, fynd Plus is ₹${priceInr}/month.`
                        : isPastDue
                          ? 'Your latest renewal payment is pending. Update your payment method to keep fynd Plus active.'
                          : `Your ${trialDays}-day free trial has ended. You can still read and export your data anytime, or subscribe to continue syncing.`}
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              {billing ? (
                <Badge
                  variant={isExpired || isPastDue ? 'destructive' : isTrial ? 'secondary' : 'outline'}
                  className="px-2.5 py-1 text-xs"
                >
                  {!isHostedBilling
                    ? 'Always free'
                    : isExempt
                      ? 'Exempt'
                      : isActive
                        ? 'Active'
                        : isPastDue
                          ? 'Past due'
                          : isTrial
                            ? `${billing.trialDaysLeft}d left`
                            : 'Expired'}
                </Badge>
              ) : null}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0"
                disabled={billingQuery.isFetching}
                onClick={() => void billingQuery.refetch()}
                aria-label="Refresh billing status"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${billingQuery.isFetching ? 'animate-spin' : ''}`} />
              </Button>
            </div>
          </div>
        </CardHeader>

        {isHostedBilling && !isExempt ? (
          <CardContent className="relative space-y-4 border-t border-border/60 pt-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-border bg-surface/60 px-3.5 py-2.5">
                <p className="text-[11px] text-muted-foreground">Price</p>
                <p className="mt-0.5 text-sm font-semibold text-foreground">₹{priceInr} / month</p>
              </div>
              <div className="rounded-lg border border-border bg-surface/60 px-3.5 py-2.5">
                <p className="text-[11px] text-muted-foreground">Provider</p>
                <p className="mt-0.5 text-sm font-semibold text-foreground">{providerLabel(billing?.provider)}</p>
              </div>
              <div className="rounded-lg border border-border bg-surface/60 px-3.5 py-2.5">
                <p className="text-[11px] text-muted-foreground">{isTrial ? 'Trial ends' : 'Period ends'}</p>
                <p className="mt-0.5 text-sm font-semibold text-foreground">
                  {isTrial ? (trialEndLabel ?? '-') : (periodEndLabel ?? 'Not active')}
                </p>
              </div>
            </div>

            {isPastDue ? (
              <div className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>Your last payment failed or is pending. Retry checkout or update your payment method to avoid losing write access.</span>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2.5">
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
                        : `Subscribe ₹${priceInr}/mo (Auto-renew)`}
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
                  <span className="text-xs text-muted-foreground">
                    Online checkout is not configured yet on this server.
                  </span>
                )
              ) : billing?.provider === 'RAZORPAY' ? (
                <Button
                  variant="outline"
                  disabled={cancelSubscription.isPending}
                  onClick={() => void handleCancelSubscription()}
                >
                  {cancelSubscription.isPending ? 'Cancelling...' : 'Cancel subscription'}
                </Button>
              ) : billing?.provider === 'GOOGLE_PLAY' ? (
                <span className="text-xs text-muted-foreground">
                  Managed via Google Play. Cancel anytime in Play Store -&gt; Payments &amp; subscriptions -&gt; Subscriptions.
                </span>
              ) : null}
            </div>
          </CardContent>
        ) : null}
      </Card>

      {/* Plan Comparison */}
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="border-border shadow-panel">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base font-semibold">
                <Smartphone className="h-4 w-4 text-muted-foreground" />
                Local Mode (Android)
              </CardTitle>
              <Badge variant="outline">Free forever</Badge>
            </div>
            <CardDescription>Encrypted offline ledger stored on your phone.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            <div className="flex items-start gap-2">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span>Full double-entry ledger, budgets, goals &amp; reports</span>
            </div>
            <div className="flex items-start gap-2">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span>SQLCipher encryption on-device with JSON export</span>
            </div>
            <div className="flex items-start gap-2">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span>No account or payment required</span>
            </div>
          </CardContent>
        </Card>

        <Card className="border-primary/40 bg-primary/[0.02] shadow-panel">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base font-semibold">
                <Sparkles className="h-4 w-4 text-primary" />
                fynd Plus
              </CardTitle>
              <Badge variant="secondary">₹{priceInr}/month</Badge>
            </div>
            <CardDescription>1-month free trial, then auto-renews monthly. Cancel anytime.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            <div className="flex items-start gap-2">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span>Real-time sync across Web &amp; Android</span>
            </div>
            <div className="flex items-start gap-2">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span>Shared goals, split groups &amp; cloud receipt storage</span>
            </div>
            <div className="flex items-start gap-2">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span>24x7 automations, reminders &amp; MCP AI access</span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Data safety & cancellation policy */}
      <Card className="border-border shadow-panel">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base font-semibold">
            <ShieldCheck className="h-4 w-4 text-primary" />
            Cancellation &amp; data safety
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-xs text-muted-foreground sm:grid-cols-2">
          <p className="rounded-lg border border-border bg-surface/50 p-3">
            <strong className="text-foreground">Cancel anytime.</strong> Cancelling stops auto-renewal at the end of your current billing period with no lock-in.
          </p>
          <p className="rounded-lg border border-border bg-surface/50 p-3">
            <strong className="text-foreground">Your data stays yours.</strong> Even after a trial or subscription ends, viewing, JSON/CSV export, and account deletion remain open.
          </p>
          <p className="rounded-lg border border-border bg-surface/50 p-3">
            <strong className="text-foreground">Secure payments.</strong> Web subscriptions are processed by Razorpay; Android subscriptions by Google Play Billing. We never store card or UPI credentials.
          </p>
          <p className="rounded-lg border border-border bg-surface/50 p-3">
            <strong className="text-foreground">Self-hosting is free.</strong> Self-hosted fynd.money instances have no trial, paywall, or billing telemetry.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
