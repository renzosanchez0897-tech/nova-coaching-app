import type { SubmissionAnswer } from '@/lib/coach-form-reads';
import { useT } from '#language';

// A client's answers as the coach reads them: each question on its own line in a smaller, softer type, with the answer
// under it as the client wrote it (line breaks kept). Before, each answer ran on after its question ("…happened.: none").
export function AnswerList({ answers }: { answers: SubmissionAnswer[] }) {
  const t = useT();
  return (
    <dl className="divide-y divide-neutral-200">
      {answers.map((item) => (
        <div key={item.questionId} className="space-y-1 py-3 first:pt-0 last:pb-0">
          <dt className="text-sm font-medium text-neutral-600">{t(item.question)}</dt>
          <dd className="whitespace-pre-line break-words text-neutral-900">{t(item.answer)}</dd>
        </div>
      ))}
    </dl>
  );
}
