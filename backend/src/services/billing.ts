import crypto from 'crypto';
import Razorpay from 'razorpay';
import { prisma } from '../lib/prisma';

export type SubscriptionState = 'SELF_HOSTED' | 'EXEMPT' | 'TRIAL' | 'ACTIVE' | 'PAST_DUE' | 'EXPIRED';

export interface BillingUserFields {
    id: string;
    email: string;
    name?: string | null;
    role?: string | null;
    createdAt: Date;
    subscriptionStatus?: string | null;
    trialEndsAt?: Date | null;
    subscriptionProvider?: string | null;
    subscriptionCurrentPeriodEnd?: Date | null;
    razorpaySubscriptionId?: string | null;
}

export interface BillingStatus {
    billingEnabled: boolean;
    hasCloudAccess: boolean;
    status: SubscriptionState;
    priceInr: number;
    trialDays: number;
    trialEndsAt: string | null;
    trialDaysLeft: number;
    currentPeriodEnd: string | null;
    provider: string | null;
    razorpayConfigured: boolean;
    canSubscribeWeb: boolean;
    canPayOneTimeWeb: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Self-hosted instances leave BILLING_ENABLED unset (false), so they never
 * hit trials or paywalls. Set BILLING_ENABLED=true only on the hosted
 * fynd.money service.
 */
export function isBillingEnabled(): boolean {
    return String(process.env.BILLING_ENABLED ?? '').trim().toLowerCase() === 'true';
}

export function getTrialDays(): number {
    const raw = Number(process.env.TRIAL_DAYS);
    return Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : 30;
}

export function getCloudPriceInr(): number {
    const raw = Number(process.env.CLOUD_PRICE_INR);
    return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 89;
}

export function isRazorpayConfigured(): boolean {
    return Boolean(
        process.env.RAZORPAY_KEY_ID?.trim() &&
            process.env.RAZORPAY_KEY_SECRET?.trim() &&
            process.env.RAZORPAY_PLAN_ID?.trim(),
    );
}

export function isRazorpayOrderConfigured(): boolean {
    return Boolean(process.env.RAZORPAY_KEY_ID?.trim() && process.env.RAZORPAY_KEY_SECRET?.trim());
}

/**
 * Pure entitlement evaluation shared by middleware, API status, and tests.
 * Existing users without `trialEndsAt` receive a graceful window ending at
 * `createdAt + TRIAL_DAYS`. Admins and EXEMPT users always have full access.
 */
export function computeBillingStatus(user: BillingUserFields, now: Date = new Date()): BillingStatus {
    const priceInr = getCloudPriceInr();
    const trialDays = getTrialDays();
    const razorpayConfigured = isRazorpayConfigured();
    const canPayOneTimeWeb = isRazorpayOrderConfigured();

    if (!isBillingEnabled()) {
        return {
            billingEnabled: false,
            hasCloudAccess: true,
            status: 'SELF_HOSTED',
            priceInr,
            trialDays,
            trialEndsAt: null,
            trialDaysLeft: 0,
            currentPeriodEnd: null,
            provider: null,
            razorpayConfigured: false,
            canSubscribeWeb: false,
            canPayOneTimeWeb: false,
        };
    }

    if (user.role === 'ADMIN' || user.subscriptionStatus === 'EXEMPT') {
        return {
            billingEnabled: true,
            hasCloudAccess: true,
            status: 'EXEMPT',
            priceInr,
            trialDays,
            trialEndsAt: null,
            trialDaysLeft: 0,
            currentPeriodEnd: null,
            provider: user.subscriptionProvider ?? 'MANUAL',
            razorpayConfigured,
            canSubscribeWeb: false,
            canPayOneTimeWeb: false,
        };
    }

    const periodEnd = user.subscriptionCurrentPeriodEnd ? new Date(user.subscriptionCurrentPeriodEnd) : null;
    if (user.subscriptionStatus === 'ACTIVE' && (!periodEnd || periodEnd.getTime() > now.getTime())) {
        return {
            billingEnabled: true,
            hasCloudAccess: true,
            status: 'ACTIVE',
            priceInr,
            trialDays,
            trialEndsAt: null,
            trialDaysLeft: 0,
            currentPeriodEnd: periodEnd ? periodEnd.toISOString() : null,
            provider: user.subscriptionProvider ?? null,
            razorpayConfigured,
            canSubscribeWeb: false,
            canPayOneTimeWeb: false,
        };
    }

    if (user.subscriptionStatus === 'PAST_DUE') {
        return {
            billingEnabled: true,
            hasCloudAccess: true,
            status: 'PAST_DUE',
            priceInr,
            trialDays,
            trialEndsAt: null,
            trialDaysLeft: 0,
            currentPeriodEnd: periodEnd ? periodEnd.toISOString() : null,
            provider: user.subscriptionProvider ?? null,
            razorpayConfigured,
            canSubscribeWeb: razorpayConfigured,
            canPayOneTimeWeb,
        };
    }

    const effectiveTrialEnd = user.trialEndsAt
        ? new Date(user.trialEndsAt)
        : new Date(new Date(user.createdAt).getTime() + trialDays * DAY_MS);
    const msLeft = effectiveTrialEnd.getTime() - now.getTime();
    if (msLeft > 0) {
        return {
            billingEnabled: true,
            hasCloudAccess: true,
            status: 'TRIAL',
            priceInr,
            trialDays,
            trialEndsAt: effectiveTrialEnd.toISOString(),
            trialDaysLeft: Math.ceil(msLeft / DAY_MS),
            currentPeriodEnd: null,
            provider: null,
            razorpayConfigured,
            canSubscribeWeb: razorpayConfigured,
            canPayOneTimeWeb,
        };
    }

    return {
        billingEnabled: true,
        hasCloudAccess: false,
        status: 'EXPIRED',
        priceInr,
        trialDays,
        trialEndsAt: effectiveTrialEnd.toISOString(),
        trialDaysLeft: 0,
        currentPeriodEnd: periodEnd ? periodEnd.toISOString() : null,
        provider: user.subscriptionProvider ?? null,
        razorpayConfigured,
        canSubscribeWeb: razorpayConfigured,
        canPayOneTimeWeb,
    };
}

export async function getUserBillingStatus(userId: string): Promise<BillingStatus> {
    if (!isBillingEnabled()) {
        return computeBillingStatus({ id: userId, email: '', createdAt: new Date() });
    }
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
            id: true,
            email: true,
            name: true,
            role: true,
            createdAt: true,
            subscriptionStatus: true,
            trialEndsAt: true,
            subscriptionProvider: true,
            subscriptionCurrentPeriodEnd: true,
            razorpaySubscriptionId: true,
        },
    });
    if (!user) {
        return computeBillingStatus({ id: userId, email: '', createdAt: new Date(0) });
    }
    return computeBillingStatus(user);
}

