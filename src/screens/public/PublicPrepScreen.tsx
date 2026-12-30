import React, { useCallback, useEffect, useState } from "react";
import { View, Text, TextInput, TouchableOpacity, ScrollView, ActivityIndicator, Alert, Linking } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import { collection, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, where } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db } from "../../firebase/firestore";
import { functions } from "../../firebase/functionsClient";
import { useAuth } from "../../context/AuthContext";
import { colors } from "../../theme/theme";
import { PRIVACY_POLICY_URL } from "../../config/college";
import { PREP_FEATURES } from "../../firebase/plusService";

// Public side of the app: anyone with a Google account can browse CollegeGo Prep.
// College features (timetable, attendance, mess...) stay behind an institute account.

type Company = { slug: string; name: string; category: string; questionCount: number };
type Question = { id: string; title: string; difficulty: string; topics: string[]; round: string };

const GRAD_YEARS = Array.from({ length: 9 }, (_, i) => 2024 + i);
const DIFF_COLOR: Record<string, string> = { Easy: "#16A34A", Medium: "#D97706", Hard: "#DC2626" };

function Card({ children, onPress }: { children: React.ReactNode; onPress?: () => void }) {
  const style = { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 14, padding: 14 };
  if (!onPress) return <View style={style}>{children}</View>;
  return (
    <TouchableOpacity activeOpacity={0.7} onPress={onPress} style={style}>
      {children}
    </TouchableOpacity>
  );
}

function Onboarding({ onDone }: { onDone: () => void }) {
  const { user } = useAuth();
  const [name, setName] = useState(user?.displayName ?? "");
  const [college, setCollege] = useState("");
  const [year, setYear] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = name.trim().length >= 2 && college.trim().length >= 2 && year !== null;

  const save = async () => {
    if (!user || !ready) return;
    setSaving(true);
    setError(null);
    try {
      await setDoc(doc(db, "prepUsers", user.uid), {
        name: name.trim(),
        email: user.email,
        college: college.trim(),
        gradYear: year,
        createdAt: serverTimestamp(),
      });
      onDone();
    } catch {
      setError("Couldn't save your details. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  const input = {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: colors.textPrimary,
  } as const;

  return (
    <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }} keyboardShouldPersistTaps="handled">
      <Text style={{ fontSize: 24, fontWeight: "800", color: colors.textPrimary }}>Welcome to CollegeGo Prep</Text>
      <Text style={{ fontSize: 14, color: colors.textSecondary }}>
        Practice with interview questions that real companies ask. Tell us a little about you to get started.
      </Text>
      <Text style={{ fontWeight: "600", color: colors.textPrimary }}>Your name</Text>
      <TextInput value={name} onChangeText={setName} placeholder="Full name" placeholderTextColor={colors.textSecondary} style={input} />
      <Text style={{ fontWeight: "600", color: colors.textPrimary }}>College</Text>
      <TextInput value={college} onChangeText={setCollege} placeholder="Your college or university" placeholderTextColor={colors.textSecondary} style={input} />
      <Text style={{ fontWeight: "600", color: colors.textPrimary }}>Graduation year</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {GRAD_YEARS.map((y) => (
          <TouchableOpacity
            key={y}
            onPress={() => setYear(y)}
            style={{
              paddingHorizontal: 16,
              paddingVertical: 10,
              borderRadius: 999,
              borderWidth: 1,
              borderColor: year === y ? colors.primary : colors.border,
              backgroundColor: year === y ? colors.primaryFill : colors.surface,
            }}
          >
            <Text style={{ fontWeight: "600", color: year === y ? colors.onPrimary : colors.textPrimary }}>{y}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
      {error && <Text style={{ color: colors.danger }}>{error}</Text>}
      <TouchableOpacity
        disabled={!ready || saving}
        onPress={save}
        style={{ backgroundColor: colors.primaryFill, opacity: ready && !saving ? 1 : 0.5, paddingVertical: 14, borderRadius: 12, alignItems: "center", marginTop: 6 }}
      >
        {saving ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={{ color: colors.onPrimary, fontWeight: "700", fontSize: 16 }}>Continue</Text>}
      </TouchableOpacity>
    </ScrollView>
  );
}

function CompanyQuestions({ company, onBack }: { company: Company; onBack: () => void }) {
  const [items, setItems] = useState<Question[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setItems(null);
    setFailed(false);
    try {
      const snap = await getDocs(
        query(
          collection(db, "prepQuestions"),
          where("companySlug", "==", company.slug),
          where("source", "==", "community"),
          where("free", "==", true),
          limit(50),
        ),
      );
      setItems(
        snap.docs.map((d) => {
          const x = d.data() as any;
          return { id: d.id, title: String(x.title ?? ""), difficulty: String(x.difficulty ?? ""), topics: Array.isArray(x.topics) ? x.topics : [], round: String(x.round ?? "") };
        }),
      );
    } catch {
      setFailed(true);
    }
  }, [company.slug]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <ScrollView contentContainerStyle={{ padding: 20, gap: 12 }}>
      <TouchableOpacity onPress={onBack} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <Ionicons name="chevron-back" size={18} color={colors.primary} />
        <Text style={{ color: colors.primary, fontWeight: "600" }}>All companies</Text>
      </TouchableOpacity>
      <Text style={{ fontSize: 24, fontWeight: "800", color: colors.textPrimary }}>{company.name}</Text>
      <Text style={{ fontSize: 13, color: colors.textSecondary }}>Free questions shared by the community.</Text>
      {failed && (
        <TouchableOpacity onPress={load}>
          <Text style={{ color: colors.danger }}>Couldn't load questions. Tap to try again.</Text>
        </TouchableOpacity>
      )}
      {!failed && items === null && <ActivityIndicator color={colors.primary} />}
      {items?.length === 0 && <Text style={{ color: colors.textSecondary }}>No free questions for this company yet.</Text>}
      {items?.map((q) => (
        <Card key={q.id}>
          <Text style={{ fontSize: 15, fontWeight: "600", color: colors.textPrimary }}>{q.title}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8, alignItems: "center" }}>
            {!!q.difficulty && <Text style={{ fontSize: 12, fontWeight: "700", color: DIFF_COLOR[q.difficulty] ?? colors.textSecondary }}>{q.difficulty}</Text>}
            {!!q.round && <Text style={{ fontSize: 12, color: colors.textSecondary }}>{q.round}</Text>}
            {q.topics.slice(0, 3).map((t) => (
              <Text key={t} style={{ fontSize: 12, color: colors.textSecondary }}>
                #{t}
              </Text>
            ))}
          </View>
        </Card>
      ))}
    </ScrollView>
  );
}

