// 내용 데이터 자동 검사. 데이터를 바꿀 때마다 실행한다.
//   node scripts/check-data.js            → 오류가 있으면 실패, 재검사 대기는 경고
//   node scripts/check-data.js --strict   → 재검사 대기도 실패 (배포 전 필수)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeAnswer } from '../shared/grading.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data');
const STRICT = process.argv.includes('--strict');

const errors = [];
const warnings = [];
const err = (where, msg) => errors.push(`${where}: ${msg}`);
const warn = (where, msg) => warnings.push(`${where}: ${msg}`);

function readJson(file, fallback) {
  const p = path.join(DATA, file);
  if (!fs.existsSync(p)) {
    if (fallback !== undefined) return fallback;
    err(file, '파일 없음');
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    err(file, 'JSON 형식 오류 — ' + e.message);
    return fallback ?? null;
  }
}

const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const isUrl = (s) => {
  try { const u = new URL(s); return u.protocol === 'https:' || u.protocol === 'http:'; } catch { return false; }
};
const nonEmpty = (s) => typeof s === 'string' && s.trim().length > 0;

// ── 공통 목록 ─────────────────────────────────────────
const subjectsDoc = readJson('subjects.json');
const QTYPES = new Set(subjectsDoc?.questionTypes ?? []);
const FACT_STATUS = new Set(['verified', 'single', 'disputed', 'flagged']);
const RECHECK = new Set(['pending', 'passed', 'failed']);
const LEVELS = new Set(['기본', '심화']);

// ── 출처 ──────────────────────────────────────────────
const sources = new Map();
for (const s of readJson('sources.json', [])) {
  const w = `sources.json ${s.id ?? '(id 없음)'}`;
  if (!nonEmpty(s.id)) { err(w, 'id 없음'); continue; }
  if (sources.has(s.id)) err(w, 'id 중복');
  if (!nonEmpty(s.institution)) err(w, '기관(institution) 없음');
  if (!nonEmpty(s.title)) err(w, '제목 없음');
  if (!isUrl(s.url)) err(w, `url 형식 오류: ${s.url}`);
  if (!isDate(s.checkedAt)) err(w, '확인일(checkedAt) 없음 또는 형식 오류');
  sources.set(s.id, s);
}

// 영상 허용 채널
const channels = new Set((readJson('video-channels.json', { channels: [] }).channels ?? []).map((c) => c.key));

// ── 문제 유형별 검사 (모든 과목 공용) ─────────────────
function checkUnique(w, arr, label) {
  const seen = new Set();
  for (const x of arr) {
    const k = normalizeAnswer(typeof x === 'string' ? x : JSON.stringify(x));
    if (seen.has(k)) err(w, `${label} 중복: ${typeof x === 'string' ? x : JSON.stringify(x)}`);
    seen.add(k);
  }
}

function checkChoices(w, q, n) {
  if (!Array.isArray(q.choices) || q.choices.length !== n) { err(w, `보기는 ${n}개여야 함`); return; }
  if (q.choices.some((c) => !nonEmpty(c))) err(w, '빈 보기');
  checkUnique(w, q.choices, '보기');
  if (!Number.isInteger(q.answer) || q.answer < 1 || q.answer > n) err(w, `정답 번호는 1~${n} (지금: ${q.answer})`);
}

function checkAccept(w, q) {
  if (!nonEmpty(q.answer)) { err(w, 'answer 없음'); return; }
  if (!Array.isArray(q.accept) || q.accept.length === 0) { err(w, '인정 답안(accept) 없음'); return; }
  const acc = new Set(q.accept.map(normalizeAnswer));
  if (!acc.has(normalizeAnswer(q.answer))) err(w, `accept에 answer(${q.answer})가 없음`);
  checkUnique(w, q.accept, '인정 답안(정규화 후)');
}

function checkByType(w, q, type = q.type) {
  switch (type) {
    case 'ox':
      if (typeof q.answer !== 'boolean') err(w, 'ox 정답은 true/false');
      break;
    case 'mcq4': checkChoices(w, q, 4); break;
    case 'mcq5': checkChoices(w, q, 5); break;
    case 'mcq-set':
      if (!Array.isArray(q.items) || q.items.length < 3) err(w, 'mcq-set은 ㄱ·ㄴ·ㄷ 진술(items) 3개 이상');
      if (!Array.isArray(q.choices) || ![4, 5].includes(q.choices.length)) { err(w, 'mcq-set 보기는 4개 또는 5개'); break; }
      checkChoices(w, q, q.choices.length);
      break;
    case 'short': checkAccept(w, q); break;
    case 'blank':
      if (!nonEmpty(q.prompt) || !q.prompt.includes('___')) err(w, 'blank 문제는 prompt에 ___ 빈칸이 있어야 함');
      if (Array.isArray(q.choices)) checkChoices(w, q, q.choices.length);
      else checkAccept(w, q);
      break;
    case 'match':
      if (!Array.isArray(q.pairs) || q.pairs.length < 2) { err(w, 'match는 짝(pairs) 2개 이상'); break; }
      if (q.pairs.some((p) => !nonEmpty(p.left) || !nonEmpty(p.right))) err(w, '빈 짝');
      checkUnique(w, q.pairs.map((p) => p.left), '왼쪽 항목');
      break;
    case 'order':
      if (!Array.isArray(q.items) || q.items.length < 2) { err(w, 'order는 항목(items, 정답 순서) 2개 이상'); break; }
      checkUnique(w, q.items, '항목');
      break;
    case 'material':
      if (!q.material) err(w, 'material 문제는 자료(material)가 있어야 함');
      if (!q.format || q.format === 'material' || !QTYPES.has(q.format)) { err(w, 'material 문제는 format(안쪽 유형)이 필요'); break; }
      checkByType(w, q, q.format);
      break;
    case 'essay':
      if (!nonEmpty(q.answer)) err(w, '서술형 모범 답안(answer) 없음');
      if (!Array.isArray(q.keywords) || q.keywords.length === 0) err(w, '서술형 핵심어(keywords) 없음');
      break;
    default:
      err(w, `알 수 없는 유형: ${type}`);
  }
  if (q.material && q.material.image && !isUrl(q.material.image) && !fs.existsSync(path.join(ROOT, q.material.image))) {
    err(w, `자료 그림 파일 없음: ${q.material.image}`);
  }
  // 자료 그림 — docs/한국사_사진_이용확인표.md
  //   기관 사진: 출처(credit)에 기관·"공공누리 제N유형"·누리집
  //   직접 그린 그림: drawn: true + 자료 이름(caption)이 '그림:'으로 시작
  if (q.material && q.material.image) {
    const m = q.material;
    if (m.drawn) { if (!/^그림:/.test(m.caption || '')) err(w, "직접 그린 그림은 자료 이름(caption)이 '그림:'으로 시작해야 함"); }
    else if (!(nonEmpty(m.credit) && /공공누리 제\d유형/.test(m.credit))) err(w, '자료 사진에 출처(credit, "공공누리 제N유형" 포함)가 없음');
  }
}

