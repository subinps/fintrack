import { AppRegistry, Platform } from 'react-native';
import { headlessNotificationHandler } from './src/services/headlessTask';
import { headlessShareHandler } from './src/services/headlessShareTask';
import { ExpoRoot } from 'expo-router';

// Register the headless tasks for background Android intents and notifications
if (Platform.OS === 'android' && typeof AppRegistry.registerHeadlessTask === 'function') {
    AppRegistry.registerHeadlessTask('RNAndroidNotificationListenerHeadlessJs', () => headlessNotificationHandler);
    AppRegistry.registerHeadlessTask('FyndShareHeadlessJs', () => headlessShareHandler);
}

export default function App() {
    // @ts-ignore
    const ctx = require.context('./app');
    return <ExpoRoot context={ctx} />;
}
