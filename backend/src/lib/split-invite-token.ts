import jwt from 'jsonwebtoken';

export interface SplitInvitePayload {
    type: 'split_invite';
    groupId: string;
    memberId: string;
    userId: string;
}

export function signSplitInviteToken(
    payload: Omit<SplitInvitePayload, 'type'>,
    secret: string = process.env.JWT_SECRET || 'dev-secret',
): string {
    return jwt.sign(
        { type: 'split_invite', groupId: payload.groupId, memberId: payload.memberId, userId: payload.userId },
        secret,
        { algorithm: 'HS256', expiresIn: '7d' },
    );
}

export function verifySplitInviteToken(
    token: string,
    secret: string = process.env.JWT_SECRET || 'dev-secret',
): SplitInvitePayload | null {
    if (!token || typeof token !== 'string') return null;
    try {
        const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] }) as Partial<SplitInvitePayload>;
        if (
            decoded.type !== 'split_invite' ||
            typeof decoded.groupId !== 'string' ||
            typeof decoded.memberId !== 'string' ||
            typeof decoded.userId !== 'string'
        ) {
            return null;
        }
        return decoded as SplitInvitePayload;
    } catch {
        return null;
    }
}
