import React, { useState, useEffect } from "react";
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
  Switch,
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
  createNotice,
  updateNotice,
  deleteNotice,
  Notice,
} from "../firebase/noticesService";
import { getAdmissionYears, getClassOptionsForYear, yearOfStudyLabel, ClassOption } from "../firebase/announcementsService";
import { KeyboardAwareScrollView } from "../components/KeyboardAware";

type NavProp = NativeStackNavigationProp<RootStackParamList>;
type PostNoticeRoute = RouteProp<RootStackParamList, "PostNotice">;

const GENERAL_CATEGORIES: Notice["category"][] = [
  "Academic",
  "Placement",
  "Event",
  "General",
];

export default function PostNoticeScreen() {
  const navigation = useNavigation<NavProp>();
  const route = useRoute<PostNoticeRoute>();
  const { clubId, clubName, editingNotice } = route.params ?? {};
  const { user, profile } = useAuth();

  const isClubNotice = !!clubId && !!clubName;
  const isEditing = !!editingNotice;

  const [title, setTitle] = useState(editingNotice?.title ?? "");
  const [description, setDescription] = useState(
    editingNotice?.description ?? "",
  );
  const [link, setLink] = useState(editingNotice?.link ?? "");
  const canPin = profile?.role === "faculty" || !!profile?.isAdmin;
  const [pinned, setPinned] = useState(!!editingNotice?.pinned);
  const [category, setCategory] = useState<Notice["category"]>(
    editingNotice?.category ?? (isClubNotice ? "Club" : "General"),
  );
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [targetEnabled, setTargetEnabled] = useState(
    !!(editingNotice?.targetBranch || editingNotice?.targetAdmissionYear),
  );
  const [years, setYears] = useState<number[]>([]);
  const [selectedYear, setSelectedYear] = useState<number | null>(
    editingNotice?.targetAdmissionYear ?? null,
  );
  const [classOptions, setClassOptions] = useState<ClassOption[]>([]);
  const [classesLoading, setClassesLoading] = useState(false);
  const [selectedClass, setSelectedClass] = useState<ClassOption | null>(null);
  const [selectedSpecialization, setSelectedSpecialization] = useState<string | null>(
    editingNotice?.targetSpecialization ?? null,
  );

  useEffect(() => {
    if (targetEnabled) {
      getAdmissionYears().then(setYears).catch(() => setYears([]));
    }
  }, [targetEnabled]);

  useEffect(() => {
    if (selectedYear === null) {
      setClassOptions([]);
      return;
    }
    setClassesLoading(true);
    getClassOptionsForYear(selectedYear)
      .then((options) => {
        setClassOptions(options);

        if (editingNotice?.targetBranch) {
          const match = options.find(
            (o) => o.branch === editingNotice.targetBranch && o.section === (editingNotice.targetSection ?? null),
          );
          if (match) setSelectedClass(match);
        }
      })
      .catch(() => setClassOptions([]))
      .finally(() => setClassesLoading(false));

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedYear]);

  const handlePost = async () => {
    setError(null);
    if (!title.trim() || !description.trim()) {
      setError("Fill in a title and description.");
      return;
    }
    if (!user || !profile) {
      setError("You must be signed in to post a notice.");
      return;
    }
    setLoading(true);
    try {
      const targeting = isClubNotice || !targetEnabled || !selectedClass || selectedYear === null
        ? undefined
        : {
            branch: selectedClass.branch,
            section: selectedClass.section,
            admissionYear: selectedYear,
            specialization: selectedSpecialization === "__ALL__" ? null : selectedSpecialization,
          };
      if (!isClubNotice && targetEnabled && (!selectedClass || selectedYear === null)) {
        setError("Pick a year and class to target, or switch back to Everyone.");
        setLoading(false);
        return;
      }
      if (isEditing) {
        await updateNotice(
          editingNotice.id,
          title.trim(),
          description.trim(),
          link.trim(),
          targeting,
          canPin ? pinned : undefined,
        );
      } else {
        await createNotice(
          title.trim(),
          description.trim(),
          category,
          user.uid,
          profile.name,
          isClubNotice ? { id: clubId!, name: clubName! } : undefined,
          link.trim() || undefined,
          targeting,
          canPin && pinned,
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
    if (!editingNotice) return;
    setError(null);
    setDeleting(true);
    try {
      await deleteNotice(editingNotice.id);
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
            <View style={styles.scopePill}>
              <Text style={styles.scopeText}>{isClubNotice ? clubName : "Campus-wide notice"}</Text>
            </View>

            {error && <Text style={styles.error}>{error}</Text>}

            {!isClubNotice && !isEditing && (
              <>
                <Text style={styles.label}>Category</Text>
                <View style={styles.categoryRow}>
                  {GENERAL_CATEGORIES.map((c) => (
                    <TouchableOpacity
                      key={c}
                      style={[
                        styles.categoryChip,
                        category === c && styles.categoryChipActive,
                      ]}
                      onPress={() => setCategory(c)}
                    >
                      <Text
                        style={[
                          styles.categoryChipText,
                          category === c && styles.categoryChipTextActive,
                        ]}
                      >
                        {c}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            )}

            {!isClubNotice && (
              <>
                <Text style={styles.label}>Who's this for?</Text>
                <View style={styles.categoryRow}>
                  <TouchableOpacity
                    style={[styles.categoryChip, !targetEnabled && styles.categoryChipActive]}
                    onPress={() => {
                      setTargetEnabled(false);
                      setSelectedYear(null);
                      setSelectedClass(null);
                      setSelectedSpecialization(null);
                    }}
                  >
                    <Text style={[styles.categoryChipText, !targetEnabled && styles.categoryChipTextActive]}>
                      Everyone
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.categoryChip, targetEnabled && styles.categoryChipActive]}
                    onPress={() => setTargetEnabled(true)}
                  >
                    <Text style={[styles.categoryChipText, targetEnabled && styles.categoryChipTextActive]}>
                      A specific class
                    </Text>
                  </TouchableOpacity>
                </View>

                {targetEnabled && (
                  <>
                    <Text style={styles.label}>Year (batch)</Text>
                    <View style={styles.categoryRow}>
                      {years.map((y) => (
                        <TouchableOpacity
                          key={y}
                          style={[styles.categoryChip, selectedYear === y && styles.categoryChipActive]}
                          onPress={() => {
                            setSelectedYear(y);
                            setSelectedClass(null);
                            setSelectedSpecialization(null);
                          }}
                        >
                          <Text style={[styles.categoryChipText, selectedYear === y && styles.categoryChipTextActive]}>
                            {yearOfStudyLabel(y)}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>

                    {selectedYear !== null && (
                      <>
                        <Text style={styles.label}>Class</Text>
                        {classesLoading ? (
                          <ActivityIndicator color={colors.primary} />
                        ) : (
                          <View style={styles.categoryRow}>
                            {classOptions.map((c) => {
                              const active =
                                selectedClass?.branch === c.branch && selectedClass?.section === c.section;
                              return (
                                <TouchableOpacity
                                  key={`${c.branch}||${c.section ?? ""}`}
                                  style={[styles.categoryChip, active && styles.categoryChipActive]}
                                  onPress={() => {
                                    setSelectedClass(c);
                                    setSelectedSpecialization(null);
                                  }}
                                >
                                  <Text style={[styles.categoryChipText, active && styles.categoryChipTextActive]}>
                                    {c.label}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                        )}
                      </>
                    )}

                    {selectedClass && selectedClass.specializations.length > 0 && (
                      <>
                        <Text style={styles.label}>Specialization ({selectedClass.label} has more than one)</Text>
                        <View style={styles.categoryRow}>
                          <TouchableOpacity
                            style={[styles.categoryChip, selectedSpecialization === "__ALL__" && styles.categoryChipActive]}
                            onPress={() => setSelectedSpecialization("__ALL__")}
                          >
                            <Text
                              style={[
                                styles.categoryChipText,
                                selectedSpecialization === "__ALL__" && styles.categoryChipTextActive,
                              ]}
                            >
                              All of {selectedClass.label}
                            </Text>
                          </TouchableOpacity>
                          {selectedClass.specializations.map((spec) => (
                            <TouchableOpacity
                              key={spec}
                              style={[styles.categoryChip, selectedSpecialization === spec && styles.categoryChipActive]}
                              onPress={() => setSelectedSpecialization(spec)}
                            >
                              <Text
                                style={[
                                  styles.categoryChipText,
                                  selectedSpecialization === spec && styles.categoryChipTextActive,
                                ]}
                              >
                                {spec}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </>
                    )}
                  </>
                )}
              </>
            )}

            <Text style={styles.label}>Title</Text>
            <TextInput
              style={styles.input}
              placeholder="Mid-sem exam schedule released"
              placeholderTextColor={colors.textSecondary}
              value={title}
              onChangeText={setTitle}
            />

            <Text style={styles.label}>Description</Text>
            <TextInput
              style={[styles.input, styles.multiline]}
              placeholder="Details students need to know..."
              placeholderTextColor={colors.textSecondary}
              value={description}
              onChangeText={setDescription}
              multiline
              numberOfLines={4}
            />

            <Text style={styles.label}>
              Drive Link (optional — timetable, syllabus, midsem schedule, etc.)
            </Text>
            <TextInput
              style={styles.input}
              placeholder="https://drive.google.com/..."
              placeholderTextColor={colors.textSecondary}
              autoCapitalize="none"
              keyboardType="url"
              value={link}
              onChangeText={setLink}
            />

            {canPin && (
              <View style={styles.pinRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.pinTitle}>Pin to top</Text>
                  <Text style={styles.pinSub}>Stays above newer notices until you unpin it</Text>
                </View>
                <Switch
                  value={pinned}
                  onValueChange={setPinned}
                  trackColor={{ false: colors.border, true: colors.primaryFill }}
                  thumbColor="#fff"
                />
              </View>
            )}

            {(title.trim() || description.trim()) ? (
              <View style={styles.preview}>
                <Text style={styles.previewLabel}>PREVIEW</Text>
                <View style={styles.previewCard}>
                  <Text style={styles.previewCat}>{category} · just now</Text>
                  <Text style={styles.previewTitle}>{title.trim() || "Title"}</Text>
                  {!!description.trim() && (
                    <Text style={styles.previewBody} numberOfLines={3}>
                      {description.trim()}
                    </Text>
                  )}
                </View>
              </View>
            ) : null}

            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={handlePost}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color={colors.onPrimary} />
              ) : (
                <Text style={styles.primaryBtnText}>
                  {isEditing ? "Save Changes" : "Post Notice"}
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
                  <Text style={styles.deleteBtnText}>Delete Notice</Text>
                )}
              </TouchableOpacity>
            )}
          </KeyboardAwareScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = themed(() => (StyleSheet.create({
  preview: { marginTop: spacing.lg },
  previewLabel: { fontSize: 11.5, fontWeight: "800", letterSpacing: 0.8, color: colors.textSecondary, marginBottom: 8 },
  previewCard: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, borderWidth: 1, borderColor: colors.border },
  previewCat: { fontSize: 12, fontWeight: "800", color: colors.primary },
  previewTitle: { fontSize: 16, fontWeight: "800", color: colors.textPrimary, marginTop: 4 },
  previewBody: { fontSize: 13.5, lineHeight: 19, color: colors.textSecondary, marginTop: 4 },
  pinRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.md, marginTop: spacing.md, borderWidth: 1, borderColor: colors.border },
  pinTitle: { fontSize: 15, fontWeight: "700", color: colors.textPrimary },
  pinSub: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  container: { flex: 1 },
  scrollContent: { flexGrow: 1, padding: spacing.md, paddingBottom: spacing.xl * 2 },
  scopePill: { alignSelf: "flex-start", backgroundColor: colors.badge.blue.bg, borderRadius: radius.full, paddingHorizontal: 12, paddingVertical: 6, marginBottom: spacing.sm },
  scopeText: { color: colors.badge.blue.fg, fontWeight: "700", fontSize: 13 },
  error: {
    color: colors.danger,
    backgroundColor: colors.dangerBg,
    padding: spacing.sm,
    borderRadius: radius.sm,
    marginBottom: spacing.md,
    ...typography.caption,
  },
  label: {
    fontSize: 13,
    color: colors.textPrimary,
    fontWeight: "800",
    marginBottom: 8,
    marginTop: spacing.lg,
  },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    minHeight: 50,
    paddingVertical: 12,
    paddingHorizontal: spacing.md,
    color: colors.textPrimary,
    ...typography.body,
  },
  multiline: { minHeight: 120, textAlignVertical: "top" },
  categoryRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  categoryChip: {
    minHeight: 40,
    justifyContent: "center",
    paddingHorizontal: 16,
    borderRadius: radius.full,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  categoryChipActive: {
    backgroundColor: colors.primaryFill,
    borderColor: colors.primary,
  },
  categoryChipText: {
    fontSize: 14,
    color: colors.textPrimary,
    fontWeight: "700",
  },
  categoryChipTextActive: { color: colors.onPrimary },
  primaryBtn: {
    backgroundColor: colors.primaryFill,
    borderRadius: radius.full,
    minHeight: 54,
    justifyContent: "center",
    alignItems: "center",
    marginTop: spacing.xl,
    ...clayShadowSoft,
  },
  primaryBtnText: { color: colors.onPrimary, fontWeight: "700", fontSize: 16 },
  deleteBtn: {
    borderRadius: radius.full,
    minHeight: 50,
    justifyContent: "center",
    alignItems: "center",
    marginTop: spacing.md,
    backgroundColor: colors.dangerBg,
  },
  deleteBtnText: { color: colors.danger, fontWeight: "700", fontSize: 16 },
})));