// 문제가 쓰는 사실 검사
function checkFactRefs(w, refs, facts) {
  if (!Array.isArray(refs) || refs.length === 0) { err(w, '근거 사실(facts) 없음'); return; }
  for (const id of refs) {
    const f = facts.get(id);
    if (!f) { err(w, `없는 사실 ${id}`); continue; }
    if (f.status !== 'verified') err(w, `${id}는 ${f.status} 상태 — verified 사실만 문제에 쓸 수 있음`);
    else if (f.recheck !== 'passed') (STRICT ? err : warn)(w, `${id} 별도 재검사 ${f.recheck === 'failed' ? '실패' : '대기'}`);
  }
}

// ── 과목·장 ──────────────────────────────────────────
const counts = { facts: 0, questions: 0, family: 0, videos: 0 };

for (const subj of subjectsDoc?.subjects ?? []) {
  const chaptersFile = path.join(subj.id, 'chapters.json');
  if (!fs.existsSync(path.join(DATA, chaptersFile))) {
    if (subj.status === 'active') err(subj.id, 'chapters.json 없음');
    continue;
  }
  for (const ch of readJson(chaptersFile, [])) {
    const dir = `${subj.id}/${ch.dir}`;
    if (!fs.existsSync(path.join(DATA, dir))) {
      if (ch.status !== 'planned') err(dir, '장 폴더 없음');
      continue;
    }

    // 사실
    const facts = new Map();
    for (const f of readJson(path.join(dir, 'facts.json'), [])) {
      const w = `${dir}/facts ${f.id}`;
      if (facts.has(f.id)) err(w, 'id 중복');
      facts.set(f.id, f);
      if (f.chapter !== ch.chapter) err(w, `chapter 값(${f.chapter})이 장 번호(${ch.chapter})와 다름`);
      if (!nonEmpty(f.text)) err(w, '사실 문장 없음');
      if (!LEVELS.has(f.level)) err(w, `level 오류: ${f.level}`);
      if (!FACT_STATUS.has(f.status)) err(w, `status 오류: ${f.status}`);
      if (!RECHECK.has(f.recheck)) err(w, `recheck 오류: ${f.recheck}`);
      if (!isDate(f.checkedAt)) err(w, '확인일 없음');
      const insts = new Set();
      for (const sid of f.sources ?? []) {
        const s = sources.get(sid);
        if (!s) err(w, `없는 출처 ${sid}`);
        else insts.add(s.institution);
      }
      if (f.status === 'verified' && insts.size < 2) err(w, `verified인데 출처 기관이 ${insts.size}곳 (서로 다른 기관 2곳 이상 필요)`);
      if (f.status === 'single' && insts.size >= 2) warn(w, '출처 기관이 2곳 이상인데 single — verified로 올릴 수 있는지 확인');
      if (f.status !== 'verified' && !nonEmpty(f.note)) warn(w, `${f.status} 사실에 사유(note)가 없음`);
      // 핵심어(이야기 모드에서 색을 다르게 보여 줌): verified 사실만, 사실 문장에 그대로 들어 있어야 함
      if (f.keys !== undefined) {
        if (f.status !== 'verified') err(w, '핵심어(keys)는 verified 사실에만');
        if (!Array.isArray(f.keys) || f.keys.length === 0 || f.keys.length > 3) err(w, '핵심어(keys)는 1~3개');
        else for (const k of f.keys) if (!nonEmpty(k) || !f.text.includes(k)) err(w, `핵심어 '${k}'가 사실 문장에 없음`);
      }
      counts.facts++;
    }

    // 시험형 문제
    const qids = new Set();
    for (const q of readJson(path.join(dir, 'questions.json'), [])) {
      const w = `${dir}/questions ${q.id}`;
      if (qids.has(q.id)) err(w, 'id 중복');
      qids.add(q.id);
      if (!nonEmpty(q.prompt)) err(w, '문제(prompt) 없음');
      if (!nonEmpty(q.explain)) warn(w, '해설(explain) 없음');
      checkFactRefs(w, q.facts, facts);
      checkByType(w, q);
      counts.questions++;
    }

    // 가족 퀴즈
    const kids = new Set();
    for (const k of readJson(path.join(dir, 'family.json'), [])) {
      const w = `${dir}/family ${k.id}`;
      if (kids.has(k.id)) err(w, 'id 중복');
      kids.add(k.id);
      checkFactRefs(w, k.facts, facts);
      if (k.stage === 'basic') {
        if (k.points !== 100) err(w, '기본 문제는 100점');
        if (!nonEmpty(k.prompt)) err(w, '문제 없음');
        checkByType(w, k);
      } else if (k.stage === 'chain') {
        if (!Array.isArray(k.hints) || k.hints.length !== 3 || k.hints.some((h) => !nonEmpty(h))) err(w, '연상 문제는 힌트 3개');
        if (JSON.stringify(k.points) !== '[300,200,100]') err(w, '연상 문제 점수는 [300,200,100]');
        checkByType(w, k);
      } else if (k.stage === 'master') {
        if (!nonEmpty(k.prompt)) err(w, '문제 없음');
        checkByType(w, k);
      } else {
        err(w, `stage 오류: ${k.stage}`);
      }
      counts.family++;
    }

    // 스토리
    const story = readJson(path.join(dir, 'story.json'), null);
    if (story) {
      const people = new Set((story.people ?? []).map((p) => p.id));
      for (const p of story.people ?? []) for (const id of p.facts ?? []) {
        if (!facts.has(id)) err(`${dir}/story ${p.id}`, `없는 사실 ${id}`);
        else if (facts.get(id).status !== 'verified') err(`${dir}/story ${p.id}`, `인물 카드가 ${facts.get(id).status} 사실 ${id}를 씀`);
      }
      for (const sc of story.scenes ?? []) {
        const w = `${dir}/story ${sc.id}`;
        for (const id of sc.facts ?? []) if (!facts.has(id)) err(w, `없는 사실 ${id}`);
        for (const id of sc.questions ?? []) if (!qids.has(id)) err(w, `없는 문제 ${id}`);
        for (const id of sc.people ?? []) if (!people.has(id)) err(w, `없는 인물 ${id}`);
      }
    }

    // 장면 대본 (scripts/<장면ID>.json) — 대사·퀘스트·유물은 verified 사실만, 상황 대사는 setting: true
    const scriptDir = path.join(DATA, dir, 'scripts');
    if (fs.existsSync(scriptDir)) {
      for (const file of fs.readdirSync(scriptDir).filter((f) => f.endsWith('.json'))) {
        const sc = readJson(path.join(dir, 'scripts', file), null);
        if (!sc) continue;
        const w = `${dir}/scripts/${file}`;
        const cast = new Set(Object.keys(sc.cast ?? {}));
        if (story && !(story.scenes ?? []).some((s) => s.id === sc.scene)) err(w, `story.json에 없는 장면 ${sc.scene}`);
        const checkLine = (where, l) => {
          if (!l) return;
          if (!cast.has(l.who)) err(w, `${where}: 등장인물(cast)에 없는 화자 ${l.who}`);
          if (!nonEmpty(l.text)) err(w, `${where}: 대사 없음`);
          const fs_ = l.facts ?? [];
          if (fs_.length === 0 && l.setting !== true) err(w, `${where}: 근거 사실이 없으면 setting: true 표시 필요`);
          for (const id of fs_) {
            const f = facts.get(id);
            if (!f) err(w, `${where}: 없는 사실 ${id}`);
            else if (f.status !== 'verified') err(w, `${where}: ${id}는 ${f.status} — 대본에는 verified 사실만`);
            else if (f.recheck !== 'passed') (STRICT ? err : warn)(w, `${where}: ${id} 재검사 대기`);
          }
        };
        const ex = sc.explore ?? {};
        checkLine('explore.intro', ex.intro);
        checkLine('explore.allSeen', ex.allSeen);
        if (ex.meet && !cast.has(ex.meet.who)) err(w, `explore.meet.who(${ex.meet.who})가 cast에 없음`);
        for (const [k, c] of Object.entries(sc.cast ?? {})) if (!nonEmpty(c.name) || !nonEmpty(c.art)) err(w, `cast.${k}: name·art 필요`);
        for (const s of [...(ex.spots ?? []), ...(ex.hidden ?? [])]) {
          if (!(s.x >= 0 && s.x <= 100 && s.y >= 0 && s.y <= 100)) err(w, `${s.id}: 좌표는 0~100(%)`);
          checkLine(s.id, s.line);
        }
        (sc.dialogue ?? []).forEach((l, i) => checkLine(`dialogue[${i}]`, l));
        for (const t of sc.quest?.tasks ?? []) {
          [].concat(t.ask ?? []).forEach((l, i) => checkLine(`${t.id}.ask[${i}]`, l)); checkLine(`${t.id}.done`, t.done);
          if (t.kind === 'choose') {
            if ((t.options ?? []).filter((o) => o.ok).length !== 1) err(w, `${t.id}: 정답 보기는 1개`);
            for (const o of t.options ?? []) if (!o.ok) checkLine(`${t.id}.${o.text}`, o.reply);
          } else if (t.kind === 'tap') {
            if (!Array.isArray(t.targets) || t.targets.length !== t.goal) err(w, `${t.id}: targets 개수와 goal이 다름`);
          } else if (t.kind === 'repeat') {
            if (!(t.goal > 0) || !nonEmpty(t.button)) err(w, `${t.id}: goal·button 필요`);
          } else if (t.kind === 'walk') {
            if (!Array.isArray(t.points) || t.points.length === 0) err(w, `${t.id}: points 필요`);
            (t.points ?? []).forEach((pt, i) => {
              if (!(pt.x >= 0 && pt.x <= 100 && pt.y >= 0 && pt.y <= 100)) err(w, `${t.id}.points[${i}]: 좌표는 0~100(%)`);
              if (!nonEmpty(pt.label)) err(w, `${t.id}.points[${i}]: label 필요`);
              checkLine(`${t.id}.points[${i}]`, pt.line);
            });
          } else if (t.kind === 'match') {
            checkFactRefs(`${w} ${t.id}`, t.facts, facts);
            if (!Array.isArray(t.pairs) || t.pairs.length < 2) err(w, `${t.id}: 짝 2개 이상`);
            else { checkUnique(`${w} ${t.id}`, t.pairs.map((x) => x.left), '왼쪽'); checkUnique(`${w} ${t.id}`, t.pairs.map((x) => x.right), '오른쪽'); }
          } else err(w, `${t.id}: 알 수 없는 퀘스트 종류 ${t.kind}`);
        }
        (sc.quest?.finish ?? []).forEach((l, i) => checkLine(`finish[${i}]`, l));
        for (const r of sc.recall ?? []) {
          const rw = `recall ${r.id}`;
          checkFactRefs(`${w} ${rw}`, r.facts, facts);
          if (r.kind === 'blank' || r.kind === 'who') {
            if (r.kind === 'blank' && !String(r.text).includes('___')) err(w, `${rw}: 빈칸(___) 없음`);
            if (r.kind === 'who') for (const c of r.choices ?? []) if (!cast.has(c)) err(w, `${rw}: cast에 없는 인물 ${c}`);
            if (!Array.isArray(r.choices) || r.choices.length < 2) err(w, `${rw}: 보기 2개 이상`);
            else { checkUnique(`${w} ${rw}`, r.choices, '보기'); if (!(r.answer >= 1 && r.answer <= r.choices.length)) err(w, `${rw}: 정답 번호 범위`); }
          } else if (r.kind === 'order') {
            if (!Array.isArray(r.items) || r.items.length < 3) err(w, `${rw}: 순서 항목 3개 이상`);
            else checkUnique(`${w} ${rw}`, r.items, '항목');
          } else err(w, `${rw}: 알 수 없는 종류 ${r.kind}`);
        }
        for (const id of sc.questions ?? []) if (!qids.has(id)) err(w, `없는 문제 ${id}`);
        counts.scripts = (counts.scripts ?? 0) + 1;
      }
    }

    // 보스전 대사 — 대본과 같은 규칙
    const boss = readJson(path.join(dir, 'boss.json'), null);
    if (boss) {
      const w = `${dir}/boss`, cast = new Set(Object.keys(boss.cast ?? {}));
      const bl = (where, l) => {
        if (!l) return;
        if (!cast.has(l.who)) err(w, `${where}: cast에 없는 화자 ${l.who}`);
        const fs_ = l.facts ?? [];
        if (!fs_.length && l.setting !== true) err(w, `${where}: 근거 사실이 없으면 setting: true 필요`);
        for (const id of fs_) { const f = facts.get(id); if (!f) err(w, `${where}: 없는 사실 ${id}`); else if (f.status !== 'verified') err(w, `${where}: ${id}는 ${f.status}`); }
      };
      for (const k of ['intro', 'hold', 'fall']) (boss[k] ?? []).forEach((l, i) => bl(`${k}[${i}]`, l));
      checkFactRefs(`${w} why`, boss.why?.facts, facts);
      if ((boss.why?.options ?? []).filter((o) => o.ok).length !== 1) err(w, 'why: 정답 보기는 1개');
      for (const o of boss.why?.options ?? []) if (!o.ok) bl(`why.${o.text}`, o.reply);
      bl('why.done', boss.why?.done);
    }

    // 미니게임 카드 (받아먹기 등) — 카드 문장도 verified 사실만
    const mg = readJson(path.join(dir, 'minigame.json'), null);
    if (mg) {
      for (const [ri, r] of (mg.rounds ?? []).entries()) {
        if (!Array.isArray(r.cards) || r.cards.length < 3) err(`${dir}/minigame`, `rounds[${ri}]: 카드 3장 이상`);
        else checkUnique(`${dir}/minigame rounds[${ri}]`, r.cards.map((c) => c.text), '카드');
        for (const [ci, c] of (r.cards ?? []).entries()) {
          if (!nonEmpty(c.text)) err(`${dir}/minigame`, `rounds[${ri}].cards[${ci}]: 문장 없음`);
          checkFactRefs(`${dir}/minigame rounds[${ri}].cards[${ci}]`, c.facts, facts);
        }
      }
    }

    // 학습 주간·하루 몫 (docs/한국사_러너게임_기획.md 13장)
    const sched = readJson(path.join(dir, 'schedule.json'), null);
    if (sched) {
      const w = `${dir}/schedule`, sceneIds = (story?.scenes ?? []).map((x) => x.id);
      if (!isDate(sched.start) || new Date(sched.start + 'T00:00:00').getDay() !== 1) err(w, 'start는 월요일 날짜(YYYY-MM-DD)');
      const DAYS = ['월', '화', '수', '목', '금', '토', '일'];
      if (!Array.isArray(sched.studyDays) || !sched.studyDays.length || sched.studyDays.some((d) => !DAYS.includes(d))) err(w, `studyDays는 ${DAYS.join('·')} 중에서`);
      const listed = (sched.weeks ?? []).flat();
      for (const id of sceneIds) if (listed.filter((x) => x === id).length !== 1) err(w, `장면 ${id}가 weeks에 한 번만 있어야 함`);
      for (const x of listed) if (x !== 'boss' && !/^review:\d+$/.test(x) && !sceneIds.includes(x)) err(w, `weeks에 없는 장면 ${x}`);
      if (listed.filter((x) => x === 'boss').length !== 1 || sceneIds.some((id) => listed.indexOf(id) > listed.indexOf('boss'))) err(w, "weeks에 'boss' 한 번, 모든 장면 뒤에");
      // 총복습: weeks의 review:1..N과 reviews가 짝이 맞고, 모든 장면을 한 번씩, 하루 6문제 이상
      const rv = sched.reviews ?? [], after = listed.slice(listed.indexOf('boss') + 1);
      if (JSON.stringify(after) !== JSON.stringify(rv.map((_, i) => `review:${i + 1}`))) err(w, 'boss 뒤에는 review:1부터 reviews 개수만큼 차례대로');
      if (rv.length && JSON.stringify(rv.flatMap((x) => x.scenes)) !== JSON.stringify(sceneIds)) err(w, 'reviews에는 모든 장면이 한 번씩 차례대로');
      rv.forEach((x, i) => {
        if (!nonEmpty(x.title)) err(w, `reviews ${i + 1}: 제목(title) 없음`);
        const n = (x.scenes ?? []).reduce((a, id) => a + readJson(path.join(dir, 'scripts', `${id}.json`), { recall: [] }).recall.filter((r) => r.kind !== 'order').length + ((story?.scenes ?? []).find((s) => s.id === id)?.questions ?? []).length, 0);
        if (n < 6) err(w, `reviews ${i + 1}: 문제 ${n}개(6개 이상)`);
      });
      if ((sched.weeks ?? []).some((a) => a.reduce((n, x) => n + (sceneIds.includes(x) ? 2 : 1), 0) > (sched.studyDays ?? []).length)) err(w, '한 주 몫이 공부 날보다 많음');
      for (const k of ['recap', 'runsAfterMission', 'maxRunsPerDay']) if (!Number.isInteger(sched[k]) || sched[k] < 0) err(w, `${k}는 0 이상 정수`);
      if (sched.runsAfterMission > sched.maxRunsPerDay) err(w, 'runsAfterMission이 maxRunsPerDay보다 큼');
      const r = sched.read ?? {};
      if (!(r.perChar > 0 && r.min >= 0 && r.max >= r.min)) err(w, 'read: perChar > 0, 0 ≤ min ≤ max');
    }

    // 러너 '해치의 시간 달리기' (docs/한국사_러너게임_기획.md 2·3장)
    //   시대의 문: 짧은 한 줄 문제 + 보기 3개(3줄, 각 6글자 이하) + verified 근거
    //   시간 혼란 물건: 그 시대 구간에 없던 물건 + 해치 한 줄 + verified 근거
    //   facts의 사실은 모두 어떤 장면에 들어 있어야 함(앱은 그 장면을 끝냈을 때만 냄)
    const runner = readJson(path.join(dir, 'runner.json'), null);
    if (runner) {
      const inScene = new Set((story?.scenes ?? []).flatMap((s) => s.facts ?? []));
      const ERAS = new Set(['paleolithic', 'neolithic', 'bronze', 'gojoseon']);
      const len = (s) => [...String(s).replace(/\s/g, '')].length;
      const sceneCheck = (w, refs) => { for (const id of refs ?? []) if (facts.has(id) && !inScene.has(id)) err(w, `${id}가 어느 장면에도 없음 — 문제가 영영 안 나옴`); };
      checkUnique(`${dir}/runner gates`, (runner.gates ?? []).map((g) => g.id), 'id');
      const gateList = (runner.gates ?? []).flatMap((g) => g.turn ? [g, { ...g, clues: undefined, pic: undefined, later: undefined, ...g.turn, id: `${g.id}(다시 물을 때)`, turn: undefined, isTurn: true }] : [g]);
      for (const g of gateList) {
        const w = `${dir}/runner ${g.id}`;
        if (!nonEmpty(g.q)) err(w, '문제(q) 없음');
        else if ([...g.q].length > 22) err(w, `문제가 너무 김(${[...g.q].length}자, 22자 이하 한 줄)`);
        if (!Array.isArray(g.choices) || g.choices.length !== 3) err(w, '보기는 3개(3줄)');
        else {
          checkUnique(w, g.choices, '보기');
          for (const c of g.choices) if (!nonEmpty(c) || len(c) < (g.lv ? 2 : 1) || len(c) > 6) err(w, `보기 '${c}'는 ${g.lv ? 2 : 1}~6글자(띄어쓰기 빼고)`);
          if (!Number.isInteger(g.answer) || g.answer < 1 || g.answer > 3) err(w, '정답(answer)은 1~3');
        }
        if (!nonEmpty(g.explain)) err(w, '해설(explain) 없음');
        checkFactRefs(w, g.facts, facts); sceneCheck(w, g.facts);
        const G = (runner.stages ?? []).find((s) => s.id === g.stage);
        if (!G) err(w, `없는 시대(stage) ${g.stage}`);
        else if (G.core.length && !g.lv && !G.core.includes(g.facts?.[0])) err(w, `facts 맨 앞(${g.facts?.[0]})은 ${G.short}의 핵심 사실이어야 함(마스터 계산)`);
        if (g.clues && (g.clues.length < 2 || g.clues.length > 3 || g.clues.some((c) => !nonEmpty(c) || len(c) > 9))) err(w, '단서(clues)는 2~3개, 각 9글자 이하');
        if (g.pic && !g.pic.icon && !(nonEmpty(g.pic.src) && fs.existsSync(g.pic.src) && nonEmpty(g.pic.credit))) err(w, '그림(pic)은 icon 또는 있는 파일 src + 출처 credit');
        // 틀린 보기: 장난스러운 것은 1레벨에 1개까지. 다음 시대 것(later)은 근거가 verified이고 해설에 그 시대를 한 줄
        const joke = /떡볶이|아이스크림|아파트|텔레비전|가스레인지|냉장고|독도|한라산|공룡|펭귄|학교|버스|배달|택배|자동차|자전거|전화|전등|시장|가게|로봇|총으로|기와집|기와지붕|크레파스|나침반|망원경|유리컵|오늘날/;
        if (g.lv) { const n = (g.choices ?? []).filter((c) => joke.test(c)).length; if (n > (g.lv === 1 ? 1 : 0)) err(w, `장난스러운 보기 ${n}개(1레벨 1개까지, 2·3레벨 0개)`); }
        if (g.later) {
          checkFactRefs(w, g.later, facts);
          const next = { paleolithic: '신석기', neolithic: '청동기', bronze: '철기' }[g.stage];
          if (g.later.length !== 1 || !(facts.get(g.later[0])?.era ?? '').startsWith(next)) err(w, `later는 ${next} 시대 사실 1개`);
          if (!g.explain.includes(next)) err(w, `해설에 '${next}' 한 줄 필요`);
        }
        // 자료마다 다른 연도는 묻지 않음
        if (['bronze', 'gojoseon', 'time'].includes(g.stage) && /기원전|\d{3,4}\s*년/.test([g.q, ...(g.choices ?? []), ...(g.clues ?? [])].join(' '))) err(w, '연도를 묻지 않음');
        if (g.lv && !g.isTurn && !g.turn) err(w, '틀린 다음 날 바꿔 물을 말(turn) 필요');
        if (!g.isTurn) counts.runner = (counts.runner ?? 0) + 1;
      }
      checkUnique(`${dir}/runner odd`, (runner.odd ?? []).map((o) => o.id), 'id');
      for (const o of runner.odd ?? []) {
        const w = `${dir}/runner ${o.id}`;
        if (!nonEmpty(o.name) || !nonEmpty(o.line) || !nonEmpty(o.icon)) err(w, '이름(name)·해치 한 줄(line)·모양(icon) 필요');
        if (!Array.isArray(o.eras) || o.eras.length === 0 || o.eras.some((e) => !ERAS.has(e))) err(w, `나오는 구간(eras)은 ${[...ERAS].join('·')} 중에서`);
        if (o.modern === true) { if (o.facts?.length) err(w, '오늘날 물건(modern)은 facts를 비움'); } // 역사 내용을 말하지 않는 오늘날 물건
        else { checkFactRefs(w, o.facts, facts); sceneCheck(w, o.facts); }
      }
      // 시대별 스테이지(16장): 첫 장면의 첫째 날 몫만 끝내도 5문제·모든 핵심 사실이 나와야 하고,
      // 문제에 쓰는 사실은 그 장면의 첫째 날에 꼭 지나가는 대사(탐험 첫말·대화·퀘스트)에 있어야 함
      const R = runner.run ?? {}, stages = runner.stages ?? [];
      if (!(R.pass > 0 && R.pass <= R.gates) || R.levels?.length !== 3) err(`${dir}/runner run`, 'gates ≥ pass > 0, levels 3개');
      const day1 = {};
      for (const s of story?.scenes ?? []) {
        const sc = readJson(path.join(dir, 'scripts', `${s.id}.json`), {}), got = new Set();
        const walk = (o) => { if (o && typeof o === 'object') { if (Array.isArray(o.facts) && o.text) o.facts.forEach((x) => got.add(x)); if (!('reply' in o)) Object.values(o).forEach(walk); } };
        walk([sc.explore?.intro, sc.dialogue, sc.quest]);
        day1[s.id] = { facts: s.facts, got };
      }
      const table = [];
      stages.forEach((S, i) => {
        const w = `${dir}/runner stages.${S.id}`, all = (runner.gates ?? []).filter((g) => g.stage === S.id);
        if (S.ready) {
          const time = S.id === 'time', upTo = stages.slice(0, i).flatMap((x) => x.scenes);
          const seen = time ? upTo : [...upTo, S.scenes[0]], seenAll = [...upTo, ...S.scenes], known = new Set(seen.flatMap((id) => day1[id]?.facts ?? []));
          const first = all.filter((g) => g.facts.every((id) => known.has(id)));
          if (first.length < R.gates * 2) err(w, `열리는 날 낼 수 있는 문제 ${first.length}개(${R.gates * 2}개 이상)`);
          // 레벨마다 그 레벨에만 나오는 문제 8개 이상, 물음+단서+정답이 겹치지 않게, 3레벨에 핵심 사실이 모두(마스터를 끝낼 수 있게)
          const byLv = (list) => [1, 2, 3].map((n) => list.filter((g) => g.lv === n)), lvN = byLv(all);
          lvN.forEach((a, n) => { if (a.length < 8) err(w, `${n + 1}레벨 문제 ${a.length}개(8개 이상)`); });
          // 여러 장면으로 된 시대는 첫 장면만 배운 날에도 1레벨 8개, 2·3레벨 5개 이상
          byLv(first).forEach((a, n) => { if (a.length < (n ? 5 : 8)) err(w, `열리는 날 ${n + 1}레벨 문제 ${a.length}개`); });
          if (all.some((g) => ![1, 2, 3].includes(g.lv))) err(w, '레벨(lv 1~3)이 없는 문제');
          checkUnique(w, all.map((g) => `${g.q}|${(g.clues ?? []).join()}|${g.pic?.src ?? g.pic?.icon ?? ''}`), '문제');
          for (const id of S.core) if (!lvN[2].some((g) => g.facts[0] === id)) err(w, `${id}: 3레벨 문제가 없음`);
          for (const id of S.core) {
            if (S.scenes.length === 1 && first.filter((g) => g.facts[0] === id).length < 2) err(w, `${id}: 열리는 날 문제가 2개보다 적음`);
            if (!S.scenes.some((x) => day1[x]?.got.has(id))) err(w, `${id}: 첫째 날 대사에 없음`);
          }
          for (const id of new Set(all.flatMap((g) => g.facts))) if (!seenAll.some((x) => day1[x]?.got.has(id))) err(w, `${id}: 첫째 날 대사에 없는데 문제에 나옴`);
          if (!time && !(runner.odd ?? []).some((o) => o.eras.includes(S.id) && (o.facts ?? []).every((id) => known.has(id)))) err(w, '열리는 날 나올 시간 혼란 물건이 없음');
          if (time ? !(S.openWeek >= 1 && S.goals?.length === 3 && runner.chapterNote?.items?.length) : !S.obstacles?.length || !S.note?.length) err(w, '장애물(obstacles)·노트(note) 필요');
          table.push(`${S.short} ${lvN.map((a) => a.length).join('+')}(열리는 날 ${first.length})`);
        } else table.push(`${S.short} ${all.length}(준비 중)`);
      });
      if (table.length) counts.stageTable = table.join(' · ');
    }

    // 영상
    for (const v of readJson(path.join(dir, 'videos.json'), [])) {
      const w = `${dir}/videos ${v.id}`;
      if (!/^[A-Za-z0-9_-]{11}$/.test(v.youtubeId ?? '')) err(w, 'youtubeId 형식 오류');
      if (!channels.has(v.channel)) err(w, `허용 목록에 없는 채널: ${v.channel}`);
      if (!Number.isFinite(v.seconds) || v.seconds <= 0) err(w, '영상 길이(seconds) 없음');
      else if (v.seconds > 600) warn(w, '10분 넘는 영상');
      if (!isDate(v.checkedAt)) err(w, '확인일 없음');
      for (const id of v.facts ?? []) if (!facts.has(id)) err(w, `없는 사실 ${id}`);
      counts.videos++;
    }
  }
}

