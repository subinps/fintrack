import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { isSuspendedCached } from '../lib/admin-access';

export interface AuthRequest extends Request {
    user?: {
        id: string;
        email: string;
    };
    /** Filled by requireAdmin after the database re-check succeeds. */
    admin?: {
        id: string;
        email: string;
    };
}

export const authenticateToken = async (req: AuthRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
        return res.status(401).json({ error: 'Access denied. No token provided.' });
    }

    try {
        const verified = jwt.verify(token, process.env.JWT_SECRET!, { algorithms: ['HS256'] }) as {
            id: string;
            email: string;
            type?: string;
            iat: number
        };

        // Ensure this is an access token, not a refresh token
        if (verified.type === 'refresh') {
            return res.status(403).json({ error: 'Invalid token type' });
        }

        // A step-up token proves a recent re-authentication only; it is never a session.
        if (verified.type === 'admin-stepup') {
            return res.status(403).json({ error: 'Invalid token type' });
        }

        // Suspension must bite on the next request, not when the access token expires.
        if (isSuspendedCached(verified.id)) {
            return res.status(403).json({ error: 'This account is suspended.', code: 'ACCOUNT_SUSPENDED' });
        }

        req.user = { id: verified.id, email: verified.email };
        next();
    } catch (err) {
        res.status(401).json({ error: 'Invalid token' });
    }
};
