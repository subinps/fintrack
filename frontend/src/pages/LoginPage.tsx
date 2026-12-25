import { useEffect, useRef, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ThemeToggle } from '../components/ThemeToggle';
import { useAuth } from '../context/AuthContext';
import api, { setSessionHint } from '../lib/api';
import { Button } from '@/components/ui/button';
import { SparkBars } from '@/components/system/FinanceLoader';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import {
    Eye,
    EyeOff,
    Mail,
    Lock,
    User,
    ArrowRight,
    ShieldCheck,
    Server,
    Activity,
} from 'lucide-react';
import {
    FloatingOrb,
    LiquidWaveCurtain,
    type WaveDirection,
} from '../components/auth/LiquidAuthStage';
import { Wordmark } from '@/components/system/Wordmark';
import { detectDeviceTimeZone } from '@/lib/timezone';

const signupSources = [
  { value: 'FRIEND', label: 'Friend or word of mouth' },
  { value: 'INSTAGRAM', label: 'Instagram' },
  { value: 'X', label: 'X' },
  { value: 'REDDIT', label: 'Reddit' },
  { value: 'GOOGLE', label: 'Google search' },
  { value: 'OTHER', label: 'Other' },
] as const;

const guarantees = [
  { icon: ShieldCheck, label: 'Private & ad-free', detail: 'No ads, no trackers, and we never sell your financial data.' },
  { icon: Activity, label: 'Everything in one place', detail: 'Track banks, cards, cash, investments, budgets, and shared bills.' },
  { icon: Server, label: 'Always stays accurate', detail: 'Every balance updates automatically whenever you add an expense.' },
];

/** Google's brand mark, drawn inline so it keeps its colours in both themes. */
function GoogleMark() {
    return (
        <svg viewBox="0 0 48 48" className="h-4 w-4" aria-hidden="true" focusable="false">
            <path fill="#4285F4" d="M45.1 24.5c0-1.6-.1-2.8-.4-4H24v7.6h12.1c-.2 2-1.6 5-4.5 7l6.9 5.3c4-3.7 6.6-9.2 6.6-15.9z" />
            <path fill="#34A853" d="M24 46c5.9 0 10.9-1.9 14.5-5.3l-6.9-5.3c-1.9 1.3-4.4 2.2-7.6 2.2-5.8 0-10.7-3.8-12.5-9.1l-7.1 5.5C8 41.1 15.4 46 24 46z" />
            <path fill="#FBBC05" d="M11.5 28.5A13.6 13.6 0 0 1 10.8 24c0-1.6.3-3.1.7-4.5l-7.1-5.5A22 22 0 0 0 2 24c0 3.6.9 6.9 2.4 9.9l7.1-5.4z" />
            <path fill="#EA4335" d="M24 10.4c4.1 0 6.9 1.8 8.5 3.3l6.2-6C34.8 4.2 29.9 2 24 2 15.4 2 8 6.9 4.4 14.1l7.1 5.4C13.3 14.2 18.2 10.4 24 10.4z" />
        </svg>
    );
}

