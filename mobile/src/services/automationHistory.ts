import * as FileSystem from 'expo-file-system';

const LOG_FILE = FileSystem.documentDirectory + 'automation_logs.json';

export interface AutomationLog {
    id: string;
    timestamp: string;
    notificationText: string;
    status: 'IGNORED' | 'PROCESSING' | 'SUCCESS' | 'FAILED' | 'PARTIAL';
    result: string;
    transactionIds?: number[];
    details?: any;
}

export const AutomationHistoryService = {
    async getLogs(): Promise<AutomationLog[]> {
        try {
            const fileInfo = await FileSystem.getInfoAsync(LOG_FILE);
            if (!fileInfo.exists) return [];
            const content = await FileSystem.readAsStringAsync(LOG_FILE);
            const parsed = JSON.parse(content);
            return Array.isArray(parsed) ? parsed : [];
        } catch (error) {
            console.warn("Failed to read automation logs:", error);
            return [];
        }
    },

    async addLog(log: Omit<AutomationLog, 'id' | 'timestamp'>): Promise<AutomationLog | null> {
        try {
            const logs = await this.getLogs();
            const newLog: AutomationLog = {
                id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                timestamp: new Date().toISOString(),
                ...log
            };
            // Keep only last 100 logs
            const updatedLogs = [newLog, ...logs].slice(0, 100);
            await FileSystem.writeAsStringAsync(LOG_FILE, JSON.stringify(updatedLogs));
            return newLog;
        } catch (error) {
            console.warn("Failed to write automation log:", error);
            return null;
        }
    },

    async linkTransactionToLog(logId: string | undefined, txId: number) {
        if (!logId || !Number.isFinite(txId) || txId <= 0) return;
        try {
            const logs = await this.getLogs();
            const updated = logs.map((entry) => {
                if (entry.id !== logId) return entry;
                const prevIds = Array.isArray(entry.transactionIds) ? entry.transactionIds : [];
                if (prevIds.includes(txId)) return entry;
                return {
                    ...entry,
                    status: 'SUCCESS' as const,
                    transactionIds: [txId, ...prevIds],
                };
            });
            await FileSystem.writeAsStringAsync(LOG_FILE, JSON.stringify(updated));
        } catch (error) {
            console.warn("Failed to link transaction to automation log:", error);
        }
    },

    async clearLogs() {
        try {
            await FileSystem.deleteAsync(LOG_FILE, { idempotent: true });
        } catch (error) {
            console.warn("Failed to clear automation logs:", error);
        }
    }
};
