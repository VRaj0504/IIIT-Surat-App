import React, { useState, useEffect, useCallback, useMemo, memo } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  SectionList,
  ScrollView,
  TextInput,
  BackHandler,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  Platform,
  useWindowDimensions,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { File } from "expo-file-system";
import Animated, { FadeIn, FadeInRight } from "react-native-reanimated";
import { getDownloadsDir } from "../utils/downloadsDir";
import { addToWebDownloadHistory } from "../utils/webDownloadHistory";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useNavigation, useFocusEffect } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { colors, spacing, radius, typography, clayShadowSoft, themed } from "../theme/theme";
import { useAuth } from "../context/AuthContext";
import { subscribeToResources, deleteResource, Resource } from "../firebase/resourceService";
import { getCurrentSemester } from "../utils/academicInfo";
import { subscribeToCurriculum, CurriculumSubject } from "../firebase/curriculumService";
import type { RootStackParamList } from "../navigation/types";
import LoadingSpinner from "../components/LoadingSpinner";
import TapCard from "../components/TapCard";
import {
  TYPE_ORDER,
  TYPE_LABEL,
  countLabel,
  groupBySubject,
  subjectSections,
  type ResourceType,
  type SubjectGroup,
} from "../utils/resourceFolders";
import { openFacultyPortal } from "../utils/portal";
import { openSafeUrl } from "../utils/safeLink";

const NEW_WINDOW_S = 7 * 24 * 60 * 60;

const typeTone: Record<ResourceType, { bg: string; fg: string }> = themed(() => ({
  Notes: colors.tile.blue,
  Slides: colors.tile.yellow,
  Assignment: colors.tile.mint,
  PYQ: colors.tile.peach,
}));

const typeIcons: Record<ResourceType, keyof typeof Ionicons.glyphMap> = {
  Notes: "document-text-outline",
  PYQ: "clipboard-outline",
  Slides: "easel-outline",
  Assignment: "create-outline",
};

const SHORT_TYPE: Record<ResourceType, string> = { Notes: "Notes", Slides: "Slides", Assignment: "Assign.", PYQ: "PYQ" };

const CHIP_LABEL: Record<ResourceType, string> = { Notes: "Notes", Slides: "Slides", Assignment: "Assignments", PYQ: "PYQs" };

const tileTones = themed(() => ([colors.tile.blue, colors.tile.mint, colors.tile.peach, colors.tile.lilac, colors.tile.yellow, colors.tile.pink]));

type NavigationProp = NativeStackNavigationProp<RootStackParamList>;
type Filter = ResourceType | "all";

const isNew = (r: Resource) => !!r.createdAt && Date.now() / 1000 - r.createdAt.seconds < NEW_WINDOW_S;

function publisherName(r: Resource): string | null {
  const n = (r.uploadedByName ?? "").trim();
  return n && !n.includes("@") ? n : null;
}

function initials(name: string): string {
  const words = name.split(/\s+/).filter((w) => w && !/^(and|of|the|for|in|to|&)$/i.test(w));
  const letters = words.slice(0, 2).map((w) => w[0]).join("");
  return (letters || name.slice(0, 2)).toUpperCase();
}

function fileNameFor(item: Resource): string {
  const extMatch = item.fileUrl.match(/\.([a-zA-Z0-9]{2,5})(?:\?|$)/);
  const ext = extMatch ? `.${extMatch[1]}` : "";
  const safeName = item.title.replace(/[^a-zA-Z0-9 _-]/g, "").trim().replace(/\s+/g, "_") || "resource";
  return `${safeName}${ext}`;
}

function isSaved(item: Resource): boolean {
  if (Platform.OS === "web") return false;
  try {
    return new File(getDownloadsDir(), fileNameFor(item)).exists;
  } catch {
    return false;
  }
}

