import {
    issueBoundStepUpToken,
    verifyBoundStepUpToken,
    STEP_UP_HEADER,
    STEP_UP_TTL_MS,
    type StepUpBinding,
} from './stepup';

/**
 * Admin step-up tokens (M10, L9): bound to (action, target), single-use for
 * destructive actions. See lib/stepup.ts for the shared machinery.
 */

export { STEP_UP_HEADER, STEP_UP_TTL_MS };
export type { StepUpBinding };

/** Admin actions that consume their step-up token on first use. */
export const SINGLE_USE_ADMIN_ACTIONS = new Set([
    'user.deleted',
    'user.sessions_revoked',
    'retention.run',
    'settings.retention_decrease',
]);

export function adminBinding(action: string, targetId?: string | null): StepUpBinding {
    return { action, targetId: targetId ?? '', singleUse: SINGLE_USE_ADMIN_ACTIONS.has(action) };
}

export async function issueStepUpToken(
    userId: string,
    binding: StepUpBinding,
): Promise<{ token: string; expiresAt: string }> {
    return issueBoundStepUpToken('admin-stepup', userId, binding);
}

export async function verifyStepUpToken(
    token: string | undefined,
    userId: string,
    binding: StepUpBinding,
): Promise<boolean> {
    const result = await verifyBoundStepUpToken('admin-stepup', token, userId, binding);
    return result.ok;
}
