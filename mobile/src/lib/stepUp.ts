import api from './api';

/**
 * User-level step-up (M6): sensitive account actions — creating or
 * escalating an MCP token, permanently deleting one — need a fresh,
 * single-use proof bound to the exact action. The server answers 403
 * STEP_UP_REQUIRED with a binding hint; the client confirms identity via
 * POST /auth/step-up and retries once with the returned token header.
 * Mirrors frontend/src/lib/step-up.ts.
 */

export interface StepUpBinding {
  action: string;
  targetId?: string;
}

export interface StepUpGrant {
  token: string;
  header: string;
  expiresAt: string | null;
}

interface StepUpErrorBody {
  code?: string;
  action?: string;
  targetId?: string;
  binding?: { action?: string; targetId?: string };
  stepUp?: { action?: string; targetId?: string };
}

const errorBody = (error: unknown): StepUpErrorBody | undefined =>
  (error as { response?: { data?: StepUpErrorBody } })?.response?.data;

export function isStepUpRequiredError(error: unknown): boolean {
  const status = (error as { response?: { status?: number } })?.response?.status;
  const code = errorBody(error)?.code ?? '';
  return status === 403 && code.includes('STEP_UP');
}

/** Prefer the server's binding hint over the client's guess. */
export function stepUpBindingFromError(error: unknown, fallback: StepUpBinding): StepUpBinding {
  const body = errorBody(error);
  const hint = body?.binding ?? body?.stepUp ?? body;
  if (hint?.action) {
    return { action: hint.action, targetId: hint.targetId ?? fallback.targetId };
  }
  return fallback;
}

export async function requestUserStepUp(
  binding: StepUpBinding,
  credential: { password?: string; otp?: string; challengeId?: string },
): Promise<StepUpGrant> {
  const res = await api.post('/auth/step-up', {
    ...credential,
    action: binding.action,
    ...(binding.targetId ? { targetId: binding.targetId } : {}),
  });
  const data = (res.data?.data ?? res.data ?? {}) as {
    stepUpToken?: string;
    token?: string;
    header?: string;
    expiresAt?: string;
  };
  return {
    token: data.stepUpToken ?? data.token ?? '',
    header: data.header ?? 'X-Step-Up',
    expiresAt: data.expiresAt ?? null,
  };
}

export async function requestUserStepUpOtp(
  binding: StepUpBinding,
): Promise<{ challengeId: string; maskedEmail: string; expiresInSeconds: number }> {
  const res = await api.post('/auth/step-up/otp', {
    action: binding.action,
    ...(binding.targetId ? { targetId: binding.targetId } : {}),
  });
  return (res.data?.data ?? res.data) as { challengeId: string; maskedEmail: string; expiresInSeconds: number };
}

export const stepUpHeaders = (grant?: StepUpGrant | null): Record<string, string> =>
  grant?.token ? { [grant.header]: grant.token } : {};
