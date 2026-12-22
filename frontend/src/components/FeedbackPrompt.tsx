import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Star, X } from 'lucide-react';
import { toast } from 'sonner';
import api from '../lib/api';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * One-time feedback prompt, shown after the user's first completed
 * transaction. Eligibility and the settled state live on the server
 * (/auth/feedback-prompt), so dismissing or submitting here means it is
 * never shown again on any device.
 */
export function FeedbackPrompt() {
    const reduceMotion = useReducedMotion();
    const [visible, setVisible] = useState(false);
    const [rating, setRating] = useState(0);
    const [text, setText] = useState('');
    const [sending, setSending] = useState(false);

    useEffect(() => {
        let cancelled = false;
        api.get('/auth/feedback-prompt')
            .then((res) => {
                if (!cancelled && res.data?.eligible) setVisible(true);
            })
            .catch(() => {
                // A failed check simply means no prompt this session.
            });
        return () => {
            cancelled = true;
        };
    }, []);

    const settle = async (action: 'dismiss' | 'submit') => {
        setSending(true);
        try {
            await api.post('/auth/feedback-prompt', {
                action,
                ...(action === 'submit' && rating > 0 ? { rating } : {}),
                ...(action === 'submit' && text.trim() ? { text: text.trim() } : {}),
            });
            setVisible(false);
            if (action === 'submit') {
                toast.success('Thanks for the feedback. It goes straight to the roadmap.');
            }
        } catch {
            toast.error('Could not save that just now. The prompt will not repeat this session.');
            setVisible(false);
        } finally {
            setSending(false);
        }
    };

    return (
        <AnimatePresence>
            {visible && (
                <motion.aside
                    initial={reduceMotion ? false : { opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduceMotion ? undefined : { opacity: 0, y: 12 }}
                    transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                    className="fixed bottom-20 right-4 z-40 w-[min(22rem,calc(100vw-2rem))] rounded-[16px] border border-border bg-card p-4 shadow-[0_24px_60px_-24px_hsl(220_50%_6%/0.45)] lg:bottom-6 lg:right-6"
                    aria-label="Feedback prompt"
                >
                    <div className="flex items-start justify-between gap-3">
                        <div>
                            <p className="text-sm font-semibold text-foreground">Your first entry is posted.</p>
                            <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
                                How is fynd.money working for you so far? One rating helps us decide what to build next.
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => settle('dismiss')}
                            disabled={sending}
                            aria-label="Dismiss feedback prompt"
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            <X className="h-4 w-4" />
                        </button>
                    </div>

                    <div className="mt-3 flex items-center gap-1" role="radiogroup" aria-label="Rating">
                        {[1, 2, 3, 4, 5].map((value) => (
                            <button
                                key={value}
                                type="button"
                                role="radio"
                                aria-checked={rating === value}
                                aria-label={`${value} star${value === 1 ? '' : 's'}`}
                                onClick={() => setRating(value)}
                                className="flex h-9 w-9 items-center justify-center rounded-full transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                                <Star
                                    className={cn(
                                        'h-5 w-5',
                                        value <= rating ? 'fill-primary text-primary' : 'text-muted-foreground',
                                    )}
                                />
                            </button>
                        ))}
                    </div>

                    <label className="mt-2 block">
                        <span className="sr-only">Anything we should fix or add?</span>
                        <textarea
                            value={text}
                            onChange={(event) => setText(event.target.value)}
                            maxLength={1000}
                            rows={2}
                            placeholder="Anything we should fix or add? (optional)"
                            className="w-full resize-none rounded-control border border-input bg-background px-3 py-2 text-[13px] text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        />
                    </label>

                    <div className="mt-3 flex gap-2">
                        <Button
                            type="button"
                            size="sm"
                            className="flex-1"
                            disabled={sending || (rating === 0 && !text.trim())}
                            onClick={() => settle('submit')}
                        >
                            Send feedback
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={sending}
                            onClick={() => settle('dismiss')}
                        >
                            Not now
                        </Button>
                    </div>
                </motion.aside>
            )}
        </AnimatePresence>
    );
}
