import React, { useEffect, useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import QRCode from "react-native-qrcode-svg";
import { colors, themed } from "../theme/theme";
import { cachedPassKey, fetchPassKey, PassKey } from "../firebase/passService";
import { passQr, STEP_SECONDS } from "../utils/passCode";
import LoadingSpinner from "./LoadingSpinner";

/** The student's own QR. It changes every 30 seconds, so a screenshot stops working almost at once. */
export default function PassQr({ uid, size = 180 }: { uid: string; size?: number }) {
  const [pass, setPass] = useState<PassKey | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    let closed = false;
    let live = false;
    setFailed(false);
    cachedPassKey(uid).then((p) => {
      if (p && !closed && !live) setPass(p);
    });
    fetchPassKey(uid)
      .then((p) => {
        live = true;
        if (!closed) setPass(p);
      })
      .catch(() => {
        if (!closed) setFailed(true);
      });
    return () => {
      closed = true;
    };
  }, [uid, tries]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  if (!pass) {
    return (
      <View style={[styles.box, { width: size, height: size }]}>
        {failed ? (
          <TouchableOpacity onPress={() => setTries((n) => n + 1)} accessibilityRole="button">
            <Text style={styles.retry}>Couldn't load your code. Connect to the internet and tap to try again.</Text>
          </TouchableOpacity>
        ) : (
          <LoadingSpinner />
        )}
      </View>
    );
  }

  const serverNow = now + pass.offset;
  const left = STEP_SECONDS - (Math.floor(serverNow / 1000) % STEP_SECONDS);
  return (
    <View style={{ alignItems: "center" }}>
      <QRCode value={passQr(pass.key, uid, serverNow)} size={size} color="#0E1A33" backgroundColor="#FFFFFF" />
      <Text style={styles.timer}>New code in {left}s</Text>
    </View>
  );
}

const styles = themed(() => (StyleSheet.create({
  box: { alignItems: "center", justifyContent: "center" },
  retry: { fontSize: 13, fontWeight: "600", color: colors.danger, textAlign: "center" },
  // Always on the QR's white background, in light and dark theme.
  timer: { fontSize: 12, fontWeight: "700", color: "#475569", marginTop: 8 },
})));
