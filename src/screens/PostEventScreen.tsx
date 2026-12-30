import React, { useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { useNavigation, useRoute, RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RootStackParamList } from "../navigation/types";
import {
  colors,
  spacing,
  radius,
  typography,
  clayShadowSoft, themed,
} from "../theme/theme";
import { useAuth } from "../context/AuthContext";
import {
  createEvent,
  updateEvent,
  deleteEvent,
  EVENT_CATEGORIES,
} from "../firebase/clubsService";
import { SelectField, SheetPicker } from "../components/ui";
import { ClubForm, subscribeToClubForms } from "../firebase/clubFormsService";
import { subscribeToAllTimetables } from "../firebase/timetableService";
import { getRoomAvailability } from "../utils/roomAvailability";

const OTHER_VENUE = "Other (type it)";
const FIXED_VENUES = ["Online", "Auditorium", "Seminar Hall", "Sports Ground", "Mess / Canteen area"];
const TIME_SLOTS = Array.from({ length: (22 - 7) * 2 + 1 }, (_, i) => {
  const m = 7 * 60 + i * 30;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
});
function clock12(t: string): string {
  const [h, m] = t.split(":").map(Number);
  if (!Number.isFinite(h)) return t;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m || 0).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
}
import { KeyboardAwareScrollView } from "../components/KeyboardAware";
import DateField, { todayIso } from "../components/DateField";

type NavProp = NativeStackNavigationProp<RootStackParamList>;
type PostEventRoute = RouteProp<RootStackParamList, "PostEvent">;

