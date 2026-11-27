// 공통 채점 — 앱(브라우저)과 scripts/check-data.js가 함께 쓴다. 모든 과목 공용.

/** 채점 전 비교용 정규화: 전각→반각(NFKC), 소문자, 공백·가운뎃점·하이픈 제거 */
export function normalizeAnswer(s) {
  return String(s ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s·・‧∙•\-‐‑‒–—―_]/g, '');
}

/** 단답·빈칸 자동 채점. 인정 답안 중 하나와 같으면 true */
export function isAccepted(input, accept) {
  const n = normalizeAnswer(input);
  if (!n) return false;
  return accept.some((a) => normalizeAnswer(a) === n);
}

/** 연상 문제 점수: 힌트를 몇 개 연 상태에서 맞혔는지(1~3) → 300/200/100 */
export function chainPoints(points, hintsOpened) {
  const i = Math.min(Math.max(hintsOpened, 1), points.length) - 1;
  return points[i];
}
