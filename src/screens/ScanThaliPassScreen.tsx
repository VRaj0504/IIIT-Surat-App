import React, { useRef, useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity, Image } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import Ionicons from "@expo/vector-icons/Ionicons";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Haptics from "expo-haptics";
import { colors, spacing, radius, typography, clayShadowSoft, themed } from "../theme/theme";
import { scanPass, ScanMode, ScanResult } from "../firebase/passService";
import LoadingSpinner from "../components/LoadingSpinner";

const RESULT_COPY: Record<ScanResult["status"], { title: string; color: string; icon: keyof typeof Ionicons.glyphMap }> = themed(() => ({
  valid: { title: "Valid", color: colors.success, icon: "checkmark-circle" },
  not_subscribed: { title: "Not Subscribed", color: colors.danger, icon: "close-circle" },
  already_used: { title: "Already Used", color: colors.warning, icon: "alert-circle" },
  outside_meal_hours: { title: "Outside Meal Hours", color: colors.textSecondary, icon: "time-outline" },
  expired: { title: "Code Expired", color: colors.warning, icon: "time-outline" },
  invalid: { title: "Not a CollegeGo Pass", color: colors.danger, icon: "close-circle" },
  old_code: { title: "Old Pass", color: colors.warning, icon: "refresh-circle" },
}));

const HELP: Partial<Record<ScanResult["status"], string>> = {
  expired: "This may be a screenshot. Ask the student to open the pass on their own phone.",
  invalid: "Ask the student to open Thali Pass or Digital ID in the app.",
  old_code: "Ask the student to close and reopen the app to update it, then scan again.",
};

export default function ScanThaliPassScreen() {
  const [permission, requestPermission] = useCameraPermissions();
  const [mode, setMode] = useState<ScanMode>("meal");
  const [scanning, setScanning] = useState(true);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [processing, setProcessing] = useState(false);
  // The camera can report the same QR several times before the screen re-renders.
  const busy = useRef(false);

  const handleScan = async (code: string) => {
    if (busy.current) return;
    busy.current = true;
    setProcessing(true);
    setScanning(false);
    try {
      const scanResult = await scanPass(code, mode);
      setResult(scanResult);
      Haptics.notificationAsync(
        scanResult.status === "valid"
          ? Haptics.NotificationFeedbackType.Success
          : Haptics.NotificationFeedbackType.Error,
      ).catch(() => {});
    } catch {
      setResult(null);
    } finally {
      setProcessing(false);
    }
  };

  const handleScanNext = () => {
    busy.current = false;
    setResult(null);
    setScanning(true);
  };

  return (
    <LinearGradient colors={[colors.gradientStart, colors.gradientEnd]} style={{ flex: 1 }}>
      <SafeAreaView style={styles.container} edges={["top"]}>

        <View style={styles.modes}>
          {([["meal", "Meal"], ["id", "Check ID"]] as [ScanMode, string][]).map(([m, label]) => (
            <TouchableOpacity
              key={m}
              style={[styles.mode, mode === m && styles.modeOn]}
              disabled={processing}
              onPress={() => {
                setMode(m);
                handleScanNext();
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: mode === m }}
            >
              <Text style={[styles.modeText, mode === m && styles.modeTextOn]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {!permission ? (
          <LoadingSpinner style={{ marginTop: spacing.xl }} />
        ) : !permission.granted ? (
          <View style={styles.permissionContainer}>
            <Text style={styles.permissionText}>Camera access is needed to scan passes.</Text>
            <TouchableOpacity style={styles.primaryBtn} onPress={requestPermission}>
              <Text style={styles.primaryBtnText}>Grant Permission</Text>
            </TouchableOpacity>
          </View>
        ) : scanning ? (
          <View style={styles.cameraWrap}>
            <CameraView
              style={StyleSheet.absoluteFill}
              barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
              onBarcodeScanned={(scanEvent) => handleScan(scanEvent.data)}
            />
          </View>
        ) : (
          <View style={styles.resultContainer}>
            {processing ? (
              <LoadingSpinner />
            ) : result ? (
              <>
                <Ionicons name={RESULT_COPY[result.status].icon} size={72} color={RESULT_COPY[result.status].color} />
                <Text style={[styles.resultTitle, { color: RESULT_COPY[result.status].color }]}>
                  {RESULT_COPY[result.status].title}
                </Text>
                {result.student && (
                  <>
                    {result.student.photoUrl ? (
                      <Image source={{ uri: result.student.photoUrl }} style={styles.photo} />
                    ) : (
                      <Text style={styles.noPhoto}>No photo on this profile. Check their ID card.</Text>
                    )}
                    <Text style={styles.resultName}>{result.student.name}</Text>
                    <Text style={styles.resultMeal}>
                      {[result.student.enrollmentNumber, result.student.branch, result.student.section].filter(Boolean).join(" · ")}
                    </Text>
                    {result.status === "valid" && !!result.student.photoUrl && (
                      <Text style={styles.resultMeal}>Check that the photo matches the person.</Text>
                    )}
                  </>
                )}
                {result.status === "already_used" && !!result.mealSlot && (
                  <Text style={styles.resultMeal}>{result.mealSlot.toUpperCase()} already scanned today</Text>
                )}
                {!!HELP[result.status] && <Text style={styles.help}>{HELP[result.status]}</Text>}
              </>
            ) : (
              <Text style={styles.resultTitle}>Scan failed. Check your internet and try again.</Text>
            )}
            <TouchableOpacity style={styles.primaryBtn} onPress={handleScanNext}>
              <Text style={styles.primaryBtnText}>Scan Next</Text>
            </TouchableOpacity>
          </View>
        )}
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = themed(() => (StyleSheet.create({
  container: { flex: 1, alignItems: "center" },
  header: { ...typography.h2, color: colors.textPrimary, marginTop: spacing.md, marginBottom: spacing.md },
  permissionContainer: { alignItems: "center", gap: spacing.md, marginTop: spacing.xl, paddingHorizontal: spacing.xl },
  permissionText: { ...typography.body, color: colors.textPrimary, textAlign: "center" },
  modes: { flexDirection: "row", backgroundColor: colors.surface, borderRadius: radius.full, padding: 4, marginTop: spacing.md },
  mode: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.full },
  modeOn: { backgroundColor: colors.primaryFill },
  modeText: { ...typography.body, color: colors.textSecondary, fontWeight: "600" },
  modeTextOn: { color: colors.onPrimary },
  photo: { width: 140, height: 170, borderRadius: radius.md },
  noPhoto: { ...typography.body, color: colors.warning, textAlign: "center" },
  help: { ...typography.body, color: colors.textPrimary, textAlign: "center" },
  cameraWrap: {
    width: "90%",
    aspectRatio: 1,
    borderRadius: radius.lg,
    overflow: "hidden",
    marginTop: spacing.lg,
    ...clayShadowSoft,
  },
  resultContainer: { alignItems: "center", gap: spacing.sm, marginTop: spacing.lg, paddingHorizontal: spacing.xl },
  resultTitle: { ...typography.h2, fontWeight: "800", textAlign: "center" },
  resultName: { ...typography.h3, color: colors.textPrimary },
  resultMeal: { ...typography.body, color: colors.textSecondary },
  primaryBtn: {
    backgroundColor: colors.primaryFill,
    borderRadius: radius.full,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    marginTop: spacing.xl,
    ...clayShadowSoft,
  },
  primaryBtnText: { color: colors.onPrimary, fontWeight: "700", fontSize: 16 },
})));
