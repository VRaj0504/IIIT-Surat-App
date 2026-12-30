import React, { useEffect, useMemo, useState } from "react";
import { View, Text, StyleSheet, TextInput, TouchableOpacity, Alert, ActivityIndicator } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useNavigation, useRoute, RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RootStackParamList } from "../navigation/types";
import { colors, spacing, radius, themed } from "../theme/theme";
import { Card, EmptyState, FieldLabel, PrimaryButton, Segmented, SelectField, SheetPicker, ui } from "../components/ui";
import { KeyboardAwareScrollView } from "../components/KeyboardAware";
import { useAuth } from "../context/AuthContext";
import {
  Answer,
  ClubForm,
  FormResponse,
  Question,
  STATUS_LABEL,
  answerText,
  formState,
  isAccepting,
  submitForm,
  subscribeToForm,
  subscribeToMyResponse,
  withdrawForm,
} from "../firebase/clubFormsService";

type NavProp = NativeStackNavigationProp<RootStackParamList>;
type FillRoute = RouteProp<RootStackParamList, "FormFill">;

const STATUS_TONE: Record<string, { bg: string; fg: string }> = themed(() => ({
  submitted: { bg: colors.tile.blue.bg, fg: colors.tile.blue.fg },
  shortlisted: { bg: colors.tile.yellow.bg, fg: colors.tile.yellow.fg },
  selected: { bg: colors.successBg, fg: colors.successFg },
  rejected: { bg: colors.surfaceAlt, fg: colors.textSecondary },
}));

function deadlineText(f: ClubForm): string | null {
  if (!f.deadline) return null;
  return `Closes ${f.deadline.toDate().toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}`;
}

