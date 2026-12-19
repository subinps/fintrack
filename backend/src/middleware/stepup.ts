import type { NextFunction, Response } from 'express';
import { USER_STEP_UP_HEADER, verifyBoundStepUpToken } from '../lib/stepup';
import type { AuthRequest } from './auth';

/**
 * User step-up guard (M6): sensitive account actions (minting or escalating
 * MCP tokens, creating OAuth clients) need a fresh re-authentication bound to
 * exactly this action and target, sent as X-Step-Up from POST /api/auth/step-up.
 * The 403 names the binding so the client can request precisely that token.
 */
export function requireUserStepUp(action: string, targetOf?: (req: AuthRequest) => string | null | undefined) {
    return (req: AuthRequest, res: Response, next: NextFunction): void => {
        const header = req.headers[USER_STEP_UP_HEADER];
        const token = Array.isArray(header) ? header[0] : header;
        const targetId = targetOf ? targetOf(req) ?? '' : String(req.params?.id ?? '');
        void (async () => {
            const result = req.user?.id
                ? await verifyBoundStepUpToken('user-stepup', token, req.user.id, {
                      action,
                      targetId,
                      singleUse: true,
                  }).catch(() => ({ ok: false as const }))
                : { ok: false as const };
            if (!result.ok) {
                res.status(403).json({
                    error: 'Confirm your identity again to continue.',
                    code: 'STEP_UP_REQUIRED',
                    stepUp: { action, targetId },
                });
                return;
            }
            next();
        })();
    };
}
