import { useEffect, useState } from 'react';
import { Download, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  type BeforeInstallPromptEvent,
  detectInstallPlatform,
  dismissInstallBanner,
  isInstallBannerDismissed,
  isRunningStandalone,
} from '@/lib/pwa';

export function usePwaInstall() {
  const [standalone, setStandalone] = useState(() => isRunningStandalone());
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [dismissed, setDismissed] = useState(() => isInstallBannerDismissed());
  const platform = detectInstallPlatform();
  const isIos = platform === 'ios-safari' || platform === 'ios-browser';

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(display-mode: standalone)') : null;
    const syncStandalone = () => setStandalone(isRunningStandalone());
    syncStandalone();
    mq?.addEventListener?.('change', syncStandalone);

    const handleBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };
    const handleInstalled = () => {
      setDeferredPrompt(null);
      setStandalone(true);
      setGuideOpen(false);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      mq?.removeEventListener?.('change', syncStandalone);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  const canPrompt = !standalone && (isIos || Boolean(deferredPrompt));

  const triggerInstall = async () => {
    if (standalone) return;
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDeferredPrompt(null);
      }
      return;
    }
    setGuideOpen(true);
  };

  const dismiss = () => {
    dismissInstallBanner();
    setDismissed(true);
  };

  return {
    standalone,
    isIos,
    platform,
    canPrompt,
    hasNativePrompt: Boolean(deferredPrompt),
    showBanner: canPrompt && !dismissed,
    guideOpen,
    setGuideOpen,
    triggerInstall,
    dismiss,
  };
}

export function IosInstallGuideDialog({
  open,
  onOpenChange,
  platform,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  platform: ReturnType<typeof detectInstallPlatform>;
}) {
  const isIos = platform === 'ios-safari' || platform === 'ios-browser';
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" resizable={false}>
        <DialogHeader className="text-left">
          <DialogTitle className="flex items-center gap-2.5 text-lg">
            <img src="/apple-touch-icon.png" alt="" className="h-9 w-9 rounded-[9px] border border-border/70" />
            <span>Install fynd.money</span>
          </DialogTitle>
          <DialogDescription>
            {isIos
              ? 'Add fynd.money to your iPhone or iPad Home Screen so it launches full-screen like a native app.'
              : 'Install fynd.money from your browser menu to launch full-screen like a native app.'}
          </DialogDescription>
        </DialogHeader>

        {isIos ? (
          <ol className="space-y-3 text-sm text-foreground">
            {platform === 'ios-browser' ? (
              <li className="rounded-panel border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-muted-foreground">
                On older iOS versions, open <span className="font-medium text-foreground">fynd.money</span> in{' '}
                <span className="font-medium text-foreground">Safari</span> if &ldquo;Add to Home Screen&rdquo; is not shown here.
              </li>
            ) : null}
            <li className="flex items-start gap-3 rounded-panel border border-border bg-surface/60 p-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary-soft font-mono text-xs font-semibold text-primary-strong">
                1
              </span>
              <div className="min-w-0">
                <p className="font-medium">
                  Tap the <span className="inline-flex items-center gap-1 font-semibold text-primary-strong"><Share className="inline h-3.5 w-3.5" /> Share</span> button
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  In the Safari bottom bar (or top bar on iPad).
                </p>
              </div>
            </li>
            <li className="flex items-start gap-3 rounded-panel border border-border bg-surface/60 p-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary-soft font-mono text-xs font-semibold text-primary-strong">
                2
              </span>
              <div className="min-w-0">
                <p className="font-medium">
                  Scroll and tap <span className="inline-flex items-center gap-1 font-semibold text-primary-strong"><PlusSquare className="inline h-3.5 w-3.5" /> Add to Home Screen</span>
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Then tap <span className="font-medium text-foreground">Add</span> in the top-right corner.
                </p>
              </div>
            </li>
          </ol>
        ) : (
          <p className="rounded-panel border border-border bg-surface/60 p-3 text-xs leading-relaxed text-muted-foreground">
            Open your browser&apos;s menu and choose <span className="font-medium text-foreground">Install app</span> or{' '}
            <span className="font-medium text-foreground">Add to Home screen</span>.
          </p>
        )}

        <Button type="button" variant="cta" className="w-full" onClick={() => onOpenChange(false)}>
          Got it
        </Button>
      </DialogContent>
    </Dialog>
  );
}

export function InstallAppBanner() {
  const { showBanner, isIos, platform, guideOpen, setGuideOpen, triggerInstall, dismiss } = usePwaInstall();
  if (!showBanner) {
    return <IosInstallGuideDialog open={guideOpen} onOpenChange={setGuideOpen} platform={platform} />;
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2.5 rounded-panel border border-primary/25 bg-card/95 px-3 py-2.5 shadow-panel sm:flex-nowrap sm:gap-3 sm:px-3.5">
        <img src="/apple-touch-icon.png" alt="" className="h-9 w-9 shrink-0 rounded-[9px] border border-border/60" />
        <div className="min-w-0 flex-1 basis-[10rem]">
          <p className="text-[13px] font-semibold leading-snug text-foreground">Install fynd.money on this device</p>
          <p className="text-[11px] leading-snug text-muted-foreground">
            {isIos ? 'Add to Home Screen for full-screen app mode' : 'Launch faster with an app icon'}
          </p>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <Button type="button" size="sm" variant="cta" className="h-8 shrink-0 gap-1.5 px-3 text-xs" onClick={() => void triggerInstall()}>
            {isIos ? <Smartphone className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
            {isIos ? 'How to add' : 'Install'}
          </Button>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Dismiss install prompt"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-surface-strong hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      <IosInstallGuideDialog open={guideOpen} onOpenChange={setGuideOpen} platform={platform} />
    </>
  );
}