/**
 * Paths where mutating requests remain allowed even after a fynd Plus trial
 * expires so users can always sign out, subscribe, manage account deletion,
 * or export their data.
 */
export function isPaywallExemptPath(method: string, path: string): boolean {
    const upper = method.toUpperCase();
    if (upper === 'GET' || upper === 'HEAD' || upper === 'OPTIONS') return true;
    const normalized = path.toLowerCase();
    if (normalized.startsWith('/api/auth')) return true;
    if (normalized.startsWith('/api/billing')) return true;
    if (normalized.startsWith('/api/health') || normalized === '/health') return true;
    if (normalized.startsWith('/api/app')) return true;
    if (normalized.startsWith('/api/admin')) return true;
    if (normalized.includes('/export')) return true;
    return false;
}

/** Constant-time HMAC-SHA256 verification for Razorpay webhooks. */
export function verifyRazorpaySignature(rawBody: string | Buffer, signature: string | undefined, secret: string): boolean {
    if (!signature || !secret) return false;
    const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(signature, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
}

/**
 * Maps all 10 Razorpay subscription lifecycle webhook events to a status
 * transition. Returns `null` when an event should preserve the current status
 * (for example `subscription.updated`, which only syncs metadata like `current_end`).
 */
export function mapRazorpayWebhookEvent(event: string): {
    handled: boolean;
    status: 'ACTIVE' | 'PAST_DUE' | 'EXPIRED' | null;
    attachProvider: boolean;
} {
    switch (event) {
        case 'subscription.activated':
        case 'subscription.charged':
        case 'subscription.resumed':
        case 'subscription.authenticated':
            return { handled: true, status: 'ACTIVE', attachProvider: true };
        case 'subscription.pending':
            return { handled: true, status: 'PAST_DUE', attachProvider: false };
        case 'subscription.paused':
        case 'subscription.cancelled':
        case 'subscription.halted':
        case 'subscription.completed':
            return { handled: true, status: 'EXPIRED', attachProvider: false };
        case 'subscription.updated':
            return { handled: true, status: null, attachProvider: true };
        default:
            return { handled: false, status: null, attachProvider: false };
    }
}

/** Constant-time HMAC-SHA256 verification for Razorpay Standard Checkout orders. */
export function verifyRazorpayOrderSignature(
    orderId: string | undefined,
    paymentId: string | undefined,
    signature: string | undefined,
    secret: string,
): boolean {
    if (!orderId || !paymentId || !signature || !secret) return false;
    const expected = crypto
        .createHmac('sha256', secret)
        .update(`${orderId}|${paymentId}`)
        .digest('hex');
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(signature, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
}

/** Create a Razorpay Standard Checkout order using the official SDK. */
export async function createRazorpayOrder(params: {
    amount: number;
    currency?: string;
    receipt?: string;
    notes?: Record<string, string>;
}) {
    const keyId = process.env.RAZORPAY_KEY_ID?.trim();
    const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
    if (!keyId || !keySecret) {
        throw new Error('RAZORPAY_NOT_CONFIGURED');
    }
    const amount = Math.round(Number(params.amount));
    if (!Number.isFinite(amount) || amount < 100) {
        throw new Error('MIN_AMOUNT_100_PAISE');
    }
    const currency = (params.currency || 'INR').toUpperCase();
    const receipt = (params.receipt || `fynd_${Date.now()}`).slice(0, 40);

    const client = new Razorpay({ key_id: keyId, key_secret: keySecret });
    const order = await client.orders.create({
        amount,
        currency,
        receipt,
        ...(params.notes ? { notes: params.notes } : {}),
    });
    return {
        order_id: order.id,
        amount: Number(order.amount),
        currency: order.currency,
        key_id: keyId,
    };
}

/** Constant-time HMAC-SHA256 verification for Razorpay Subscriptions checkout. */
export function verifyRazorpaySubscriptionSignature(
    paymentId: string | undefined,
    subscriptionId: string | undefined,
    signature: string | undefined,
    secret: string,
): boolean {
    if (!paymentId || !subscriptionId || !signature || !secret) return false;
    const expected = crypto
        .createHmac('sha256', secret)
        .update(`${paymentId}|${subscriptionId}`)
        .digest('hex');
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(signature, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
}

/** Create a Razorpay Subscription (monthly auto-deduct) using the official SDK. */
export async function createRazorpaySubscription(user: { id: string; email: string; name?: string | null }) {
    const keyId = process.env.RAZORPAY_KEY_ID?.trim();
    const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
    const planId = process.env.RAZORPAY_PLAN_ID?.trim();
    if (!keyId || !keySecret || !planId) {
        throw new Error('RAZORPAY_NOT_CONFIGURED');
    }
    const client = new Razorpay({ key_id: keyId, key_secret: keySecret });
    const data = await client.subscriptions.create({
        plan_id: planId,
        total_count: 120,
        customer_notify: 1,
        notes: {
            userId: user.id,
            email: user.email,
        },
    });
    if (!data?.id) {
        throw new Error('Could not create Razorpay subscription');
    }
    await prisma.user.update({
        where: { id: user.id },
        data: {
            razorpaySubscriptionId: data.id,
            subscriptionProvider: 'RAZORPAY',
        },
    });
    return {
        subscriptionId: data.id,
        shortUrl: data.short_url ?? null,
        keyId,
    };
}

export function isGooglePlayConfigured(): boolean {
    return Boolean(process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON?.trim());
}

/** Exchange a Google service-account JSON for an OAuth2 access token using Node crypto. */
async function getGooglePlayAccessToken(serviceAccountJson: string): Promise<string> {
    const sa = JSON.parse(serviceAccountJson) as { client_email: string; private_key: string; token_uri?: string };
    const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token';
    const now = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const claim = Buffer.from(
        JSON.stringify({
            iss: sa.client_email,
            scope: 'https://www.googleapis.com/auth/androidpublisher',
            aud: tokenUri,
            iat: now,
            exp: now + 3600,
        }),
    ).toString('base64url');
    const unsigned = `${header}.${claim}`;
    const privateKey = sa.private_key.includes('\\n') ? sa.private_key.replace(/\\n/g, '\n') : sa.private_key;
    const signature = crypto.createSign('RSA-SHA256').update(unsigned).sign(privateKey, 'base64url');
    const assertion = `${unsigned}.${signature}`;

    const res = await fetch(tokenUri, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            assertion,
        }).toString(),
    });
    const data = (await res.json()) as { access_token?: string; error_description?: string };
    if (!res.ok || !data.access_token) {
        throw new Error(data.error_description || 'Could not authenticate with Google Play API');
    }
    return data.access_token;
}

