import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';
import { colors } from '@/components/ui';

type AvatarProps = {
  url?: string | null;
  name?: string | null;
  size?: number;
};

/** Round avatar with an initial fallback. */
export function Avatar({ url, name, size = 44 }: AvatarProps) {
  const dimensions = { width: size, height: size, borderRadius: size / 2 };

  if (url) {
    return <Image source={{ uri: url }} style={dimensions} contentFit="cover" />;
  }

  const initial = name?.trim().charAt(0).toUpperCase() || '?';
  return (
    <View style={[styles.fallback, dimensions]}>
      <Text style={[styles.initial, { fontSize: size * 0.4 }]}>{initial}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fallback: {
    backgroundColor: '#DBEAFE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  initial: {
    color: colors.primary,
    fontWeight: '800',
  },
});
