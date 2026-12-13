import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/auth-provider';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

async function registerForPushNotifications(userId: string) {
  if (Platform.OS === 'web' || !Device.isDevice) return;

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('messages', {
      name: 'Messages',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
    });
    await Notifications.setNotificationChannelAsync('announcements', {
      name: 'Announcements',
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }

  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  let status = existingStatus;
  if (status !== 'granted') {
    status = (await Notifications.requestPermissionsAsync()).status;
  }
  if (status !== 'granted') return;

  // The Expo push token needs an EAS project id (run `eas init` once).
  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) {
    console.warn('No EAS projectId configured - skipping push token registration.');
    return;
  }

  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;

  await supabase.from('push_tokens').upsert(
    {
      user_id: userId,
      expo_token: token,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'expo_token' },
  );
}

/** Registers the device for push notifications once the user is signed in. */
export function usePushNotifications() {
  const { session } = useAuth();
  const router = useRouter();
  const handledResponseId = useRef<string | null>(null);

  useEffect(() => {
    if (!session) return;
    registerForPushNotifications(session.user.id).catch((error) => {
      console.warn('Push registration failed:', error);
    });
  }, [session]);

  // Tapping a notification opens the right chat (warm start and cold start).
  useEffect(() => {
    if (!session) return;

    const openFromResponse = (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      const responseId = response.notification.request.identifier;
      if (handledResponseId.current === responseId) return;
      handledResponseId.current = responseId;

      const data = response.notification.request.content.data as Record<string, unknown>;
      if (typeof data.threadId === 'string') {
        router.push({ pathname: '/dm/[id]', params: { id: data.threadId } });
      } else if (data.friendRequests === true) {
        router.push('/people');
      } else if (typeof data.conversationId === 'string') {
        router.push({ pathname: '/conversation/[id]', params: { id: data.conversationId } });
      }
    };

    Notifications.getLastNotificationResponseAsync()
      .then(openFromResponse)
      .catch(() => undefined);

    const subscription = Notifications.addNotificationResponseReceivedListener(openFromResponse);
    return () => subscription.remove();
  }, [session, router]);
}
