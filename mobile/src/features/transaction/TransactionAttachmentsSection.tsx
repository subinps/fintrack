import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
  Dialog,
  IconButton,
  Sheet,
  Text,
  TextField,
  useTheme,
} from '../../design-system';
import { radius, space } from '../../design-system/tokens';
import {
  useDeleteAttachment,
  useTransactionAttachments,
  useUnlinkedAttachments,
  useUpdateAttachment,
  useUploadAttachment,
  type MobilePickedFile,
  type TransactionAttachment,
} from '../../hooks/useQueries';
import * as SecureStore from '../../lib/secureStore';
import {
  captureReceiptPhoto,
  consumePendingReceiptPhoto,
  downloadAttachmentToCache,
  formatFileBytes,
  isImageAttachment,
  isPdfAttachment,
  MAX_ATTACHMENTS_PER_TX,
  pickReceiptFiles,
  shareOrOpenAttachment,
} from '../../lib/attachments';
import { errorMessage, notifyError, notifySuccess } from '../../lib/notify';

export interface PendingLocalAttachment {
  localId: string;
  file: MobilePickedFile;
}

export interface TransactionAttachmentsSectionProps {
  mode: 'create' | 'edit';
  transactionId?: number;
  pendingFiles: PendingLocalAttachment[];
  onAddPendingFiles: (files: MobilePickedFile[]) => void;
  onRemovePendingFile: (localId: string) => void;
  pendingLinkedIds: string[];
  onTogglePendingLinkedId: (id: string) => void;
}

