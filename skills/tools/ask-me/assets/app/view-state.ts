// 答题页的状态推导：可见题序列、每题状态、已答计数、下一道待答题、可见性差异与播报文案。
// 和 conditions.js 一样只有这一份实现，不碰 document —— app.js 只负责把这里返回的
// 纯数据映射到 DOM，Node 直接 import 就能测，页面「第几题该高亮」不再是一段没有测试的逻辑。
//
// 这里的函数一律不改传进来的数组：草稿（pendingAnswers）由 app.js 独占持有，
// 推导过程顺手往里塞一条空答案，会让提交上去的 answers.json 多出用户没碰过的题。
// 本文件是 TS 源码，tsc 编译出同目录同名 .js（assets/tsconfig.json）。

import { visibleQuestionIds, type ConditionQuestion } from './conditions.js';

// 草稿答案：字段经 normalizeAnswer 补齐后必有，页面与测试都会直接改写。
export interface DraftAnswer {
  questionId: string;
  selectedOptionIds: string[];
  customText: string;
  supplementaryText: string;
}

export interface FormState<Q extends ConditionQuestion = ConditionQuestion> {
  questions: { questions: Q[] };
  answers?: { answers?: DraftAnswer[] } | null;
}

// 推荐值只做视觉提示，绝不预填答案：只有用户点过、选过、输入过才算已答。
export function defaultAnswer<Q extends ConditionQuestion>(question: Q): DraftAnswer {
  return {
    questionId: question.id,
    selectedOptionIds: [],
    customText: '',
    supplementaryText: '',
  };
}

export function normalizeAnswer(answer: DraftAnswer): DraftAnswer {
  const normalized = structuredClone(answer);
  normalized.selectedOptionIds ||= [];
  normalized.customText ||= '';
  normalized.supplementaryText ||= '';
  return normalized;
}

export function answersForForm<Q extends ConditionQuestion>(form: FormState<Q>): DraftAnswer[] {
  const source = form.answers?.answers || form.questions.questions.map(defaultAnswer);
  const byId = new Map(source.map((answer) => [answer.questionId, answer]));
  return form.questions.questions.map((question) => normalizeAnswer(
    byId.get(question.id) || defaultAnswer(question),
  ));
}

// 条件题：正在编辑时按手里这份草稿算可见性，只读时按已提交的答案算。
function answersInPlay<Q extends ConditionQuestion>(
  form: FormState<Q>,
  editable: boolean,
  pendingAnswers: DraftAnswer[] | null | undefined,
): DraftAnswer[] {
  return editable ? (pendingAnswers || []) : (form.answers?.answers || []);
}

export function visibleQuestionsOf<Q extends ConditionQuestion>(
  form: FormState<Q>,
  editable: boolean,
  pendingAnswers: DraftAnswer[] | null | undefined,
): Q[] {
  const questions = form.questions.questions;
  const visible = visibleQuestionIds(questions, answersInPlay(form, editable, pendingAnswers));
  return questions.filter((question) => visible.has(question.id));
}

export function visibilitySignature<Q extends ConditionQuestion>(
  form: FormState<Q>,
  editable: boolean,
  pendingAnswers: DraftAnswer[] | null | undefined,
): string {
  return visibleQuestionsOf(form, editable, pendingAnswers).map((question) => question.id).join('|');
}

export function optionLabel<Q extends ConditionQuestion>(question: Q, optionId: string): string {
  return question.options?.find((option) => option.id === optionId)?.text || optionId;
}

export function displayAnswer<Q extends ConditionQuestion>(question: Q, answer?: DraftAnswer | null): string {
  if (!answer) return '未填写';
  const parts = question.type === 'text'
    ? [answer.customText?.trim()].filter(Boolean)
    : (answer.selectedOptionIds || []).map((id) => optionLabel(question, id));
  const primary = parts.length ? parts.join('、') : '未填写';
  const supplement = answer.supplementaryText?.trim();
  return supplement ? `${primary}；补充：${supplement}` : primary;
}

export function selectionCount<Q extends ConditionQuestion>(question: Q, answer: DraftAnswer): number {
  if (question.type === 'text') return answer.customText.trim() ? 1 : 0;
  return (answer.selectedOptionIds || []).length;
}

// 只写补充说明、一个选项都不选，同样算这一题已经回答。
export function isAnswered<Q extends ConditionQuestion>(
  question: Q,
  editable: boolean,
  submittedAnswers: DraftAnswer[] | null | undefined,
  pendingAnswers: DraftAnswer[] | null | undefined,
): boolean {
  const pool = editable ? pendingAnswers : submittedAnswers;
  const answer = pool?.find((item) => item.questionId === question.id);
  if (!answer) return false;
  return selectionCount(question, answer) > 0 || Boolean(answer.supplementaryText?.trim());
}

export function answeredQuestionCount<Q extends ConditionQuestion>(
  form: FormState<Q>,
  editable: boolean,
  pendingAnswers: DraftAnswer[] | null | undefined,
): number {
  return visibleQuestionsOf(form, editable, pendingAnswers).reduce((count, question) => (
    count + (isAnswered(question, editable, form.answers?.answers, pendingAnswers) ? 1 : 0)
  ), 0);
}

export function questionState<Q extends ConditionQuestion>(
  question: Q,
  editable: boolean,
  submittedAnswers: DraftAnswer[] | null | undefined,
  pendingAnswers: DraftAnswer[] | null | undefined,
  focusedQuestionId: string | null,
): 'current' | 'done' | 'todo' {
  if (editable && question.id === focusedQuestionId) return 'current';
  return isAnswered(question, editable, submittedAnswers, pendingAnswers) ? 'done' : 'todo';
}

export function firstUnansweredId<Q extends ConditionQuestion>(
  form: FormState<Q>,
  editable: boolean,
  pendingAnswers: DraftAnswer[] | null | undefined,
): string | null {
  const pending = visibleQuestionsOf(form, editable, pendingAnswers).find(
    (question) => !isAnswered(question, editable, form.answers?.answers, pendingAnswers),
  );
  return pending?.id || null;
}

// 单选选完就把用户送到下一道没答的题：从当前位置往后找，找不到再从头绕回来，
// 这样跳答过的题不会被落下。全部答完时返回 null。
export function nextUnansweredIdFrom<Q extends ConditionQuestion>(
  form: FormState<Q>,
  editable: boolean,
  pendingAnswers: DraftAnswer[] | null | undefined,
  questionId: string,
): string | null {
  const visible = visibleQuestionsOf(form, editable, pendingAnswers);
  const from = visible.findIndex((question) => question.id === questionId);
  const pending = [...visible.slice(from + 1), ...visible.slice(0, from + 1)]
    .find((question) => !isAnswered(question, editable, form.answers?.answers, pendingAnswers));
  return pending?.id || null;
}
