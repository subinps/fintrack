import * as FileSystem from 'expo-file-system';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import * as SecureStore from '../lib/secureStore';
import { runMobileAgentTurn } from './aiAgent';
import {
  getActiveAiConfig,
  getCloudProviderPreset,
  syncAiSettingsFromServer,
  type AgentImageAttachment,
} from './aiProviders';
import { DraftAccountProposalStore } from './draftProposals';
import { ensureNotificationChannelsAsync } from './pushNotifications';
import {
  buildSharedTransactionPrompt,
  claimShareProcessing,
  clearNativeShare,
  markShareOutcome,
  parseSharedIntentPayload,
  saveDeferredSharePayload,
  type SharedIntentPayload,
} from './shareIntent';

const MAX_SHARE_IMAGES = 3;

async function notifyShareResult(params: {
  title: string;
  body: string;
  route: string;
  shareId: string;
  type: string;
}): Promise<void> {
  try {
    await ensureNotificationChannelsAsync();
    await Notifications.scheduleNotificationAsync({
      content: {
        title: params.title,
        body: params.body,
        sound: 'default',
        data: {
          route: params.route,
          url: params.route,
          type: params.type,
          shareId: params.shareId,
        },
        ...(Platform.OS === 'android' ? { channelId: 'general' } : {}),
      },
      trigger: null,
    });
  } catch {
    // Notifications may be denied on Android 13+; outcome is still persisted
  }
}

function summarizeDraftFromTools(
  executedTools: Array<{
    tool: string;
    access: string;
    isError: boolean;
    arguments: Record<string, unknown>;
    result: unknown;
  }>,
): { title: string; body: string } {
  const writeTools = executedTools.filter(
    (t) => t.access === 'write:transactions' && !t.isError,
  );
  if (writeTools.length === 1) {
    const tool = writeTools[0];
    const args = tool.arguments ?? {};
    const amountRaw = Number(args.amount);
    const amountLabel =
      Number.isFinite(amountRaw) && amountRaw > 0
        ? `₹${amountRaw.toLocaleString('en-IN')}`
        : '';
    const desc =
      typeof args.description === 'string' && args.description.trim()
        ? args.description.trim()
        : 'Shared receipt';
    const accountName =
      typeof args.paid_from === 'string' && args.paid_from.trim()
        ? args.paid_from.trim()
        : '';
    return {
      title: amountLabel ? `Draft saved · ${amountLabel}` : 'Draft saved by fynd.money AI',
      body: accountName
        ? `${desc} (${accountName}) · Tap to review in Drafts`
        : `${desc} · Tap to review or post in Drafts`,
    };
  }
  return {
    title: `${writeTools.length} drafts saved by fynd.money AI`,
    body: 'Tap to review and post them in Activity Drafts.',
  };
}

