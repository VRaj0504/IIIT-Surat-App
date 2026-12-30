import React, { useCallback, useEffect, useMemo, useState } from "react";
import { View, Text, StyleSheet, ScrollView, RefreshControl, Pressable } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import Animated, { FadeInDown } from "react-native-reanimated";
import { colors, spacing, themed } from "../theme/theme";
import { useAuth } from "../context/AuthContext";
import { subscribeToCurriculum, CurriculumSubject } from "../firebase/curriculumService";
import { subscribeToMyLeaveApplications, excusedSessionSet, LeaveApplication } from "../firebase/leaveService";
import { readCached, writeCached } from "../firebase/liveCache";
import { getMyAttendance, SubjectAttendance, ATTENDANCE_TARGET } from "../firebase/attendanceService";
import { getCurrentSemester } from "../utils/academicInfo";
import LoadingSpinner from "../components/LoadingSpinner";
import DesktopAttendance from "../components/web/DesktopAttendance";
import { useWebLayout } from "../utils/useWebLayout";
import { useNavigation } from "@react-navigation/native";

function prettyDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

const tone = (p: number) =>
  p >= ATTENDANCE_TARGET + 5
    ? { fg: colors.success, bg: colors.successBg }
    : p >= ATTENDANCE_TARGET
      ? { fg: colors.warning, bg: colors.warningBg }
      : { fg: colors.danger, bg: colors.dangerBg };

const STATUS_TONE: Record<"present" | "absent" | "excused" | "event", { bg: string; fg: string; label: string }> = themed(() => ({
  present: { bg: colors.successBg, fg: colors.success, label: "Present" },
  absent: { bg: colors.dangerBg, fg: colors.danger, label: "Absent" },
  excused: { bg: colors.warningBg, fg: colors.warning, label: "Excused" },
  event: { bg: colors.tile.lilac.bg, fg: colors.tile.lilac.fg, label: "Event" },
}));