export function LoginPage() {
    useEffect(() => {
        window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    }, []);
    const [isLogin, setIsLogin] = useState(() => {
        if (typeof window === 'undefined') return true;
        const params = new URLSearchParams(window.location.search);
        return params.get('mode') !== 'register';
    });
    const [email, setEmail] = useState(() => {
        if (typeof window === 'undefined') return '';
        return new URLSearchParams(window.location.search).get('email') ?? '';
    });
    const [password, setPassword] = useState('');
    const [name, setName] = useState('');
    const [signupSource, setSignupSource] = useState<string>('');
    const [loading, setLoading] = useState(false);
    const [showPassword, setShowPassword] = useState(false);
    const [showResendVerification, setShowResendVerification] = useState(false);
    const [passwordSetupEmail, setPasswordSetupEmail] = useState<string | null>(null);
    const [setupLinkSending, setSetupLinkSending] = useState(false);
    const [setupLinkSent, setSetupLinkSent] = useState(false);
    const [authError, setAuthError] = useState<string | null>(null);
    const [shake, setShake] = useState(false);
    const [googleEnabled, setGoogleEnabled] = useState<boolean | null>(null);
    const [smtpConfigured, setSmtpConfigured] = useState<boolean>(true);
    const [waveActive, setWaveActive] = useState(false);
    const [waveDirection, setWaveDirection] = useState<WaveDirection>('toRegister');
    const pendingModeRef = useRef<boolean | null>(null);
    const { login } = useAuth();
    const navigate = useNavigate();
    const reduceMotion = useReducedMotion();

    const switchAuthMode = (nextIsLogin: boolean) => {
        if (waveActive || nextIsLogin === isLogin) return;
        setShowPassword(false);
        setPasswordSetupEmail(null);
        setSetupLinkSent(false);
        setShowResendVerification(false);
        setAuthError(null);

        if (reduceMotion) {
            setIsLogin(nextIsLogin);
            return;
        }

        pendingModeRef.current = nextIsLogin;
        setWaveDirection(nextIsLogin ? 'toLogin' : 'toRegister');
        setWaveActive(true);
    };

    const handleWaveMidpoint = () => {
        if (pendingModeRef.current !== null) {
            setIsLogin(pendingModeRef.current);
            pendingModeRef.current = null;
        }
    };

    useEffect(() => {
        let cancelled = false;
        api.get('/auth/capabilities')
            .then((res) => {
                if (cancelled) return;
                setGoogleEnabled(Boolean(res.data?.googleEnabled));
                if (typeof res.data?.smtpConfigured === 'boolean') {
                    setSmtpConfigured(res.data.smtpConfigured);
                }
            })
            .catch(() => {
                if (!cancelled) setGoogleEnabled(false);
            });
        return () => {
            cancelled = true;
        };
    }, []);

    const handleGoogle = async () => {
        const base = import.meta.env.VITE_API_URL || '/api';
        const redirect = `${window.location.origin}/auth/google`;
        const params = new URLSearchParams({
            redirect,
            timezone: detectDeviceTimeZone(),
        });
        try {
            if (window.crypto?.getRandomValues && window.crypto?.subtle) {
                const bytes = new Uint8Array(32);
                window.crypto.getRandomValues(bytes);
                const verifier = btoa(String.fromCharCode(...bytes))
                    .replace(/\+/g, '-')
                    .replace(/\//g, '_')
                    .replace(/=+$/g, '');
                sessionStorage.setItem('fynd_google_pkce_verifier', verifier);
                const digest = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
                const challenge = btoa(String.fromCharCode(...new Uint8Array(digest)))
                    .replace(/\+/g, '-')
                    .replace(/\//g, '_')
                    .replace(/=+$/g, '');
                params.set('code_challenge', challenge);
                params.set('code_challenge_method', 'S256');
            }
        } catch {
            // Fall back cleanly on older contexts without WebCrypto
        }
        window.location.href = `${base}/auth/google/start?${params.toString()}`;
    };

    const handleResendVerification = async () => {
        if (!email) {
            toast.error('Enter your email address first');
            return;
        }
        setLoading(true);
        try {
            await api.post('/auth/resend-verification', { email });
            toast.success('Verification email sent. Check your inbox.');
            setShowResendVerification(false);
        } catch (error: any) {
            const errorMessage = error.response?.data?.error || 'Could not send the verification email';
            toast.error(errorMessage);
        } finally {
            setLoading(false);
        }
    };

    const handleSendPasswordSetup = async () => {
        const targetEmail = (passwordSetupEmail || email).trim();
        if (!targetEmail) {
            toast.error('Enter your email address first');
            return;
        }
        setSetupLinkSending(true);
        try {
            await api.post('/auth/request-password-setup', { email: targetEmail });
            setSetupLinkSent(true);
            toast.success('Check your inbox for a link to create your password.');
        } catch (error: any) {
            toast.error(error.response?.data?.error || 'Could not send the setup link');
        } finally {
            setSetupLinkSending(false);
        }
    };

    const triggerShake = () => {
        setShake(true);
        setTimeout(() => setShake(false), 500);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setShowResendVerification(false);
        setPasswordSetupEmail(null);
        setSetupLinkSent(false);
        setAuthError(null);

        try {
            const endpoint = isLogin ? '/auth/login' : '/auth/register';
            const payload = isLogin
                ? { email, password }
                : {
                      name,
                      email,
                      password,
                      timezone: detectDeviceTimeZone(),
                      ...(signupSource ? { signupSource } : {}),
                  };

            // A session cookie may be about to exist here, so a page opened before the
            // reply arrives still asks the server for it instead of showing signed out.
            setSessionHint();

            const res = await api.post(endpoint, payload, {
                // A password check takes a fraction of a second; if the browser leaves the
                // page meanwhile, keepalive lets the request finish so the session cookie
                // still lands and the next page load is already signed in.
                adapter: 'fetch',
                fetchOptions: { keepalive: true },
            });

            if (isLogin) {
                login(res.data.accessToken, res.data.refreshToken, res.data.user);
            } else if (res.data?.requiresVerification === false) {
                // Self-host deployments without SMTP auto-verify non-open signups
                // so the owner can sign straight in without email delivery.
                toast.success(res.data?.message || 'Account created. You can sign in now.');
                setPassword('');
                switchAuthMode(true);
            } else {
                // Register answers 201 {message} only when verification is active.
                toast.success(res.data?.message || 'Check your email to verify your account.');
                navigate('/verify-email', { state: { email: email.trim() } });
            }
        } catch (error: any) {
            // Login failures are a uniform 401 by design: the server
            // does not say whether the email exists, the password was
            // wrong, or the account is unverified, so the UI must not
            // branch on codes either. Show an inline error immediately
            // while keeping the form and Sign in button in view, and
            // keep secondary recovery steps collapsed below the button.
            const rawMsg = error.response?.data?.error;
            const errorMessage =
                isLogin && error.response?.status === 401
                    ? rawMsg && /invalid|incorrect|wrong/i.test(rawMsg)
                        ? rawMsg
                        : 'Incorrect email or password.'
                    : rawMsg || 'Something went wrong. Try again.';
            triggerShake();
            setAuthError(errorMessage);

            if (isLogin && error.response?.status === 401 && smtpConfigured) {
                setShowResendVerification(true);
                if (googleEnabled) setPasswordSetupEmail(email.trim());
            }

            toast.error(errorMessage);
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="relative flex min-h-[100dvh] flex-col overflow-hidden bg-background pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]">
            <div className="grid-backdrop pointer-events-none absolute inset-0 opacity-60" aria-hidden="true" />

            {/* Top header bar */}
            <header className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between px-5 py-4 sm:px-8">
                <Link to="/" className="inline-flex items-center gap-3" aria-label="fynd.money home">
                    <Wordmark />
                </Link>
                <ThemeToggle />
            </header>

            {/* Centered Orbis-style Liquid Split Card */}
            <main className="relative z-10 flex flex-1 items-center justify-center px-4 pb-10 pt-2 sm:px-8">
                <motion.div
                    className="relative grid w-full max-w-[980px] overflow-hidden rounded-[30px] border border-border/80 bg-card shadow-[0_28px_80px_-28px_hsl(220_50%_6%/0.42)] lg:min-h-[600px] lg:grid-cols-2"
                    animate={shake && !reduceMotion ? { x: [-8, 8, -6, 6, 0] } : { x: 0 }}
                    transition={{ duration: 0.35 }}
                >
                    <LiquidWaveCurtain
                        active={waveActive}
                        direction={waveDirection}
                        onMidpoint={handleWaveMidpoint}
                        onComplete={() => setWaveActive(false)}
                    />

                    {/* Dynamic Hero Panel (Left on Sign in, Right on Create account) */}
                    <section
                        className={`relative hidden flex-col justify-between overflow-hidden p-10 text-primary-foreground lg:flex xl:p-12 ${
                            isLogin ? 'lg:order-1' : 'lg:order-2'
                        }`}
                        style={{
                            background:
                                'linear-gradient(145deg, color-mix(in srgb, hsl(var(--primary)) 82%, white 18%) 0%, hsl(var(--primary-solid)) 48%, color-mix(in srgb, hsl(var(--primary-solid)) 56%, black 44%) 100%)',
                        }}
                    >
                        {/* Organic curved seam blending into form panel */}
                        <svg
                            aria-hidden="true"
                            viewBox="0 0 40 600"
                            preserveAspectRatio="none"
                            className={`pointer-events-none absolute top-0 z-10 h-full w-9 ${
                                isLogin ? 'right-0' : 'left-0 rotate-180'
                            }`}
                        >
                            <path
                                d="M40 0 C18 140 8 260 22 395 C30 475 20 545 40 600 L40 0 Z"
                                className="fill-card"
                            />
                        </svg>

                        {/* 3D Floating Orbs */}
                        <FloatingOrb
                            size={196}
                            variant="hero"
                            duration={7.2}
                            className={`absolute -bottom-10 ${isLogin ? '-right-10' : '-left-10'} z-0`}
                        />
                        <FloatingOrb
                            size={54}
                            variant="hero"
                            duration={5.8}
                            delay={0.9}
                            className={`absolute top-14 ${isLogin ? 'right-12' : 'left-12'} opacity-80`}
                        />

                        <div className="relative z-10 inline-flex w-fit items-center gap-2 rounded-full border border-white/25 bg-white/15 px-3 py-1 backdrop-blur-sm">
                            <span className="h-1.5 w-1.5 rounded-full bg-white" />
                            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em]">
                                {isLogin ? 'Returning session' : 'New workspace'}
                            </span>
                        </div>

                        <AnimatePresence mode="wait">
                            <motion.div
                                key={isLogin ? 'hero-login' : 'hero-register'}
                                initial={reduceMotion ? false : { opacity: 0, y: 14 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={reduceMotion ? undefined : { opacity: 0, y: -10 }}
                                transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
                                className="relative z-10 max-w-sm"
                            >
                                <h2 className="text-[2rem] font-extrabold uppercase leading-[1.08] tracking-[-0.03em] text-white">
                                    {isLogin ? 'Welcome back' : 'Start tracking free'}
                                </h2>
                                <p className="mt-3 text-[13.5px] leading-relaxed text-white/85">
                                    {isLogin
                                        ? 'Your balances, spending, budgets, and investments are right where you left them.'
                                        : 'One calm place for daily spending, bank accounts, budgets, investments, and shared bills.'}
                                </p>

                                <ul className="mt-7 space-y-2.5">
                                    {guarantees.map((item) => {
                                        const Icon = item.icon;
                                        return (
                                            <li key={item.label} className="flex items-start gap-2.5 text-[12px] text-white/90">
                                                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-white/15">
                                                    <Icon className="h-3 w-3 text-white" />
                                                </span>
                                                <span>{item.label}</span>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </motion.div>
                        </AnimatePresence>

                        <p className="relative z-10 font-mono text-[10px] uppercase tracking-[0.14em] text-white/75">
                            No ads · Export anytime
                        </p>
                    </section>

                    {/* Form Panel (Right on Sign in, Left on Create account) */}
                    <section
                        className={`relative flex flex-col justify-center bg-card p-6 sm:p-10 ${
                            isLogin ? 'lg:order-2' : 'lg:order-1'
                        }`}
                    >
                        <FloatingOrb
                            size={68}
                            variant="subtle"
                            duration={6.8}
                            delay={0.4}
                            className={`pointer-events-none absolute -bottom-7 ${
                                isLogin ? '-right-7' : '-left-7'
                            } opacity-55`}
                        />

                        {/* Compact mobile-web top gradient strip */}
                        <div className="mb-6 flex items-center justify-between lg:hidden">
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-primary-strong">
                                <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                                {isLogin ? 'Returning session' : 'New account'}
                            </span>
                            <button
                                type="button"
                                onClick={() => switchAuthMode(!isLogin)}
                                className="text-xs font-semibold text-primary hover:underline"
                            >
                                {isLogin ? 'Create account →' : 'Sign in →'}
                            </button>
                        </div>

                        <motion.div
                            key={isLogin ? 'form-login' : 'form-register'}
                            initial={reduceMotion ? false : { opacity: 0, y: 12 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
                            className="relative z-10 mx-auto w-full max-w-[23.5rem]"
                        >
                            <div className="mb-6">
                                <h1 className="text-[1.65rem] font-semibold leading-tight tracking-[-0.03em] text-foreground">
                                    {isLogin ? 'Sign in' : 'Create account'}
                                </h1>
                                <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
                                    {isLogin
                                        ? 'Enter your email and password to sign in.'
                                        : 'Create your free fynd.money account in seconds.'}
                                </p>
                            </div>

                            <form onSubmit={handleSubmit} className="space-y-4" aria-busy={loading}>
                                {!isLogin && (
                                    <motion.div
                                        initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        transition={{ duration: 0.25, delay: 0.04 }}
                                        className="space-y-1.5"
                                    >
                                        <Label htmlFor="name" className="text-xs font-medium text-foreground">Name</Label>
                                        <div className="relative">
                                            <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                                            <Input
                                                id="name"
                                                name="name"
                                                autoComplete="name"
                                                placeholder="Your name"
                                                value={name}
                                                onChange={(e) => setName(e.target.value)}
                                                required={!isLogin}
                                                className="h-11 pl-10"
                                            />
                                        </div>
                                    </motion.div>
                                )}

                                <motion.div
                                    initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ duration: 0.25, delay: isLogin ? 0.04 : 0.08 }}
                                    className="space-y-1.5"
                                >
                                    <Label htmlFor="email" className="text-xs font-medium text-foreground">Email</Label>
                                    <div className="relative">
                                        <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                                        <Input
                                            id="email"
                                            name="email"
                                            type="email"
                                            autoCorrect="off"
                                            autoCapitalize="none"
                                            spellCheck={false}
                                            autoComplete="email"
                                            inputMode="email"
                                            placeholder="you@example.com"
                                            value={email}
                                            onChange={(e) => { setEmail(e.target.value); if (authError) setAuthError(null); }}
                                            required
                                            className="h-11 pl-10"
                                        />
                                    </div>
                                </motion.div>

                                <motion.div
                                    initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ duration: 0.25, delay: isLogin ? 0.08 : 0.12 }}
                                    className="space-y-1.5"
                                >
                                    <div className="flex items-center justify-between">
                                        <Label htmlFor="password" className="text-xs font-medium text-foreground">Password</Label>
                                        {isLogin && smtpConfigured && (
                                            <Link
                                                to="/forgot-password"
                                                className="inline-flex min-h-[28px] items-center px-1 text-xs font-medium text-primary transition-colors hover:text-primary/80"
                                            >
                                                Forgot password?
                                            </Link>
                                        )}
                                    </div>
                                    <div className="relative">
                                        <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                                        <Input
                                            id="password"
                                            name="password"
                                            type={showPassword ? 'text' : 'password'}
                                            hidePasswordToggle
                                            autoComplete={isLogin ? 'current-password' : 'new-password'}
                                            value={password}
                                            onChange={(e) => { setPassword(e.target.value); if (authError) setAuthError(null); }}
                                            required
                                            className="h-11 pl-10 pr-11"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowPassword(!showPassword)}
                                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                                            className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                        >
                                            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                        </button>
                                    </div>
                                </motion.div>

                                {!isLogin && (
                                    <motion.div
                                        initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        transition={{ duration: 0.25, delay: 0.16 }}
                                        className="space-y-1.5"
                                    >
                                        <Label className="text-xs font-medium text-foreground">
                                            How did you find fynd.money? <span className="font-normal text-muted-foreground">(optional)</span>
                                        </Label>
                                        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="How did you find fynd.money?">
                                            {signupSources.map((source) => (
                                                <button
                                                    key={source.value}
                                                    type="button"
                                                    role="radio"
                                                    aria-checked={signupSource === source.value}
                                                    onClick={() => setSignupSource(signupSource === source.value ? '' : source.value)}
                                                    className={`rounded-full border px-3 py-1.5 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                                                        signupSource === source.value
                                                            ? 'border-primary bg-primary/10 text-primary-strong'
                                                            : 'border-border text-muted-foreground hover:border-primary/50 hover:text-foreground'
                                                    }`}
                                                >
                                                    {source.label}
                                                </button>
                                            ))}
                                        </div>
                                    </motion.div>
                                )}

                                {authError && (
                                    <p
                                        role="alert"
                                        className="rounded-control border border-destructive/35 bg-destructive/10 px-3 py-2 text-[13px] font-medium text-destructive"
                                    >
                                        {authError}
                                    </p>
                                )}

                                <Button type="submit" variant="cta" className="mt-2 h-11 w-full text-sm transition-transform active:scale-[0.98]" disabled={loading}>
                                    {loading ? (
                                        <>
                                            <SparkBars size="xs" bars={4} />
                                            Please wait…
                                        </>
                                    ) : (
                                        <>
                                            {isLogin ? 'Sign in' : 'Create account'}
                                            <ArrowRight className="h-4 w-4" />
                                        </>
                                    )}
                                </Button>

                                {(passwordSetupEmail || showResendVerification) && (
                                    <details className="rounded-control border border-border bg-surface/60 px-3.5 py-2.5 text-xs">
                                        <summary className="cursor-pointer select-none font-medium text-muted-foreground hover:text-foreground">
                                            Trouble signing in? (Google account or unverified email)
                                        </summary>
                                        <div className="mt-3 space-y-2.5">
                                            {passwordSetupEmail && (
                                                <div className="space-y-2 rounded-control border border-primary/35 bg-primary/10 p-3">
                                                    <div className="space-y-1">
                                                        <p className="text-xs font-semibold text-foreground">
                                                            Signed up with Google?
                                                        </p>
                                                        <p className="text-[12px] leading-relaxed text-muted-foreground">
                                                            {setupLinkSent
                                                                ? 'If that email has an account, a one-time setup link is on its way. Open it to create a password, then sign in with email.'
                                                                : 'Accounts created with Google have no password until you set one. Send a setup link, or continue with Google.'}
                                                        </p>
                                                    </div>
                                                    <div className="flex flex-col gap-2 sm:flex-row">
                                                        <Button
                                                            type="button"
                                                            size="sm"
                                                            onClick={handleSendPasswordSetup}
                                                            disabled={setupLinkSending || setupLinkSent}
                                                            className="flex-1"
                                                        >
                                                            {setupLinkSending ? 'Sending…' : setupLinkSent ? 'Setup link sent' : 'Send create-password link'}
                                                        </Button>
                                                        {googleEnabled && (
                                                            <Button
                                                                type="button"
                                                                variant="outline"
                                                                size="sm"
                                                                onClick={handleGoogle}
                                                                disabled={loading || setupLinkSending}
                                                                className="flex-1"
                                                            >
                                                                Continue with Google
                                                            </Button>
                                                        )}
                                                    </div>
                                                </div>
                                            )}

                                            {showResendVerification && (
                                                <div className="rounded-control border border-warning/35 bg-warning/10 p-3">
                                                    <p className="text-[12px] leading-relaxed text-warning">
                                                        Still waiting on a verification email? Send the link again — it only reaches the inbox if the account needs it.
                                                    </p>
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        size="sm"
                                                        onClick={handleResendVerification}
                                                        disabled={loading}
                                                        className="mt-2.5 w-full border-warning/40"
                                                    >
                                                        {loading ? 'Sending…' : 'Resend verification email'}
                                                    </Button>
                                                </div>
                                            )}
                                        </div>
                                    </details>
                                )}
                            </form>

                            {googleEnabled === null ? (
                                <div aria-hidden="true">
                                    <div className="mt-3.5 h-11 w-full animate-pulse rounded-full bg-muted/60" />
                                    <div className="mt-5 flex items-center gap-3">
                                        <span className="h-px flex-1 bg-border" />
                                        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">or</span>
                                        <span className="h-px flex-1 bg-border" />
                                    </div>
                                </div>
                            ) : googleEnabled ? (
                                <>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        className="mt-3.5 h-11 w-full gap-2.5 text-sm transition-transform active:scale-[0.99]"
                                        onClick={handleGoogle}
                                        disabled={loading}
                                    >
                                        <GoogleMark />
                                        {isLogin ? 'Continue with Google' : 'Sign up with Google'}
                                    </Button>

                                    <div className="mt-5 flex items-center gap-3">
                                        <span className="h-px flex-1 bg-border" />
                                        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">or</span>
                                        <span className="h-px flex-1 bg-border" />
                                    </div>
                                </>
                            ) : null}

                            <div className={`${googleEnabled ? 'mt-4' : 'mt-6'} text-center text-[13px] text-muted-foreground`}>
                                <button
                                    type="button"
                                    disabled={waveActive}
                                    onClick={() => switchAuthMode(!isLogin)}
                                    className="inline-flex min-h-10 items-center rounded-full px-3 py-1 font-medium transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                                >
                                    {isLogin ? "Don't have an account? " : 'Already have an account? '}
                                    <span className="font-semibold text-primary">{isLogin ? 'Create one' : 'Sign in'}</span>
                                </button>
                            </div>

                            <p className="mt-6 text-center text-xs leading-relaxed text-muted-foreground">
                                By continuing you agree to the{' '}
                                <Link to="/terms" className="underline decoration-border underline-offset-2 transition-colors hover:text-foreground">terms of service</Link>
                                {' '}and{' '}
                                <Link to="/privacy" className="underline decoration-border underline-offset-2 transition-colors hover:text-foreground">privacy policy</Link>.
                            </p>

                            <p className="mt-2 flex flex-wrap items-center justify-center gap-x-4 text-center text-[12px]">
                                <Link to="/welcome" className="inline-flex min-h-10 items-center px-1 text-muted-foreground underline decoration-border underline-offset-2 transition-colors hover:text-foreground">
                                    What fynd.money does
                                </Link>
                                <a href="mailto:admin@fynd.money" className="inline-flex min-h-10 items-center px-1 text-muted-foreground underline decoration-border underline-offset-2 transition-colors hover:text-foreground">
                                    Contact support
                                </a>
                            </p>
                        </motion.div>
                    </section>
                </motion.div>
            </main>
        </div>
    );
}