export default function FormFillScreen() {
  const navigation = useNavigation<NavProp>();
  const { formId } = useRoute<FillRoute>().params;
  const { user, profile } = useAuth();
  const [form, setForm] = useState<ClubForm | null | undefined>(undefined);
  const [mine, setMine] = useState<FormResponse | null | undefined>(undefined);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [editing, setEditing] = useState(false);
  const [pickFor, setPickFor] = useState<Question | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => subscribeToForm(formId, setForm), [formId]);
  useEffect(() => {
    if (!user) return;
    return subscribeToMyResponse(formId, user.uid, (r) => {
      setMine(r);
      if (r) setAnswers(r.answers ?? {});
    });
  }, [formId, user]);

  useEffect(() => {
    if (form) navigation.setOptions({ title: form.clubName || "Form" });
  }, [form, navigation]);

  const accepting = form ? isAccepting(form) : false;
  const canEditAnswers = !!mine && !!form && form.allowEdit && form.status === "open" && !(form.deadline && form.deadline.toMillis() < Date.now());
  const showInputs = !mine || editing;
  const seatsLeft = form?.seatLimit ? Math.max(0, form.seatLimit - form.responseCount) : null;

  const details = useMemo(
    () =>
      [
        profile?.name,
        profile?.enrollmentNumber,
        [profile?.branch, profile?.section].filter(Boolean).join(" "),
        profile?.email,
        profile?.phone,
      ].filter(Boolean) as string[],
    [profile],
  );

  const set = (id: string, v: Answer) => setAnswers((a) => ({ ...a, [id]: v }));

  const submit = async () => {
    if (!form) return;
    setError("");
    const missing = form.questions.find((q) => {
      if (!q.required) return false;
      const v = answers[q.id];
      return v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);
    });
    if (missing) return setError(`Answer "${missing.label}".`);
    setBusy(true);
    try {
      await submitForm(form.id, answers);
      setEditing(false);
    } catch (e: any) {
      setError(e?.message ?? "Couldn't send. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const withdraw = () => {
    if (!form) return;
    Alert.alert("Cancel your registration?", `Your answers to "${form.title}" will be deleted and your seat freed.`, [
      { text: "Keep it", style: "cancel" },
      {
        text: "Cancel registration",
        style: "destructive",
        onPress: async () => {
          setBusy(true);
          try {
            await withdrawForm(form.id);
            setAnswers({});
          } catch (e: any) {
            Alert.alert("Couldn't cancel", e?.message ?? "Try again.");
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  if (form === undefined || (user && mine === undefined)) return <ActivityIndicator color={colors.primary} style={{ marginTop: 60 }} />;
  if (form === null) return <EmptyState icon="document-outline" title="This form no longer exists" />;

  const state = formState(form);

  const renderInput = (q: Question) => {
    const v = answers[q.id];
    switch (q.type) {
      case "long":
        return <TextInput style={[ui.input, styles.multi]} value={(v as string) ?? ""} onChangeText={(t) => set(q.id, t)} multiline maxLength={4000} placeholder="Your answer" placeholderTextColor={colors.textSecondary} />;
      case "number":
        return <TextInput style={ui.input} value={v === undefined || v === null ? "" : String(v)} onChangeText={(t) => set(q.id, t.replace(/[^0-9.]/g, ""))} keyboardType="decimal-pad" placeholder="0" placeholderTextColor={colors.textSecondary} />;
      case "link":
        return <TextInput style={ui.input} value={(v as string) ?? ""} onChangeText={(t) => set(q.id, t.trim())} keyboardType="url" autoCapitalize="none" autoCorrect={false} placeholder="https://" placeholderTextColor={colors.textSecondary} />;
      case "yesno":
        return (
          <Segmented
            style={{ marginBottom: 0 }}
            value={v === true ? "yes" : v === false ? "no" : ("" as "yes" | "no")}
            onChange={(x) => set(q.id, x === "yes")}
            options={[
              { value: "yes", label: "Yes" },
              { value: "no", label: "No" },
            ]}
          />
        );
      case "single":
        return <SelectField value={(v as string) || null} placeholder="Choose" onPress={() => setPickFor(q)} />;
      case "multi": {
        const list = Array.isArray(v) ? v : [];
        return (
          <View>
            {(q.options ?? []).map((o) => {
              const on = list.includes(o);
              return (
                <TouchableOpacity
                  key={o}
                  style={styles.check}
                  onPress={() => set(q.id, on ? list.filter((x) => x !== o) : [...list, o])}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                >
                  <Ionicons name={on ? "checkbox" : "square-outline"} size={22} color={on ? colors.primary : colors.textSecondary} />
                  <Text style={styles.checkText}>{o}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        );
      }
      default:
        return <TextInput style={ui.input} value={(v as string) ?? ""} onChangeText={(t) => set(q.id, t)} maxLength={300} placeholder="Your answer" placeholderTextColor={colors.textSecondary} />;
    }
  };

  return (
    <View style={styles.screen}>
      <KeyboardAwareScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>{form.title}</Text>
        <View style={styles.metaRow}>
          <View style={[styles.pill, { backgroundColor: state === "Open" ? colors.successBg : colors.surfaceAlt }]}>
            <Text style={[styles.pillText, { color: state === "Open" ? colors.successFg : colors.textSecondary }]}>{state}</Text>
          </View>
          {deadlineText(form) ? <Text style={styles.meta}>{deadlineText(form)}</Text> : null}
          {seatsLeft !== null ? <Text style={styles.meta}>{seatsLeft} of {form.seatLimit} seats left</Text> : null}
        </View>
        {form.description ? <Text style={styles.desc}>{form.description}</Text> : null}

        {mine && (
          <Card style={[styles.done, { backgroundColor: STATUS_TONE[mine.status]?.bg }]}>
            <Ionicons name={mine.status === "selected" ? "trophy" : "checkmark-circle"} size={22} color={STATUS_TONE[mine.status]?.fg} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.doneTitle, { color: STATUS_TONE[mine.status]?.fg }]}>
                {mine.status === "submitted" ? "You've responded" : STATUS_LABEL[mine.status]}
              </Text>
              <Text style={[styles.doneSub, { color: STATUS_TONE[mine.status]?.fg }]}>
                {mine.status === "selected"
                  ? "The club will contact you with next steps."
                  : mine.status === "shortlisted"
                    ? "You're on the shortlist. Watch for the next steps."
                    : mine.status === "rejected"
                      ? "Thanks for applying. Keep an eye out for the next one."
                      : "You'll be notified if your status changes."}
              </Text>
            </View>
          </Card>
        )}

        {showInputs && !accepting && !mine ? (
          <EmptyState icon="lock-closed-outline" title={`This form is ${state.toLowerCase()}`} hint="It isn't taking responses right now." />
        ) : (
          <>
            {showInputs && (
              <Card style={styles.who}>
                <Text style={styles.whoTitle}>Sent with your response</Text>
                <Text style={styles.whoText}>{details.join(" · ")}</Text>
              </Card>
            )}
            {form.questions.map((q, i) => (
              <View key={q.id} style={styles.q}>
                <FieldLabel>
                  {i + 1}. {q.label}
                  {q.required ? <Text style={{ color: colors.danger }}> *</Text> : null}
                </FieldLabel>
                {showInputs ? renderInput(q) : <Text style={styles.answer}>{answerText(q, answers[q.id]) || "—"}</Text>}
              </View>
            ))}
            {error ? <Text style={styles.error}>{error}</Text> : null}
            {showInputs ? (
              <>
                <PrimaryButton label={mine ? "Save changes" : "Submit"} icon="send-outline" onPress={submit} loading={busy} style={{ marginTop: spacing.lg }} />
                {mine && <PrimaryButton tone="secondary" label="Cancel" style={{ marginTop: spacing.sm }} onPress={() => { setAnswers(mine.answers ?? {}); setEditing(false); setError(""); }} />}
              </>
            ) : (
              <View style={{ gap: spacing.sm, marginTop: spacing.lg }}>
                {canEditAnswers && <PrimaryButton tone="secondary" label="Edit my answers" icon="create-outline" onPress={() => setEditing(true)} />}
                {mine && mine.status !== "selected" && (
                  <TouchableOpacity onPress={withdraw} disabled={busy} style={styles.withdraw}>
                    <Text style={styles.withdrawText}>Cancel my registration</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
          </>
        )}
      </KeyboardAwareScrollView>

      <SheetPicker
        visible={!!pickFor}
        title={pickFor?.label ?? ""}
        items={pickFor?.options ?? []}
        keyOf={(o) => o}
        labelOf={(o) => o}
        selectedKey={pickFor ? ((answers[pickFor.id] as string) ?? null) : null}
        onPick={(o) => pickFor && set(pickFor.id, o)}
        onClose={() => setPickFor(null)}
        searchable={(pickFor?.options?.length ?? 0) > 8}
      />
    </View>
  );
}

const styles = themed(() => (StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: 60 },
  title: { fontSize: 22, fontWeight: "800", color: colors.textPrimary, letterSpacing: -0.3 },
  metaRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10, marginTop: 8 },
  pill: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.full },
  pillText: { fontSize: 12, fontWeight: "800" },
  meta: { fontSize: 13, color: colors.textSecondary, fontWeight: "600" },
  desc: { fontSize: 15, lineHeight: 21, color: colors.textPrimary, marginTop: spacing.md },
  done: { flexDirection: "row", gap: 12, alignItems: "center", marginTop: spacing.md, borderWidth: 0 },
  doneTitle: { fontSize: 15, fontWeight: "800" },
  doneSub: { fontSize: 13, marginTop: 2, fontWeight: "600" },
  who: { marginTop: spacing.md, backgroundColor: colors.surfaceAlt, borderWidth: 0 },
  whoTitle: { fontSize: 12, fontWeight: "800", color: colors.textSecondary, letterSpacing: 0.4, textTransform: "uppercase" },
  whoText: { fontSize: 13, color: colors.textPrimary, marginTop: 4, lineHeight: 18 },
  q: { marginTop: spacing.lg },
  multi: { minHeight: 110, textAlignVertical: "top" },
  check: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8 },
  checkText: { fontSize: 15, color: colors.textPrimary, flex: 1 },
  answer: { fontSize: 15, color: colors.textPrimary, lineHeight: 21 },
  error: { color: colors.danger, fontWeight: "700", marginTop: spacing.md },
  withdraw: { alignItems: "center", paddingVertical: 12 },
  withdrawText: { color: colors.danger, fontWeight: "700", fontSize: 14 },
})));
