import React, { useEffect, useMemo, useState } from "react";
import { View, Text, StyleSheet, TextInput, TouchableOpacity, Alert, ActivityIndicator, FlatList, Linking } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useNavigation, useRoute, RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RootStackParamList } from "../navigation/types";
import { colors, spacing, radius, themed } from "../theme/theme";
import { Card, EmptyState, SheetPicker } from "../components/ui";
import {
  ClubForm,
  FormResponse,
  ResponseStatus,
  STATUS_LABEL,
  answerText,
  formState,
  responsesCsv,
  saveForm,
  setResponseStatus,
  shareCsv,
  subscribeToForm,
  subscribeToResponses,
} from "../firebase/clubFormsService";

type NavProp = NativeStackNavigationProp<RootStackParamList>;
type RespRoute = RouteProp<RootStackParamList, "FormResponses">;
type Filter = "all" | ResponseStatus;

const TONE: Record<ResponseStatus, { bg: string; fg: string }> = themed(() => ({
  submitted: { bg: colors.tile.blue.bg, fg: colors.tile.blue.fg },
  shortlisted: { bg: colors.tile.yellow.bg, fg: colors.tile.yellow.fg },
  selected: { bg: colors.successBg, fg: colors.successFg },
  rejected: { bg: colors.surfaceAlt, fg: colors.textSecondary },
}));

