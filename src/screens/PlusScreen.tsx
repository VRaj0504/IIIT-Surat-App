import React, { useState } from "react";
import { View, Text, StyleSheet, ScrollView, Platform, Alert, Linking } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { colors, spacing, themed } from "../theme/theme";
import { usePlus } from "../hooks/usePlus";
import { PrimaryButton } from "../components/ui";
import { PREP_FEATURES, PREP_URL, cancelPlus } from "../firebase/plusService";

const fmt = (d: Date | null) =>
  d ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "";

const open = (url: string) => Linking.openURL(url).catch(() => Alert.alert("Couldn't open the prep site", "Try again in a moment."));

export default function PlusScreen() {
  const { sub, plus, loading } = usePlus();
  const [busy, setBusy] = useState(false);
  const isWeb = Platform.OS === "web";

  const stop = () => {
    Alert.alert(
      "Cancel Plus?",
      sub?.entitledUntil ? `You keep Plus until ${fmt(sub.entitledUntil)}. No more payments after that.` : "No more payments will be taken.",
      [
        { text: "Keep Plus", style: "cancel" },
        {
          text: "Cancel plan",
          style: "destructive",
          onPress: async () => {
            setBusy(true);
            try {
              await cancelPlus();
            } catch (e: any) {
              Alert.alert("Couldn't cancel", String(e?.message ?? "Try again.").replace(/^.*?:\s*/, ""));
            }
            setBusy(false);
          },
        },
      ],
    );
  };

  return (
    <View style={styles.page}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.hero}>
          <View style={styles.badge}>
            <Ionicons name="rocket" size={26} color={colors.onPrimary} />
          </View>
          <Text style={styles.title}>CollegeGo Prep</Text>
          <Text style={styles.sub}>Placement prep on the web, open to students of every college. Sign in with the same account you use here.</Text>
          <PrimaryButton label="Open CollegeGo Prep" icon="open-outline" onPress={() => open(PREP_URL)} style={{ marginTop: 16, alignSelf: "stretch" }} />
        </View>

        <View style={styles.card}>
          {PREP_FEATURES.map((p, i) => (
            <View key={p.title} style={[styles.perk, i > 0 && styles.divider]}>
              <Ionicons name={p.icon as any} size={20} color={colors.primary} />
              <View style={{ flex: 1 }}>
                <Text style={styles.perkTitle}>{p.title}</Text>
                <Text style={styles.perkSub}>{p.sub}</Text>
              </View>
            </View>
          ))}
        </View>

        {loading ? null : plus ? (
          <View style={styles.card}>
            <Text style={styles.stateTitle}>
              {sub?.status === "trial" ? "Free trial running" : sub?.cancelAtCycleEnd ? "Plus ends soon" : "You have Plus"}
            </Text>
            <Text style={styles.stateSub}>
              {sub?.cancelAtCycleEnd ? `Access until ${fmt(sub.entitledUntil)}.` : `Active until ${fmt(sub?.entitledUntil ?? null)}.`}
            </Text>
            {isWeb && sub && !sub.cancelAtCycleEnd && ["active", "trial", "authenticated", "past_due"].includes(sub.status) ? (
              <PrimaryButton label="Cancel plan" tone="secondary" onPress={stop} loading={busy} style={{ marginTop: 14 }} />
            ) : null}
          </View>
        ) : isWeb ? (
          <View style={styles.card}>
            <Text style={styles.stateTitle}>CollegeGo Plus</Text>
            <Text style={styles.stateSub}>Unlocks every company question, more AI hints and the other Plus tools on the prep site.</Text>
            <PrimaryButton label="See Plus on the prep site" tone="secondary" onPress={() => open(`${PREP_URL}/#/plus`)} style={{ marginTop: 14 }} />
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = themed(() => (StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  content: { padding: 18, paddingBottom: spacing.xl * 2, gap: 14 },
  hero: { backgroundColor: colors.surface, borderRadius: 26, padding: 22, alignItems: "center" },
  badge: { width: 64, height: 64, borderRadius: 20, backgroundColor: colors.primaryFill, alignItems: "center", justifyContent: "center", marginBottom: 12 },
  title: { fontSize: 24, fontWeight: "800", letterSpacing: -0.5, color: colors.textPrimary },
  sub: { fontSize: 14, fontWeight: "500", color: colors.textSecondary, textAlign: "center", lineHeight: 20, marginTop: 8 },
  card: { backgroundColor: colors.surface, borderRadius: 22, padding: 18 },
  perk: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 12 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  perkTitle: { fontSize: 15, fontWeight: "700", color: colors.textPrimary },
  perkSub: { fontSize: 13, fontWeight: "500", color: colors.textSecondary, marginTop: 2 },
  stateTitle: { fontSize: 18, fontWeight: "800", color: colors.textPrimary },
  stateSub: { fontSize: 14, fontWeight: "500", color: colors.textSecondary, marginTop: 4, lineHeight: 20 },
})));
