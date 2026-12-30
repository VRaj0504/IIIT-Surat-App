import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors, themed } from '../theme/theme';
import { useLiveFeatures } from '../firebase/liveConfig';

export default function LiveBanner() {
  const { banner } = useLiveFeatures();
  if (!banner.on || !banner.text.trim() || banner.where === 'portal') return null;
  const tone =
    banner.tone === 'danger'
      ? { bg: colors.dangerBg, fg: colors.dangerText, icon: 'alert-circle' as const }
      : banner.tone === 'warning'
        ? { bg: colors.warningBg, fg: colors.warningText, icon: 'warning' as const }
        : { bg: colors.tile.blue.bg, fg: colors.tile.blue.fg, icon: 'information-circle' as const };
  return (
    <View style={[styles.wrap, { backgroundColor: tone.bg }]} accessibilityRole="alert">
      <Ionicons name={tone.icon} size={18} color={tone.fg} />
      <Text style={[styles.text, { color: tone.fg }]}>{banner.text}</Text>
    </View>
  );
}

const styles = themed(() => (StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderRadius: 14, paddingVertical: 11, paddingHorizontal: 14, marginTop: 12 },
  text: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: '600' },
})));