/** Verify an Android Google Play subscription purchaseToken via subscriptionsv2 API. */
export async function verifyGooglePlaySubscription(purchaseToken: string) {
    const rawSa = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON?.trim();
    if (!rawSa) {
        throw new Error('GOOGLE_PLAY_NOT_CONFIGURED');
    }
    const packageName = process.env.GOOGLE_PLAY_PACKAGE_NAME?.trim() || 'money.fynd.app';
    const accessToken = await getGooglePlayAccessToken(rawSa);
    const clientEmail = (JSON.parse(rawSa) as { client_email?: string }).client_email ?? 'unknown';
    const url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(
        packageName,
    )}/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`;
    const res = await fetch(url, {
        headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = (await res.json()) as {
        subscriptionState?: string;
        lineItems?: { expiryTime?: string; productId?: string }[];
        error?: { message?: string; status?: string };
    };
    if (!res.ok) {
        console.warn('[billing] google-play api error:', {
            httpStatus: res.status,
            googleStatus: data.error?.status ?? null,
            packageName,
            clientEmail,
        });
        throw new Error(data.error?.message || 'Google Play verification failed');
    }
    const activeStates = new Set(['SUBSCRIPTION_STATE_ACTIVE', 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD']);
    const isActive = Boolean(data.subscriptionState && activeStates.has(data.subscriptionState));
    const expiryRaw = data.lineItems?.[0]?.expiryTime;
    const expiryDate = expiryRaw ? new Date(expiryRaw) : null;
    return {
        isActive,
        subscriptionState: data.subscriptionState ?? 'UNKNOWN',
        productId: data.lineItems?.[0]?.productId ?? null,
        currentPeriodEnd: expiryDate && !Number.isNaN(expiryDate.getTime()) ? expiryDate : null,
    };
}

/** Cancel a Razorpay subscription at the end of the current billing cycle. */
export async function cancelRazorpaySubscription(userId: string) {
    const keyId = process.env.RAZORPAY_KEY_ID?.trim();
    const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
    if (!keyId || !keySecret) {
        throw new Error('RAZORPAY_NOT_CONFIGURED');
    }
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, razorpaySubscriptionId: true, subscriptionStatus: true },
    });
    if (!user?.razorpaySubscriptionId) {
        throw new Error('NO_ACTIVE_SUBSCRIPTION');
    }
    const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const res = await fetch(`https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(user.razorpaySubscriptionId)}/cancel`, {
        method: 'POST',
        headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ cancel_at_cycle_end: 1 }),
    });
    const data = (await res.json()) as { id?: string; status?: string; error?: { description?: string } };
    if (!res.ok) {
        throw new Error(data.error?.description || 'Could not cancel Razorpay subscription');
    }
    return {
        subscriptionId: user.razorpaySubscriptionId,
        status: data.status ?? 'cancelled',
        cancelAtCycleEnd: true,
    };
}
