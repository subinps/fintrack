import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { toast } from 'sonner';
import api, { setTokens, clearTokens, getAccessToken, hasSessionHint, refreshAccessToken } from '../lib/api';
import { queryClient } from '../lib/queryClient';
import { clearStoredAiState } from '../hooks/useAiAgent';

const LAST_USER_ID_KEY = 'fynd:last_user_id';

interface LogoutOptions {
    clearLocalCache?: boolean;
    skipServerLogout?: boolean;
}

interface User {
    id: string;
    name: string;
    email: string;
    timezone?: string;
    createdAt?: string;
    hasPassword?: boolean;
    googleConnected?: boolean;
}

interface AuthContextType {
    user: User | null;
    login: (accessToken: string, refreshToken: string | undefined, user: User) => void;
    logout: (options?: LogoutOptions) => Promise<void>;
    refreshUser: () => Promise<void>;
    isLoading: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
    const [user, setUser] = useState<User | null>(null);
    const [isLoading, setIsLoading] = useState(true);

    const refreshUser = useCallback(async () => {
        const me = await api.get('/auth/me');
        setUser(me.data);
    }, []);

    const logout = useCallback(async (options: LogoutOptions = {}) => {
        const { clearLocalCache = false, skipServerLogout = false } = options;
        if (!skipServerLogout) {
            try {
                // The HttpOnly refresh cookie is sent with this request and revoked here.
                await api.post('/auth/logout', {});
            } catch (error) {
                // Ignore logout errors
            }
        }
        clearTokens();
        clearStoredAiState();
        queryClient.clear();
        try {
            localStorage.removeItem(LAST_USER_ID_KEY);
        } catch {
            // Ignore storage errors
        }
        if (clearLocalCache) {
            try {
                for (let i = localStorage.length - 1; i >= 0; i -= 1) {
                    const key = localStorage.key(i);
                    if (key && key.startsWith('fynd')) {
                        localStorage.removeItem(key);
                    }
                }
                sessionStorage.clear();
            } catch {
                // Ignore storage errors
            }
        }
        setUser(null);
    }, []);

    useEffect(() => {
        const bootstrap = async () => {
            try {
                if (!getAccessToken()) {
                    if (!hasSessionHint()) {
                        // Never signed in here: no cookie to exchange.
                        setIsLoading(false);
                        return;
                    }
                    // Reload after the access token expired: try the HttpOnly cookie.
                    // A sign-in that finished a moment ago can still be landing, so a
                    // couple of short retries ride that out instead of bouncing the user
                    // to the sign-in page they just left.
                    for (let attempt = 0; ; attempt += 1) {
                        try {
                            await refreshAccessToken();
                            break;
                        } catch (error) {
                            const status = (error as { response?: { status?: number } })?.response?.status;
                            if (status === 401 || status === 403 || attempt >= 3) {
                                throw error;
                            }
                            await new Promise((resolve) => setTimeout(resolve, 300));
                        }
                    }
                }
                const me = await api.get('/auth/me');
                setUser(me.data);
            } catch {
                clearTokens();
                clearStoredAiState();
            } finally {
                setIsLoading(false);
            }
        };

        void bootstrap();
    }, []);

    useEffect(() => {
        const handleLogout = (event: Event) => {
            clearStoredAiState();
            queryClient.clear();
            setUser((prev) => {
                if (prev && (event as CustomEvent<{ reason?: string }>).detail?.reason === 'expired') {
                    toast.error('Your session expired. Please sign in again.', { id: 'session-expired' });
                }
                return null;
            });
        };

        window.addEventListener('auth:logout', handleLogout);
        return () => window.removeEventListener('auth:logout', handleLogout);
    }, []);

    const login = (accessToken: string, refreshToken: string | undefined, user: User) => {
        try {
            const prevUserId = localStorage.getItem(LAST_USER_ID_KEY);
            if (!prevUserId || prevUserId !== user.id) {
                clearStoredAiState();
                queryClient.clear();
            }
            localStorage.setItem(LAST_USER_ID_KEY, user.id);
        } catch {
            clearStoredAiState();
            queryClient.clear();
        }
        setTokens(accessToken, refreshToken);
        setUser(user);
    };

    return (
        <AuthContext.Provider value={{ user, login, logout, refreshUser, isLoading }}>
            {children}
        </AuthContext.Provider>
    );
}

export function useAuth() {
    const context = useContext(AuthContext);
    if (context === undefined) {
        throw new Error('useAuth must be used within an AuthProvider');
    }
    return context;
}
