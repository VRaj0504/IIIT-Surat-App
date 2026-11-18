import { collection, doc, onSnapshot, query, where, orderBy, Timestamp } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { Platform } from 'react-native';
import { db } from './firestore';
import { functions } from './functionsClient';

export type QType = 'short' | 'long' | 'single' | 'multi' | 'yesno' | 'number' | 'link';
export type Question = { id: string; type: QType; label: string; required: boolean; options?: string[] };
export type FormKind = 'event' | 'recruitment' | 'blank';
export type ResponseStatus = 'submitted' | 'shortlisted' | 'selected' | 'rejected';

export type ClubForm = {
  id: string;
  clubId: string;
  clubName: string;
  title: string;
  description: string;
  kind: FormKind;
  questions: Question[];
  deadline: Timestamp | null;
  seatLimit: number | null;
  allowEdit: boolean;
  status: 'open' | 'closed';
  responseCount: number;
  createdAt: Timestamp | null;
};

export type Student = { name: string; regNo: string; branch: string; section: string; admissionYear: number | null; email: string; phone: string };
export type Answer = string | string[] | number | boolean | null;

export type FormResponse = {
  uid: string;
  formId: string;
  answers: Record<string, Answer>;
  student: Student;
  status: ResponseStatus;
  submittedAt: Timestamp | null;
};

export type Registration = { id: string; formId: string; clubId: string; clubName: string; formTitle: string; status: ResponseStatus; submittedAt: Timestamp | null };

export const QTYPES: { value: QType; label: string; icon: string }[] = [
  { value: 'short', label: 'Short answer', icon: 'remove-outline' },
  { value: 'long', label: 'Long answer', icon: 'reorder-four-outline' },
  { value: 'single', label: 'One choice (dropdown)', icon: 'radio-button-on-outline' },
  { value: 'multi', label: 'Multiple choice', icon: 'checkbox-outline' },
  { value: 'yesno', label: 'Yes / No', icon: 'swap-horizontal-outline' },
  { value: 'number', label: 'Number', icon: 'calculator-outline' },
  { value: 'link', label: 'Link (resume, GitHub)', icon: 'link-outline' },
];

export const STATUS_LABEL: Record<ResponseStatus, string> = {
  submitted: 'New',
  shortlisted: 'Shortlisted',
  selected: 'Selected',
  rejected: 'Not selected',
};

let seq = 0;
export const newQuestionId = () => `q${Date.now().toString(36)}${(seq++).toString(36)}`;

export function template(kind: FormKind): { title: string; description: string; questions: Question[] } {
  const q = (type: QType, label: string, required: boolean, options?: string[]): Question => ({ id: newQuestionId(), type, label, required, ...(options ? { options } : {}) });
  if (kind === 'event') {
    return {
      title: 'Event registration',
      description: 'Register for the event. Your name, roll number and contact details are added automatically.',
      questions: [
        q('single', 'Are you participating solo or in a team?', true, ['Solo', 'Team']),
        q('short', 'Team name (if in a team)', false),
        q('long', 'Anything we should know?', false),
      ],
    };
  }
  if (kind === 'recruitment') {
    return {
      title: 'Recruitment',
      description: 'Apply to join the team. Your name, roll number and contact details are added automatically.',
      questions: [
        q('single', 'Which role are you applying for?', true, ['Tech', 'Design', 'Events', 'Content', 'PR & Outreach']),
        q('long', 'Why do you want to join?', true),
        q('long', 'Relevant experience or projects', false),
        q('link', 'Resume, GitHub or portfolio link', false),
        q('single', 'How many hours a week can you give?', true, ['Less than 3', '3 to 6', 'More than 6']),
      ],
    };
  }
  return { title: '', description: '', questions: [q('short', 'Your question', true)] };
}

const toForm = (id: string, d: any): ClubForm => ({
  id,
  clubId: d.clubId,
  clubName: d.clubName ?? '',
  title: d.title ?? '',
  description: d.description ?? '',
  kind: d.kind ?? 'blank',
  questions: d.questions ?? [],
  deadline: d.deadline ?? null,
  seatLimit: d.seatLimit ?? null,
  allowEdit: d.allowEdit !== false,
  status: d.status === 'closed' ? 'closed' : 'open',
  responseCount: Number(d.responseCount ?? 0),
  createdAt: d.createdAt ?? null,
});

export function isAccepting(f: ClubForm): boolean {
  if (f.status !== 'open') return false;
  if (f.deadline && f.deadline.toMillis() < Date.now()) return false;
  if (f.seatLimit && f.responseCount >= f.seatLimit) return false;
  return true;
}

export function formState(f: ClubForm): string {
  if (f.status !== 'open') return 'Closed';
  if (f.deadline && f.deadline.toMillis() < Date.now()) return 'Deadline passed';
  if (f.seatLimit && f.responseCount >= f.seatLimit) return 'Full';
  return 'Open';
}

