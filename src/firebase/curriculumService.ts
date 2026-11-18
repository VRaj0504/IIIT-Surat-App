import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { db } from './firestore';
import { persisted } from './liveCache';
import { pickScheme } from '../utils/curriculumScheme';

export type CurriculumSubject = {
  code: string;
  name: string;

  credits?: number;
};

export function subscribeToCurriculum(
  branch: string,
  semester: number,
  onUpdate: (subjects: CurriculumSubject[]) => void
): () => void {
  const q = query(
    collection(db, 'curriculum'),
    where('branch', '==', branch),
    where('semester', '==', semester)
  );

  return persisted(`curr2:${branch}:${semester}`, (onUpdate, fail) => onSnapshot(q, (snapshot) => {
    const subjects: CurriculumSubject[] = pickScheme(snapshot.docs.map((d) => d.data()), semester).map((data) => ({
      code: data.code,
      name: data.name,
      credits: data.credits,
    }));
    onUpdate(subjects);
  }, () => fail([])), onUpdate);
}