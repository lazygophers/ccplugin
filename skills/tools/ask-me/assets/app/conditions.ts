// 条件题（showWhen）的可见性判定。页面渲染和服务端校验必须给出完全一样的答案，
// 所以只有这一份实现：Node 直接 import，浏览器由 app.js 以 module 方式加载。
// 本文件是 TS 源码，tsc 编译出同目录同名 .js（assets/tsconfig.json），浏览器与
// Node 都只加载编译产物。

export interface ConditionAnswer {
  questionId: string;
  selectedOptionIds?: string[];
  customText?: string;
  supplementaryText?: string;
}

export interface ConditionOption {
  id: string;
  text?: string;
  recommended?: boolean;
  description?: string;
  reason?: string;
}

export interface ConditionQuestion {
  id: string;
  type: string;
  title?: string;
  text?: string;
  showWhen: unknown;
  options?: ConditionOption[];
}

// showWhen 的形状：指向一道前置题，加一组命中条件。命中规则按出现的第一个算：
// optionIds（选项题）> answered（是否作答）> contains（关键字）> matches（正则）。
export interface ShowWhen {
  questionId: string;
  optionIds?: string[];
  answered?: boolean;
  contains?: string[];
  matches?: string;
}

function textOf(answer: ConditionAnswer): string {
  return String(answer?.customText || '').trim();
}

// 匹配只看主回答：选择题看选项，文本题看输入框。补充说明是给 Agent 的旁注，
// 拿它触发分支会让用户在写完一句备注后突然冒出新题。
function conditionHit(condition: ShowWhen, answer: ConditionAnswer | undefined): boolean {
  if (!answer) return false;
  const optionIds = condition.optionIds;
  if (optionIds) {
    return (answer.selectedOptionIds || []).some((id) => optionIds.includes(id));
  }
  const text = textOf(answer);
  if (condition.answered) return text.length > 0;
  if (condition.contains) {
    const lower = text.toLowerCase();
    return condition.contains.some((keyword) => lower.includes(keyword.toLowerCase()));
  }
  return new RegExp(condition.matches as string).test(text);
}

// showWhen 只能指向排在前面的题（normalizeQuestionSet 里强制），所以顺序遍历一趟就够，
// 父题不可见时子题一并不可见。
export function visibleQuestionIds(questions: ConditionQuestion[], answers: ConditionAnswer[] = []): Set<string> {
  const answerById = new Map(
    (Array.isArray(answers) ? answers : []).map((answer) => [String(answer.questionId), answer]),
  );
  const visible = new Set<string>();
  for (const question of questions) {
    const condition = question.showWhen as ShowWhen | undefined;
    if (!condition) {
      visible.add(question.id);
      continue;
    }
    if (!visible.has(condition.questionId)) continue;
    if (conditionHit(condition, answerById.get(condition.questionId))) visible.add(question.id);
  }
  return visible;
}

export function visibleQuestions(questions: ConditionQuestion[], answers: ConditionAnswer[] = []): ConditionQuestion[] {
  const visible = visibleQuestionIds(questions, answers);
  return questions.filter((question) => visible.has(question.id));
}
