import { describe, expect, it } from 'vitest';
import { resolveShortcut, type ShortcutContext } from '../shortcuts';

const ctx = (patch: Partial<ShortcutContext> = {}): ShortcutContext => ({
  key: 'g',
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  repeat: false,
  defaultPrevented: false,
  typing: false,
  ownOverlay: false,
  otherDialog: false,
  jumpArmed: false,
  ...patch,
});

describe('resolveShortcut case handling (P3)', () => {
  it('arms the jump on g and on Shift+G alike', () => {
    expect(resolveShortcut(ctx({ key: 'g' }))).toEqual({ type: 'arm-jump' });
    expect(resolveShortcut(ctx({ key: 'G', shiftKey: true }))).toEqual({ type: 'arm-jump' });
  });

  it('jumps on the armed letter in either case', () => {
    expect(resolveShortcut(ctx({ key: 't', jumpArmed: true }))).toEqual({ type: 'jump', tab: 'transactions' });
    expect(resolveShortcut(ctx({ key: 'T', shiftKey: true, jumpArmed: true }))).toEqual({
      type: 'jump',
      tab: 'transactions',
    });
  });

  it('opens a new transaction on n/N outside fields, never while typing', () => {
    expect(resolveShortcut(ctx({ key: 'N', shiftKey: true }))).toEqual({ type: 'new-transaction' });
    expect(resolveShortcut(ctx({ key: 'N', shiftKey: true, typing: true }))).toEqual({ type: 'none' });
  });
});