function PostEventScreenInner() {
  const navigation = useNavigation<NavProp>();
  const route = useRoute<PostEventRoute>();
  const { clubId, clubName, editingEvent } = route.params;
  const { user, profile } = useAuth();
  const isEditing = !!editingEvent;

  const [title, setTitle] = useState(editingEvent?.title ?? "");
  const [description, setDescription] = useState(
    editingEvent?.description ?? "",
  );
  const [dateText, setDateText] = useState(
    editingEvent
      ? (() => {
          const d = editingEvent.dateTime.toDate();
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        })()
      : "",
  );
  const [timeText, setTimeText] = useState(
    editingEvent
      ? editingEvent.dateTime.toDate().toTimeString().slice(0, 5)
      : "",
  );
  const [link, setLink] = useState(editingEvent?.link ?? "");
  const [sheet, setSheet] = useState<null | "time" | "venue" | "category" | "form">(null);
  const [forms, setForms] = useState<ClubForm[]>([]);
  const [formId, setFormId] = useState<string>(editingEvent?.formId ?? "");
  useEffect(() => subscribeToClubForms(clubId, setForms), [clubId]);
  const formChoices = useMemo(
    () => [{ id: "", title: "No form" }, ...forms.map((f) => ({ id: f.id, title: f.title })), { id: "__new", title: "Make a new form…" }],
    [forms],
  );
  const [rooms, setRooms] = useState<string[]>([]);
  const initialVenue = editingEvent?.venue ?? "";
  const [venue, setVenue] = useState(initialVenue);
  const [venueOther, setVenueOther] = useState("");
  const [category, setCategory] = useState<string>(editingEvent?.category ?? "");

  useEffect(() => {
    const unsub = subscribeToAllTimetables((tts) => {
      const set = new Set<string>();
      getRoomAvailability(tts, "Monday", "10:00").forEach((r) => set.add(r.room));
      setRooms([...set].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })));
    });
    return () => unsub();
  }, []);
  const venueOptions = useMemo(() => {
    const base = [...FIXED_VENUES, ...rooms];
    if (initialVenue && !base.includes(initialVenue)) base.unshift(initialVenue);
    return [...base, OTHER_VENUE];
  }, [rooms, initialVenue]);
  const finalVenue = venue === OTHER_VENUE ? venueOther.trim() : venue;
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handlePost = async () => {
    setError(null);
    if (
      !title.trim() ||
      !description.trim() ||
      !dateText.trim() ||
      !timeText.trim()
    ) {
      setError("Fill in title, description, date, and time.");
      return;
    }
    if (venue === OTHER_VENUE && !venueOther.trim()) {
      setError("Type the venue, or pick one from the list.");
      return;
    }
    const dateTime = new Date(`${dateText.trim()}T${timeText.trim()}:00`);
    if (isNaN(dateTime.getTime())) {
      setError("Date must be YYYY-MM-DD and time must be HH:MM (24-hour).");
      return;
    }
    if (!user || !profile) {
      setError("You must be signed in to post an event.");
      return;
    }
    setLoading(true);
    try {
      if (isEditing) {
        await updateEvent(
          editingEvent.id,
          title.trim(),
          description.trim(),
          dateTime,
          link.trim(),
          { venue: finalVenue || null, category: category || null, formId: formId || null },
        );
      } else {
        await createEvent(
          clubId,
          clubName,
          title.trim(),
          description.trim(),
          dateTime,
          link.trim(),
          user.uid,
          profile.name,
          { venue: finalVenue || null, category: category || null, formId: formId || null },
        );
      }
      navigation.goBack();
    } catch (e: any) {
      setError(e?.message ?? "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!editingEvent) return;
    setError(null);
    setDeleting(true);
    try {
      await deleteEvent(editingEvent.id);
      navigation.goBack();
    } catch (e: any) {
      setError(e?.message ?? "Could not delete. Please try again.");
      setDeleting(false);
    }
  };

  return (
    <LinearGradient
      colors={[colors.gradientStart, colors.gradientEnd]}
      style={{ flex: 1 }}
    >
      <SafeAreaView style={styles.container} edges={["top"]}>
        <KeyboardAvoidingView
          behavior={undefined}
          style={{ flex: 1 }}
        >
          <KeyboardAwareScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
          >
            <Text style={styles.title}>
              {isEditing ? "Edit Event" : "Post Event"}
            </Text>
            <Text style={styles.subtitle}>{clubName}</Text>

            {error && <Text style={styles.error}>{error}</Text>}

            <Text style={styles.label}>Event Title</Text>
            <TextInput
              style={styles.input}
              placeholder="Codeforces Div 2 Prep Session"
              placeholderTextColor={colors.textSecondary}
              value={title}
              onChangeText={setTitle}
            />

            <Text style={styles.label}>Description</Text>
            <TextInput
              style={[styles.input, styles.multiline]}
              placeholder="What's happening, who should attend..."
              placeholderTextColor={colors.textSecondary}
              value={description}
              onChangeText={setDescription}
              multiline
              numberOfLines={3}
            />

            <View style={styles.row}>
              <View style={styles.rowItem}>
                <Text style={styles.label}>Date</Text>
                <DateField value={dateText} onChange={setDateText} min={todayIso()} placeholder="Event date" />
              </View>
              <View style={styles.rowItem}>
                <Text style={styles.label}>Time</Text>
                <SelectField value={timeText ? clock12(timeText) : null} placeholder="Pick time" icon="time-outline" onPress={() => setSheet("time")} />
              </View>
            </View>

            <SelectField
              label="Venue"
              value={venue || null}
              placeholder="Pick venue"
              icon="location-outline"
              onPress={() => setSheet("venue")}
            />
            {venue === OTHER_VENUE && (
              <TextInput
                style={[styles.input, { marginTop: -spacing.sm, marginBottom: spacing.sm }]}
                placeholder="Type the venue"
                placeholderTextColor={colors.textSecondary}
                value={venueOther}
                onChangeText={setVenueOther}
              />
            )}
            <SelectField
              label="Category"
              value={category || null}
              placeholder="Pick category"
              icon="pricetag-outline"
              onPress={() => setSheet("category")}
            />

            <SelectField
              label="Registration form (optional)"
              value={formId ? forms.find((f) => f.id === formId)?.title ?? "Form" : null}
              placeholder="No form"
              icon="clipboard-outline"
              onPress={() => setSheet("form")}
            />

            <Text style={styles.label}>
              {formId ? "Other link (optional)" : "Drive / Registration Link (optional)"}
            </Text>
            <TextInput
              style={styles.input}
              placeholder="https://forms.gle/..."
              placeholderTextColor={colors.textSecondary}
              autoCapitalize="none"
              keyboardType="url"
              value={link}
              onChangeText={setLink}
            />

            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={handlePost}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color={colors.onPrimary} />
              ) : (
                <Text style={styles.primaryBtnText}>
                  {isEditing ? "Save Changes" : "Post Event"}
                </Text>
              )}
            </TouchableOpacity>

            {isEditing && (
              <TouchableOpacity
                style={styles.deleteBtn}
                onPress={handleDelete}
                disabled={deleting}
              >
                {deleting ? (
                  <ActivityIndicator color={colors.danger} />
                ) : (
                  <Text style={styles.deleteBtnText}>Delete Event</Text>
                )}
              </TouchableOpacity>
            )}
          </KeyboardAwareScrollView>
        </KeyboardAvoidingView>
        <SheetPicker
          visible={sheet === "time"}
          title="Time"
          items={TIME_SLOTS}
          keyOf={(t) => t}
          labelOf={clock12}
          selectedKey={timeText || null}
          onPick={setTimeText}
          onClose={() => setSheet(null)}
        />
        <SheetPicker
          visible={sheet === "venue"}
          title="Venue"
          items={venueOptions}
          keyOf={(v) => v}
          labelOf={(v) => v}
          selectedKey={venue || null}
          onPick={setVenue}
          onClose={() => setSheet(null)}
          searchable
        />
        <SheetPicker
          visible={sheet === "form"}
          title="Registration form"
          items={formChoices}
          keyOf={(f) => f.id}
          labelOf={(f) => f.title}
          selectedKey={formId}
          onPick={(f) => (f.id === "__new" ? navigation.navigate("FormBuilder", { clubId, clubName }) : setFormId(f.id))}
          onClose={() => setSheet(null)}
        />
        <SheetPicker
          visible={sheet === "category"}
          title="Category"
          items={[...EVENT_CATEGORIES]}
          keyOf={(c) => c}
          labelOf={(c) => c}
          selectedKey={category || null}
          onPick={setCategory}
          onClose={() => setSheet(null)}
        />
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = themed(() => (StyleSheet.create({
  container: { flex: 1 },
  scrollContent: { flexGrow: 1, padding: spacing.lg },
  title: { ...typography.h1, color: colors.textPrimary },
  subtitle: {
    ...typography.body,
    color: colors.primary,
    fontWeight: "600",
    marginBottom: spacing.lg,
  },
  error: {
    color: colors.danger,
    backgroundColor: colors.dangerBg,
    padding: spacing.sm,
    borderRadius: radius.sm,
    marginBottom: spacing.md,
    ...typography.caption,
  },
  label: {
    ...typography.caption,
    color: colors.textSecondary,
    marginBottom: spacing.xs,
    marginTop: spacing.sm,
  },
  input: {
    backgroundColor: colors.surface,
    ...clayShadowSoft,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    color: colors.textPrimary,
    ...typography.body,
  },
  multiline: { minHeight: 80, textAlignVertical: "top" },
  row: { flexDirection: "row", gap: spacing.sm },
  rowItem: { flex: 1 },
  primaryBtn: {
    backgroundColor: colors.primaryFill,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: "center",
    marginTop: spacing.lg,
  },
  primaryBtnText: { color: colors.onPrimary, fontWeight: "700", fontSize: 16 },
  deleteBtn: {
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: "center",
    marginTop: spacing.md,
    borderWidth: 1,
    borderColor: colors.danger,
  },
  deleteBtnText: { color: colors.danger, fontWeight: "700", fontSize: 16 },
})));

export default function PostEventScreen() {
  const route = useRoute<any>();
  const navigation = useNavigation<any>();
  if (!route.params?.clubId) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24, backgroundColor: colors.background }}>
        <Text style={{ fontSize: 15, color: colors.textSecondary, textAlign: "center", marginBottom: 12 }}>
          Open this from a club's page.
        </Text>
        <Text style={{ color: colors.primary, fontWeight: "700" }} onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate("Tabs" as never))}>
          Go back
        </Text>
      </View>
    );
  }
  return <PostEventScreenInner />;
}