function Home({ name, onOpen }: { name: string; onOpen: (c: Company) => void }) {
  const { user, logOut } = useAuth();
  const [companies, setCompanies] = useState<Company[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setCompanies(null);
    setFailed(false);
    try {
      const snap = await getDocs(collection(db, "prepCompanies"));
      const list = snap.docs.map((d) => {
        const x = d.data() as any;
        return { slug: d.id, name: String(x.name ?? d.id), category: String(x.category ?? ""), questionCount: Number(x.questionCount ?? 0) };
      });
      list.sort((a, b) => b.questionCount - a.questionCount);
      setCompanies(list);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleDelete = () => {
    Alert.alert("Delete your account?", "Your CollegeGo Prep account and everything saved with it are deleted permanently. This can't be undone.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete forever",
        style: "destructive",
        onPress: async () => {
          setDeleting(true);
          try {
            await httpsCallable(functions, "deleteMyAccount")();
            await logOut().catch(() => {});
          } catch (e: any) {
            const msg = String(e?.message ?? "");
            if (msg.includes("REAUTH")) {
              Alert.alert("Sign in again first", "For safety, deleting needs a fresh sign-in. Log out, sign in again, then delete within 10 minutes.", [
                { text: "Not now", style: "cancel" },
                { text: "Log out now", style: "destructive", onPress: () => logOut().catch(() => {}) },
              ]);
            } else {
              Alert.alert("Couldn't delete", msg || "Please try again.");
            }
          } finally {
            setDeleting(false);
          }
        },
      },
    ]);
  };

  const row = { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 12 } as const;

  return (
    <ScrollView contentContainerStyle={{ padding: 20, gap: 12 }}>
      <Text style={{ fontSize: 26, fontWeight: "800", color: colors.textPrimary }}>CollegeGo Prep</Text>
      <Text style={{ fontSize: 14, color: colors.textSecondary }}>Hi {name.split(" ")[0]}. Pick a company to see the questions it asks.</Text>

      <View style={{ gap: 8, marginVertical: 4 }}>
        {PREP_FEATURES.slice(0, 3).map((f) => (
          <View key={f.title} style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
            <Ionicons name={f.icon as any} size={18} color={colors.primary} />
            <Text style={{ flex: 1, fontSize: 13, color: colors.textSecondary }}>
              <Text style={{ fontWeight: "700", color: colors.textPrimary }}>{f.title}</Text> · {f.sub}
            </Text>
          </View>
        ))}
      </View>

      <Text style={{ fontSize: 16, fontWeight: "700", color: colors.textPrimary, marginTop: 6 }}>Companies</Text>
      {failed && (
        <TouchableOpacity onPress={load}>
          <Text style={{ color: colors.danger }}>Couldn't load companies. Tap to try again.</Text>
        </TouchableOpacity>
      )}
      {!failed && companies === null && <ActivityIndicator color={colors.primary} />}
      {companies?.length === 0 && <Text style={{ color: colors.textSecondary }}>No companies yet. Check back soon.</Text>}
      {companies?.map((c) => (
        <Card key={c.slug} onPress={() => onOpen(c)}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: "700", color: colors.textPrimary }}>{c.name}</Text>
              {!!c.category && <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 2 }}>{c.category}</Text>}
            </View>
            <Text style={{ fontSize: 12, color: colors.textSecondary }}>{c.questionCount} questions</Text>
            <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
          </View>
        </Card>
      ))}

      <Text style={{ fontSize: 16, fontWeight: "700", color: colors.textPrimary, marginTop: 18 }}>Account</Text>
      <Text style={{ fontSize: 13, color: colors.textSecondary }}>{user?.email}</Text>
      <Card>
        <TouchableOpacity style={row} onPress={() => logOut().catch(() => {})}>
          <Ionicons name="school-outline" size={18} color={colors.primary} />
          <Text style={{ flex: 1, color: colors.textPrimary }}>Have a college account? Sign in with it</Text>
        </TouchableOpacity>
        <TouchableOpacity style={row} onPress={() => Linking.openURL(PRIVACY_POLICY_URL).catch(() => {})}>
          <Ionicons name="shield-checkmark-outline" size={18} color={colors.primary} />
          <Text style={{ flex: 1, color: colors.textPrimary }}>Privacy policy</Text>
        </TouchableOpacity>
        <TouchableOpacity style={row} onPress={() => logOut().catch(() => {})}>
          <Ionicons name="log-out-outline" size={18} color={colors.primary} />
          <Text style={{ flex: 1, color: colors.textPrimary }}>Log out</Text>
        </TouchableOpacity>
        <TouchableOpacity style={row} onPress={deleting ? undefined : handleDelete}>
          {deleting ? <ActivityIndicator size="small" color={colors.danger} /> : <Ionicons name="trash-outline" size={18} color={colors.danger} />}
          <Text style={{ flex: 1, color: colors.danger }}>{deleting ? "Deleting…" : "Delete account"}</Text>
        </TouchableOpacity>
      </Card>
    </ScrollView>
  );
}

