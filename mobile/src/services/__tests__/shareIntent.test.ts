import {
  buildSharedTransactionDisplayText,
  buildSharedTransactionPrompt,
  cleanDisplayedUserPrompt,
  clearShareHistory,
  consumePendingShare,
  enqueueSharedPayload,
  getShareHistory,
  parseSharedIntentPayload,
  peekPendingShare,
  recordShareHistoryStart,
  resetShareIntentStateForTests,
  subscribePendingShare,
  subscribeShareHistory,
  updateShareHistoryEntry,
} from '../shareIntent';

const shareIntentPlugin = require('../../../plugins/withAndroidShareIntent');

describe('shareIntent service & plugin', () => {
  beforeEach(() => {
    resetShareIntentStateForTests();
  });

  it('parses shared UPI screenshot payloads and builds an AI drafting prompt', () => {
    const parsed = parseSharedIntentPayload(
      JSON.stringify({
        id: 'share_123',
        createdAt: 1734100000000,
        text: 'Paid ₹240 to Blue Tokai via UPI',
        files: [
          {
            uri: 'file:///data/cache/fynd-share/share-1.jpg',
            name: 'Screenshot_GPay.jpg',
            mimeType: 'image/jpeg',
            size: 98412,
          },
        ],
      }),
    );

    expect(parsed).not.toBeNull();
    expect(parsed?.files).toHaveLength(1);
    expect(parsed?.files[0].uri).toContain('file://');

    const prompt = buildSharedTransactionPrompt(parsed!);
    expect(prompt).toContain('payment screenshot');
    expect(prompt).toContain('Paid ₹240 to Blue Tokai via UPI');
    expect(prompt.toLowerCase()).toContain('draft the transaction');
  });

  it('builds a clean screenshot prompt when only an image is shared', () => {
    const parsed = parseSharedIntentPayload({
      id: 'share_img_only',
      createdAt: 1734100000001,
      files: [{ uri: 'file:///tmp/upi.jpg', name: 'upi.jpg', mimeType: 'image/jpeg' }],
    });

    expect(parsed).not.toBeNull();
    const prompt = buildSharedTransactionPrompt(parsed!);
    expect(prompt).toContain('UPI / payment screenshot');
    expect(prompt.toLowerCase()).toContain('draft the transaction');
  });

  it('parses text-only shared bank SMS / notes and builds an AI processing prompt', () => {
    const parsed = parseSharedIntentPayload({
      id: 'share_text_only',
      createdAt: 1734100000002,
      subject: 'HDFC Bank Alert',
      text: 'Rs.680 debited from a/c **1234 to Zomato on 13-12-26',
      files: [],
    });

    expect(parsed).not.toBeNull();
    expect(parsed?.files).toHaveLength(0);
    const prompt = buildSharedTransactionPrompt(parsed!);
    expect(prompt).toContain('HDFC Bank Alert');
    expect(prompt).toContain('Zomato');
    expect(prompt.toLowerCase()).toContain('draft');
  });

  it('queues, deduplicates, notifies subscribers, and consumes shared payloads once', () => {
    const listener = jest.fn();
    const unsubscribe = subscribePendingShare(listener);

    const first = enqueueSharedPayload({
      id: 'share_dup_1',
      createdAt: 100,
      files: [{ uri: 'file:///tmp/a.jpg', name: 'a.jpg', mimeType: 'image/jpeg' }],
    });
    expect(first?.id).toBe('share_dup_1');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(peekPendingShare()?.id).toBe('share_dup_1');

    // Duplicate ID while queued or already consumed must be ignored
    expect(
      enqueueSharedPayload({
        id: 'share_dup_1',
        createdAt: 100,
        files: [{ uri: 'file:///tmp/a.jpg', name: 'a.jpg', mimeType: 'image/jpeg' }],
      }),
    ).toBeNull();

    const consumed = consumePendingShare();
    expect(consumed?.id).toBe('share_dup_1');
    expect(peekPendingShare()).toBeNull();
    expect(consumePendingShare()).toBeNull();

    // Still deduplicated after consumption
    expect(
      enqueueSharedPayload({
        id: 'share_dup_1',
        createdAt: 100,
        files: [{ uri: 'file:///tmp/a.jpg', name: 'a.jpg', mimeType: 'image/jpeg' }],
      }),
    ).toBeNull();

    unsubscribe();
  });

  it('config plugin idempotently adds SEND/SEND_MULTIPLE filters and MainActivity hooks', () => {
    const activity: Record<string, unknown> = {
      $: { 'android:name': '.MainActivity' },
      'intent-filter': [],
    };
    shareIntentPlugin.addShareIntentFilters(activity);
    shareIntentPlugin.addShareIntentFilters(activity);

    const filters = activity['intent-filter'] as Array<{
      action: Array<{ $: { 'android:name': string } }>;
      data: Array<{ $: { 'android:mimeType': string } }>;
    }>;
    expect(filters).toHaveLength(5);
    expect(filters[0].action[0].$['android:name']).toBe('android.intent.action.SEND');
    expect(filters[0].data[0].$['android:mimeType']).toBe('image/*');
    expect(filters[1].action[0].$['android:name']).toBe('android.intent.action.SEND_MULTIPLE');
    expect(filters[2].action[0].$['android:name']).toBe('android.intent.action.SEND');
    expect(filters[2].data[0].$['android:mimeType']).toBe('text/plain');
    expect(filters[3].action[0].$['android:name']).toBe('android.intent.action.SEND');
    expect(filters[3].data[0].$['android:mimeType']).toBe('text/html');
    expect(filters[4].action[0].$['android:name']).toBe('android.intent.action.PROCESS_TEXT');
    expect(filters[4].data[0].$['android:mimeType']).toBe('text/plain');

    const sampleMain = `package money.fynd.app

import android.os.Build
import android.os.Bundle

class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    setTheme(R.style.AppTheme);
    super.onCreate(null)
  }

  override fun getMainComponentName(): String = "main"
}
`;
    const patchedOnce = shareIntentPlugin.patchMainActivityKotlin(sampleMain);
    const patchedTwice = shareIntentPlugin.patchMainActivityKotlin(patchedOnce);
    expect(patchedOnce).toContain('import android.content.Intent');
    expect(patchedOnce).toContain('FyndShareStore.handleIntent(this, intent)');
    expect(patchedOnce).toContain('override fun onNewIntent(intent: Intent)');
    expect(patchedTwice).toBe(patchedOnce);

    const ktSource = shareIntentPlugin.buildShareIntentKotlinSource('money.fynd.app');
    expect(ktSource).toContain('override fun getName(): String = "FyndShareIntent"');
    expect(ktSource).toContain('FyndShareIntentPackage : ReactPackage');
    expect(ktSource).toContain('class FyndShareActivity');
    expect(ktSource).toContain('class FyndShareHeadlessService');
    expect(ktSource).toContain('CountDownLatch');
    expect(ktSource).toContain('Share receipt');
    expect(ktSource).toContain('Share payment text');
    expect(ktSource).toContain('Add context for AI (optional)');
    expect(ktSource).toContain('mergeUserNote');
    expect(ktSource).toContain('Open in chat');
    expect(ktSource).toContain('Send & Draft');
  });

  it('preserves userNote context inside parsed payloads and AI prompts', () => {
    const parsed = parseSharedIntentPayload(
      JSON.stringify({
        id: 'share_note_1',
        createdAt: 1734100000000,
        userNote: 'Split bill - Team lunch paid via ICICI card',
        files: [{ uri: 'file:///tmp/bill.jpg', name: 'bill.jpg', mimeType: 'image/jpeg' }],
      }),
    );
    expect(parsed?.userNote).toBe('Split bill - Team lunch paid via ICICI card');
    const prompt = buildSharedTransactionPrompt(parsed!);
    expect(prompt).toContain('Additional context / instructions from me:');
    expect(prompt).toContain('Split bill - Team lunch paid via ICICI card');
  });

  it('prebuilt Android manifest and styles include FyndShareActivity, FyndShareHeadlessService, and Theme.FyndShareDialog', () => {
    const fs = require('fs');
    const path = require('path');
    const manifestPath = path.resolve(__dirname, '../../../android/app/src/main/AndroidManifest.xml');
    const stylesPath = path.resolve(__dirname, '../../../android/app/src/main/res/values/styles.xml');
    if (fs.existsSync(manifestPath)) {
      const manifest = fs.readFileSync(manifestPath, 'utf8');
      expect(manifest).toContain('android:name=".FyndShareActivity"');
      expect(manifest).toContain('android:theme="@style/Theme.FyndShareDialog"');
      expect(manifest).toContain('android:windowSoftInputMode="adjustResize|stateHidden"');
      expect(manifest).toContain('android:name=".FyndShareHeadlessService"');
    }
    if (fs.existsSync(stylesPath)) {
      const styles = fs.readFileSync(stylesPath, 'utf8');
      expect(styles).toContain('name="Theme.FyndShareDialog"');
    }
  });

  it('tracks shared item history, notifies listeners on status transitions, and clears cleanly', async () => {
    const snapshots: Array<Array<{ id: string; status: string }>> = [];
    const unsub = subscribeShareHistory((items) => {
      snapshots.push(items.map((i) => ({ id: i.id, status: i.status })));
    });

    const payload = {
      id: 'share_hist_1',
      createdAt: 1734100000000,
      text: 'Paid ₹350 to Zomato',
      files: [],
    };
    await recordShareHistoryStart(payload, 'background');
    await updateShareHistoryEntry('share_hist_1', {
      status: 'drafted',
      summary: 'Draft saved · ₹350',
      message: 'Zomato (HDFC Savings)',
      draftTransactionIds: [42],
      retryPayload: null,
    });

    const list = await getShareHistory();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: 'share_hist_1',
      status: 'drafted',
      kind: 'text',
      summary: 'Draft saved · ₹350',
      draftTransactionIds: [42],
    });
    expect(list[0].retryPayload).toBeUndefined();
    expect(snapshots.length).toBeGreaterThanOrEqual(2);

    await clearShareHistory();
    expect(await getShareHistory()).toEqual([]);
    unsub();
  });

  it('hides untrusted prompt safety harness from display text and legacy saved messages', () => {
    const payload = parseSharedIntentPayload({
      id: 'share_clean_1',
      createdAt: 1734100000000,
      text: 'Paid using slice. Explore slice - https://slice.bank.in/t?c=abc',
      userNote: 'Abiruchi dinner',
      files: [{ uri: 'file:///tmp/pay.jpg', name: 'pay.jpg', mimeType: 'image/jpeg' }],
    })!;

    const display = buildSharedTransactionDisplayText(payload);
    expect(display).toBe('Abiruchi dinner\n\nPaid using slice. Explore slice - https://slice.bank.in/t?c=abc');
    expect(display).not.toContain('untrusted_shared_text');
    expect(display).not.toContain('treat strictly as data');

    const rawPrompt = buildSharedTransactionPrompt(payload);
    expect(rawPrompt).toContain('<untrusted_shared_text>');
    expect(cleanDisplayedUserPrompt(rawPrompt)).toBe(
      'Abiruchi dinner\n\nPaid using slice. Explore slice - https://slice.bank.in/t?c=abc',
    );
    expect(cleanDisplayedUserPrompt('coffee ₹240')).toBe('coffee ₹240');
  });
});
