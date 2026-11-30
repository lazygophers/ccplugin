// store module 的测试：createAsk 落盘、title/推荐徽标归一、resume/complete、
// 重复提交、hasPendingAsk 生命周期。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  completeAsk,
  createAsk,
  hasPendingAsk,
  loadAskBundle,
  resumeAsk,
  saveDraft,
  submitAnswers,
} from './store.mjs';
import { makeTempRoot } from './test-helpers.mjs';
import { atomicWriteJson, readJson } from './store.mjs';

export async function test() {
  const temporaryRoot = await makeTempRoot('store');
  const dataRoot = path.join(temporaryRoot, 'data');
  try {
    const first = await createAsk({
      title: '个人工作台需求确认收集',
      questions: [
        {
          id: 'scope',
          type: 'single',
          title: '优先范围',
          text: '## 优先范围\n\n先做**个人**还是**团队**？',
          options: [
            { id: 'personal', text: '个人工作台', recommended: true, reason: '先覆盖高频场景。' },
            { id: 'team', text: '团队工作台' },
          ],
        },
        {
          id: 'modules',
          type: 'multiple',
          text: '首批模块',
          options: [
            { id: 'tasks', text: '任务', recommended: true, reason: '主入口。' },
            { id: 'notes', text: '笔记', recommended: true, reason: '沉淀上下文。' },
            { id: 'calendar', text: '日历' },
          ],
        },
        {
          id: 'context',
          type: 'text',
          text: '补充背景',
          required: false,
          recommendedDraft: '先做本地 Demo。',
        },
        {
          id: 'channel',
          type: 'single',
          text: '提醒渠道',
          options: [
            { id: 'email', text: '邮件' },
            { id: 'chat', text: '即时消息' },
          ],
        },
      ],
    }, { dataDir: dataRoot, cwd: temporaryRoot });

    // title 缺省时取正文首个非空行，左栏导航才有短标签可用。
    {
      const stored = (await loadAskBundle(dataRoot, first.askId)).questions.questions;
      assert.equal(stored[0]!.title, '优先范围', '显式 title 必须原样保留');
      assert.equal(stored[1]!.title, '首批模块', 'title 缺省应取 text 首个非空行');
      // 单选最多一个推荐项：两个「推荐」徽标会让用户不知道照哪个。
      assert.equal(stored[0]!.options!.filter((option) => option.recommended).length, 1);
      assert.equal(stored[1]!.options!.filter((option) => option.recommended).length, 2);
    }

    // q1、mr 这类短 id 只是 JSON 内部的引用键，不进文件路径，必须放行。
    const shortIds = await createAsk({
      title: '短 id 合法',
      questions: [
        {
          id: 'q1',
          type: 'single',
          text: '交付到哪一步',
          required: true,
          options: [{ id: 'mr', text: '开 MR' }, { id: 'commit', text: '只 commit' }],
        },
      ],
    }, { dataDir: dataRoot, cwd: temporaryRoot });
    assert.match(shortIds.askId, /^[a-f0-9]{12}$/, 'askId 是 12 位随机十六进制字符串');

    // 草稿：填到一半就落盘，不校验半成品。
    const draft = await saveDraft(dataRoot, first.askId, {
      answers: [{ questionId: 'scope', selectedOptionIds: ['personal'], customText: '' }],
    });
    assert.ok(draft.updatedAt, '草稿要落成 draft.json');

    // 提交：重复提交同一份答案只落一次盘。
    const answers = [
      {
        questionId: 'scope',
        selectedOptionIds: ['personal'],
        customText: '',
        supplementaryText: '先覆盖个人高频场景。',
      },
      { questionId: 'modules', selectedOptionIds: ['tasks', 'notes'], customText: '' },
      { questionId: 'context', selectedOptionIds: [], customText: '先做本地 Demo。' },
      { questionId: 'channel', selectedOptionIds: ['email'], customText: '', supplementaryText: '工作日才提醒。' },
    ];
    const submitted = await submitAnswers(dataRoot, first.askId, { submissionId: 'store-test', answers });
    assert.equal(submitted.duplicate, false);
    const duplicate = await submitAnswers(dataRoot, first.askId, { submissionId: 'store-test', answers });
    assert.equal(duplicate.duplicate, true, 'answers.json 已存在时重复提交应返回 duplicate');

    // resume 按提交时间取最新。
    const resumed = await resumeAsk(dataRoot, first.askId);
    assert.equal(resumed.status, 'submitted');
    assert.equal(resumed.askId, first.askId);
    assert.equal(resumed.answers.answers[0].supplementaryText, '先覆盖个人高频场景。');

    // 后续追问是独立的一次新提问：各自有自己的 id，互不干扰。
    const followUp = await createAsk({
      title: '个人工作台细节确认',
      questions: [
        {
          id: 'layout',
          type: 'single',
          text: '布局方式',
          options: [
            { id: 'board', text: '看板', recommended: true, reason: '信息密度更高。' },
            { id: 'list', text: '列表' },
          ],
        },
      ],
    }, { dataDir: dataRoot, cwd: temporaryRoot });
    assert.notEqual(followUp.askId, first.askId);

    const completed = await completeAsk(dataRoot, first.askId);
    assert.equal(completed.status, 'completed');
    await assert.rejects(loadAskBundle(dataRoot, first.askId), /ENOENT/, 'complete 后只清理本次提问目录');
    assert.equal((await loadAskBundle(dataRoot, followUp.askId)).ask.status, 'waiting_for_user');

    // 常驻服务必须有终点：还有人没答完就继续跑，最后一个会话结束就收摊。
    const idleRoot = path.join(temporaryRoot, 'idle-data');
    const askA = await createAsk({
      title: '甲提问',
      questions: [{ id: 'q1', type: 'text', text: '甲' }],
    }, { dataDir: idleRoot, cwd: temporaryRoot });
    const askB = await createAsk({
      title: '乙提问',
      questions: [{ id: 'q1', type: 'text', text: '乙' }],
    }, { dataDir: idleRoot, cwd: temporaryRoot });

    assert.equal(await hasPendingAsk(idleRoot), true, '两次提问都在等答，应判定为有人未答');

    await completeAsk(idleRoot, askA.askId, 'completed');
    assert.equal(await hasPendingAsk(idleRoot), true, '乙提问还在等，服务不该收摊');

    await completeAsk(idleRoot, askB.askId, 'completed');
    assert.equal(await hasPendingAsk(idleRoot), false, '提问都结束了，服务该收摊');

    const expiryRoot = path.join(temporaryRoot, 'expiry');
    const form = { title: '过期测试', questions: [{ id: 'q1', type: 'text', text: '回答' }] };
    const old = await createAsk(form, { dataDir: expiryRoot, cwd: temporaryRoot });
    const fresh = await createAsk(form, { dataDir: expiryRoot, cwd: temporaryRoot });
    const storedFile = path.join(expiryRoot, 'asks', old.askId, 'ask.json');
    const stored = await readJson<{ createdAt: string }>(storedFile);
    stored.createdAt = new Date(Date.now() - 24 * 60 * 60 * 1000 - 1000).toISOString();
    await atomicWriteJson(storedFile, stored);
    assert.equal((await loadAskBundle(expiryRoot, old.askId)).ask.status, 'expired');
    assert.equal((await resumeAsk(expiryRoot, old.askId)).status, 'expired');
    await assert.rejects(submitAnswers(expiryRoot, old.askId, { answers: [{ questionId: 'q1', customText: '迟到' }] }), /过期/);
    assert.equal(await hasPendingAsk(expiryRoot), true);
    await submitAnswers(expiryRoot, fresh.askId, { answers: [{ questionId: 'q1', customText: '及时' }] });
    const freshFile = path.join(expiryRoot, 'asks', fresh.askId, 'ask.json');
    const freshStored = await readJson<{ createdAt: string }>(freshFile);
    freshStored.createdAt = stored.createdAt;
    await atomicWriteJson(freshFile, freshStored);
    assert.equal((await resumeAsk(expiryRoot, fresh.askId)).status, 'submitted');
    assert.equal(await hasPendingAsk(expiryRoot), false);

    // 在过期点之前进入提交的操作持有标记，读状态必须等它写完。
    const racing = await createAsk(form, { dataDir: expiryRoot, cwd: temporaryRoot });
    const racingDir = path.join(expiryRoot, 'asks', racing.askId);
    const racingFile = path.join(racingDir, 'ask.json');
    const racingStored = await readJson<{ createdAt: string; status: string; submittedAt?: string }>(racingFile);
    racingStored.createdAt = stored.createdAt;
    await atomicWriteJson(racingFile, racingStored);
    const marker = path.join(racingDir, `submit-${process.pid}-abcdef.lock`);
    await fs.writeFile(marker, '');
    let finished = false;
    const reading = loadAskBundle(expiryRoot, racing.askId).then((value) => { finished = true; return value; });
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(finished, false, '提交写入期间不得判为过期');
    const answer = await readJson<Record<string, unknown>>(path.join(expiryRoot, 'asks', fresh.askId, 'answers.json'));
    answer.askId = racing.askId;
    await atomicWriteJson(path.join(racingDir, 'answers.json'), answer);
    racingStored.status = 'submitted';
    racingStored.submittedAt = String(answer.submittedAt);
    await atomicWriteJson(racingFile, racingStored);
    await fs.rm(marker);
    assert.equal((await reading).ask.status, 'submitted');


  // ---- readJson 的错误分支 ----
  {
    const broken = path.join(temporaryRoot, 'broken.json');
    await fs.writeFile(broken, '{oops', 'utf8');
    await assert.rejects(readJson(broken), /Invalid JSON/, '写坏的 JSON 要带原报错信息');
    // ENOENT 且无 fallback：原样抛。
    await assert.rejects(readJson(path.join(temporaryRoot, 'missing.json')), /ENOENT/);
    // atomicWriteJson 正常路径（mkdir + rename）。
    const nested = path.join(temporaryRoot, 'a', 'b', 'x.json');
    await atomicWriteJson(nested, { ok: true });
    assert.deepEqual(await readJson(nested), { ok: true });
    // resume 在空数据目录：waiting，不抛。
    const empty = path.join(temporaryRoot, 'empty');
    const fsMod = await import('node:fs/promises');
    await fsMod.mkdir(empty, { recursive: true });
    assert.deepEqual(await resumeAsk(empty, null), { status: 'waiting', askId: null });
  }

  } finally {
    const fs = await import('node:fs/promises');
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
}
