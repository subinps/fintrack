import {
  callCloudProviderDirect,
  getProviderCredentials,
  saveProviderCredentials,
} from './aiProviders';

export const parseSMSWithGemini = async (smsBody: string, apiKey: string, accountNames: string[] = []) => {
  return processBatchNotifications(
    [{ id: '1', text: smsBody, timestamp: new Date().toISOString() }],
    apiKey,
    accountNames,
  ).then((res) => res[0] || null);
};

export const processBatchNotifications = async (
  notifications: { id: string; title?: string; text: string; timestamp: string; appName?: string }[],
  apiKey: string,
  accountNames: string[] = [],
  providerOverride?: {
    provider: 'gemini' | 'openai' | 'anthropic' | 'openai_compatible';
    model?: string;
    baseUrl?: string;
  },
) => {
  try {
    const notificationsText = notifications
      .map(
        (n) =>
          `ID: ${n.id}\nApp: ${n.appName || 'Unknown'}${n.title ? `\nTitle: ${n.title}` : ''}\nTime: ${n.timestamp}\nText: "${n.text}"`,
      )
      .join('\n---\n');

    const prompt = [
      'You are a financial transaction analyzer.',
      'Analyze the following list of notifications and extract transaction details.',
      `Existing Accounts: ${accountNames.join(', ')}`,
      `Current Date: ${new Date().toISOString().split('T')[0]}`,
      'Instructions:',
      '1. Identify distinct financial transactions. Skip OTPs, balance alerts, ads, and failed transactions.',
      '2. Duplicate Detection: merge alerts referring to the same transaction into one object with multiple notificationIds.',
      '3. Transfer Detection: combine matching Debit from Account A and Credit to Account B into one TRANSFER transaction.',
      '4. Output ONLY a JSON ARRAY of objects with shape:',
      '[{"notificationIds":["id1"],"date":"ISO String","description":"Short description","amount":0,"type":"INCOME"|"EXPENSE"|"TRANSFER","sourceAccount":"Account name or null","destinationAccount":"Account name or null","confidence":"HIGH"|"MEDIUM"|"LOW"}]',
      '',
      'Notifications:',
      notificationsText,
    ].join('\n');

    const result = await callCloudProviderDirect({
      provider: providerOverride?.provider ?? 'gemini',
      apiKey,
      model: providerOverride?.model,
      baseUrl: providerOverride?.baseUrl,
      messages: [{ role: 'user', content: prompt }],
    });

    const cleaned = result.text
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .replace(/```json/gi, '')
      .replace(/```/g, '')
      .trim();
    const start = cleaned.indexOf('[');
    const end = cleaned.lastIndexOf(']');
    if (start === -1 || end === -1 || end < start) return [];
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.error('Cloud AI Batch Processing Error:', error);
    return [];
  }
};

export const getGeminiApiKey = async () => {
  const creds = await getProviderCredentials('gemini');
  return creds.apiKey || null;
};

export const setGeminiApiKey = async (key: string) => {
  await saveProviderCredentials('gemini', { apiKey: key });
};
