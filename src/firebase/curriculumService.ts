import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { db } from './firestore';
import { persisted } from './liveCache';
import { pickScheme } from '../utils/curriculumScheme';

export type CurriculumSubject = {
  code: string;
  name: string;

  credits?: number;
  elective?: string;
};

export function subscribeToCurriculum(
  branch: string,
  semester: number,
  onUpdate: (subjects: CurriculumSubject[]) => void,
  admissionYear?: number | null
): () => void {
  const q = query(
    collection(db, 'curriculum'),
    where('branch', '==', branch),
    where('semester', '==', semester)
  );

  return persisted(`curr3:${branch}:${semester}:${admissionYear ?? ''}`, (onUpdate, fail) => onSnapshot(q, (snapshot) => {
    const subjects: CurriculumSubject[] = pickScheme(snapshot.docs.map((d) => d.data()), semester, admissionYear).map((data) => ({
      code: data.code,
      name: data.name,
      credits: data.credits,
      ...(data.elective ? { elective: String(data.elective) } : {}),
    }));
    onUpdate(subjects);
  }, () => fail([])), onUpdate);
}