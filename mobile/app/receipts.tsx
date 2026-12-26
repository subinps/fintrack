import React, { useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
  Chip,
  Dialog,
  Divider,
  EmptyState,
  ErrorState,
  IconButton,
  ListItem,
  ProgressBar,
  Screen,
  SegmentedControl,
  Sheet,
  SkeletonList,
  SparkPulse,
  Text,
  TextField,
  useTheme,
} from '../src/design-system';
import { radius, space } from '../src/design-system/tokens';
import { useAuth } from '../src/context/AuthContext';
import { ReceiptPreviewModal } from '../src/components/ReceiptPreviewModal';
import {
  useAllAttachments,
  useAttachmentUsage,
  useDeleteAttachment,
  useGetTransactions,
  useUnlinkedAttachments,
  useUpdateAttachment,
  useUploadAttachment,
  type TransactionAttachment,
} from '../src/hooks/useQueries';
import {
  captureReceiptPhoto,
  consumePendingReceiptPhoto,
  downloadAttachmentToCache,
  filenameToDescription,
  formatFileBytes,
  isImageAttachment,
  isPdfAttachment,
  pickReceiptFiles,
  shareOrOpenAttachment,
} from '../src/lib/attachments';
import * as FileSystem from 'expo-file-system';
import { errorMessage, notifyError, notifySuccess } from '../src/lib/notify';
import {
  getActiveChatSnapshot,
  runMobileChatTurnInBackground,
  subscribeActiveChat,
} from '../src/services/activeAiChat';
import type { AgentImageAttachment } from '../src/services/aiProviders';
import { createChatThreadId, type PersistedChatBubble } from '../src/services/chatHistory';

type VaultFilter = 'unlinked' | 'all';

type ReceiptAiJob = {
  chatId: string;
  status: 'processing' | 'done' | 'error';
  error?: string;
};

// Persists receipt AI processing status across screen navigation in the session.
const receiptAiJobs = new Map<string, ReceiptAiJob>();