export function subscribeToClubForms(clubId: string, onUpdate: (forms: ClubForm[]) => void): () => void {
  const q = query(collection(db, 'clubForms'), where('clubId', '==', clubId));
  return onSnapshot(
    q,
    (s) => onUpdate(s.docs.map((d) => toForm(d.id, d.data())).sort((a, b) => (b.createdAt?.toMillis() ?? Date.now()) - (a.createdAt?.toMillis() ?? Date.now()))),
    () => onUpdate([]),
  );
}

export function subscribeToForm(formId: string, onUpdate: (f: ClubForm | null) => void): () => void {
  return onSnapshot(
    doc(db, 'clubForms', formId),
    (s) => onUpdate(s.exists() ? toForm(s.id, s.data()) : null),
    () => onUpdate(null),
  );
}

export function subscribeToMyResponse(formId: string, uid: string, onUpdate: (r: FormResponse | null) => void): () => void {
  return onSnapshot(
    doc(db, 'clubForms', formId, 'formResponses', uid),
    (s) => onUpdate(s.exists() ? (s.data() as FormResponse) : null),
    () => onUpdate(null),
  );
}

export function subscribeToResponses(formId: string, onUpdate: (r: FormResponse[]) => void, onError?: () => void): () => void {
  return onSnapshot(
    query(collection(db, 'clubForms', formId, 'formResponses'), orderBy('submittedAt', 'desc')),
    (s) => onUpdate(s.docs.map((d) => d.data() as FormResponse)),
    () => {
      onUpdate([]);
      onError?.();
    },
  );
}

export function subscribeToMyRegistrations(uid: string, onUpdate: (r: Registration[]) => void): () => void {
  return onSnapshot(
    query(collection(db, 'formRegistrations'), where('uid', '==', uid)),
    (s) =>
      onUpdate(
        s.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Registration, 'id'>) }))
          .sort((a, b) => (b.submittedAt?.toMillis() ?? 0) - (a.submittedAt?.toMillis() ?? 0)),
      ),
    () => onUpdate([]),
  );
}

const call = <T>(name: string) => httpsCallable<Record<string, unknown>, T>(functions, name);

export async function saveForm(data: {
  formId?: string;
  clubId: string;
  title: string;
  description: string;
  kind: FormKind;
  questions: Question[];
  deadline: string | null;
  seatLimit: number | null;
  allowEdit: boolean;
  status: 'open' | 'closed';
  eventId?: string | null;
}): Promise<string> {
  const res = await call<{ formId: string }>('clubFormSave')(data);
  return res.data.formId;
}

export async function submitForm(formId: string, answers: Record<string, Answer>): Promise<void> {
  await call('clubFormSubmit')({ formId, answers });
}

export async function withdrawForm(formId: string): Promise<void> {
  await call('clubFormWithdraw')({ formId });
}

export async function setResponseStatus(formId: string, uids: string[], status: ResponseStatus): Promise<void> {
  await call('clubFormSetStatus')({ formId, uids, status });
}

export function answerText(q: Question, a: Answer | undefined): string {
  if (a === undefined || a === null || a === '') return '';
  if (Array.isArray(a)) return a.join(', ');
  if (typeof a === 'boolean') return a ? 'Yes' : 'No';
  return String(a);
}

const cell = (v: unknown) => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function responsesCsv(form: ClubForm, rows: FormResponse[]): string {
  const head = ['Name', 'Roll number', 'Branch', 'Section', 'Batch', 'Email', 'Phone', 'Status', 'Submitted', ...form.questions.map((q) => q.label)];
  const lines = rows.map((r) => [
    r.student?.name,
    r.student?.regNo,
    r.student?.branch,
    r.student?.section,
    r.student?.admissionYear ?? '',
    r.student?.email,
    r.student?.phone,
    STATUS_LABEL[r.status] ?? r.status,
    r.submittedAt ? r.submittedAt.toDate().toLocaleString('en-IN') : '',
    ...form.questions.map((q) => answerText(q, r.answers?.[q.id])),
  ]);
  return '﻿' + [head, ...lines].map((l) => l.map(cell).join(',')).join('\r\n');
}

export async function shareCsv(fileName: string, csv: string): Promise<void> {
  if (Platform.OS === 'web') {
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return;
  }
  const FileSystem = await import('expo-file-system/legacy');
  const Sharing = await import('expo-sharing');
  const uri = `${FileSystem.cacheDirectory}${fileName}`;
  await FileSystem.writeAsStringAsync(uri, csv, { encoding: FileSystem.EncodingType.UTF8 });
  await Sharing.shareAsync(uri, { mimeType: 'text/csv', dialogTitle: fileName, UTI: 'public.comma-separated-values-text' });
}