export default function PublicPrepScreen() {
  const { user } = useAuth();
  const [state, setState] = useState<"loading" | "onboard" | "ready" | "error">("loading");
  const [name, setName] = useState("");
  const [company, setCompany] = useState<Company | null>(null);

  const check = useCallback(async () => {
    if (!user) return;
    setState("loading");
    try {
      const snap = await getDoc(doc(db, "prepUsers", user.uid));
      if (snap.exists()) {
        setName(String((snap.data() as any).name ?? user.displayName ?? ""));
        setState("ready");
      } else {
        setState("onboard");
      }
    } catch {
      setState("error");
    }
  }, [user]);

  useEffect(() => {
    check();
  }, [check]);

  return (
    <SafeAreaView edges={["top", "bottom"]} style={{ flex: 1, backgroundColor: colors.background }}>
      {state === "loading" && (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      )}
      {state === "error" && (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 14 }}>
          <Text style={{ textAlign: "center", color: colors.textPrimary }}>Couldn't load. Check your internet connection and try again.</Text>
          <TouchableOpacity onPress={check} style={{ backgroundColor: colors.primaryFill, paddingVertical: 12, paddingHorizontal: 28, borderRadius: 12 }}>
            <Text style={{ color: colors.onPrimary, fontWeight: "600" }}>Try again</Text>
          </TouchableOpacity>
        </View>
      )}
      {state === "onboard" && <Onboarding onDone={check} />}
      {state === "ready" && (company ? <CompanyQuestions company={company} onBack={() => setCompany(null)} /> : <Home name={name} onOpen={setCompany} />)}
    </SafeAreaView>
  );
}
