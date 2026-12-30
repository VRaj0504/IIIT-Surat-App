import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors, spacing, themed } from '../theme/theme';
import { routeOff, useLiveFeatures } from '../firebase/liveConfig';

export default function FeatureGate({ route, children }: { route: string; children: React.ReactNode }) {
  const f = useLiveFeatures();
  if (!routeOff(route, f)) return <>{children}</>;
  return (
    <View style={styles.wrap}>
      <View style={styles.icon}>
        <Ionicons name="pause-circle-outline" size={30} color={colors.textSecondary} />
      </View>
      <Text style={styles.title}>Turned off for now</Text>
      <Text style={styles.body}>This part of the app is switched off at the moment. It will be back here when it is turned on again.</Text>
    </View>
  );
}

const styles = themed(() => (StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, backgroundColor: colors.background },
  icon: { width: 64, height: 64, borderRadius: 20, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  title: { fontSize: 18, fontWeight: '800', color: colors.textPrimary, marginBottom: 6 },
  body: { fontSize: 14, lineHeight: 20, color: colors.textSecondary, textAlign: 'center', maxWidth: 320 },
})));