export async function processSharedPayloadInBackground(
  payload: SharedIntentPayload,
): Promise<'drafted' | 'needs_input' | 'needs_auth' | 'skipped' | 'error'> {
  const claimed = await claimShareProcessing(payload.id);
  if (!claimed) return 'skipped';

  clearNativeShare(payload.id);

  try {
    const [mode, accessToken] = await Promise.all([
      SecureStore.getItemAsync('app_mode'),
      SecureStore.getItemAsync('accessToken'),
    ]);
    if (mode !== 'local' && !accessToken) {
      await saveDeferredSharePayload(payload);
      await markShareOutcome(payload.id, {
        status: 'needs_auth',
        message: 'Sign in so fynd.money AI can draft your shared receipt.',
      });
      await notifyShareResult({
        title: 'Sign in to draft shared receipt',
        body: 'Tap to sign in to fynd.money and finish drafting.',
        route: '/auth/login',
        shareId: payload.id,
        type: 'share_auth',
      });
      return 'needs_auth';
    }

    let config = await getActiveAiConfig();
    let preset = getCloudProviderPreset(config.provider);
    let keyReady = preset.requiresApiKey
      ? Boolean(config.apiKey.trim())
      : Boolean(config.baseUrl.trim());

    if (!keyReady && mode !== 'local') {
      await syncAiSettingsFromServer().catch(() => ({ synced: false }));
      config = await getActiveAiConfig();
      preset = getCloudProviderPreset(config.provider);
      keyReady = preset.requiresApiKey
        ? Boolean(config.apiKey.trim())
        : Boolean(config.baseUrl.trim());
    }

    if (!keyReady) {
      await saveDeferredSharePayload(payload);
      await markShareOutcome(payload.id, {
        status: 'needs_input',
        message: `Add your ${preset.shortLabel} API key in AI Settings to auto-draft.`,
      });
      await notifyShareResult({
        title: 'AI setup needed for shared receipt',
        body: `Connect your ${preset.shortLabel} key to draft automatically.`,
        route: '/automation/engine-cloud',
        shareId: payload.id,
        type: 'share_needs_ai',
      });
      return 'needs_input';
    }

    const images: AgentImageAttachment[] = [];
    for (const file of payload.files.slice(0, MAX_SHARE_IMAGES)) {
      try {
        const base64 = await FileSystem.readAsStringAsync(file.uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        if (!base64) continue;
        images.push({
          uri: file.uri,
          mimeType: file.mimeType || 'image/jpeg',
          base64,
          name: file.name,
          size: file.size,
        });
      } catch {
        // Ignore unreadable image URI and continue with remaining files/text
      }
    }

    if (images.length === 0 && !payload.text) {
      await markShareOutcome(payload.id, {
        status: 'error',
        message: 'Could not read shared receipt.',
      });
      return 'error';
    }

    const prompt = buildSharedTransactionPrompt(payload);
    const result = await runMobileAgentTurn(
      [
        {
          role: 'user',
          content: prompt,
          ...(images.length > 0 ? { images } : {}),
        },
      ],
      undefined,
      {
        writePolicy: 'AUTO',
        writeMode: 'DRAFT',
        autonomous: true,
      },
    );

    const hasDrafted = result.executedTools.some(
      (t) => t.access === 'write:transactions' && !t.isError,
    );

    if (hasDrafted) {
      const summary = summarizeDraftFromTools(result.executedTools);
      await markShareOutcome(payload.id, {
        status: 'drafted',
        summary: summary.title,
        message: summary.body,
      });
      await notifyShareResult({
        title: summary.title,
        body: summary.body,
        route: '/(tabs)/transactions?view=drafts',
        shareId: payload.id,
        type: 'share_draft',
      });
      return 'drafted';
    }

    if (result.pendingActions.length > 0) {
      await DraftAccountProposalStore.addFromPendingActions(
        result.pendingActions,
        [
          {
            appName: 'Shared Receipt',
            title: payload.subject,
            text: payload.text || payload.subject || 'Shared receipt image',
          },
        ],
      ).catch(() => []);
    }

    await saveDeferredSharePayload(payload);
    const detail = (result.reply || 'Tap to finish drafting in fynd.money AI.').slice(0, 140);
    await markShareOutcome(payload.id, {
      status: 'needs_input',
      message: detail,
    });
    await notifyShareResult({
      title: 'Receipt needs a quick detail',
      body: detail,
      route: '/ai-agent',
      shareId: payload.id,
      type: 'share_needs_input',
    });
    return 'needs_input';
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not process shared receipt.';
    await saveDeferredSharePayload(payload);
    await markShareOutcome(payload.id, { status: 'error', message });
    await notifyShareResult({
      title: 'Could not auto-draft receipt',
      body: 'Tap to open fynd.money AI and review the shared item.',
      route: '/ai-agent',
      shareId: payload.id,
      type: 'share_error',
    });
    return 'error';
  }
}

export const headlessShareHandler = async (data: { payload?: unknown } | null | undefined) => {
  const parsed = parseSharedIntentPayload(data?.payload ?? data);
  if (!parsed) return;
  await processSharedPayloadInBackground(parsed);
};
