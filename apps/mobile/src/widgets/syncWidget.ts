import { Platform } from 'react-native';

export async function syncAndroidWidget(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    const { requestWidgetUpdate } = require('react-native-android-widget') as typeof import('react-native-android-widget');
    const { WIDGET_NAME, renderPulsoWidgetElement } = require('./widgetTaskHandler') as typeof import('./widgetTaskHandler');
    await requestWidgetUpdate({
      widgetName: WIDGET_NAME,
      renderWidget: () => renderPulsoWidgetElement(),
      widgetNotFound: () => {},
    });
  } catch {
    // Ignore when running inside Expo Go or when no widget is pinned yet
  }
}
