type PromptKind = 'ota' | 'store';

let activePrompt: PromptKind | null = null;

/**
 * Coordinates AppVersionPrompt and OtaUpdatePrompt so the user sees at most one
 * update prompt at a time. A mandatory store update ('force: true') can replace
 * a non-critical OTA banner.
 */
export function claimUpdatePrompt(kind: PromptKind, options?: { force?: boolean }): boolean {
  if (activePrompt === null || activePrompt === kind) {
    activePrompt = kind;
    return true;
  }
  if (options?.force) {
    activePrompt = kind;
    return true;
  }
  return false;
}

export function releaseUpdatePrompt(kind: PromptKind): void {
  if (activePrompt === kind) {
    activePrompt = null;
  }
}

export function activeUpdatePrompt(): PromptKind | null {
  return activePrompt;
}

export function resetUpdatePromptLockForTest(): void {
  activePrompt = null;
}
