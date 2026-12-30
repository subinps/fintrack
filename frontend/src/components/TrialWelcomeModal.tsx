import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useBillingStatus } from '@/hooks/useBilling';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  ArrowRight,
  Bot,
  Cable,
  Cloud,
  Sparkles,
  Users,
  Zap,
  ShieldCheck,
} from 'lucide-react';

const PLUS_PERKS = [
  {
    icon: Cable,
    title: 'MCP connectivity',
    hint: 'Connect Claude, ChatGPT, or 24x7 agents directly to your ledger.',
  },
  {
    icon: Bot,
    title: 'Record with your AI Agent',
    hint: 'Log expenses by chat, scan receipts, and draft entries automatically.',
  },
  {
    icon: Cloud,
    title: 'Real-time cloud sync',
    hint: 'Every balance and entry stays synced across web and Android.',
  },
  {
    icon: Users,
    title: 'Shared goals & splits',
    hint: 'Track partner goals and split group expenses together.',
  },
  {
    icon: Zap,
    title: '24x7 automations & alerts',
    hint: 'Scheduled FinScript rules, bill reminders, and email alerts.',
  },
] as const;

export function TrialWelcomeModal({
  onOpenBilling,
}: {
  onOpenBilling: () => void;
}) {
  const { user } = useAuth();
  const { data: billing } = useBillingStatus(Boolean(user));
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!user?.id || !billing?.billingEnabled || billing.status !== 'TRIAL') {
      return;
    }
    const key = `fynd:trial-welcome-seen:${user.id}`;
    try {
      if (window.localStorage.getItem(key) === '1') return;
      setOpen(true);
    } catch {
      setOpen(true);
    }
  }, [user?.id, billing?.billingEnabled, billing?.status]);

  const dismiss = () => {
    if (user?.id) {
      try {
        window.localStorage.setItem(`fynd:trial-welcome-seen:${user.id}`, '1');
      } catch {
        // ignore storage errors
      }
    }
    setOpen(false);
  };

  if (!billing?.billingEnabled || billing.status !== 'TRIAL') {
    return null;
  }

  const trialEndLabel = billing.trialEndsAt
    ? new Date(billing.trialEndsAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
    : null;

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) dismiss(); }}>
      <DialogContent className="max-w-lg overflow-hidden border-primary/30 p-0 shadow-2xl">
        {/* Hero header */}
        <div className="relative overflow-hidden border-b border-border/70 bg-gradient-to-br from-primary/15 via-primary/5 to-background px-6 pb-5 pt-6">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-primary/20 blur-3xl"
          />
          <div className="relative space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className="gap-1 bg-primary-solid text-white hover:bg-primary-solid">
                <Sparkles className="h-3 w-3" />
                fynd Plus Trial Active
              </Badge>
              <Badge variant="outline" className="font-mono text-[11px]">
                No card required
              </Badge>
            </div>
            <div className="flex items-end justify-between gap-4">
              <div className="space-y-1">
                <DialogTitle className="text-xl font-semibold tracking-[-0.02em] text-foreground">
                  Welcome to your {billing.trialDays}-day free trial
                </DialogTitle>
                <DialogDescription className="text-sm text-muted-foreground">
                  {trialEndLabel ? `Free through ${trialEndLabel}. ` : ''}Every cloud, AI, and MCP feature is unlocked right now.
                </DialogDescription>
              </div>
              <div className="shrink-0 rounded-xl border border-primary/30 bg-background/80 px-3 py-2 text-center backdrop-blur-sm">
                <div className="font-mono text-2xl font-bold leading-none text-primary">
                  {billing.trialDaysLeft}
                </div>
                <div className="mt-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                  days left
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Perks list */}
        <div className="space-y-2.5 px-6 py-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            Unlocked during your trial
          </p>
          <div className="grid gap-2">
            {PLUS_PERKS.map((perk) => {
              const Icon = perk.icon;
              return (
                <div
                  key={perk.title}
                  className="flex items-start gap-3 rounded-xl border border-border/80 bg-surface/60 px-3 py-2.5"
                >
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary">
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold leading-snug text-foreground">{perk.title}</p>
                    <p className="text-xs leading-snug text-muted-foreground">{perk.hint}</p>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-border/60 bg-muted/40 px-3 py-2.5 text-xs text-foreground">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span>
              You will never be auto-charged. After {trialEndLabel ?? `${billing.trialDays} days`}, continue for <strong>₹{billing.priceInr}/month</strong> only if you subscribe. Read &amp; export stay open, and <strong>Local Mode on Android</strong> is free forever.
            </span>
          </div>
        </div>

        {/* Footer CTAs */}
        <div className="flex flex-col-reverse gap-2 border-t border-border/70 bg-surface/40 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              dismiss();
              onOpenBilling();
            }}
          >
            View plan &amp; billing
          </Button>
          <Button type="button" onClick={dismiss} className="gap-1.5">
            Start exploring
            <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
