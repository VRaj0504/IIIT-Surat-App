import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, TextInput, TouchableOpacity, Switch, Alert, ActivityIndicator } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useNavigation, useRoute, RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RootStackParamList } from "../navigation/types";
import { colors, spacing, radius, themed } from "../theme/theme";
import { Card, FieldLabel, PrimaryButton, Section, Segmented, SelectField, SheetPicker, ui } from "../components/ui";
import { KeyboardAwareScrollView } from "../components/KeyboardAware";
import DateField, { todayIso } from "../components/DateField";
import { FormKind, Question, QType, QTYPES, newQuestionId, saveForm, subscribeToForm, template } from "../firebase/clubFormsService";

type NavProp = NativeStackNavigationProp<RootStackParamList>;
type BuilderRoute = RouteProp<RootStackParamList, "FormBuilder">;

const pad = (n: number) => String(n).padStart(2, "0");
const isoOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export default function FormBuilderScreen() {
  const navigation = useNavigation<NavProp>();
  const { clubId, clubName, formId, copyFrom, eventId } = useRoute<BuilderRoute>().params;
  const sourceId = formId ?? copyFrom;
  const editing = !!formId;

  const [loading, setLoading] = useState(!!sourceId);
  const [kind, setKind] = useState<FormKind>("event");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [questions, setQuestions] = useState<Question[]>([]);
  const [deadline, setDeadline] = useState("");
  const [seats, setSeats] = useState("");
  const [allowEdit, setAllowEdit] = useState(true);
  const [open, setOpen] = useState(true);
  const [typeFor, setTypeFor] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!sourceId) {
      const t = template("event");
      setTitle(t.title);
      setDescription(t.description);
      setQuestions(t.questions);
      return;
    }
    const stop = subscribeToForm(sourceId, (f) => {
      if (f) {
        setKind(f.kind);
        setTitle(copyFrom ? `${f.title} (copy)` : f.title);
        setDescription(f.description);
        setQuestions(f.questions.map((q) => ({ ...q, id: copyFrom ? newQuestionId() : q.id })));
        setDeadline(!copyFrom && f.deadline ? isoOf(f.deadline.toDate()) : "");
        setSeats(f.seatLimit ? String(f.seatLimit) : "");
        setAllowEdit(f.allowEdit);
        setOpen(copyFrom ? true : f.status === "open");
      }
      setLoading(false);
      stop();
    });
    return stop;
  }, [sourceId, copyFrom]);

  useEffect(() => {
    navigation.setOptions({ title: editing ? "Edit form" : "New form" });
  }, [navigation, editing]);

  const pickKind = (k: FormKind) => {
    const apply = () => {
      const t = template(k);
      setKind(k);
      setTitle(t.title);
      setDescription(t.description);
      setQuestions(t.questions);
    };
    if (k === kind) return;
    Alert.alert("Switch template?", "This replaces the questions you've added so far.", [
      { text: "Cancel", style: "cancel" },
      { text: "Switch", onPress: apply },
    ]);
  };

  const patch = (i: number, p: Partial<Question>) => setQuestions((qs) => qs.map((q, j) => (j === i ? { ...q, ...p } : q)));
  const move = (i: number, by: number) =>
    setQuestions((qs) => {
      const j = i + by;
      if (j < 0 || j >= qs.length) return qs;
      const next = [...qs];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const setType = (i: number, type: QType) =>
    setQuestions((qs) =>
      qs.map((q, j) => {
        if (j !== i) return q;
        const needs = type === "single" || type === "multi";
        return { ...q, type, options: needs ? (q.options?.length ? q.options : ["Option 1", "Option 2"]) : undefined };
      }),
    );

  const save = async () => {
    setError("");
    if (!title.trim()) return setError("Give the form a title.");
    if (questions.length === 0) return setError("Add at least one question.");
    const blank = questions.findIndex((q) => !q.label.trim());
    if (blank >= 0) return setError(`Question ${blank + 1} has no text.`);
    const fewOptions = questions.findIndex((q) => (q.type === "single" || q.type === "multi") && (q.options ?? []).filter((o) => o.trim()).length < 2);
    if (fewOptions >= 0) return setError(`Question ${fewOptions + 1} needs at least two options.`);
    const seatLimit = seats.trim() ? Number(seats) : null;
    if (seatLimit !== null && (!Number.isFinite(seatLimit) || seatLimit < 1)) return setError("Seats must be a number, or leave it empty.");
    setSaving(true);
    try {
      await saveForm({
        formId,
        clubId,
        title: title.trim(),
        description: description.trim(),
        kind,
        questions: questions.map((q) => ({ ...q, label: q.label.trim(), options: q.options?.map((o) => o.trim()).filter(Boolean) })),
        deadline: deadline || null,
        seatLimit,
        allowEdit,
        status: open ? "open" : "closed",
        eventId: eventId ?? null,
      });
      navigation.goBack();
    } catch (e: any) {
      setError(e?.message ?? "Couldn't save. Try again.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <ActivityIndicator color={colors.primary} style={{ marginTop: 60 }} />;

  return (
    <View style={styles.screen}>
      <KeyboardAwareScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.club}>{clubName}</Text>
        {!editing && (
          <Segmented
            value={kind}
            onChange={pickKind}
            options={[
              { value: "event", label: "Event" },
              { value: "recruitment", label: "Recruitment" },
              { value: "blank", label: "Blank" },
            ]}
          />
        )}

        <FieldLabel>Title</FieldLabel>
        <TextInput style={[ui.input, styles.gap]} value={title} onChangeText={setTitle} placeholder="e.g. Hackathon 2026 registration" placeholderTextColor={colors.textSecondary} maxLength={120} />
        <FieldLabel>Description</FieldLabel>
        <TextInput
          style={[ui.input, styles.multi, styles.gap]}
          value={description}
          onChangeText={setDescription}
          placeholder="What is this form for?"
          placeholderTextColor={colors.textSecondary}
          multiline
          maxLength={2000}
        />

        <View style={styles.auto}>
          <Ionicons name="sparkles-outline" size={16} color={colors.tile.blue.fg} />
          <Text style={styles.autoText}>Name, roll number, branch, section, batch, email and phone are added automatically. Don't ask for them.</Text>
        </View>

        <Section title={`Questions · ${questions.length}`}>
          {questions.map((q, i) => (
            <Card key={q.id} style={styles.qCard}>
              <View style={styles.qHead}>
                <Text style={styles.qNum}>Question {i + 1}</Text>
                <TouchableOpacity onPress={() => move(i, -1)} disabled={i === 0} hitSlop={8} accessibilityLabel="Move up">
                  <Ionicons name="arrow-up" size={18} color={i === 0 ? colors.border : colors.textSecondary} />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => move(i, 1)} disabled={i === questions.length - 1} hitSlop={8} accessibilityLabel="Move down">
                  <Ionicons name="arrow-down" size={18} color={i === questions.length - 1 ? colors.border : colors.textSecondary} />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setQuestions((qs) => qs.filter((_, j) => j !== i))} hitSlop={8} accessibilityLabel="Delete question">
                  <Ionicons name="trash-outline" size={18} color={colors.danger} />
                </TouchableOpacity>
              </View>
              <TextInput
                style={[ui.input, styles.gapSm]}
                value={q.label}
                onChangeText={(t) => patch(i, { label: t })}
                placeholder="Question text"
                placeholderTextColor={colors.textSecondary}
                maxLength={300}
                multiline
              />
              <SelectField value={QTYPES.find((t) => t.value === q.type)?.label} placeholder="Answer type" icon="options-outline" onPress={() => setTypeFor(i)} />
              {(q.type === "single" || q.type === "multi") && (
                <View style={styles.options}>
                  {(q.options ?? []).map((o, k) => (
                    <View key={k} style={styles.optRow}>
                      <Ionicons name={q.type === "single" ? "radio-button-off" : "square-outline"} size={18} color={colors.textSecondary} />
                      <TextInput
                        style={styles.optInput}
                        value={o}
                        onChangeText={(t) => patch(i, { options: (q.options ?? []).map((x, m) => (m === k ? t : x)) })}
                        placeholder={`Option ${k + 1}`}
                        placeholderTextColor={colors.textSecondary}
                        maxLength={120}
                      />
                      <TouchableOpacity onPress={() => patch(i, { options: (q.options ?? []).filter((_, m) => m !== k) })} hitSlop={8} accessibilityLabel="Remove option">
                        <Ionicons name="close" size={18} color={colors.textSecondary} />
                      </TouchableOpacity>
                    </View>
                  ))}
                  {(q.options?.length ?? 0) < 20 && (
                    <TouchableOpacity style={styles.addLink} onPress={() => patch(i, { options: [...(q.options ?? []), ""] })}>
                      <Ionicons name="add" size={16} color={colors.primary} />
                      <Text style={styles.addText}>Add option</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
              <View style={styles.switchRow}>
                <Text style={styles.switchLabel}>Required</Text>
                <Switch value={q.required} onValueChange={(v) => patch(i, { required: v })} />
              </View>
            </Card>
          ))}
          {questions.length < 30 && (
            <PrimaryButton
              tone="secondary"
              label="Add question"
              icon="add-circle-outline"
              onPress={() => setQuestions((qs) => [...qs, { id: newQuestionId(), type: "short", label: "", required: false }])}
            />
          )}
        </Section>

        <Section title="Settings">
          <Card>
            <FieldLabel>Last date to respond</FieldLabel>
            <DateField value={deadline} onChange={setDeadline} placeholder="No deadline" min={todayIso()} />
            {deadline ? (
              <TouchableOpacity onPress={() => setDeadline("")} style={styles.clear}>
                <Text style={styles.addText}>Remove deadline</Text>
              </TouchableOpacity>
            ) : null}
            <FieldLabel>Seats</FieldLabel>
            <TextInput
              style={[ui.input, styles.gapSm]}
              value={seats}
              onChangeText={(t) => setSeats(t.replace(/[^0-9]/g, ""))}
              placeholder="No limit"
              placeholderTextColor={colors.textSecondary}
              keyboardType="number-pad"
              maxLength={6}
            />
            <Text style={styles.hint}>The form closes by itself when this many people have responded.</Text>
            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.switchLabel}>Students can edit their answer</Text>
                <Text style={styles.hint}>Until the deadline or until you close the form.</Text>
              </View>
              <Switch value={allowEdit} onValueChange={setAllowEdit} />
            </View>
            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.switchLabel}>Accepting responses</Text>
                <Text style={styles.hint}>{open ? "Club followers get a notification when you open it." : "Students can see it but can't respond."}</Text>
              </View>
              <Switch value={open} onValueChange={setOpen} />
            </View>
          </Card>
        </Section>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        <PrimaryButton label={editing ? "Save changes" : "Create form"} icon="checkmark-circle-outline" onPress={save} loading={saving} />
      </KeyboardAwareScrollView>

      <SheetPicker
        visible={typeFor !== null}
        title="Answer type"
        items={QTYPES}
        keyOf={(t) => t.value}
        labelOf={(t) => t.label}
        selectedKey={typeFor !== null ? questions[typeFor]?.type : null}
        onPick={(t) => typeFor !== null && setType(typeFor, t.value)}
        onClose={() => setTypeFor(null)}
      />
    </View>
  );
}

const styles = themed(() => (StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: 60 },
  club: { fontSize: 12, fontWeight: "800", letterSpacing: 0.6, color: colors.textSecondary, textTransform: "uppercase", marginBottom: spacing.sm },
  gap: { marginBottom: spacing.md },
  gapSm: { marginBottom: spacing.sm },
  multi: { minHeight: 90, textAlignVertical: "top" },
  auto: { flexDirection: "row", gap: 8, backgroundColor: colors.tile.blue.bg, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.lg },
  autoText: { flex: 1, fontSize: 13, lineHeight: 18, color: colors.tile.blue.fg, fontWeight: "600" },
  qCard: { marginBottom: spacing.md },
  qHead: { flexDirection: "row", alignItems: "center", gap: 14, marginBottom: spacing.sm },
  qNum: { flex: 1, fontSize: 12, fontWeight: "800", color: colors.textSecondary, letterSpacing: 0.4, textTransform: "uppercase" },
  options: { marginTop: -4, marginBottom: spacing.sm },
  optRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4 },
  optInput: { flex: 1, fontSize: 15, color: colors.textPrimary, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
  addLink: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 8 },
  addText: { fontSize: 13, fontWeight: "700", color: colors.primary },
  switchRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.md, paddingTop: spacing.sm },
  switchLabel: { fontSize: 14, fontWeight: "700", color: colors.textPrimary },
  hint: { fontSize: 12, color: colors.textSecondary, marginTop: 2, marginBottom: spacing.sm },
  clear: { marginTop: -6, marginBottom: spacing.md },
  error: { color: colors.danger, fontWeight: "700", marginBottom: spacing.md },
})));