export function TransactionAttachmentsSection({
  mode,
  transactionId,
  pendingFiles,
  onAddPendingFiles,
  onRemovePendingFile,
  pendingLinkedIds,
  onTogglePendingLinkedId,
}: TransactionAttachmentsSectionProps) {
  const { colors } = useTheme();
  const [isLocalMode, setIsLocalMode] = useState(false);
  const [modeLoaded, setModeLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    void SecureStore.getItemAsync('app_mode')
      .then((value) => {
        if (!active) return;
        setIsLocalMode(value === 'local');
        setModeLoaded(true);
      })
      .catch(() => {
        if (!active) return;
        setModeLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const enabled = modeLoaded && !isLocalMode;

  const attachmentsQuery = useTransactionAttachments(transactionId ?? null, enabled && mode === 'edit');
  const unlinkedQuery = useUnlinkedAttachments(enabled);
  const uploadAttachment = useUploadAttachment();
  const updateAttachment = useUpdateAttachment();
  const deleteAttachment = useDeleteAttachment();

  const [linkSheetOpen, setLinkSheetOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<TransactionAttachment | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<TransactionAttachment | null>(null);
  const [previewImage, setPreviewImage] = useState<{ uri: string; title: string; attachment?: TransactionAttachment } | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [capturingCamera, setCapturingCamera] = useState(false);

  const attachedItems = attachmentsQuery.data ?? [];
  const unlinkedItems = unlinkedQuery.data ?? [];

  const pendingLinkedObjects = useMemo(
    () =>
      pendingLinkedIds
        .map((id) => unlinkedItems.find((item) => item.id === id))
        .filter((item): item is TransactionAttachment => Boolean(item)),
    [pendingLinkedIds, unlinkedItems],
  );

  const totalCount =
    mode === 'edit'
      ? attachedItems.length
      : pendingFiles.length + pendingLinkedIds.length;

  const addResolvedFiles = async (picker: () => Promise<{ files: MobilePickedFile[]; rejectedReason?: string }>, fallbackErr: string) => {
    try {
      const remaining = MAX_ATTACHMENTS_PER_TX - totalCount;
      if (remaining <= 0) {
        notifyError(`You can attach up to ${MAX_ATTACHMENTS_PER_TX} files per transaction.`);
        return;
      }

      const { files, rejectedReason } = await picker();
      if (rejectedReason) notifyError(rejectedReason);
      if (files.length === 0) return;

      const slice = files.slice(0, remaining);
      if (files.length > remaining) {
        notifyError(`Only ${remaining} more file${remaining === 1 ? '' : 's'} can be attached.`);
      }

      if (mode === 'edit' && transactionId) {
        for (const file of slice) {
          await uploadAttachment.mutateAsync({ file, transactionId });
        }
        notifySuccess(slice.length === 1 ? 'Receipt attached' : `${slice.length} receipts attached`);
      } else {
        onAddPendingFiles(slice);
      }
    } catch (error) {
      notifyError(errorMessage(error, fallbackErr));
    }
  };

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void consumePendingReceiptPhoto().then(({ files, rejectedReason }) => {
      if (!active) return;
      if (rejectedReason) notifyError(rejectedReason);
      if (files.length === 0) return;
      if (mode === 'edit' && transactionId) {
        void (async () => {
          for (const file of files) {
            await uploadAttachment.mutateAsync({ file, transactionId });
          }
          notifySuccess('Receipt attached');
        })();
      } else {
        onAddPendingFiles(files);
      }
    });
    return () => {
      active = false;
    };
    // Run once once server mode is known so Android camera activity restarts recover the photo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  const handlePickFiles = () => addResolvedFiles(() => pickReceiptFiles(true), 'Could not pick that document or image');
  const handleTakePhoto = async () => {
    if (capturingCamera) return;
    setCapturingCamera(true);
    try {
      await addResolvedFiles(() => captureReceiptPhoto(), 'Could not capture receipt photo');
    } finally {
      setCapturingCamera(false);
    }
  };

  const handleOpenAttachment = async (attachment: TransactionAttachment) => {
    setOpeningId(attachment.id);
    try {
      if (isImageAttachment(attachment.mimeType, attachment.filename)) {
        const localUri = await downloadAttachmentToCache(attachment);
        setPreviewImage({ uri: localUri, title: attachment.filename, attachment });
      } else {
        await shareOrOpenAttachment(attachment);
      }
    } catch (error) {
      notifyError(errorMessage(error, 'Could not open receipt'));
    } finally {
      setOpeningId(null);
    }
  };

  const handleRenameSubmit = async () => {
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

  const handleUnlink = async (attachment: TransactionAttachment) => {
    try {
      await updateAttachment.mutateAsync({ id: attachment.id, transactionId: null });
      notifySuccess('Moved back to unlinked receipts');
    } catch (error) {
      notifyError(errorMessage(error, 'Could not unlink receipt'));
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    try {
      await deleteAttachment.mutateAsync(deleteTarget.id);
      setDeleteTarget(null);
      notifySuccess('Receipt deleted');
    } catch (error) {
      notifyError(errorMessage(error, 'Could not delete receipt'));
    }
  };

  return (
    <Card padding={space.lg} style={styles.card}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text variant="eyebrow" tone="muted">
            RECEIPTS & DOCUMENTS
          </Text>
          <Text variant="caption" tone="muted">
            Photos or PDFs up to 5 MB ({totalCount}/{MAX_ATTACHMENTS_PER_TX})
          </Text>
        </View>
      </View>

      {isLocalMode ? (
        <Text variant="caption" tone="muted">
          Receipts & document attachments sync when signed in to your FinTrack server.
        </Text>
      ) : (
        <>
          <View style={[styles.actionRow, { flexWrap: 'wrap' }]}>
            <Button
              label="Take photo"
              variant="outline"
              size="sm"
              icon="camera-outline"
              loading={capturingCamera || uploadAttachment.isPending}
              disabled={capturingCamera || uploadAttachment.isPending || totalCount >= MAX_ATTACHMENTS_PER_TX}
              onPress={() => void handleTakePhoto()}
            />
            <Button
              label={uploadAttachment.isPending ? 'Uploading…' : 'Photo / PDF'}
              variant="outline"
              size="sm"
              icon="attach-outline"
              loading={uploadAttachment.isPending}
              disabled={uploadAttachment.isPending || totalCount >= MAX_ATTACHMENTS_PER_TX}
              onPress={() => void handlePickFiles()}
              style={styles.flex}
            />
            <Button
              label="Link"
              variant="tonal"
              size="sm"
              icon="link-outline"
              disabled={totalCount >= MAX_ATTACHMENTS_PER_TX}
              onPress={() => setLinkSheetOpen(true)}
            />
          </View>

          {mode === 'edit' && attachmentsQuery.isLoading ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text variant="caption" tone="muted">
                Loading receipts…
              </Text>
            </View>
          ) : null}

          {mode === 'edit' && attachedItems.length > 0 ? (
            <View style={styles.list}>
              {attachedItems.map((att) => {
                const isImg = isImageAttachment(att.mimeType, att.filename);
                const isPdf = isPdfAttachment(att.mimeType, att.filename);
                return (
                  <View
                    key={att.id}
                    style={[
                      styles.itemRow,
                      { borderColor: colors.border, backgroundColor: colors.surfaceStrong },
                    ]}
                  >
                    <Pressable
                      onPress={() => void handleOpenAttachment(att)}
                      style={styles.itemMain}
                    >
                      <View style={[styles.iconBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                        {openingId === att.id ? (
                          <ActivityIndicator size="small" color={colors.primary} />
                        ) : (
                          <Ionicons
                            name={isImg ? 'image-outline' : isPdf ? 'document-text-outline' : 'attach-outline'}
                            size={18}
                            color={colors.primaryStrong}
                          />
                        )}
                      </View>
                      <View style={styles.flex}>
                        <Text variant="label" numberOfLines={1}>
                          {att.filename}
                        </Text>
                        <Text variant="caption" tone="muted">
                          {formatFileBytes(att.sizeBytes)} · Tap to {isImg ? 'preview' : 'open'}
                        </Text>
                      </View>
                    </Pressable>
                    <IconButton
                      icon="pencil-outline"
                      label={`Rename ${att.filename}`}
                      size={36}
                      onPress={() => {
                        setRenameTarget(att);
                        setRenameDraft(att.filename);
                      }}
                    />
                    <IconButton
                      icon="unlink-outline"
                      label={`Unlink ${att.filename}`}
                      size={36}
                      onPress={() => void handleUnlink(att)}
                    />
                    <IconButton
                      icon="trash-outline"
                      label={`Delete ${att.filename}`}
                      size={36}
                      color={colors.expense}
                      onPress={() => setDeleteTarget(att)}
                    />
                  </View>
                );
              })}
            </View>
          ) : null}

          {mode === 'create' && (pendingFiles.length > 0 || pendingLinkedObjects.length > 0 || pendingLinkedIds.length > 0) ? (
            <View style={styles.list}>
              {pendingFiles.map((entry) => {
                const isImg = isImageAttachment(entry.file.mimeType, entry.file.name);
                const isPdf = isPdfAttachment(entry.file.mimeType, entry.file.name);
                return (
                  <View
                    key={entry.localId}
                    style={[
                      styles.itemRow,
                      { borderColor: colors.border, backgroundColor: colors.surfaceStrong },
                    ]}
                  >
                    <Pressable
                      onPress={() => {
                        if (isImg) {
                          setPreviewImage({ uri: entry.file.uri, title: entry.file.name });
                        }
                      }}
                      style={styles.itemMain}
                    >
                      <View style={[styles.iconBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                        <Ionicons
                          name={isImg ? 'image-outline' : isPdf ? 'document-text-outline' : 'attach-outline'}
                          size={18}
                          color={colors.primaryStrong}
                        />
                      </View>
                      <View style={styles.flex}>
                        <Text variant="label" numberOfLines={1}>
                          {entry.file.name}
                        </Text>
                        <Text variant="caption" tone="muted">
                          {entry.file.size ? `${formatFileBytes(entry.file.size)} · ` : ''}Uploads on save
                        </Text>
                      </View>
                    </Pressable>
                    <IconButton
                      icon="close"
                      label={`Remove ${entry.file.name}`}
                      size={36}
                      onPress={() => onRemovePendingFile(entry.localId)}
                    />
                  </View>
                );
              })}

              {pendingLinkedIds.map((linkedId) => {
                const att = pendingLinkedObjects.find((item) => item.id === linkedId);
                return (
                  <View
                    key={`link-${linkedId}`}
                    style={[
                      styles.itemRow,
                      { borderColor: colors.primary, backgroundColor: colors.surfaceStrong },
                    ]}
                  >
                    <View style={styles.itemMain}>
                      <View style={[styles.iconBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                        <Ionicons name="link-outline" size={18} color={colors.primaryStrong} />
                      </View>
                      <View style={styles.flex}>
                        <Text variant="label" numberOfLines={1}>
                          {att?.filename || `Receipt #${linkedId.slice(0, 6)}`}
                        </Text>
                        <Text variant="caption" tone="muted">
                          {att ? `${formatFileBytes(att.sizeBytes)} · ` : ''}Will link when recorded
                        </Text>
                      </View>
                    </View>
                    <IconButton
                      icon="close"
                      label="Unlink pending receipt"
                      size={36}
                      onPress={() => onTogglePendingLinkedId(linkedId)}
                    />
                  </View>
                );
              })}
            </View>
          ) : null}
        </>
      )}

      <Sheet
        visible={linkSheetOpen}
        onClose={() => setLinkSheetOpen(false)}
        title="Link an uploaded receipt"
        description="Pick from receipts you uploaded earlier without a transaction"
      >
        {unlinkedQuery.isLoading ? (
          <ActivityIndicator size="small" color={colors.primary} />
        ) : unlinkedItems.length === 0 ? (
          <Text variant="body" tone="muted">
            No unlinked receipts found. Upload one here or in the Receipts vault first.
          </Text>
        ) : (
          <View style={styles.list}>
            {unlinkedItems.map((att) => {
              const isSelected = pendingLinkedIds.includes(att.id);
              const isImg = isImageAttachment(att.mimeType, att.filename);
              return (
                <Pressable
                  key={att.id}
                  onPress={async () => {
                    if (mode === 'edit' && transactionId) {
                      try {
                        await updateAttachment.mutateAsync({ id: att.id, transactionId });
                        notifySuccess('Receipt linked');
                        setLinkSheetOpen(false);
                      } catch (error) {
                        notifyError(errorMessage(error, 'Could not link receipt'));
                      }
                    } else {
                      onTogglePendingLinkedId(att.id);
                      setLinkSheetOpen(false);
                    }
                  }}
                  style={[
                    styles.itemRow,
                    {
                      borderColor: isSelected ? colors.primary : colors.border,
                      backgroundColor: colors.surfaceStrong,
                    },
                  ]}
                >
                  <View style={[styles.iconBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                    <Ionicons
                      name={isImg ? 'image-outline' : 'document-text-outline'}
                      size={18}
                      color={colors.primaryStrong}
                    />
                  </View>
                  <View style={styles.flex}>
                    <Text variant="label" numberOfLines={1}>
                      {att.filename}
                    </Text>
                    <Text variant="caption" tone="muted">
                      {formatFileBytes(att.sizeBytes)} · {new Date(att.createdAt).toLocaleDateString()}
                    </Text>
                  </View>
                  <Ionicons
                    name={isSelected ? 'checkmark-circle' : 'add-circle-outline'}
                    size={20}
                    color={colors.primaryStrong}
                  />
                </Pressable>
              );
            })}
          </View>
        )}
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
            onPress: () => void handleRenameSubmit(),
          },
        ]}
      >
        <TextField
          label="File name"
          value={renameDraft}
          onChangeText={setRenameDraft}
          autoFocus
          returnKeyType="done"
          onSubmitEditing={() => void handleRenameSubmit()}
        />
      </Dialog>

      <Dialog
        visible={deleteTarget !== null}
        title="Delete this receipt?"
        message={`"${deleteTarget?.filename ?? ''}" will be permanently removed from storage.`}
        icon="trash-outline"
        iconColor={colors.expense}
        onClose={() => setDeleteTarget(null)}
        actions={[
          { label: 'Keep', variant: 'outline', onPress: () => setDeleteTarget(null) },
          {
            label: 'Delete',
            variant: 'danger',
            loading: deleteAttachment.isPending,
            onPress: () => void handleDeleteConfirm(),
          },
        ]}
      />

      <Modal
        visible={previewImage !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewImage(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalHeader}>
            <Text variant="label" color="#FFFFFF" numberOfLines={1} style={styles.flex}>
              {previewImage?.title ?? ''}
            </Text>
            {previewImage?.attachment ? (
              <Button
                label="Share"
                size="sm"
                variant="outline"
                icon="share-outline"
                onPress={() => {
                  if (previewImage.attachment) void shareOrOpenAttachment(previewImage.attachment);
                }}
              />
            ) : null}
            <Button label="Close" size="sm" onPress={() => setPreviewImage(null)} />
          </View>
          {previewImage ? (
            <Image source={{ uri: previewImage.uri }} style={styles.previewImage} resizeMode="contain" />
          ) : null}
        </View>
      </Modal>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.sm },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  actionRow: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs },
  list: { gap: space.xs + 2 },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs + 2,
  },
  itemMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: radius.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: { flex: 1 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
    paddingTop: 52,
    paddingHorizontal: space.md,
    paddingBottom: space.xl,
    gap: space.md,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  previewImage: {
    flex: 1,
    width: '100%',
  },
});