export default function ReceiptsVaultScreen() {
  const router = useRouter();
  const { colors, locale } = useTheme();
  const { isLocalMode } = useAuth();
  const attachmentsBlocked = isLocalMode && Platform.OS === 'web';
  const enabled = !attachmentsBlocked;

  const [filter, setFilter] = useState<VaultFilter>('all');
  const [, setJobsTick] = useState(0);
  const bumpJobs = () => setJobsTick((n) => n + 1);
  useEffect(() => subscribeActiveChat(() => bumpJobs()), []);
  const unlinkedQuery = useUnlinkedAttachments(enabled);
  const allQuery = useAllAttachments(enabled && filter === 'all');
  const usageQuery = useAttachmentUsage(enabled);
  const txQuery = useGetTransactions('COMPLETED', 60);

  const uploadAttachment = useUploadAttachment();
  const updateAttachment = useUpdateAttachment();
  const deleteAttachment = useDeleteAttachment();

  const [actionTarget, setActionTarget] = useState<TransactionAttachment | null>(null);
  const [renameTarget, setRenameTarget] = useState<TransactionAttachment | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<TransactionAttachment | null>(null);
  const [linkTarget, setLinkTarget] = useState<TransactionAttachment | null>(null);
  const [previewImage, setPreviewImage] = useState<{ uri: string; title: string; attachment: TransactionAttachment } | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [capturingCamera, setCapturingCamera] = useState(false);

  const items = useMemo(
    () => (filter === 'unlinked' ? unlinkedQuery.data ?? [] : allQuery.data ?? []),
    [filter, unlinkedQuery.data, allQuery.data],
  );
  const loading = filter === 'unlinked' ? unlinkedQuery.isLoading : allQuery.isLoading;
  const listError = filter === 'unlinked' ? unlinkedQuery.isError : allQuery.isError;
  const listRefetching = filter === 'unlinked' ? unlinkedQuery.isRefetching : allQuery.isRefetching;
  const usage = usageQuery.data;

  const uploadPickedFiles = async (files: Parameters<typeof uploadAttachment.mutateAsync>[0]['file'][]) => {
    for (const file of files) {
      await uploadAttachment.mutateAsync({ file, transactionId: null });
    }
    notifySuccess(files.length === 1 ? 'Receipt uploaded' : `${files.length} receipts uploaded`);
  };

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void consumePendingReceiptPhoto().then(async ({ files, rejectedReason }) => {
      if (!active) return;
      if (rejectedReason) notifyError(rejectedReason);
      if (files.length === 0) return;
      try {
        await uploadPickedFiles(files);
      } catch (error) {
        notifyError(errorMessage(error, 'Could not upload captured receipt'));
      }
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  const handleUpload = async (source: 'files' | 'camera' = 'files') => {
    if (source === 'camera' && capturingCamera) return;
    if (source === 'camera') setCapturingCamera(true);
    try {
      const { files, rejectedReason } =
        source === 'camera' ? await captureReceiptPhoto() : await pickReceiptFiles(true);
      if (rejectedReason) notifyError(rejectedReason);
      if (files.length === 0) return;

      await uploadPickedFiles(files);
    } catch (error) {
      notifyError(errorMessage(error, source === 'camera' ? 'Could not capture receipt photo' : 'Could not upload receipt'));
    } finally {
      if (source === 'camera') setCapturingCamera(false);
    }
  };

  const handleOpen = async (att: TransactionAttachment) => {
    setOpeningId(att.id);
    try {
      if (isImageAttachment(att.mimeType, att.filename)) {
        const localUri = await downloadAttachmentToCache(att);
        setPreviewImage({ uri: localUri, title: att.filename, attachment: att });
      } else {
        await shareOrOpenAttachment(att);
      }
    } catch (error) {
      notifyError(errorMessage(error, 'Could not open receipt'));
    } finally {
      setOpeningId(null);
    }
  };

  const handleRename = async () => {
    if (!renameTarget) return;
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      notifyError('File name cannot be empty');
      return;
    }
    try {
      await updateAttachment.mutateAsync({ id: renameTarget.id, filename: trimmed });
      setRenameTarget(null);
      notifySuccess('Receipt renamed');
    } catch (error) {
      notifyError(errorMessage(error, 'Could not rename receipt'));
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteAttachment.mutateAsync(deleteTarget.id);
      setDeleteTarget(null);
      notifySuccess('Receipt deleted');
    } catch (error) {
      notifyError(errorMessage(error, 'Could not delete receipt'));
    }
  };

  const handleCreateTransaction = (att: TransactionAttachment) => {
    const suggested = filenameToDescription(att.filename);
    router.push({
      pathname: '/add-transaction',
      params: {
        attachmentId: att.id,
        ...(suggested ? { description: suggested } : {}),
      },
    });
  };

  const openReceiptChat = (chatId: string) => {
    router.push({ pathname: '/ai-agent', params: { chatId } });
  };

  const handleProcessWithAi = async (att: TransactionAttachment) => {
    const existing = receiptAiJobs.get(att.id);
    if (existing) {
      openReceiptChat(existing.chatId);
      return;
    }

    const snap = getActiveChatSnapshot();
    if (snap.inFlightChatId) {
      notifyError('Another AI request is already running. Wait a moment or open chat.');
      return;
    }

    const chatId = createChatThreadId();
    receiptAiJobs.set(att.id, { chatId, status: 'processing' });
    bumpJobs();

    const hydratedImages: AgentImageAttachment[] = [];
    if (isImageAttachment(att.mimeType)) {
      try {
        const localUri = await downloadAttachmentToCache(att);
        const base64 = await FileSystem.readAsStringAsync(localUri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        hydratedImages.push({
          uri: localUri,
          mimeType: att.mimeType || 'image/jpeg',
          base64,
          name: att.filename || 'receipt.jpg',
          size: att.sizeBytes,
        });
      } catch {
        // Still proceed with prompt text if local image hydration fails.
      }
    }

    const promptText = `Create a transaction from my receipt "${att.filename || 'receipt'}" (attachment #${att.id}). Extract merchant, date, and amount clearly.`;
    const userBubble: PersistedChatBubble = {
      id: `user_${Date.now()}`,
      role: 'user',
      content: promptText,
      createdAt: Date.now(),
      ...(hydratedImages.length > 0
        ? {
            images: hydratedImages.map((img) => ({
              uri: img.uri,
              mimeType: img.mimeType,
              name: img.name,
              size: img.size,
            })),
          }
        : {}),
    };

    void runMobileChatTurnInBackground({
      targetChatId: chatId,
      history: [userBubble],
      hydratedImages,
      initialStatus: 'Reading receipt…',
      onErrorToast: (msg) => notifyError(msg),
    }).then((result) => {
      receiptAiJobs.set(att.id, {
        chatId,
        status: result.ok ? 'done' : 'error',
        error: result.errorMessage,
      });
      bumpJobs();
    });
  };

  return (
    <Screen
      title="Receipts & documents"
      eyebrow="RECEIPT VAULT"
      info="receipts"
      refreshing={listRefetching}
      onRefresh={() => {
        void (filter === 'unlinked' ? unlinkedQuery.refetch() : allQuery.refetch());
        void usageQuery.refetch();
      }}
      right={
        !attachmentsBlocked ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
            <IconButton
              icon="camera-outline"
              label="Take photo"
              onPress={() => void handleUpload('camera')}
            />
            <Button
              label={uploadAttachment.isPending ? 'Uploading…' : 'Upload'}
              size="sm"
              icon="cloud-upload-outline"
              loading={uploadAttachment.isPending}
              onPress={() => void handleUpload('files')}
            />
          </View>
        ) : undefined
      }
    >
      {attachmentsBlocked ? (
        <EmptyState
          icon="cloud-offline-outline"
          title="Connect your fynd.money server"
          body="Browser offline mode cannot persist binary receipt files. Use the mobile app or connect a fynd.money server."
        />
      ) : (
        <View style={styles.stack}>
          {usage ? (() => {
            const isDrive = usage.provider === 'google_drive';
            const displayUsed = isDrive && usage.externalUsedBytes != null ? usage.externalUsedBytes : usage.usedBytes;
            const displayMax = isDrive ? (usage.externalMaxBytes ?? null) : (usage.maxBytes ?? null);
            const countLabel = `${usage.count} ${usage.count === 1 ? 'file' : 'files'}`;
            const quotaLabel =
              isDrive && displayMax != null
                ? `${formatFileBytes(displayUsed)} / ${formatFileBytes(displayMax)} (${countLabel})`
                : isDrive && usage.externalUsedBytes != null
                  ? `${formatFileBytes(usage.externalUsedBytes)} used · No fixed limit (${countLabel})`
                  : isDrive
                    ? `Drive space unavailable · ${formatFileBytes(usage.usedBytes)} (${countLabel})`
                    : `${formatFileBytes(usage.usedBytes)}${displayMax == null ? ' · Unlimited' : ` / ${formatFileBytes(displayMax)}`} (${countLabel})`;
            return (
              <Card padding={space.md} style={styles.usageCard}>
                <View style={styles.usageRow}>
                  <Text variant="label">
                    Storage used
                    {usage.provider === 'google_drive'
                      ? ' · Google Drive'
                      : usage.provider === 'telegram'
                        ? ' · Telegram'
                        : usage.provider === 'r2'
                          ? ' · R2'
                          : ''}
                  </Text>
                  <Text variant="caption" tone="muted" tabular>
                    {quotaLabel}
                  </Text>
                </View>
                <ProgressBar
                  value={displayMax != null && displayMax > 0 ? Math.min(1, displayUsed / displayMax) : 0}
                  height={6}
                />
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: space.xs, paddingTop: 2 }}>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {[
                      { id: 'local', label: 'Server' },
                      { id: 'google_drive', label: 'Google Drive' },
                      { id: 'telegram', label: 'Telegram' },
                      { id: 'r2', label: 'R2' },
                    ].map((opt) => {
                      const active = (usage.provider ?? 'local') === opt.id;
                      return (
                        <Chip
                          key={opt.id}
                          label={opt.label}
                          compact
                          selected={active}
                          onPress={() => router.push('/settings/storage')}
                        />
                      );
                    })}
                  </View>
                  <Button
                    label="Storage settings"
                    variant="ghost"
                    size="sm"
                    icon="settings-outline"
                    onPress={() => router.push('/settings/storage')}
                  />
                </View>
              </Card>
            );
          })() : null}

          <SegmentedControl<VaultFilter>
            variant="tabs"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'unlinked', label: `Unlinked (${unlinkedQuery.data?.length ?? 0})` },
              { value: 'all', label: 'All receipts' },
            ]}
          />

          {listError ? (
            <ErrorState
              message="Could not load receipts."
              onRetry={() => void (filter === 'unlinked' ? unlinkedQuery.refetch() : allQuery.refetch())}
            />
          ) : loading ? (
            <SkeletonList rows={4} />
          ) : items.length === 0 ? (
            <EmptyState
              icon="receipt-outline"
              title={filter === 'unlinked' ? 'No unlinked receipts' : 'No receipts uploaded yet'}
              body="Upload photos or PDFs here and link them to transactions anytime."
              actionLabel="Upload photo or PDF"
              onAction={() => void handleUpload()}
            />
          ) : (
            <View style={styles.list}>
              {items.map((att) => {
                const isImg = isImageAttachment(att.mimeType, att.filename);
                const isPdf = isPdfAttachment(att.mimeType, att.filename);
                return (
                  <Card key={att.id} padding={space.md} style={styles.itemCard}>
                    <Pressable
                      unstable_pressDelay={0}
                      pressRetentionOffset={8}
                      android_ripple={{ color: colors.borderStrong }}
                      onPress={() => void handleOpen(att)}
                      style={({ pressed }) => [styles.itemHeader, pressed ? { opacity: 0.78 } : null]}
                    >
                      <View style={[styles.iconBox, { backgroundColor: colors.surfaceStrong, borderColor: colors.border }]}>
                        {openingId === att.id ? (
                          <SparkPulse size="sm" color={colors.primary} />
                        ) : (
                          <Ionicons
                            name={isImg ? 'image-outline' : isPdf ? 'document-text-outline' : 'attach-outline'}
                            size={20}
                            color={colors.primaryStrong}
                          />
                        )}
                      </View>
                      <View style={styles.flex}>
                        <Text variant="label" numberOfLines={1}>
                          {att.filename}
                        </Text>
                        <Text variant="caption" tone="muted">
                          {formatFileBytes(att.sizeBytes)} · {new Date(att.createdAt).toLocaleDateString(locale)}
                          {att.transactionId ? ` · Linked #${att.transactionId}` : ' · Unlinked'}
                        </Text>
                      </View>
                      <IconButton
                        icon="ellipsis-vertical"
                        label={`More actions for ${att.filename}`}
                        onPress={() => setActionTarget(att)}
                      />
                    </Pressable>

                    <View style={styles.chipRow}>
                      <Chip
                        label={isImg ? 'Preview' : 'Open PDF'}
                        icon={isImg ? 'eye-outline' : 'open-outline'}
                        compact
                        onPress={() => void handleOpen(att)}
                      />
                      {!att.transactionId ? (
                        <>
                          <Chip
                            label="New transaction"
                            icon="add-circle-outline"
                            compact
                            selected
                            onPress={() => handleCreateTransaction(att)}
                          />
                          {(() => {
                            const job = receiptAiJobs.get(att.id);
                            if (job?.status === 'processing') {
                              return (
                                <Chip
                                  label="Processing… · View chat"
                                  icon="hourglass-outline"
                                  compact
                                  selected
                                  tone={colors.primary}
                                  onPress={() => openReceiptChat(job.chatId)}
                                />
                              );
                            }
                            if (job?.status === 'done') {
                              return (
                                <Chip
                                  label="AI ready · View chat"
                                  icon="checkmark-circle-outline"
                                  compact
                                  selected
                                  tone={colors.income}
                                  onPress={() => openReceiptChat(job.chatId)}
                                />
                              );
                            }
                            if (job?.status === 'error') {
                              return (
                                <Chip
                                  label="AI failed · View chat"
                                  icon="alert-circle-outline"
                                  compact
                                  selected
                                  tone={colors.expense}
                                  onPress={() => openReceiptChat(job.chatId)}
                                />
                              );
                            }
                            return (
                              <Chip
                                label="Process with Fynd AI"
                                icon="sparkles-outline"
                                compact
                                onPress={() => void handleProcessWithAi(att)}
                              />
                            );
                          })()}
                          <Chip
                            label="Link existing"
                            icon="link-outline"
                            compact
                            onPress={() => setLinkTarget(att)}
                          />
                        </>
                      ) : (
                        <>
                          <Chip
                            label="View transaction"
                            icon="arrow-forward-outline"
                            compact
                            onPress={() => router.push(`/edit-transaction/${att.transactionId}`)}
                          />
                          <Chip
                            label="Unlink"
                            icon="unlink-outline"
                            compact
                            onPress={async () => {
                              try {
                                await updateAttachment.mutateAsync({ id: att.id, transactionId: null });
                                notifySuccess('Receipt unlinked');
                              } catch (err) {
                                notifyError(errorMessage(err, 'Could not unlink receipt'));
                              }
                            }}
                          />
                        </>
                      )}
                    </View>
                  </Card>
                );
              })}
            </View>
          )}
        </View>
      )}

      <Sheet
        visible={linkTarget !== null}
        onClose={() => setLinkTarget(null)}
        title="Link to transaction"
        description={linkTarget?.filename}
      >
        {(txQuery.data ?? []).length === 0 ? (
          <Text variant="body" tone="muted">
            No transactions available yet. Create one instead.
          </Text>
        ) : (
          <View style={styles.list}>
            {(txQuery.data ?? []).slice(0, 30).map((tx) => (
              <Pressable
                key={tx.id}
                onPress={async () => {
                  if (!linkTarget) return;
                  try {
                    await updateAttachment.mutateAsync({ id: linkTarget.id, transactionId: tx.id });
                    setLinkTarget(null);
                    notifySuccess('Receipt linked to transaction');
                  } catch (err) {
                    notifyError(errorMessage(err, 'Could not link receipt'));
                  }
                }}
                style={[styles.txPickRow, { borderColor: colors.border, backgroundColor: colors.surfaceStrong }]}
              >
                <View style={styles.flex}>
                  <Text variant="label" numberOfLines={1}>
                    {tx.description}
                  </Text>
                  <Text variant="caption" tone="muted">
                    {new Date(tx.date).toLocaleDateString(locale)}
                  </Text>
                </View>
                <Ionicons name="link-outline" size={18} color={colors.primaryStrong} />
              </Pressable>
            ))}
          </View>
        )}
      </Sheet>

      <Sheet
        visible={actionTarget !== null}
        onClose={() => setActionTarget(null)}
        title={actionTarget?.filename ?? 'Receipt actions'}
        description="Preview, rename or remove this receipt."
      >
        {actionTarget ? (
          <View style={{ gap: space.sm, paddingBottom: space.xl }}>
            <Card padding={0}>
              <ListItem
                title={isImageAttachment(actionTarget.mimeType, actionTarget.filename) ? 'Preview receipt' : 'Open PDF'}
                icon={isImageAttachment(actionTarget.mimeType, actionTarget.filename) ? 'eye-outline' : 'open-outline'}
                divider
                chevron
                onPress={() => {
                  const target = actionTarget;
                  setActionTarget(null);
                  void handleOpen(target);
                }}
              />
              <ListItem
                title="Rename file"
                icon="pencil-outline"
                chevron
                onPress={() => {
                  const target = actionTarget;
                  setActionTarget(null);
                  setRenameTarget(target);
                  setRenameDraft(target.filename);
                }}
              />
            </Card>
            <Divider />
            <Button
              label="Delete receipt"
              variant="ghost"
              icon="trash-outline"
              accent={colors.expense}
              fullWidth
              onPress={() => {
                const target = actionTarget;
                setActionTarget(null);
                setDeleteTarget(target);
              }}
            />
          </View>
        ) : null}
      </Sheet>

      <Dialog
        visible={renameTarget !== null}
        title="Rename receipt"
        icon="pencil-outline"
        onClose={() => setRenameTarget(null)}
        actions={[
          { label: 'Cancel', variant: 'ghost', onPress: () => setRenameTarget(null) },
          {
            label: updateAttachment.isPending ? 'Saving…' : 'Save',
            variant: 'filled',
            loading: updateAttachment.isPending,
            onPress: () => void handleRename(),
          },
        ]}
      >
        <TextField
          label="File name"
          value={renameDraft}
          onChangeText={setRenameDraft}
          autoFocus
          returnKeyType="done"
          onSubmitEditing={() => void handleRename()}
        />
      </Dialog>

      <Dialog
        visible={deleteTarget !== null}
        title="Delete receipt?"
        message={`"${deleteTarget?.filename ?? ''}" will be permanently removed.`}
        icon="trash-outline"
        iconColor={colors.expense}
        onClose={() => setDeleteTarget(null)}
        actions={[
          { label: 'Keep', variant: 'outline', onPress: () => setDeleteTarget(null) },
          {
            label: 'Delete',
            variant: 'danger',
            loading: deleteAttachment.isPending,
            onPress: () => void handleDelete(),
          },
        ]}
      />

      <ReceiptPreviewModal
        visible={previewImage !== null}
        uri={previewImage?.uri ?? null}
        title={previewImage?.title}
        onShare={
          previewImage ? () => void shareOrOpenAttachment(previewImage.attachment) : undefined
        }
        onClose={() => setPreviewImage(null)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.md },
  usageCard: { gap: space.xs },
  usageRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  center: { paddingVertical: space.xl, alignItems: 'center' },
  list: { gap: space.sm },
  itemCard: { gap: space.sm },
  itemHeader: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  iconBox: {
    width: 38,
    height: 38,
    borderRadius: radius.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  txPickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  flex: { flex: 1 },
});