export default function MyAttendanceScreen() {
  const { profile } = useAuth();
  const { isDesktop } = useWebLayout();
  const navigation = useNavigation<any>();
  const semester = profile?.admissionYear ? getCurrentSemester(profile.admissionYear, undefined, profile.program) : null;

  const [subjects, setSubjects] = useState<CurriculumSubject[] | null>(null);
  const [leaves, setLeaves] = useState<LeaveApplication[] | null>(null);
  const [rows, setRows] = useState<SubjectAttendance[] | null>(null);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [plan, setPlan] = useState<Record<string, number>>({});
  const [openCode, setOpenCode] = useState<string | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);

  const ready = !!(profile?.enrollmentNumber && profile.branch && profile.admissionYear && semester);

  useEffect(() => {
    if (!ready) return;
    const unsub = subscribeToCurriculum(profile!.branch!, semester!, setSubjects, profile!.admissionYear);

    const t = setTimeout(() => setSubjects((s) => s ?? []), 6000);
    return () => {
      unsub();
      clearTimeout(t);
    };
  }, [ready, profile?.branch, semester]);

  useEffect(() => {
    if (!profile?.uid) return;
    return subscribeToMyLeaveApplications(profile.uid, setLeaves);
  }, [profile?.uid]);

  const excused = useMemo(() => excusedSessionSet(leaves ?? []), [leaves]);

  const cacheKey = ready ? `att:${profile!.enrollmentNumber}:${semester}` : "";
  useEffect(() => {
    if (!cacheKey) return;
    readCached<SubjectAttendance[]>(cacheKey).then((v) => v && setRows((r) => r ?? v));
  }, [cacheKey]);

  const load = useCallback(async (force = false) => {
    if (!ready || subjects === null) return;
    try {
      setError("");
      const fresh = await getMyAttendance({
          enrollmentNumber: profile!.enrollmentNumber!,
          branch: profile!.branch!,
          admissionYear: profile!.admissionYear!,
          section: profile!.section ?? null,
          specialization: profile!.specialization ?? null,
          semester: semester!,
          subjects,
          medicalExcusedSessions: excused,
          force,
        });
      writeCached(cacheKey, fresh);
      setRows(fresh);
    } catch (e: any) {
      setError(e?.message ?? "Couldn't load attendance.");
      setRows((r) => r ?? []);
    }
  }, [ready, subjects, excused, profile, semester, cacheKey]);

  useEffect(() => {
    load();
  }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load(true);
    setRefreshing(false);
  };

  if (!ready) {
    return (
      <View style={[styles.page, styles.center]}>
        <Ionicons name="person-circle-outline" size={40} color={colors.textSecondary} />
        <Text style={styles.emptyTitle}>Finish your profile first</Text>
        <Text style={styles.emptySub}>Attendance needs your enrollment number, branch, section and batch.</Text>
      </View>
    );
  }

  if (rows === null) return <LoadingSpinner style={{ flex: 1, backgroundColor: colors.background }} label="Loading attendance…" />;

  const held = rows.reduce((a, r) => a + r.totalSessions, 0);
  const present = rows.reduce((a, r) => a + r.presentCount, 0);
  const overall = held ? Math.round((present / held) * 1000) / 10 : null;
  const low = rows.filter((r) => r.percentage < ATTENDANCE_TARGET);

  const pending = (subjects ?? []).filter(
    (s) => !s.elective && !rows.some((r) => r.subjectCode.replace(/\s+/g, "").toUpperCase() === s.code.replace(/\s+/g, "").toUpperCase()),
  );

  if (isDesktop)
    return <DesktopAttendance rows={rows} semester={semester!} pending={pending.map((p) => p.code)} error={error} onRetry={() => load(true)} />;

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
    >
      <Animated.View entering={FadeInDown.duration(350)} style={styles.hero}>
        <Text style={styles.heroKicker}>
          Semester {semester} · {profile!.section && profile!.section !== profile!.branch ? `${profile!.branch} ${profile!.section}` : profile!.branch}
        </Text>
        {overall === null ? (
          <>
            <Text style={styles.heroBig}>No classes yet</Text>
            <Text style={styles.heroSub}>Your attendance shows up here as soon as a teacher marks a class.</Text>
          </>
        ) : (
          <>
            <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
              <Text style={styles.heroBig}>{overall}%</Text>
              <Text style={styles.heroUnit}>overall</Text>
            </View>
            <Pressable
              onPress={() => {
                setPlanning((v) => !v);
                setPlan({});
              }}
              style={({ pressed }) => [styles.planBtn, pressed && { opacity: 0.8 }]}
              accessibilityRole="button"
              accessibilityState={{ expanded: planning }}
            >
              <Ionicons name={planning ? "close" : "calculator-outline"} size={16} color={colors.heroText} />
              <Text style={styles.planBtnText}>{planning ? "Done planning" : "Plan skips"}</Text>
            </Pressable>
            <Text style={styles.heroSub}>
              {present} of {held} classes attended
              {low.length ? ` · below ${ATTENDANCE_TARGET}% in ${low.length} subject${low.length > 1 ? "s" : ""}` : ` · all subjects at ${ATTENDANCE_TARGET}% or above`}
            </Text>
            <Pressable
              onPress={() => navigation.navigate("LeavePlanner")}
              style={({ pressed }) => [styles.leaveBtn, pressed && { opacity: 0.8 }]}
              accessibilityRole="button"
            >
              <Ionicons name="airplane-outline" size={16} color={colors.heroText} />
              <Text style={styles.planBtnText}>Leave planner</Text>
            </Pressable>
          </>
        )}
      </Animated.View>

      {!!error && (
        <View style={styles.errorBox}>
          <Ionicons name="cloud-offline-outline" size={16} color={colors.danger} />
          <Text style={styles.errorText}>{error} Pull down to retry.</Text>
        </View>
      )}

      {planning && (
        <Text style={styles.planHint}>Press + for each class you're thinking of skipping. The numbers update to show where you'd land.</Text>
      )}

      {rows.map((r, i) => {
        const planned = planning ? plan[r.subjectCode] ?? 0 : 0;
        const h = r.totalSessions + planned;
        const p = h ? Math.round((r.presentCount / h) * 1000) / 10 : 0;
        const T = ATTENDANCE_TARGET / 100;
        const canMiss = Math.max(0, Math.floor(r.presentCount / T - h + 1e-9));
        const need = p >= ATTENDANCE_TARGET ? 0 : Math.ceil((T * h - r.presentCount) / (1 - T) - 1e-9);
        const t = tone(p);
        return (
          <Animated.View key={r.subjectCode} entering={FadeInDown.delay(60 + i * 40).duration(350)}>
          <Pressable
            style={styles.card}
            onPress={() => !planning && setOpenCode((c) => (c === r.subjectCode ? null : r.subjectCode))}
            accessibilityRole="button"
            accessibilityState={{ expanded: openCode === r.subjectCode }}
          >
            <View style={styles.cardTop}>
              <View style={{ flex: 1 }}>
                <Text style={styles.code}>{r.subjectCode}</Text>
                <Text style={styles.name} numberOfLines={2}>{r.subjectName}</Text>
              </View>
              <View style={{ alignItems: "flex-end" }}>
                <View style={[styles.pctPill, { backgroundColor: t.bg }]}>
                  <Text style={[styles.pct, { color: t.fg }]}>{p}%</Text>
                </View>
                {planned > 0 ? <Text style={styles.nowPct}>now {r.percentage}%</Text> : null}
              </View>
            </View>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${Math.min(100, p)}%`, backgroundColor: t.fg }]} />
              <View style={[styles.mark, { left: `${ATTENDANCE_TARGET}%` }]} />
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.meta}>
                {r.presentCount}/{h} attended
                {r.lastClass && !planned ? ` · last ${prettyDate(r.lastClass)}` : ""}
              </Text>
              <Text style={[styles.advice, { color: t.fg }]}>
                {p >= ATTENDANCE_TARGET
                  ? canMiss > 0
                    ? `Can miss ${canMiss}`
                    : "Don't miss the next one"
                  : `Attend next ${need} → ${ATTENDANCE_TARGET}%`}
              </Text>
            </View>
            {!planning && openCode === r.subjectCode && (
              <View style={styles.history}>
                {(r.history ?? []).length === 0 ? (
                  <Text style={styles.historyEmpty}>Pull down to refresh and see each class.</Text>
                ) : (
                  (r.history ?? []).map((d, k) => d.total ? (
                    <View key={`${d.date}-total-${k}`} style={styles.historyRow}>
                      <Text style={styles.historyDate}>Final total up to {prettyDate(d.date)}</Text>
                      <View style={[styles.statusPill, { backgroundColor: STATUS_TONE.present.bg }]}>
                        <Text style={[styles.statusText, { color: STATUS_TONE.present.fg }]} numberOfLines={1}>
                          {d.total.attended} of {d.total.held}
                        </Text>
                      </View>
                    </View>
                  ) : (
                    <View key={`${d.date}-${d.lecture}-${k}`} style={styles.historyRow}>
                      <Text style={styles.historyDate}>
                        {prettyDate(d.date)}
                        {d.lecture > 1 ? ` · class ${d.lecture}` : ""}
                        {d.hours > 1 ? ` · ${d.hours} hr` : ""}
                      </Text>
                      <View style={[styles.statusPill, { backgroundColor: STATUS_TONE[d.status].bg }]}>
                        <Text style={[styles.statusText, { color: STATUS_TONE[d.status].fg }]} numberOfLines={1}>
                          {d.status === "event" ? `Event · ${d.eventName ?? "excused"}` : STATUS_TONE[d.status].label}
                        </Text>
                      </View>
                    </View>
                  ))
                )}
              </View>
            )}
            {planning && (
              <View style={styles.planRow}>
                <Text style={styles.planLabel}>Skip next</Text>
                <Pressable
                  onPress={() => setPlan((x) => ({ ...x, [r.subjectCode]: Math.max(0, planned - 1) }))}
                  disabled={planned === 0}
                  style={[styles.stepBtn, planned === 0 && { opacity: 0.4 }]}
                  accessibilityLabel={`Skip one less ${r.subjectName} class`}
                  hitSlop={6}
                >
                  <Ionicons name="remove" size={18} color={colors.textPrimary} />
                </Pressable>
                <Text style={styles.planned}>{planned}</Text>
                <Pressable
                  onPress={() => setPlan((x) => ({ ...x, [r.subjectCode]: planned + 1 }))}
                  style={styles.stepBtn}
                  accessibilityLabel={`Skip one more ${r.subjectName} class`}
                  hitSlop={6}
                >
                  <Ionicons name="add" size={18} color={colors.textPrimary} />
                </Pressable>
              </View>
            )}
            {!planning && (
              <View style={styles.expandHint}>
                <Text style={styles.expandHintText}>{openCode === r.subjectCode ? "Hide classes" : "See each class"}</Text>
                <Ionicons name={openCode === r.subjectCode ? "chevron-up" : "chevron-down"} size={14} color={colors.primary} />
              </View>
            )}
          </Pressable>
          </Animated.View>
        );
      })}

      {pending.length > 0 && rows.length > 0 && (
        <Text style={styles.pending}>
          No classes recorded yet for {pending.map((p) => p.code).join(", ")}.
        </Text>
      )}

      <Pressable onPress={() => setRulesOpen((v) => !v)} style={styles.rulesBtn} accessibilityRole="button">
        <Ionicons name="information-circle-outline" size={16} color={colors.textSecondary} />
        <Text style={styles.rulesBtnText}>How attendance is counted</Text>
        <Ionicons name={rulesOpen ? "chevron-up" : "chevron-down"} size={14} color={colors.textSecondary} />
      </Pressable>
      {rulesOpen && (
        <Text style={styles.footnote}>
          A 2-hour lab or workshop counts as 2 classes, and only your own lab batch counts for you. On-duty, approved event excusals and
          medical leave your teacher confirmed count as attended. Something looks wrong? Ask the subject teacher. They can correct it on
          the faculty portal.
        </Text>
      )}
    </ScrollView>
  );
}

const styles = themed(() => (StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  center: { alignItems: "center", justifyContent: "center", padding: 32, gap: 6 },
  content: { padding: 18, paddingBottom: spacing.xl * 2, gap: 10 },
  hero: { backgroundColor: colors.heroBg, borderRadius: 24, padding: 20, marginBottom: 4 },
  heroKicker: { color: colors.heroMuted, fontSize: 13, fontWeight: "700" },
  heroBig: { color: colors.heroText, fontSize: 40, fontWeight: "800", letterSpacing: -1, marginTop: 6 },
  heroUnit: { color: colors.heroMuted, fontSize: 15, fontWeight: "700", marginBottom: 8 },
  heroSub: { color: colors.heroMuted, fontSize: 13, fontWeight: "600", marginTop: 4, lineHeight: 19 },
  card: { backgroundColor: colors.surface, borderRadius: 20, padding: 16 },
  cardTop: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  code: { fontSize: 12, fontWeight: "800", color: colors.primary, letterSpacing: 0.3 },
  name: { fontSize: 15, fontWeight: "700", color: colors.textPrimary, marginTop: 2 },
  pctPill: { borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6 },
  pct: { fontSize: 16, fontWeight: "800" },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.surfaceAlt, marginTop: 14, overflow: "visible" },
  fill: { height: 8, borderRadius: 4 },
  mark: { position: "absolute", top: -3, width: 2, height: 14, borderRadius: 1, backgroundColor: colors.textPrimary, opacity: 0.35 },
  metaRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 10, gap: 8 },
  meta: { fontSize: 12, fontWeight: "600", color: colors.textSecondary, flexShrink: 1 },
  advice: { fontSize: 12, fontWeight: "800", textAlign: "right" },
  pending: { fontSize: 12, fontWeight: "600", color: colors.textSecondary, marginTop: 4, paddingHorizontal: 4 },
  history: { marginTop: 12, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border },
  historyRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 6 },
  historyDate: { fontSize: 13, fontWeight: "600", color: colors.textPrimary },
  historyEmpty: { fontSize: 12, color: colors.textSecondary },
  statusPill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, maxWidth: "62%" },
  statusText: { fontSize: 11.5, fontWeight: "800" },
  expandHint: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, marginTop: 10 },
  expandHintText: { fontSize: 12, fontWeight: "700", color: colors.primary },
  rulesBtn: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 8, paddingHorizontal: 4, paddingVertical: 6 },
  rulesBtnText: { flex: 1, fontSize: 12.5, fontWeight: "700", color: colors.textSecondary },
  footnote: { fontSize: 12, color: colors.textSecondary, lineHeight: 18, marginTop: 8, paddingHorizontal: 4 },
  planBtn: {
    position: "absolute",
    top: 16,
    right: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  planBtnText: { color: colors.heroText, fontSize: 13, fontWeight: "800" },
  leaveBtn: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginTop: 12,
  },
  planHint: { fontSize: 13, fontWeight: "600", color: colors.textSecondary, paddingHorizontal: 4, lineHeight: 19 },
  nowPct: { fontSize: 11, fontWeight: "700", color: colors.textSecondary, marginTop: 4 },
  planRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border },
  planLabel: { flex: 1, fontSize: 13, fontWeight: "700", color: colors.textSecondary },
  stepBtn: { width: 36, height: 36, borderRadius: 12, borderWidth: 1.5, borderColor: colors.border, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface },
  planned: { minWidth: 22, textAlign: "center", fontSize: 16, fontWeight: "800", color: colors.textPrimary },
  errorBox: { flexDirection: "row", gap: 8, alignItems: "center", backgroundColor: colors.dangerBg, borderRadius: 14, padding: 12 },
  errorText: { flex: 1, color: colors.danger, fontSize: 13, fontWeight: "600" },
  emptyTitle: { fontSize: 17, fontWeight: "800", color: colors.textPrimary, marginTop: 6 },
  emptySub: { fontSize: 13, fontWeight: "600", color: colors.textSecondary, textAlign: "center" },
})));
