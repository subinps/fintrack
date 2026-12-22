import * as FileSystem from 'expo-file-system';

const PENDING_FILE = FileSystem.documentDirectory + 'pending_notifications.json';
const WHITELIST_FILE = FileSystem.documentDirectory + 'whitelisted_apps.json';
const MAX_PENDING = 200;

let pendingWriteChain: Promise<unknown> = Promise.resolve();
function withPendingWriteLock<T>(task: () => Promise<T>): Promise<T> {
    const next = pendingWriteChain.then(task, task);
    pendingWriteChain = next.catch(() => undefined);
    return next;
}


export interface PendingNotification {
    id: string;
    timestamp: string;
    packageName: string;
    appName: string;
    title: string;
    text: string;
    matchedKeyword?: string;
    fullData: any;
}

export interface AppInfo {
    packageName: string;
    appName: string;
    lastSeen: string;
    icon?: string; // Base64 or URI if available
}

export const NotificationStore = {
    // --- Generic File Helpers ---
    async readJSON<T>(fileUri: string, defaultValue: T): Promise<T> {
        try {
            const info = await FileSystem.getInfoAsync(fileUri);
            if (!info.exists) return defaultValue;
            const content = await FileSystem.readAsStringAsync(fileUri);
            return JSON.parse(content);
        } catch (error) {
            console.warn(`Failed to read ${fileUri}:`, error);
            return defaultValue;
        }
    },

    async writeJSON(fileUri: string, data: any) {
        try {
            await FileSystem.writeAsStringAsync(fileUri, JSON.stringify(data, null, 2));
        } catch (error) {
            console.warn(`Failed to write ${fileUri}:`, error);
        }
    },

    // --- Pending Notifications ---
    async getPending(): Promise<PendingNotification[]> {
        const parsed = await this.readJSON<unknown>(PENDING_FILE, []);
        if (!Array.isArray(parsed)) return [];
        // Persisted files can outlive app versions or be partially written;
        // drop entries that cannot be rendered or processed safely.
        return parsed.filter(
            (entry): entry is PendingNotification =>
                Boolean(entry) &&
                typeof entry === 'object' &&
                typeof (entry as PendingNotification).id === 'string' &&
                typeof (entry as PendingNotification).timestamp === 'string',
        ).map((entry) => ({
            ...entry,
            packageName: typeof entry.packageName === 'string' ? entry.packageName : '',
            appName: typeof entry.appName === 'string' ? entry.appName : '',
            title: typeof entry.title === 'string' ? entry.title : '',
            text: typeof entry.text === 'string' ? entry.text : '',
        }));
    },

    async addPending(notification: Omit<PendingNotification, 'id' | 'timestamp'>) {
        return withPendingWriteLock(async () => {
            const list = await this.getPending();
            const newNotif: PendingNotification = {
                id: Date.now().toString() + Math.random().toString(36).slice(2, 7),
                timestamp: new Date().toISOString(),
                ...notification
            };
            // Prepend and keep a bounded queue: an offline device can capture
            // thousands of bank alerts, and every write re-serialises the file.
            await this.writeJSON(PENDING_FILE, [newNotif, ...list].slice(0, MAX_PENDING));
        });
    },

    async removePending(ids: string[]) {
        return withPendingWriteLock(async () => {
            const list = await this.getPending();
            const filtered = list.filter(n => !ids.includes(n.id));
            await this.writeJSON(PENDING_FILE, filtered);
        });
    },

    async clearPending() {
        return withPendingWriteLock(async () => {
            await this.writeJSON(PENDING_FILE, []);
        });
    },

    // --- Whitelisted Apps ---
    async getWhitelistedApps(): Promise<AppInfo[]> {
        return this.readJSON<AppInfo[]>(WHITELIST_FILE, []);
    },

    async addWhitelistedApp(app: AppInfo) {
        const list = await this.getWhitelistedApps();
        // Update if exists, or add new
        const existingIndex = list.findIndex(a => a.packageName === app.packageName);
        if (existingIndex >= 0) {
            list[existingIndex] = { ...list[existingIndex], ...app, lastSeen: new Date().toISOString() };
        } else {
            list.push({ ...app, lastSeen: new Date().toISOString() });
        }
        await this.writeJSON(WHITELIST_FILE, list);
    },

    async removeWhitelistedApp(packageName: string) {
        const list = await this.getWhitelistedApps();
        const filtered = list.filter(a => a.packageName !== packageName);
        await this.writeJSON(WHITELIST_FILE, filtered);
    },

    async isWhitelisted(packageName: string): Promise<boolean> {
        const list = await this.getWhitelistedApps();
        return list.some(a => a.packageName === packageName);
    },



    // --- Ignored Apps ---
    async getIgnoredApps(): Promise<string[]> {
        return this.readJSON<string[]>(FileSystem.documentDirectory + 'ignored_apps.json', []);
    },

    async addIgnoredApp(packageName: string) {
        const list = await this.getIgnoredApps();
        if (!list.includes(packageName)) {
            list.push(packageName);
            await this.writeJSON(FileSystem.documentDirectory + 'ignored_apps.json', list);
        }
    },

    async removeIgnoredApp(packageName: string) {
        const list = await this.getIgnoredApps();
        const filtered = list.filter(p => p !== packageName);
        await this.writeJSON(FileSystem.documentDirectory + 'ignored_apps.json', filtered);
    },

    async isIgnored(packageName: string): Promise<boolean> {
        const list = await this.getIgnoredApps();
        return list.includes(packageName);
    }
};