const ACTIONS: { status: ResponseStatus; label: string }[] = [
  { status: "shortlisted", label: "Shortlist" },
  { status: "selected", label: "Select" },
  { status: "rejected", label: "Not selected" },
  { status: "submitted", label: "Reset" },
];

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export default function FormResponsesScreen() {
  const navigation = useNavigation<NavProp>();
  const { formId } = useRoute<RespRoute>().params;
  const [form, setForm] = useState<ClubForm | null | undefined>(undefined);
  const [rows, setRows] = useState<FormResponse[] | null>(null);
  const [denied, setDenied] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);

  useEffect(() => subscribeToForm(formId, setForm), [formId]);
  useEffect(() => subscribeToResponses(formId, setRows, () => setDenied(true)), [formId]);
  useEffect(() => {
    navigation.setOptions({ title: "Responses" });
  }, [navigation]);

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: 0, submitted: 0, shortlisted: 0, selected: 0, rejected: 0 };
    (rows ?? []).forEach((r) => {
      c.all++;
      c[r.status] = (c[r.status] ?? 0) + 1;
    });
    return c;
  }, [rows]);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (rows ?? []).filter(
      (r) =>
        (filter === "all" || r.status === filter) &&
        (!t || `${r.student?.name} ${r.student?.regNo} ${r.student?.branch} ${r.student?.section}`.toLowerCase().includes(t)),
    );
  }, [rows, filter, q]);

  const mark = async (uids: string[], status: ResponseStatus, key: string) => {
    if (!form) return;
    setBusy(key);
    try {
      await setResponseStatus(form.id, uids, status);
    } catch (e: any) {
      Alert.alert("Couldn't update", e?.message ?? "Try again.");
    } finally {
      setBusy(null);
    }
  };

  const bulk = () => {
    if (shown.length) setBulkOpen(true);
  };

  const toggleOpen = async () => {
    if (!form) return;
    setBusy("toggle");
    try {
      await saveForm({
        formId: form.id,
        clubId: form.clubId,
        title: form.title,
        description: form.description,
        kind: form.kind,
        questions: form.questions,
        deadline: form.deadline ? isoDay(form.deadline.toDate()) : null,
        seatLimit: form.seatLimit,
        allowEdit: form.allowEdit,
        status: form.status === "open" ? "closed" : "open",
      });
    } catch (e: any) {
      Alert.alert("Couldn't update", e?.message ?? "Try again.");
    } finally {
      setBusy(null);
    }
  };

  const download = async () => {
    if (!form || !rows) return;
    try {
      const name = `${form.title.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "responses"}.csv`;
      await shareCsv(name, responsesCsv(form, filter === "all" ? rows : shown));
    } catch (e: any) {
      Alert.alert("Couldn't export", e?.message ?? "Try again.");
    }
  };

  if (form === undefined || (rows === null && !denied)) return <ActivityIndicator color={colors.primary} style={{ marginTop: 60 }} />;
  if (form === null) return <EmptyState icon="document-outline" title="This form no longer exists" />;
  if (denied) return <EmptyState icon="lock-closed-outline" title="Only this club's leads can see responses" />;

  const header = (
    <View>
      <Text style={styles.title}>{form.title}</Text>
      <Text style={styles.meta}>
        {formState(form)} · {form.responseCount}
        {form.seatLimit ? ` of ${form.seatLimit}` : ""} responses
        {form.deadline ? ` · closes ${form.deadline.toDate().toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : ""}
      </Text>
      <View style={styles.actions}>
        <TouchableOpacity style={styles.action} onPress={download} disabled={!rows?.length}>
          <Ionicons name="download-outline" size={16} color={colors.primary} />
          <Text style={styles.actionText}>Download</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.action} onPress={() => navigation.navigate("FormBuilder", { clubId: form.clubId, clubName: form.clubName, formId: form.id })}>
          <Ionicons name="create-outline" size={16} color={colors.primary} />
          <Text style={styles.actionText}>Edit</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.action} onPress={() => navigation.navigate("FormBuilder", { clubId: form.clubId, clubName: form.clubName, copyFrom: form.id })}>
          <Ionicons name="copy-outline" size={16} color={colors.primary} />
          <Text style={styles.actionText}>Duplicate</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.action} onPress={toggleOpen} disabled={busy === "toggle"}>
          <Ionicons name={form.status === "open" ? "lock-closed-outline" : "lock-open-outline"} size={16} color={colors.primary} />
          <Text style={styles.actionText}>{form.status === "open" ? "Close" : "Reopen"}</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.tiles}>
        {(["submitted", "shortlisted", "selected", "rejected"] as ResponseStatus[]).map((s) => (
          <TouchableOpacity key={s} style={[styles.tile, { backgroundColor: TONE[s].bg }, filter === s && styles.tileOn]} onPress={() => setFilter(filter === s ? "all" : s)}>
            <Text style={[styles.tileNum, { color: TONE[s].fg }]}>{counts[s]}</Text>
            <Text style={[styles.tileLabel, { color: TONE[s].fg }]}>{STATUS_LABEL[s]}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.searchRow}>
        <View style={styles.search}>
          <Ionicons name="search" size={16} color={colors.textSecondary} />
          <TextInput style={styles.searchInput} value={q} onChangeText={setQ} placeholder="Name, roll number, branch" placeholderTextColor={colors.textSecondary} autoCorrect={false} />
        </View>
        <TouchableOpacity style={styles.bulk} onPress={bulk} disabled={!shown.length || busy === "bulk"}>
          {busy === "bulk" ? <ActivityIndicator size="small" color={colors.primary} /> : <Ionicons name="checkmark-done-outline" size={20} color={colors.primary} />}
        </TouchableOpacity>
      </View>
      <Text style={styles.count}>
        {filter === "all" ? "Everyone" : STATUS_LABEL[filter]} · {shown.length}
      </Text>
    </View>
  );

  return (
    <>
    <FlatList
      style={styles.screen}
      contentContainerStyle={styles.content}
      data={shown}
      keyExtractor={(r) => r.uid}
      ListHeaderComponent={header}
      keyboardShouldPersistTaps="handled"
      ListEmptyComponent={<EmptyState icon="people-outline" title={rows?.length ? "Nobody matches" : "No responses yet"} hint={rows?.length ? undefined : "Share the form from your club page."} />}
      renderItem={({ item: r }) => {
        const expanded = open === r.uid;
        return (
          <Card style={styles.card} onPress={() => setOpen(expanded ? null : r.uid)}>
            <View style={styles.cardHead}>
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{r.student?.name || "Student"}</Text>
                <Text style={styles.sub}>
                  {[r.student?.regNo, [r.student?.branch, r.student?.section].filter(Boolean).join(" ")].filter(Boolean).join(" · ")}
                </Text>
              </View>
              <View style={[styles.pill, { backgroundColor: TONE[r.status].bg }]}>
                <Text style={[styles.pillText, { color: TONE[r.status].fg }]}>{STATUS_LABEL[r.status]}</Text>
              </View>
              <Ionicons name={expanded ? "chevron-up" : "chevron-down"} size={18} color={colors.textSecondary} />
            </View>
            {expanded && (
              <View style={styles.body}>
                <View style={styles.contact}>
                  {r.student?.email ? (
                    <TouchableOpacity style={styles.contactBtn} onPress={() => Linking.openURL(`mailto:${r.student.email}`).catch(() => {})}>
                      <Ionicons name="mail-outline" size={15} color={colors.primary} />
                      <Text style={styles.contactText} numberOfLines={1}>{r.student.email}</Text>
                    </TouchableOpacity>
                  ) : null}
                  {r.student?.phone ? (
                    <TouchableOpacity style={styles.contactBtn} onPress={() => Linking.openURL(`tel:${r.student.phone}`).catch(() => {})}>
                      <Ionicons name="call-outline" size={15} color={colors.primary} />
                      <Text style={styles.contactText}>{r.student.phone}</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
                {form.questions.map((qq) => {
                  const a = answerText(qq, r.answers?.[qq.id]);
                  return (
                    <View key={qq.id} style={styles.qa}>
                      <Text style={styles.qLabel}>{qq.label}</Text>
                      {qq.type === "link" && a ? (
                        <Text style={[styles.aText, { color: colors.primary }]} onPress={() => Linking.openURL(a).catch(() => {})}>{a}</Text>
                      ) : (
                        <Text style={styles.aText}>{a || "—"}</Text>
                      )}
                    </View>
                  );
                })}
                {r.submittedAt ? <Text style={styles.when}>Sent {r.submittedAt.toDate().toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</Text> : null}
                <View style={styles.statusRow}>
                  {ACTIONS.filter((a) => a.status !== r.status).map((a) => (
                    <TouchableOpacity key={a.status} style={[styles.statusBtn, { backgroundColor: TONE[a.status].bg }]} onPress={() => mark([r.uid], a.status, r.uid)} disabled={busy === r.uid}>
                      <Text style={[styles.statusText, { color: TONE[a.status].fg }]}>{a.label}</Text>
                    </TouchableOpacity>
                  ))}
                  {busy === r.uid && <ActivityIndicator size="small" color={colors.primary} />}
                </View>
              </View>
            )}
          </Card>
        );
      }}
    />
    <SheetPicker
      visible={bulkOpen}
      title={`Mark all ${shown.length} shown as`}
      items={ACTIONS}
      keyOf={(a) => a.status}
      labelOf={(a) => a.label}
      onPick={(a) => mark(shown.map((r) => r.uid), a.status, "bulk")}
      onClose={() => setBulkOpen(false)}
    />
    </>
  );
}

const styles = themed(() => (StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: 60 },
  title: { fontSize: 20, fontWeight: "800", color: colors.textPrimary },
  meta: { fontSize: 13, color: colors.textSecondary, marginTop: 4, fontWeight: "600" },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: spacing.md },
  action: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.full, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  actionText: { fontSize: 13, fontWeight: "700", color: colors.primary },
  tiles: { flexDirection: "row", gap: 8, marginTop: spacing.md },
  tile: { flex: 1, borderRadius: radius.md, paddingVertical: 10, paddingHorizontal: 8, alignItems: "center", borderWidth: 2, borderColor: "transparent" },
  tileOn: { borderColor: colors.primary },
  tileNum: { fontSize: 20, fontWeight: "800" },
  tileLabel: { fontSize: 11, fontWeight: "700", marginTop: 2, textAlign: "center" },
  searchRow: { flexDirection: "row", gap: 8, marginTop: spacing.md },
  search: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.surface, minHeight: 44 },
  searchInput: { flex: 1, fontSize: 15, color: colors.textPrimary, paddingVertical: 8 },
  bulk: { width: 44, height: 44, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.border, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface },
  count: { fontSize: 12, fontWeight: "800", color: colors.textSecondary, letterSpacing: 0.4, textTransform: "uppercase", marginTop: spacing.md, marginBottom: spacing.sm },
  card: { marginBottom: spacing.sm },
  cardHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  name: { fontSize: 15, fontWeight: "800", color: colors.textPrimary },
  sub: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  pill: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: radius.full },
  pillText: { fontSize: 11, fontWeight: "800" },
  body: { marginTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.md },
  contact: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: spacing.sm },
  contactBtn: { flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "100%", paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.full, backgroundColor: colors.surfaceAlt },
  contactText: { fontSize: 12, fontWeight: "700", color: colors.primary, flexShrink: 1 },
  qa: { marginTop: spacing.sm },
  qLabel: { fontSize: 12, fontWeight: "700", color: colors.textSecondary },
  aText: { fontSize: 14, color: colors.textPrimary, marginTop: 2, lineHeight: 20 },
  when: { fontSize: 11, color: colors.textSecondary, marginTop: spacing.md },
  statusRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: spacing.md },
  statusBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.full },
  statusText: { fontSize: 13, fontWeight: "800" },
})));
