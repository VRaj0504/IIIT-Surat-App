import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from './firestore';
import { applyLiveLegend } from '../data/facultyLegend';

export type Banner = { on: boolean; text: string; tone: 'info' | 'warning' | 'danger'; where: 'both' | 'app' | 'portal' };
export type LiveFeatures = { app: Record<string, boolean>; banner: Banner };

const FEATURE_ROUTES: Record<string, string[]> = {
  attendance: ['MyAttendance', 'MarkAttendance'],
  marks: ['Marks', 'Transcript', 'ExamStatus'],
  exams: ['ExamSchedule'],
  resources: ['Resources', 'MyDownloads'],
  curriculum: ['Curriculum'],
  calendar: ['AcademicCalendar'],
  rooms: ['RoomAvailability'],
  mess: ['MessMenu', 'ThaliPass', 'ScanThaliPass'],
  idcard: ['IdCard'],
  notices: ['Notices', 'PostNotice'],
  announcements: ['Announcements'],
  clubs: ['Clubs', 'ClubDetail', 'Events', 'CreateClub', 'PostEvent', 'ScanPoster', 'FormBuilder', 'FormFill', 'FormResponses'],
  placements: ['Placement'],
  directory: ['Faculty'],
  meetings: ['Meetings'],
  leave: ['ApplyLeave', 'LeaveRequests'],
  excusal: ['SubmitEventExcusal', 'EventExcusalRequests'],
  complaints: ['SubmitComplaint', 'Complaints'],
  counselling: ['Counselling', 'CounsellingQueue'],
  sos: ['SOS', 'SosAlerts'],
  prep: ['Plus'],
  planners: ['LeavePlanner'],
};

const ROUTE_FEATURE: Record<string, string> = {};
for (const [k, routes] of Object.entries(FEATURE_ROUTES)) for (const r of routes) ROUTE_FEATURE[r] = k;

const EMPTY: LiveFeatures = { app: {}, banner: { on: false, text: '', tone: 'info', where: 'both' } };

let current: LiveFeatures = EMPTY;
let legendTick = 0;
let uid: string | null = null;
let stops: (() => void)[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function startLiveConfig(nextUid: string | null) {
  if (nextUid === uid) return;
  stops.forEach((s) => s());
  stops = [];
  uid = nextUid;
  if (!nextUid) {
    current = EMPTY;
    applyLiveLegend(null);
    emit();
    return;
  }
  stops.push(
    onSnapshot(
      doc(db, 'config', 'features'),
      (s) => {
        const x = s.data() ?? {};
        current = { app: x.app ?? {}, banner: { ...EMPTY.banner, ...(x.banner ?? {}) } };
        emit();
      },
      () => undefined,
    ),
    onSnapshot(
      doc(db, 'config', 'facultyLegend'),
      (s) => {
        applyLiveLegend(s.exists() ? (s.get('map') as Record<string, unknown>) : null);
        legendTick++;
        emit();
      },
      () => undefined,
    ),
  );
}

export function routeOff(route: string | undefined, f: LiveFeatures = current): boolean {
  if (!route) return false;
  const key = ROUTE_FEATURE[route];
  return !!key && f.app[key] === false;
}

export function useLiveFeatures(): LiveFeatures & { tick: number } {
  const [, setN] = useState(0);
  useEffect(() => {
    const l = () => setN((n) => n + 1);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  return { ...current, tick: legendTick };
}
