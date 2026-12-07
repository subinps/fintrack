import fs from 'node:fs/promises';
import path from 'node:path';

// Receipt bytes live on disk, not in Postgres: a 5 MB row would otherwise be
// copied into every backup and every sequential scan of the Attachment table.
const rootDir = () => (process.env.UPLOAD_DIR
    ? path.resolve(process.env.UPLOAD_DIR)
    : path.join(process.cwd(), 'uploads'));

export const attachmentRoot = rootDir;

export const storageKeyFor = (userId: string, attachmentId: string) => `${userId}/${attachmentId}`;

const resolveKey = (storageKey: string) => {
    const root = rootDir();
    const file = path.resolve(root, storageKey);
    if (file !== root && !file.startsWith(root + path.sep)) {
        throw new Error('Invalid attachment path.');
    }
    return file;
};

export async function writeAttachmentFile(storageKey: string, data: Buffer) {
    const file = resolveKey(storageKey);
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    await fs.writeFile(file, data, { mode: 0o600 });
}

export async function readAttachmentFile(storageKey: string) {
    return fs.readFile(resolveKey(storageKey));
}

export async function removeAttachmentFile(storageKey: string) {
    await fs.rm(resolveKey(storageKey), { force: true });
}
