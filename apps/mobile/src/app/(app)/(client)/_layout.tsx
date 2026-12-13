import { Tabs } from 'expo-router';
import { Text } from 'react-native';
import { colors } from '@/components/ui';

function TabIcon({ glyph }: { glyph: string }) {
  return <Text style={styles.icon}>{glyph}</Text>;
}

export default function ClientTabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
        },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
      }}
    >
      <Tabs.Screen
        name="chats"
        options={{
          title: 'Chats',
          tabBarIcon: () => <TabIcon glyph="💬" />,
        }}
      />
      <Tabs.Screen
        name="people"
        options={{
          title: 'People',
          tabBarIcon: () => <TabIcon glyph="🔎" />,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Profile',
          tabBarIcon: () => <TabIcon glyph="👤" />,
        }}
      />
    </Tabs>
  );
}

const styles = {
  icon: {
    fontSize: 20,
  },
} as const;
