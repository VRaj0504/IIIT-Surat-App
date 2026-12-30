
import React, { useState, useEffect, useMemo } from "react";
import SkeletonList from "../components/Skeleton";
import {
  KeyboardAvoidingView,
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Alert,
  Modal,
  FlatList,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import Ionicons from "@expo/vector-icons/Ionicons";
import { colors, spacing, radius, typography, clayShadowSoft, themed } from "../theme/theme";
import { useAuth } from "../context/AuthContext";
import { subscribeToFacultyDirectory, FacultyMember } from "../firebase/facultyService";
import {
  submitComplaint,
  subscribeToMyComplaints,
  Complaint,
  ComplaintCategory,
  DoubtCategory,
  IssueType,
} from "../firebase/complaintService";
import { KeyboardAwareScrollView } from "../components/KeyboardAware";
import * as ImagePicker from "expo-image-picker";
import { Image } from "react-native";
import ComplaintPhotos from "../components/ComplaintPhotos";

const statusColors: Record<Complaint["status"], string> = themed(() => ({
  pending: colors.warning,
  resolved: colors.success,
  rejected: colors.danger,
}));

const COMPLAINT_CATEGORIES: ComplaintCategory[] = ["Facilities", "Harassment", "Academic", "Other"];
const DOUBT_CATEGORIES: DoubtCategory[] = ["Coursework", "Exam", "Other"];

export default function SubmitComplaintScreen() {
  const { profile } = useAuth();
  const [type, setType] = useState<IssueType>("complaint");
  const [category, setCategory] = useState<ComplaintCategory | DoubtCategory>("Facilities");
  const [subject, setSubject] = useState("");

  const [faculty, setFaculty] = useState<FacultyMember[]>([]);
  const [facultySearch, setFacultySearch] = useState("");
  const [selectedFaculty, setSelectedFaculty] = useState<FacultyMember | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [description, setDescription] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const [myComplaints, setMyComplaints] = useState<Complaint[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = subscribeToFacultyDirectory((data) => setFaculty(data));
    return () => unsubscribe();
  }, []);

  const filteredFaculty = useMemo(() => {
    const q = facultySearch.trim().toLowerCase();
    if (!q) return faculty;
    return faculty.filter((f) => f.name?.toLowerCase().includes(q));
  }, [faculty, facultySearch]);

  useEffect(() => {
    if (!profile?.uid) return;
    const unsubscribe = subscribeToMyComplaints(profile.uid, (complaints) => {
      setMyComplaints(complaints);
      setHistoryLoading(false);
    });
    return () => unsubscribe();
  }, [profile?.uid]);

  const handleTypeChange = (next: IssueType) => {
    setType(next);

    setCategory(next === "complaint" ? COMPLAINT_CATEGORIES[0] : DOUBT_CATEGORIES[0]);
  };

  const clearFaculty = () => setSelectedFaculty(null);

  const photosAllowed = type === "complaint" && category !== "Harassment";

  const addPhoto = async (camera: boolean) => {
    if (photos.length >= 2) return;
    if (camera) {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert("Camera access needed", "Allow camera access in Settings, or pick a photo from your gallery.");
        return;
      }
    }
    const opts = { quality: 0.6, mediaTypes: ["images"] as ImagePicker.MediaType[] };
    const result = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (!result.canceled && result.assets?.[0]?.uri) setPhotos((p) => [...p, result.assets[0].uri].slice(0, 2));
  };

  const handleSubmit = async () => {
    if (!profile) return;
    const subjectTrimmed = subject.trim();
    const descriptionTrimmed = description.trim();
    if (!subjectTrimmed || !descriptionTrimmed) {
      Alert.alert("Missing details", `Fill in a subject and a description.`);
      return;
    }
    const wordCount = descriptionTrimmed.split(/\s+/).filter(Boolean).length;
    if (descriptionTrimmed.length < 15 || wordCount < 4) {
      Alert.alert(
        "Add more detail",
        type === "complaint"
          ? "Briefly describe what happened, in a few actual sentences — not a placeholder."
          : "Explain what you're stuck on, in a few actual sentences — not a placeholder.",
      );
      return;
    }
    const confidential = type === "complaint" && category === "Harassment";
    const sendTo = confidential ? null : selectedFaculty;
    setSubmitting(true);
    try {
      await submitComplaint({
        studentUid: profile.uid,
        studentName: profile.name,
        studentEnrollmentNumber: profile.enrollmentNumber,
        type,
        category,
        ...(sendTo
          ? { facultyEmail: sendTo.email, facultyName: sendTo.name, facultyUid: sendTo.uid }
          : {}),
        subject: subjectTrimmed,
        description: descriptionTrimmed,
        photoUris: photosAllowed ? photos : [],
      });
      setSubject("");
      setDescription("");
      setPhotos([]);
      clearFaculty();
      const noun = type === "complaint" ? "complaint" : "doubt";
      Alert.alert(
        "Submitted",
        confidential
          ? "Your complaint has been sent confidentially to the complaints committee only."
          : sendTo
            ? `Your ${noun} has been sent to ${sendTo.name}.`
            : type === "complaint"
              ? "Your complaint has been sent to the complaints committee."
              : "Your doubt has been sent to faculty for review.",
      );
    } catch (err: any) {
      Alert.alert("Couldn't submit", err.message ?? "Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <LinearGradient colors={[colors.gradientStart, colors.gradientEnd]} style={{ flex: 1 }}>
      <SafeAreaView style={styles.container} edges={["top"]}>
        <KeyboardAwareScrollView contentContainerStyle={styles.scrollContent}>
          <Text style={styles.subheader}>
            Raise a facilities or conduct issue, or ask an academic question — addressed to a specific faculty
            member if you know who should see it, or to admin/faculty in general.
          </Text>

          <Text style={styles.label}>What is this?</Text>
          <View style={styles.categoryRow}>
            {(["complaint", "doubt"] as IssueType[]).map((t) => (
              <TouchableOpacity
                key={t}
                style={[styles.typeChip, type === t && styles.categoryChipActive]}
                onPress={() => handleTypeChange(t)}
              >
                <Text style={[styles.categoryText, type === t && styles.categoryTextActive]}>
                  {t === "complaint" ? "Complaint" : "Doubt"}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.label}>Category</Text>
          <View style={styles.categoryRow}>
            {(type === "complaint" ? COMPLAINT_CATEGORIES : DOUBT_CATEGORIES).map((c) => (
              <TouchableOpacity
                key={c}
                style={[styles.categoryChip, category === c && styles.categoryChipActive]}
                onPress={() => setCategory(c)}
              >
                <Text style={[styles.categoryText, category === c && styles.categoryTextActive]}>{c}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {type === "complaint" && category === "Harassment" ? (
            <Text style={styles.helperText}>
              Harassment complaints are confidential. Only the complaints committee can see them — no other faculty.
            </Text>
          ) : (
          <>
          <Text style={styles.label}>
            {type === "complaint" ? "Send to (optional)" : "Which faculty is this for? (optional)"}
          </Text>
          <TouchableOpacity style={styles.dropdownField} onPress={() => setPickerOpen(true)}>
            <Text style={selectedFaculty ? styles.dropdownValue : styles.dropdownPlaceholder}>
              {selectedFaculty
                ? selectedFaculty.name
                : type === "complaint"
                  ? "Complaints committee"
                  : "e.g. your subject teacher"}
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
              {selectedFaculty && (
                <TouchableOpacity onPress={clearFaculty} hitSlop={8}>
                  <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
                </TouchableOpacity>
              )}
              <Ionicons name="chevron-down" size={18} color={colors.textSecondary} />
            </View>
          </TouchableOpacity>
          <Text style={styles.helperText}>
            {selectedFaculty
              ? type === "complaint"
                ? `${selectedFaculty.name} and the complaints committee will see this.`
                : `Only ${selectedFaculty.name} will see this.`
              : type === "complaint"
                ? "Left blank, it goes to the complaints committee."
                : "Left blank, any faculty member can pick this up."}
          </Text>
          </>
          )}

          <Modal visible={pickerOpen} animationType="slide" transparent onRequestClose={() => setPickerOpen(false)}>
            <KeyboardAvoidingView behavior="padding" style={styles.modalOverlay}>
              <View style={styles.modalSheet}>
                <View style={styles.modalHeader}>
                  <Text style={styles.modalTitle}>Select faculty</Text>
                  <TouchableOpacity onPress={() => setPickerOpen(false)} hitSlop={8}>
                    <Ionicons name="close" size={22} color={colors.textPrimary} />
                  </TouchableOpacity>
                </View>
                <TextInput
                  style={styles.input}
                  value={facultySearch}
                  onChangeText={setFacultySearch}
                  placeholder="Search faculty by name"
                  placeholderTextColor={colors.textSecondary}
                  autoFocus
                />
                <FlatList
                  data={filteredFaculty}
                  keyExtractor={(f) => f.uid ?? f.email}
                  style={styles.modalList}
                  keyboardShouldPersistTaps="handled"
                  ListEmptyComponent={<Text style={styles.emptyNote}>No faculty match that name.</Text>}
                  renderItem={({ item: f }) => (
                    <TouchableOpacity
                      style={styles.facultyOption}
                      onPress={() => {
                        setSelectedFaculty(f);
                        setFacultySearch("");
                        setPickerOpen(false);
                      }}
                    >
                      <Text style={styles.facultyOptionText}>{f.name}</Text>
                    </TouchableOpacity>
                  )}
                />
              </View>
            </KeyboardAvoidingView>
          </Modal>

          <Text style={styles.label}>Subject</Text>
          <TextInput
            style={styles.input}
            value={subject}
            onChangeText={setSubject}
            placeholder={
              type === "complaint"
                ? 'e.g. Broken AC in C-201'
                : 'e.g. DBMS normalization doubt'
            }
            placeholderTextColor={colors.textSecondary}
          />

          <Text style={styles.label}>Description</Text>
          <TextInput
            style={[styles.input, styles.textArea]}
            value={description}
            onChangeText={setDescription}
            placeholder={
              type === "complaint"
                ? "Describe what happened, where, and when"
                : "Describe exactly what you're stuck on"
            }
            placeholderTextColor={colors.textSecondary}
            multiline
          />

          {photosAllowed && (
            <>
              <Text style={styles.label}>Photos (optional, up to 2)</Text>
              <View style={styles.photoRow}>
                {photos.map((uri) => (
                  <View key={uri}>
                    <Image source={{ uri }} style={styles.photoThumb} />
                    <TouchableOpacity
                      style={styles.photoRemove}
                      onPress={() => setPhotos((p) => p.filter((x) => x !== uri))}
                      accessibilityLabel="Remove photo"
                    >
                      <Ionicons name="close" size={14} color="#FFFFFF" />
                    </TouchableOpacity>
                  </View>
                ))}
                {photos.length < 2 && (
                  <>
                    <TouchableOpacity style={styles.photoAdd} onPress={() => addPhoto(true)}>
                      <Ionicons name="camera-outline" size={22} color={colors.primary} />
                      <Text style={styles.photoAddText}>Camera</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.photoAdd} onPress={() => addPhoto(false)}>
                      <Ionicons name="images-outline" size={22} color={colors.primary} />
                      <Text style={styles.photoAddText}>Gallery</Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>
            </>
          )}

          <TouchableOpacity
            style={[styles.submitButton, submitting && styles.submitButtonDisabled]}
            onPress={handleSubmit}
            disabled={submitting}
          >
            {submitting ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <Text style={styles.submitButtonText}>
                {type === "complaint" ? "Submit Complaint" : "Submit Doubt"}
              </Text>
            )}
          </TouchableOpacity>

          <Text style={styles.historyHeader}>Your Submissions</Text>
          {historyLoading ? (
            <SkeletonList count={2} lines={1} avatar={false} />
          ) : myComplaints.length === 0 ? (
            <Text style={styles.emptyText}>Nothing submitted yet.</Text>
          ) : (
            myComplaints.map((c) => (
              <View key={c.id} style={styles.historyCard}>
                <View style={styles.historyHeaderRow}>
                  <Text style={styles.historyTitle}>{c.subject}</Text>
                  <View style={[styles.statusPill, { backgroundColor: statusColors[c.status] + "20" }]}>
                    <Text style={[styles.statusPillText, { color: statusColors[c.status] }]}>{c.status}</Text>
                  </View>
                </View>
                <Text style={styles.historySubtitle}>
                  {c.type === "complaint" ? "Complaint" : "Doubt"} · {c.category}
                  {c.facultyName ? ` · To ${c.facultyName}` : ""}
                </Text>
                <Text style={styles.historyReason}>{c.description}</Text>
                <ComplaintPhotos paths={c.photoPaths} />
                {c.facultyRemark && (
                  <Text style={styles.historyRemark}>Remark: {c.facultyRemark}</Text>
                )}
              </View>
            ))
          )}
        </KeyboardAwareScrollView>
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = themed(() => (StyleSheet.create({
  photoRow: { flexDirection: "row", gap: 10, flexWrap: "wrap" },
  photoThumb: { width: 88, height: 88, borderRadius: 16, backgroundColor: colors.surfaceAlt },
  photoRemove: { position: "absolute", top: -6, right: -6, width: 22, height: 22, borderRadius: 11, backgroundColor: colors.dangerFill, alignItems: "center", justifyContent: "center" },
  photoAdd: { width: 88, height: 88, borderRadius: 14, borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.primary + "66", alignItems: "center", justifyContent: "center", gap: 2 },
  photoAddText: { fontSize: 11, fontWeight: "700", color: colors.primary },
  container: { flex: 1 },
  scrollContent: { padding: spacing.lg, paddingBottom: spacing.xl * 2 },
  header: { ...typography.h2, color: colors.textPrimary, marginBottom: spacing.xs },
  subheader: { ...typography.caption, color: colors.textSecondary, marginBottom: spacing.sm },
  label: { fontSize: 13, color: colors.textPrimary, marginTop: spacing.lg, marginBottom: 8, fontWeight: "800" },
  input: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    minHeight: 50,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    ...typography.body,
    color: colors.textPrimary,
  },
  textArea: { minHeight: 120, textAlignVertical: "top" },
  categoryRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  categoryChip: {
    minHeight: 40,
    justifyContent: "center",
    paddingHorizontal: 16,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  typeChip: {
    flex: 1,
    minHeight: 46,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  categoryChipActive: { backgroundColor: colors.primaryFill, borderColor: colors.primary },
  dropdownField: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    minHeight: 50,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
  },
  dropdownValue: { ...typography.body, color: colors.textPrimary, fontWeight: "600" },
  dropdownPlaceholder: { ...typography.body, color: colors.textSecondary },
  helperText: { fontSize: 12, color: colors.textSecondary, marginTop: 4 },
  modalOverlay: { flex: 1, backgroundColor: colors.overlay, justifyContent: "flex-end" },
  modalSheet: {
    backgroundColor: colors.background,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: spacing.lg,
    maxHeight: "75%",
  },
  modalHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: spacing.md },
  modalTitle: { ...typography.h3, color: colors.textPrimary },
  modalList: { marginTop: spacing.sm },
  emptyNote: { ...typography.caption, color: colors.textSecondary, marginVertical: spacing.md, textAlign: "center" },
  facultyOption: {
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.xs,
  },
  facultyOptionText: { ...typography.body, color: colors.textPrimary },
  categoryText: { fontSize: 14, color: colors.textPrimary, fontWeight: "700" },
  categoryTextActive: { color: colors.onPrimary },
  submitButton: {
    backgroundColor: colors.primaryFill,
    borderRadius: radius.full,
    minHeight: 54,
    justifyContent: "center",
    alignItems: "center",
    marginTop: spacing.xl,
    ...clayShadowSoft,
  },
  submitButtonDisabled: { opacity: 0.6 },
  submitButtonText: { color: colors.onPrimary, fontWeight: "700", fontSize: 16 },
  historyHeader: { ...typography.h3, color: colors.textPrimary, marginTop: spacing.xl, marginBottom: spacing.sm },
  emptyText: { ...typography.body, color: colors.textSecondary },
  historyCard: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm, borderWidth: 1, borderColor: colors.border },
  historyHeaderRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  historyTitle: { ...typography.body, color: colors.textPrimary, fontWeight: "600", flex: 1 },
  historySubtitle: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  historyReason: { ...typography.caption, color: colors.textSecondary, marginTop: 4 },
  historyRemark: { fontSize: 12, color: colors.textPrimary, marginTop: 4, fontStyle: "italic" },
  statusPill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.full },
  statusPillText: { fontSize: 11, fontWeight: "700", textTransform: "capitalize" },
})));