function dateLabel(r: Resource): string {
  if (!r.createdAt) return "";
  const d = new Date(r.createdAt.seconds * 1000);
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

type SortKey = "lecture" | "newest" | "az";
const SORTS: { key: SortKey; label: string }[] = [
  { key: "lecture", label: "Lecture order" },
  { key: "newest", label: "Newest first" },
  { key: "az", label: "A–Z" },
];
const WIDE = 960;
const OPENED_MAX = 60;

const naturalKey = (t: string) => t.toLowerCase().replace(/\d+/g, (n) => n.padStart(6, "0"));
function sortItems(items: Resource[], sort: SortKey): Resource[] {
  const list = [...items];
  if (sort === "newest") return list.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
  if (sort === "az") return list.sort((a, b) => a.title.localeCompare(b.title, "en", { sensitivity: "base" }));
  return list.sort((a, b) => (a.unit ?? 0) - (b.unit ?? 0) || naturalKey(a.title).localeCompare(naturalKey(b.title)));
}

function extOf(item: Resource): { label: string; bg: string; fg: string } {
  if (item.isLink) return { label: "LINK", ...colors.tile.lilac };
  const m = item.fileUrl.split("?")[0].match(/\.([a-zA-Z0-9]{2,5})$/);
  const e = (m?.[1] ?? "").toLowerCase();
  if (e === "pdf") return { label: "PDF", ...colors.tile.pink };
  if (e === "ppt" || e === "pptx" || e === "key") return { label: "PPT", ...colors.tile.peach };
  if (e === "doc" || e === "docx" || e === "txt" || e === "rtf") return { label: "DOC", ...colors.tile.blue };
  if (e === "xls" || e === "xlsx" || e === "csv") return { label: "XLS", ...colors.tile.mint };
  if (["png", "jpg", "jpeg", "webp", "heic", "gif"].includes(e)) return { label: "IMG", ...colors.tile.yellow };
  if (e === "zip" || e === "rar") return { label: "ZIP", ...colors.tile.lilac };
  return { label: "FILE", bg: colors.surfaceAlt, fg: colors.textSecondary };
}

function confirmDelete(title: string, run: () => void) {
  const text = `"${title}" will be permanently removed for everyone.`;
  if (Platform.OS === "web") {
    if (typeof window !== "undefined" && window.confirm(`Delete this file?\n\n${text}`)) run();
    return;
  }
  Alert.alert("Delete this file?", text, [
    { text: "Cancel", style: "cancel" },
    { text: "Delete", style: "destructive", onPress: run },
  ]);
}

function useOpened(uid: string | undefined) {
  const key = `resources:opened:${uid ?? "anon"}`;
  const [opened, setOpened] = useState<Record<string, number>>({});
  useEffect(() => {
    AsyncStorage.getItem(key)
      .then((v) => setOpened(v ? (JSON.parse(v) as Record<string, number>) : {}))
      .catch(() => {});
  }, [key]);
  const mark = useCallback(
    (id: string) => {
      setOpened((prev) => {
        const next = Object.fromEntries(
          Object.entries({ ...prev, [id]: Date.now() })
            .sort((a, b) => b[1] - a[1])
            .slice(0, OPENED_MAX),
        );
        AsyncStorage.setItem(key, JSON.stringify(next)).catch(() => {});
        return next;
      });
    },
    [key],
  );
  return { opened, mark };
}

const TypePill = memo(function TypePill({ type, examYear }: { type: ResourceType; examYear?: number | null }) {
  const tone = typeTone[type];
  return (
    <View style={[styles.typePill, { backgroundColor: tone.bg }]}>
      <Text style={[styles.typePillText, { color: tone.fg }]}>
        {type === "PYQ" && examYear ? `PYQ ${examYear}` : SHORT_TYPE[type]}
      </Text>
    </View>
  );
});

const ResourceRow = memo(function ResourceRow({
  item,
  showSubject,
  canDelete,
  downloading,
  saved,
  viewed,
  last,
  onOpen,
  onDownload,
  onDelete,
}: {
  item: Resource;
  showSubject: boolean;
  canDelete: boolean;
  downloading: boolean;
  saved: boolean;
  viewed: boolean;
  last: boolean;
  onOpen: (item: Resource) => void;
  onDownload: (item: Resource) => void;
  onDelete: (item: Resource) => void;
}) {
  const [more, setMore] = useState(false);
  const ext = extOf(item);
  const meta = [
    showSubject ? item.subject : null,
    showSubject ? (item.type === "PYQ" && item.examYear ? `PYQ ${item.examYear}` : SHORT_TYPE[item.type]) : null,
    item.unit ? `Unit ${item.unit}` : null,
    dateLabel(item) || null,
    publisherName(item),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <View style={[styles.cardRow, last && styles.cardRowLast]}>
      <View style={styles.rowLine}>
        <TouchableOpacity
          style={styles.rowMain}
          onPress={() => onOpen(item)}
          accessibilityRole="button"
          accessibilityLabel={`Open ${item.title}`}
        >
          <View style={[styles.ext, { backgroundColor: ext.bg }]}>
            <Text style={[styles.extText, { color: ext.fg }]}>{ext.label}</Text>
          </View>
          <View style={styles.rowInfo}>
            <View style={styles.rowTitleLine}>
              <Text style={styles.rowTitle} numberOfLines={1}>
                {item.title}
              </Text>
              {isNew(item) && !viewed && <View style={styles.newDot} accessibilityLabel="New" />}
            </View>
            {!!meta && (
              <Text style={styles.rowMeta} numberOfLines={1}>
                {meta}
              </Text>
            )}
          </View>
        </TouchableOpacity>
        {viewed && (
          <View style={styles.viewed} accessibilityLabel="Opened before">
            <Ionicons name="checkmark-circle" size={14} color={colors.success} />
            <Text style={styles.viewedText}>Viewed</Text>
          </View>
        )}
        <TouchableOpacity
          style={[styles.dlBtn, saved && styles.dlBtnSaved]}
          onPress={() => (saved ? onOpen(item) : onDownload(item))}
          disabled={downloading}
          accessibilityLabel={saved ? `${item.title} is saved` : `Download ${item.title}`}
        >
          {downloading ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : saved ? (
            <Ionicons name="checkmark" size={17} color={colors.onPrimary} />
          ) : (
            <Ionicons name="download-outline" size={18} color={colors.primary} />
          )}
        </TouchableOpacity>
        {canDelete && (
          <TouchableOpacity style={styles.moreBtn} onPress={() => setMore(!more)} accessibilityLabel={`More options for ${item.title}`} accessibilityState={{ expanded: more }}>
            <Ionicons name="ellipsis-vertical" size={17} color={colors.textSecondary} />
          </TouchableOpacity>
        )}
      </View>
      {more && canDelete && (
        <View style={styles.moreBar}>
          <TouchableOpacity style={styles.moreAction} onPress={() => { setMore(false); onOpen(item); }}>
            <Ionicons name="open-outline" size={16} color={colors.primary} />
            <Text style={styles.moreText}>Open</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.moreAction} onPress={() => { setMore(false); onDelete(item); }}>
            <Ionicons name="trash-outline" size={16} color={colors.danger} />
            <Text style={[styles.moreText, { color: colors.danger }]}>Delete</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
});

const CardTop = ({ title, right }: { title: string; right?: React.ReactNode }) => (
  <View style={styles.cardTop}>
    <Text style={styles.cardTitle}>{title}</Text>
    {right}
  </View>
);

const ContinueStrip = memo(function ContinueStrip({ items, opened, onOpen }: { items: Resource[]; opened: Record<string, number>; onOpen: (item: Resource) => void }) {
  if (!items.length) return null;
  const ago = (t: number) => {
    const d = Math.floor((Date.now() - t) / 86400000);
    return d <= 0 ? "Opened today" : d === 1 ? "Opened yesterday" : `Opened ${d} days ago`;
  };
  return (
    <View style={styles.block}>
      <Text style={styles.blockLabel}>CONTINUE WHERE YOU LEFT OFF</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.recentRow}>
        {items.map((r) => {
          const ext = extOf(r);
          return (
            <TapCard key={r.id} style={styles.cont} onPress={() => onOpen(r)} accessibilityRole="button" accessibilityLabel={`Open ${r.title}`}>
              <View style={[styles.ext, { backgroundColor: ext.bg }]}>
                <Text style={[styles.extText, { color: ext.fg }]}>{ext.label}</Text>
              </View>
              <View style={styles.rowInfo}>
                <Text style={styles.rowTitle} numberOfLines={1}>{r.title}</Text>
                <Text style={styles.rowMeta} numberOfLines={1}>{ago(opened[r.id])}</Text>
              </View>
            </TapCard>
          );
        })}
      </ScrollView>
    </View>
  );
});

const SubjectRow = memo(function SubjectRow({
  group,
  index,
  last,
  onPress,
}: {
  group: SubjectGroup;
  index: number;
  last: boolean;
  onPress: () => void;
}) {
  const tone = tileTones[index % tileTones.length];
  const fresh = group.items.filter(isNew).length;
  const empty = group.items.length === 0;
  return (
    <TouchableOpacity
      style={[styles.cardRow, last && styles.cardRowLast, styles.subjRow]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${group.name}, ${countLabel(group.items.length)}`}
    >
      <View style={[styles.sideBadge, { backgroundColor: tone.bg }]}>
        <Text style={[styles.tileBadgeText, { color: tone.fg }]}>{initials(group.name)}</Text>
      </View>
      <View style={styles.rowInfo}>
        <Text style={[styles.rowTitle, empty && styles.dim]} numberOfLines={2}>
          {group.name}
        </Text>
        <Text style={styles.rowMeta}>
          {group.code ? `${group.code} · ` : ""}
          {countLabel(group.items.length)}
        </Text>
      </View>
      {fresh > 0 && (
        <View style={styles.newPill}>
          <Text style={styles.newPillText}>{fresh} new</Text>
        </View>
      )}
      <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
    </TouchableOpacity>
  );
});

const RecentCard = memo(function RecentCard({ item, onOpen }: { item: Resource; onOpen: (item: Resource) => void }) {
  return (
    <TapCard style={styles.recent} onPress={() => onOpen(item)} accessibilityRole="button" accessibilityLabel={`Open ${item.title}`}>
      <TypePill type={item.type} examYear={item.examYear} />
      <Text style={styles.recentTitle} numberOfLines={2}>
        {item.title}
      </Text>
      <Text style={styles.recentMeta} numberOfLines={1}>
        {item.subject} · {dateLabel(item)}
      </Text>
    </TapCard>
  );
});

export default function ResourcesScreen() {
  const { profile, previewRole } = useAuth();
  const effectiveRole = previewRole ?? profile?.role;
  const navigation = useNavigation<NavigationProp>();
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;
  const { opened, mark } = useOpened(profile?.uid);
  const [sort, setSort] = useState<SortKey>("lecture");
  const [sortOpen, setSortOpen] = useState(false);

  const [resources, setResources] = useState<Resource[]>([]);
  const [semesterSubjects, setSemesterSubjects] = useState<CurriculumSubject[]>([]);
  const [curriculumLoading, setCurriculumLoading] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    const scope =
      effectiveRole !== "faculty" && profile?.branch && profile?.admissionYear
        ? {
            branch: profile.branch,
            semester: getCurrentSemester(profile.admissionYear, undefined, profile.program),
            section: profile.section ?? null,
          }
        : undefined;
    setLoading(true);
    setLoadError(null);
    const unsubscribe = subscribeToResources(
      (data) => {
        setResources(data);
        setLoading(false);
      },
      scope,
      (error) => {
        setLoadError(error.message);
        setLoading(false);
      },
    );
    return () => unsubscribe();
  }, [effectiveRole, profile?.branch, profile?.admissionYear, profile?.section]);

  useEffect(() => {
    if (!profile?.branch || !profile?.admissionYear) {
      setCurriculumLoading(false);
      return;
    }
    const semester = getCurrentSemester(profile.admissionYear, undefined, profile.program);
    const unsubscribe = subscribeToCurriculum(
      profile.branch,
      semester,
      (subjects) => {
        setSemesterSubjects(subjects);
        setCurriculumLoading(false);
      },
      profile.admissionYear,
    );
    return () => unsubscribe();
  }, [profile?.branch, profile?.admissionYear]);

  const openItem = useCallback(
    (item: Resource) => {
      mark(item.id);
      openSafeUrl(item.fileUrl).catch(() => {});
    },
    [mark],
  );

  const [downloadingIds, setDownloadingIds] = useState<Set<string>>(new Set());
  const [savedTick, setSavedTick] = useState(0);

  const handleDownload = useCallback(async (item: Resource) => {
    setDownloadingIds((prev) => new Set(prev).add(item.id));
    try {
      if (Platform.OS === "web") {
        window.open(item.fileUrl, "_blank");
        await addToWebDownloadHistory({ name: item.title, url: item.fileUrl });
        return;
      }
      const destination = new File(getDownloadsDir(), fileNameFor(item));
      await File.downloadFileAsync(item.fileUrl, destination, { idempotent: true });
      setSavedTick((n) => n + 1);
    } catch (err: any) {
      Alert.alert("Couldn't download", err.message ?? "Check your connection and try again.");
    } finally {
      setDownloadingIds((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
    }
  }, []);

  const handleDelete = useCallback((item: Resource) => {
    confirmDelete(item.title, () => {
      deleteResource(item).catch((err: any) => {
        const msg = err?.message ?? "Something went wrong.";
        if (Platform.OS === "web") window.alert(`Delete failed: ${msg}`);
        else Alert.alert("Delete failed", msg);
      });
    });
  }, []);

  const mode = effectiveRole === "faculty" ? "faculty" : "student";
  const studentBranch = profile?.branch ?? null;
  const studentSemester = profile?.admissionYear
    ? getCurrentSemester(profile.admissionYear, undefined, profile.program)
    : null;

  const groups = useMemo(() => {
    if (mode === "faculty") return groupBySubject(resources, [], "faculty");
    if (!studentBranch || studentSemester === null) return [];
    const mine = resources.filter((r) => r.branch === studentBranch && r.semester === studentSemester);
    return groupBySubject(mine, semesterSubjects, "student");
  }, [mode, resources, semesterSubjects, studentBranch, studentSemester]);

  const allFiles = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  const [subject, setSubject] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");

  const shownSubject = subject ?? (wide ? groups[0]?.name ?? null : null);
  const group = shownSubject ? groups.find((g) => g.name === shownSubject) ?? null : null;
  const q = query.trim().toLowerCase();

  useFocusEffect(
    useCallback(() => {
      setSavedTick((n) => n + 1);
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        if (q) {
          setQuery("");
          return true;
        }
        if (subject) {
          setSubject(null);
          return true;
        }
        return false;
      });
      return () => subscription.remove();
    }, [q, subject]),
  );

  const savedIds = useMemo(() => {
    const set = new Set<string>();
    for (const r of allFiles) if (isSaved(r)) set.add(r.id);
    return set;
  }, [allFiles, savedTick]);

  const recent = useMemo(
    () =>
      allFiles
        .filter(isNew)
        .sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0))
        .slice(0, 8),
    [allFiles],
  );

  const results = useMemo(() => {
    if (!q) return [];
    return allFiles
      .filter((r) =>
        [r.title, r.subject, r.type, TYPE_LABEL[r.type], r.examYear ? String(r.examYear) : "", publisherName(r) ?? ""]
          .join(" ")
          .toLowerCase()
          .includes(q),
      )
      .sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
  }, [allFiles, q]);

  const typeCounts = useMemo(() => {
    const items = group?.items ?? [];
    return TYPE_ORDER.map((t) => ({ type: t, count: items.filter((r) => r.type === t).length })).filter((c) => c.count > 0);
  }, [group]);

  const activeFilter: Filter = filter !== "all" && typeCounts.some((c) => c.type === filter) ? filter : "all";

  const sections = useMemo(
    () => (group ? subjectSections(group.items, activeFilter, mode).map((s) => ({ key: s.key, title: s.label, data: sortItems(s.files, sort) })) : []),
    [group, activeFilter, mode, sort],
  );

  const continueAll = useMemo(
    () => allFiles.filter((r) => opened[r.id]).sort((a, b) => opened[b.id] - opened[a.id]),
    [allFiles, opened],
  );
  const continueHere = useMemo(() => (group ? continueAll.filter((r) => r.subject === group.name).slice(0, 3) : []), [continueAll, group]);

  const openSubject = useCallback((name: string) => {
    setSubject(name);
    setFilter("all");
  }, []);

  const renderRow = useCallback(
    (item: Resource, showSubject: boolean, last: boolean) => (
      <ResourceRow
        item={item}
        showSubject={showSubject}
        canDelete={profile?.uid === item.uploadedBy}
        downloading={downloadingIds.has(item.id)}
        saved={savedIds.has(item.id)}
        viewed={!!opened[item.id]}
        last={last}
        onOpen={openItem}
        onDownload={handleDownload}
        onDelete={handleDelete}
      />
    ),
    [profile?.uid, downloadingIds, savedIds, opened, openItem, handleDownload, handleDelete],
  );

  if (loading || curriculumLoading) {
    return (
      <LinearGradient colors={[colors.gradientStart, colors.gradientEnd]} style={{ flex: 1 }}>
        <SafeAreaView style={styles.container} edges={[]}>
          <View style={styles.loadingContainer}>
            <LoadingSpinner />
          </View>
        </SafeAreaView>
      </LinearGradient>
    );
  }

  if (mode === "student" && !(profile?.branch && profile?.admissionYear)) {
    return (
      <LinearGradient colors={[colors.gradientStart, colors.gradientEnd]} style={{ flex: 1 }}>
        <SafeAreaView style={styles.container} edges={[]}>
          <Text style={styles.emptyText}>Your branch/admission year haven't been set up yet — contact an admin.</Text>
        </SafeAreaView>
      </LinearGradient>
    );
  }

  const subtitle =
    mode === "faculty"
      ? "Everything posted, across all subjects"
      : profile?.section
        ? `${studentBranch} · Semester ${studentSemester} · Section ${profile.section}`
        : `${studentBranch} · Semester ${studentSemester}`;

  const searchBar = (
    <View style={styles.searchRow}>
    <View style={styles.search}>
      <Ionicons name="search" size={18} color={colors.textSecondary} />
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder={`Search ${allFiles.length} files`}
        placeholderTextColor={colors.textSecondary}
        style={styles.searchInput}
        returnKeyType="search"
        autoCorrect={false}
        accessibilityLabel="Search resources"
      />
      {!!query && (
        <TouchableOpacity onPress={() => setQuery("")} style={styles.clearBtn} accessibilityLabel="Clear search">
          <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
        </TouchableOpacity>
      )}
    </View>
    <TouchableOpacity style={styles.dlHome} onPress={() => navigation.navigate("MyDownloads")} accessibilityLabel="My downloads">
      <Ionicons name="download-outline" size={20} color={colors.primary} />
    </TouchableOpacity>
    </View>
  );

  let body: React.ReactNode;
  if (q) {
    body = (
      <Animated.View key="search" entering={FadeIn.duration(160)} style={styles.flex}>
        <FlatList
          data={results}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={results.length ? <CardTop title={`${results.length} ${results.length === 1 ? "result" : "results"}`} /> : undefined}
          ListEmptyComponent={<Text style={styles.emptyText}>Nothing matches “{query.trim()}”.</Text>}
          renderItem={({ item, index }) => renderRow(item, true, index === results.length - 1)}
        />
      </Animated.View>
    );
  } else if (group) {
    const sortLabel = SORTS.find((x) => x.key === sort)?.label ?? "Sort";
    body = (
      <Animated.View key={`subject-${group.name}`} entering={FadeInRight.duration(220)} style={styles.flex}>
        <View style={styles.subjectHead}>
          {!wide && (
            <TouchableOpacity style={styles.backRow} onPress={() => setSubject(null)} accessibilityLabel="Back to subjects">
              <Ionicons name="chevron-back" size={20} color={colors.primary} />
              <Text style={styles.backText}>All subjects</Text>
            </TouchableOpacity>
          )}
          <Text style={styles.subjectTitle} numberOfLines={2}>{group.name}</Text>
          <View style={styles.metaRow}>
            <Text style={styles.subjectMeta}>
              {group.code ? `${group.code} · ` : ""}
              {countLabel(group.items.length)}
            </Text>
            <TouchableOpacity style={styles.sortBtn} onPress={() => setSortOpen(!sortOpen)} accessibilityLabel={`Sort: ${sortLabel}`} accessibilityState={{ expanded: sortOpen }}>
              <Ionicons name="swap-vertical" size={14} color={colors.primary} />
              <Text style={styles.sortText}>{sortLabel}</Text>
              <Ionicons name={sortOpen ? "chevron-up" : "chevron-down"} size={13} color={colors.primary} />
            </TouchableOpacity>
          </View>
          {sortOpen && (
            <View style={styles.sortMenu}>
              {SORTS.map((o) => (
                <TouchableOpacity
                  key={o.key}
                  style={[styles.sortOpt, sort === o.key && styles.sortOptOn]}
                  onPress={() => {
                    setSort(o.key);
                    setSortOpen(false);
                  }}
                  accessibilityState={{ selected: sort === o.key }}
                >
                  <Text style={[styles.sortOptText, sort === o.key && styles.sortOptTextOn]}>{o.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
          {typeCounts.length > 1 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipsScroll} contentContainerStyle={styles.chips}>
              {[{ type: "all" as Filter, count: group.items.length }, ...typeCounts].map((c) => {
                const on = activeFilter === c.type;
                const label = c.type === "all" ? "All" : CHIP_LABEL[c.type as ResourceType];
                return (
                  <TouchableOpacity key={c.type} onPress={() => setFilter(c.type)} style={[styles.chip, on && styles.chipOn]} accessibilityState={{ selected: on }}>
                    <Text style={[styles.chipText, on && styles.chipTextOn]}>
                      {label} {c.count}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}
        </View>
        <SectionList
          sections={sections}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          stickySectionHeadersEnabled={false}
          ListHeaderComponent={<ContinueStrip items={continueHere} opened={opened} onOpen={openItem} />}
          renderSectionHeader={({ section }) => <CardTop title={`${section.title} · ${section.data.length}`} />}
          renderItem={({ item, index, section }) => renderRow(item, false, index === section.data.length - 1)}
          ListEmptyComponent={<Text style={styles.emptyText}>Nothing has been posted for this subject yet.</Text>}
        />
      </Animated.View>
    );
  } else {
    body = (
      <Animated.View key="home" entering={FadeIn.duration(180)} style={styles.flex}>
        <FlatList
          data={groups}
          keyExtractor={(g) => g.name}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={
            <View>
              <ContinueStrip items={continueAll.slice(0, 3)} opened={opened} onOpen={openItem} />
              {recent.length > 0 && (
                <View style={styles.block}>
                  <Text style={styles.blockLabel}>RECENTLY ADDED</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.recentRow}>
                    {recent.map((r) => (
                      <RecentCard key={r.id} item={r} onOpen={openItem} />
                    ))}
                  </ScrollView>
                </View>
              )}
              {groups.length > 0 && <CardTop title={mode === "faculty" ? `Subjects · ${groups.length}` : `Your subjects · ${groups.length}`} />}
            </View>
          }
          ListEmptyComponent={
            <Text style={styles.emptyText}>
              {mode === "faculty" ? "No resources uploaded yet." : "No curriculum data for this semester yet."}
            </Text>
          }
          renderItem={({ item, index }) => (
            <SubjectRow group={item} index={index} last={index === groups.length - 1} onPress={() => openSubject(item.name)} />
          )}
        />
      </Animated.View>
    );
  }

  return (
    <LinearGradient colors={[colors.gradientStart, colors.gradientEnd]} style={{ flex: 1 }}>
      <SafeAreaView style={styles.container} edges={[]}>
        <Text style={styles.scope} numberOfLines={1}>{subtitle}</Text>
        {loadError && <Text style={styles.errorText}>Couldn't load resources: {loadError}</Text>}
        {wide ? (
          <View style={styles.split}>
            <View style={styles.side}>
              {searchBar}
              <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.sideList}>
                {groups.map((g, i) => {
                  const on = !q && group?.name === g.name;
                  const tone = tileTones[i % tileTones.length];
                  const fresh = g.items.filter(isNew).length;
                  return (
                    <TouchableOpacity
                      key={g.name}
                      style={[styles.sideItem, on && styles.sideItemOn]}
                      onPress={() => {
                        setQuery("");
                        openSubject(g.name);
                      }}
                      accessibilityState={{ selected: on }}
                      accessibilityLabel={`${g.name}, ${countLabel(g.items.length)}`}
                    >
                      <View style={[styles.sideBadge, { backgroundColor: tone.bg }]}>
                        <Text style={[styles.tileBadgeText, { color: tone.fg }]}>{initials(g.name)}</Text>
                      </View>
                      <View style={styles.rowInfo}>
                        <Text style={styles.rowTitle} numberOfLines={1}>{g.name}</Text>
                        <Text style={styles.rowMeta}>{g.code ? `${g.code} · ` : ""}{countLabel(g.items.length)}</Text>
                      </View>
                      {fresh > 0 && (
                        <View style={styles.newPill}>
                          <Text style={styles.newPillText}>{fresh} new</Text>
                        </View>
                      )}
                    </TouchableOpacity>
                  );
                })}
                {!groups.length && <Text style={styles.emptyText}>{mode === "faculty" ? "No resources uploaded yet." : "No curriculum data for this semester yet."}</Text>}
              </ScrollView>
            </View>
            <View style={styles.main}>{body}</View>
          </View>
        ) : (
          <>
            {searchBar}
            {body}
          </>
        )}
        {mode === "faculty" && !q && (
          <TouchableOpacity style={styles.portalPill} onPress={openFacultyPortal} accessibilityLabel="Upload on the faculty portal">
            <Ionicons name="cloud-upload-outline" size={18} color={colors.onPrimary} />
            <Text style={styles.portalPillText}>Upload on the faculty portal</Text>
          </TouchableOpacity>
        )}
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = themed(() => (StyleSheet.create({
  container: { flex: 1, paddingHorizontal: spacing.md },
  flex: { flex: 1 },
  loadingContainer: { flex: 1, alignItems: "center", justifyContent: "center" },
  list: { paddingBottom: 96 },
  emptyText: { ...typography.body, color: colors.textSecondary, textAlign: "center", marginTop: spacing.xl },
  errorText: { ...typography.caption, color: colors.danger, marginBottom: spacing.sm },

  scope: { fontSize: 13, fontWeight: "600", color: colors.textSecondary, marginTop: spacing.sm, marginBottom: spacing.sm },
  searchRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: spacing.sm },
  dlHome: { width: 46, height: 46, borderRadius: radius.md, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  search: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    height: 46,
    paddingLeft: 14,
    paddingRight: 4,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  searchInput: { flex: 1, height: 46, fontSize: 15, color: colors.textPrimary, ...(Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : null) },
  clearBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  resultLine: { ...typography.caption, color: colors.textSecondary, marginBottom: spacing.sm },

  block: { marginTop: spacing.sm },
  subjRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 60, paddingVertical: 10, paddingHorizontal: 12 },
  dim: { color: colors.textSecondary },
  metaRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm, marginTop: 4 },
  blockTitle: { ...typography.h3, color: colors.textPrimary, marginBottom: spacing.sm },
  recentRow: { gap: spacing.sm, paddingRight: spacing.md },
  recent: {
    width: 176,
    padding: 12,
    gap: 6,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  recentTitle: { fontSize: 14, lineHeight: 19, fontWeight: "700", color: colors.textPrimary },
  recentMeta: { ...typography.caption, fontSize: 12, color: colors.textSecondary },

  gridRow: { gap: spacing.sm },
  gridCell: { flex: 1, marginBottom: spacing.sm },
  tile: {
    flex: 1,
    minHeight: 136,
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    ...clayShadowSoft,
  },
  tileTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  tileBadge: { width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  tileBadgeText: { fontSize: 13, fontWeight: "800" },
  newPill: { paddingHorizontal: 8, height: 22, borderRadius: radius.full, backgroundColor: colors.primaryFill, justifyContent: "center" },
  newPillText: { fontSize: 11.5, fontWeight: "800", color: colors.onPrimary },
  tileName: { marginTop: 12, fontSize: 14.5, lineHeight: 19, fontWeight: "700", color: colors.textPrimary },
  tileCount: { marginTop: "auto", paddingTop: 8, fontSize: 12, fontWeight: "500", color: colors.textSecondary },
  tileCountEmpty: { fontStyle: "italic" },

  backRow: { flexDirection: "row", alignItems: "center", gap: 2, height: 36, marginLeft: -4, alignSelf: "flex-start" },
  backText: { ...typography.caption, fontWeight: "700", color: colors.primary },
  subjectTitle: { fontSize: 20, lineHeight: 26, fontWeight: "800", color: colors.textPrimary },
  subjectMeta: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  chipsScroll: { flexGrow: 0, flexShrink: 0, marginTop: spacing.sm, marginHorizontal: -spacing.md },
  chips: { gap: spacing.sm, paddingHorizontal: spacing.md, alignItems: "center" },
  chip: {
    height: 34,
    paddingHorizontal: 14,
    borderRadius: radius.full,
    justifyContent: "center",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipOn: { backgroundColor: colors.primaryFill, borderColor: colors.primary },
  chipText: { fontSize: 13, fontWeight: "700", color: colors.textPrimary },
  chipTextOn: { color: colors.onPrimary },
  sectionHeader: {
    marginTop: spacing.md,
    marginBottom: spacing.sm,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.6,
    textTransform: "uppercase",
    color: colors.textSecondary,
  },

  cardTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: spacing.md,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopLeftRadius: radius.md,
    borderTopRightRadius: radius.md,
    borderWidth: 1,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  cardTitle: { fontSize: 13, fontWeight: "800", color: colors.textPrimary },
  typePill: { width: 66, height: 24, paddingHorizontal: 4, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  typePillText: { fontSize: 11, fontWeight: "800" },
  cardRow: {
    backgroundColor: colors.surface,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  cardRowLast: { borderBottomWidth: 1, borderBottomLeftRadius: radius.md, borderBottomRightRadius: radius.md },
  rowLine: { flexDirection: "row", alignItems: "center", minHeight: 54, paddingRight: 4 },
  rowMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8, paddingLeft: 12, minWidth: 0 },
  ext: { width: 30, height: 36, borderRadius: 6, alignItems: "center", justifyContent: "center" },
  extText: { fontSize: 9.5, fontWeight: "800", letterSpacing: 0.2 },
  rowInfo: { flex: 1, gap: 2, minWidth: 0 },
  rowTitleLine: { flexDirection: "row", alignItems: "center", gap: 6 },
  rowTitle: { flexShrink: 1, fontSize: 14.5, lineHeight: 19, fontWeight: "700", color: colors.textPrimary },
  newDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.primaryFill },
  rowMeta: { ...typography.caption, fontSize: 12, color: colors.textSecondary },
  viewed: { flexDirection: "row", alignItems: "center", gap: 3, marginRight: 4 },
  viewedText: { fontSize: 11.5, fontWeight: "700", color: colors.success },
  dlBtn: { width: 44, height: 44, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  dlBtnSaved: { backgroundColor: colors.primaryFill, width: 32, height: 32, marginHorizontal: 6 },
  moreBtn: { width: 40, height: 44, alignItems: "center", justifyContent: "center" },
  moreBar: { flexDirection: "row", gap: spacing.sm, paddingHorizontal: 12, paddingBottom: 10, paddingLeft: 54 },
  moreAction: { flexDirection: "row", alignItems: "center", gap: 6, height: 36, paddingHorizontal: 12, borderRadius: radius.full, backgroundColor: colors.surfaceAlt },
  moreText: { fontSize: 13, fontWeight: "700", color: colors.primary },

  blockLabel: { fontSize: 11.5, fontWeight: "800", letterSpacing: 0.6, color: colors.textSecondary, marginBottom: spacing.sm },
  cont: {
    width: 230,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 10,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },

  subjectHead: { paddingBottom: spacing.sm },
  toolbar: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: spacing.sm },
  sortBtn: { flexDirection: "row", alignItems: "center", gap: 4, height: 36, paddingHorizontal: 4 },
  sortText: { fontSize: 13, fontWeight: "700", color: colors.primary },
  sortMenu: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, justifyContent: "flex-end", marginTop: spacing.sm },
  sortOpt: { height: 34, paddingHorizontal: 12, borderRadius: radius.full, justifyContent: "center", backgroundColor: colors.surfaceAlt },
  sortOptOn: { backgroundColor: colors.primaryFill },
  sortOptText: { fontSize: 13, fontWeight: "700", color: colors.textPrimary },
  sortOptTextOn: { color: colors.onPrimary },

  split: { flex: 1, flexDirection: "row", gap: spacing.lg },
  side: { width: 300 },
  sideList: { gap: 4, paddingBottom: 96 },
  sideItem: { flexDirection: "row", alignItems: "center", gap: 10, padding: 10, borderRadius: radius.md, borderWidth: 1, borderColor: "transparent" },
  sideItemOn: { backgroundColor: colors.surface, borderColor: colors.border },
  sideBadge: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  main: { flex: 1, minWidth: 0 },

  portalPill: {
    position: "absolute",
    bottom: spacing.lg,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 999,
    backgroundColor: colors.primaryFill,
  },
  portalPillText: { color: colors.onPrimary, fontWeight: "800", fontSize: 14 },
})));
