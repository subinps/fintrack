import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';

export interface SplitInvitePayload {
    type: 'split_invite';
    groupId: string;
    memberId: string;
    userId: string;
}

function derivedInviteSecret(explicit?: string): string {
    if (explicit) return explicit;
    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
        throw new Error('JWT_SECRET environment variable is required');
    }
    return crypto.createHmac('sha256', jwtSecret).update('fynd-split-invite-v1').digest('hex');
}

export function signSplitInviteToken(
    payload: Omit<SplitInvitePayload, 'type'>,
    secret?: string,
): string {
    return jwt.sign(
        { type: 'split_invite', groupId: payload.groupId, memberId: payload.memberId, userId: payload.userId },
        derivedInviteSecret(secret),
        { algorithm: 'HS256', expiresIn: '7d' },
    );
}

export function verifySplitInviteToken(
    token: string,
    secret?: string,
): SplitInvitePayload | null {
    if (!token || typeof token !== 'string') return null;
    try {
        const decoded = jwt.verify(token, derivedInviteSecret(secret), { algorithms: ['HS256'] }) as Partial<SplitInvitePayload>;
        if (
            decoded.type === 'split_invite' &&
            typeof decoded.groupId === 'string' &&
            typeof decoded.memberId === 'string' &&
            typeof decoded.userId === 'string'
        ) {
            return decoded as SplitInvitePayload;
        }
        return null;
    } catch {
        return null;
    }
}