// ── 자기주도 과학·사회 (docs/과학_자기주도_기획.md 7~9장) ──────────
//   단원 목록 data/science/units.json, 진도 data/science/g4/schedule.json,
//   단원 폴더마다 facts·lessons·questions·wrapup.json
for (const SUBDIR of ['science', 'social', 'korean']) {
  if (!fs.existsSync(path.join(DATA, SUBDIR, 'units.json'))) continue;
  const unitsDoc = readJson(`${SUBDIR}/units.json`, null);
  const units = unitsDoc?.units ?? [];
  const unitIds = new Set();
  const BASIC = new Set(subjectsDoc?.modes?.basic?.types ?? []);
  const KINDS = new Set(['왜?', '만약에?', '생활 연결', '궁금한 것']);
  for (const u of units) {
    const w = `${SUBDIR}/units ${u.id}`;
    if (unitIds.has(u.id)) err(w, 'id 중복');
    unitIds.add(u.id);
    if (!nonEmpty(u.name)) err(w, '단원 이름 없음');
    for (const s of u.standards ?? []) if (!/^\d(과|사|국)\d{2}-\d{2}$/.test(s.code ?? '') || !nonEmpty(s.text)) err(w, `성취기준 형식 오류: ${s.code}`);
    if (u.status !== 'ready') continue;
    const dir = `${SUBDIR}/${u.dir}`;
    if (!fs.existsSync(path.join(DATA, dir))) { err(w, '단원 폴더 없음'); continue; }

    // 사실표: 한국사와 같은 규칙(verified = 서로 다른 기관 2곳, 별도 재검사)
    const facts = new Map();
    for (const f of readJson(path.join(dir, 'facts.json'), [])) {
      const fw = `${dir}/facts ${f.id}`;
      if (facts.has(f.id)) err(fw, 'id 중복');
      facts.set(f.id, f);
      if (f.unit !== u.id) err(fw, `unit 값(${f.unit})이 단원(${u.id})과 다름`);
      if (!nonEmpty(f.text)) err(fw, '사실 문장 없음');
      if (!LEVELS.has(f.level)) err(fw, `level 오류: ${f.level}`);
      if (!FACT_STATUS.has(f.status)) err(fw, `status 오류: ${f.status}`);
      if (!RECHECK.has(f.recheck)) err(fw, `recheck 오류: ${f.recheck}`);
      if (!isDate(f.checkedAt)) err(fw, '확인일 없음');
      const insts = new Set();
      for (const sid of f.sources ?? []) { const s = sources.get(sid); if (!s) err(fw, `없는 출처 ${sid}`); else insts.add(s.institution); }
      // 국어: 낱말 뜻·맞춤법은 국립국어원(표준국어대사전·한글 맞춤법) 한 곳으로 인정(12/23 혜미 결정)
      if (f.status === 'verified' && insts.size < 2 && !(SUBDIR === 'korean' && insts.has('nikl'))) err(fw, `verified인데 출처 기관이 ${insts.size}곳 (서로 다른 기관 2곳 이상 필요)`);
      if (f.keys !== undefined) {
        if (!Array.isArray(f.keys) || f.keys.length === 0 || f.keys.length > 3) err(fw, '핵심어(keys)는 1~3개');
        else for (const k of f.keys) if (!f.text.includes(k)) err(fw, `핵심어 '${k}'가 사실 문장에 없음`);
      }
      counts.facts++;
    }

    // 차례: 용어 2~3개(설명·예·그림·근거), 생각 질문 1개
    const L = readJson(path.join(dir, 'lessons.json'), { lessons: [] });
    const firstLesson = new Map(); // 사실이 처음 나오는 차례
    (L.lessons ?? []).forEach((l, i) => {
      const lw = `${dir}/lessons ${l.no}`;
      if (l.no !== i + 1) err(lw, '차례 번호는 1부터 차례대로');
      if (!nonEmpty(l.title)) err(lw, '제목 없음');
      const codes = new Set((u.standards ?? []).map((s) => s.code));
      for (const c of l.standards ?? []) if (!codes.has(c)) err(lw, `단원에 없는 성취기준 ${c}`);
      if (!Array.isArray(l.terms) || l.terms.length < 2 || l.terms.length > 3) err(lw, '용어는 2~3개');
      for (const t of l.terms ?? []) {
        const tw = `${lw} '${t.term}'`;
        if (!nonEmpty(t.term) || !nonEmpty(t.explain) || !nonEmpty(t.example)) err(tw, '용어·설명·예 중 빈 것');
        if ((t.explain.match(/[.?!]/g) ?? []).length > 2) err(tw, '설명은 1~2문장');
        if (!nonEmpty(t.fig)) err(tw, '그림 id(fig) 없음');
        checkFactRefs(tw, t.facts, facts);
        for (const id of t.facts ?? []) if (!firstLesson.has(id)) firstLesson.set(id, l.no);
        if (t.keys !== undefined && (!Array.isArray(t.keys) || !t.keys.length || t.keys.some((k) => !nonEmpty(k) || !t.explain.includes(k)))) err(tw, '직접 정한 핵심어(keys)가 설명에 없음');
        // 핵심어 노란 표시: 설명에 근거 사실의 핵심어가 하나 이상 들어 있어야 함
        if (nonEmpty(t.explain) && !(t.facts ?? []).some((id) => (facts.get(id)?.keys ?? []).some((k) => t.explain.includes(k)))) err(tw, '설명에 노란 표시될 핵심어가 없음(근거 사실 keys 중 하나를 설명에 넣기)');
      }
      // 국어: 읽기 글과 짐작 카드
      if (l.passage && (!nonEmpty(l.passage.title) || !Array.isArray(l.passage.text) || l.passage.text.length < 5 || l.passage.text.some((s) => !nonEmpty(s)))) err(lw, '읽기 글(passage)은 제목과 5문장 이상');
      for (const t of l.terms ?? []) if (t.guess && !['ask', 'word', 'answer'].every((k) => nonEmpty(t.guess[k]))) err(`${lw} '${t.term}'`, '짐작 카드(guess)는 ask·word·answer 필요');
      // 노트 틀(note): 국어는 꼭 있어야 함 — 방법 이름의 뜻 쓰기 대신 배운 낱말로 직접 해 보는 칸(기획 5-1)
      if (SUBDIR === 'korean' && !l.note) err(lw, '국어는 노트 틀(note)이 필요');
      if (l.note) {
        const n = l.note, cols = Array.isArray(n.cols) ? n.cols : [], rows = Array.isArray(n.rows) ? n.rows : [];
        if (!nonEmpty(n.hint)) err(lw, '노트 틀 안내 문장(hint) 없음');
        if (cols.length < 2 || cols.length > 3 || cols.some((c) => !nonEmpty(c))) err(lw, '노트 틀 칸(cols)은 2~3개');
        if (!rows.length || rows.some((r) => !Array.isArray(r) || r.length !== cols.length || !nonEmpty(r[0]))) err(lw, '노트 틀 줄(rows)은 칸 수가 같고 첫 칸이 차 있어야 함');
        else for (const r of rows) if ((l.terms ?? []).some((t) => t.term === r[0])) err(lw, `노트 첫 칸 '${r[0]}'이 용어 이름 그대로임(배운 낱말로 해 보는 칸으로)`);
        if (!Array.isArray(n.wide) || n.wide.some((x) => !nonEmpty(x))) err(lw, '노트 틀 넓은 칸(wide) 오류');
      }
      if (!l.think || !KINDS.has(l.think.kind) || !nonEmpty(l.think.text)) err(lw, `생각 질문(think) 종류는 ${[...KINDS].join('·')}`);
      else if (l.think.facts) checkFactRefs(`${lw} 생각 질문`, l.think.facts, facts);
    });
    const nLessons = (L.lessons ?? []).length;

    // 확인 문제: 기초 개념 유형만, 아직 안 연 차례의 사실은 쓰지 않음
    const qids = new Set();
    const checkQ = (qw, q, lesson) => {
      if (qids.has(q.id)) err(qw, 'id 중복');
      qids.add(q.id);
      if (!BASIC.has(q.type)) err(qw, `기초 개념 유형(${[...BASIC].join('·')})만`);
      if (!nonEmpty(q.prompt)) err(qw, '문제(prompt) 없음');
      if (!nonEmpty(q.explain)) warn(qw, '해설(explain) 없음');
      checkFactRefs(qw, q.facts, facts);
      for (const id of q.facts ?? []) {
        if (!firstLesson.has(id)) err(qw, `${id}는 어느 차례에서도 배우지 않음`);
        else if (firstLesson.get(id) > lesson) err(qw, `${id}는 ${firstLesson.get(id)}번째 차례에서 배움 — ${lesson}번째 차례 문제로 못 냄`);
      }
      checkByType(qw, q);
      counts.questions++;
    };
    for (const q of readJson(path.join(dir, 'questions.json'), [])) {
      const qw = `${dir}/questions ${q.id}`;
      if (!Number.isInteger(q.lesson) || q.lesson < 1 || q.lesson > nLessons) err(qw, `lesson은 1~${nLessons}`);
      checkQ(qw, q, q.lesson);
    }

    // 단원 마무리: 생각이 바뀐 것, 연결 그림 용어 5~8개, 단원 문제 5개
    const W = readJson(path.join(dir, 'wrapup.json'), null);
    if (!W) err(dir, 'wrapup.json 없음');
    else {
      if (!nonEmpty(W.changed)) err(`${dir}/wrapup`, '생각이 바뀐 것(changed) 없음');
      const mt = W.map?.terms ?? [];
      if (mt.length < 5 || mt.length > 8) err(`${dir}/wrapup`, '연결 그림 용어는 5~8개');
      checkUnique(`${dir}/wrapup`, mt, '연결 그림 용어');
      if ((W.questions ?? []).length !== 5) err(`${dir}/wrapup`, '단원 확인 문제는 5개');
      for (const q of W.questions ?? []) checkQ(`${dir}/wrapup ${q.id}`, q, nLessons);
    }
  }

  // 학기 총정리: 새 문제 20개, 단원마다 고르게, 단원 문제와 같은 문제 금지
  const plain = (s) => String(s ?? '').replace(/[\s.,?!'"·_]/g, '');
  const unitQs = [];
  for (const u of units.filter((x) => x.status === 'ready')) for (const q of [...readJson(`${SUBDIR}/${u.dir}/questions.json`, []), ...(readJson(`${SUBDIR}/${u.dir}/wrapup.json`, {}).questions ?? [])]) unitQs.push(q);
  for (const r of unitsDoc?.reviews ?? []) {
    const w = `${SUBDIR}/${r.dir}/review`;
    const R = readJson(`${SUBDIR}/${r.dir}/review.json`, null);
    if (!R) { err(w, 'review.json 없음'); continue; }
    if (R.id !== r.id) err(w, `id가 units.json(${r.id})과 다름`);
    if (!nonEmpty(R.memory)) err(w, '노트에 쓸 것(memory) 없음');
    const want = units.filter((u) => u.grade === r.grade && u.term === r.term).map((u) => u.id);
    if (want.join() !== (r.units ?? []).join()) err(w, `단원 목록은 그 학기 단원 전부여야 함: ${want.join(', ')}`);
    const RQ = R.questions ?? [];
    if (RQ.length !== 20) err(w, `새 문제는 20개 (지금 ${RQ.length}개)`);
    checkUnique(w, [...RQ, ...unitQs].map((q) => q.id), '문제 id');
    checkUnique(w, RQ.map((q) => plain(q.prompt)), '문제');
    const n = (r.units ?? []).map((id) => RQ.filter((q) => q.unit === id).length);
    if (Math.max(...n) - Math.min(...n) > 1) err(w, `단원마다 고르게: ${n.join('·')}`);
    const FU = new Map((r.units ?? []).map((id) => [id, new Map(readJson(`${SUBDIR}/${units.find((u) => u.id === id)?.dir}/facts.json`, []).map((f) => [f.id, f]))]));
    for (const q of RQ) {
      const qw = `${w} ${q.id}`;
      if (!FU.has(q.unit)) { err(qw, `없는 단원 ${q.unit}`); continue; }
      if (!BASIC.has(q.type)) err(qw, `기초 개념 유형(${[...BASIC].join('·')})만`);
      if (!nonEmpty(q.prompt) || !nonEmpty(q.explain)) err(qw, '문제(prompt)·해설(explain) 필요');
      if (unitQs.some((x) => plain(x.prompt) === plain(q.prompt))) err(qw, '단원 문제와 똑같은 문제');
      checkFactRefs(qw, q.facts, FU.get(q.unit));
      checkByType(qw, q);
      counts.questions++;
    }
  }

  // 진도
  const sch = readJson(`${SUBDIR}/g4/schedule.json`, null);
  if (sch) {
    const w = `${SUBDIR}/g4/schedule`;
    if (!isDate(sch.start) || new Date(sch.start + 'T00:00:00').getDay() !== 1) err(w, 'start는 월요일 날짜(YYYY-MM-DD)');
    const DAYS = ['월', '화', '수', '목', '금', '토', '일'];
    if (!Array.isArray(sch.studyDays) || !sch.studyDays.length || sch.studyDays.some((d) => !DAYS.includes(d))) err(w, 'studyDays 오류');
    for (const k of ['weeklyGoal', 'sessionsPerUnit']) if (!Number.isInteger(sch[k]) || sch[k] < 1) err(w, `${k}는 1 이상 정수`);
    for (const d of sch.restWeeks ?? []) if (!isDate(d) || new Date(d + 'T00:00:00').getDay() !== 1) err(w, `쉬는 주는 월요일 날짜: ${d}`);
    for (const id of sch.weeks ?? []) if (!unitIds.has(id)) err(w, `units.json에 없는 단원 ${id}`);
    checkUnique(w, sch.weeks ?? [], '단원');
  }
}

// ── 결과 ──────────────────────────────────────────────
console.log(`사실 ${counts.facts} · 시험형 ${counts.questions} · 가족 퀴즈 ${counts.family} · 영상 ${counts.videos} · 대본 ${counts.scripts ?? 0} · 러너 문 ${counts.runner ?? 0} · 출처 ${sources.size}`);
if (counts.stageTable) console.log(`러너 시대별 문제: ${counts.stageTable}`);
if (warnings.length) {
  console.log(`\n경고 ${warnings.length}개${STRICT ? '' : ' (배포 전에는 --strict로 오류 처리)'}`);
  for (const m of warnings) console.log('  ! ' + m);
}
if (errors.length) {
  console.log(`\n오류 ${errors.length}개`);
  for (const m of errors) console.log('  ✗ ' + m);
  process.exit(1);
}
console.log('\n통과' + (STRICT ? ' (strict)' : ''));
