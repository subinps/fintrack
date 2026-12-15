import { AppRegistry, Platform } from 'react-native';
import { headlessNotificationHandler } from './src/services/headlessTask';
import { headlessShareHandler } from './src/services/headlessShareTask';

// Register the headless tasks for background Android intents and notifications
if (Platform.OS === 'android' && typeof AppRegistry.registerHeadlessTask === 'function') {
    AppRegistry.registerHeadlessTask('RNAndroidNotificationListenerHeadlessJs', () => headlessNotificationHandler);
    AppRegistry.registerHeadlessTask('FyndShareHeadlessJs', () => headlessShareHandler);
}

// Import the Expo Router entry point
import 'expo-router/entry';
