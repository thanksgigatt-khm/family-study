// GitHub Pages용 사이트 만들기: preview.html(화면) + data/ + assets/ → dist/
//   node scripts/build-site.mjs
// 진행 기록은 각 기기의 localStorage에만 저장된다(Firebase 연결 전 테스트판).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dist');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const body = fs.readFileSync(path.join(ROOT, 'preview.html'), 'utf8');
const html = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0d1330">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="가족 공부">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" type="image/png" sizes="192x192" href="assets/icons/icon-192.png">
<link rel="apple-touch-icon" href="assets/icons/apple-touch-icon.png">
<style>html,body{margin:0}img{max-width:100%}[hidden]{display:none!important}</style>
</head>
<body>
${body.replace(/<title>[^<]*<\/title>/, '<title>가족 공부</title>')}
</body>
</html>
`;
fs.writeFileSync(path.join(OUT, 'index.html'), html);

const manifest = {
  name: '가족 공부',
  short_name: '가족 공부',
  description: '온 가족이 함께하는 공부 앱 (첫 과목: 한국사)',
  lang: 'ko',
  start_url: './#home',
  scope: './',
  display: 'standalone',
  background_color: '#0d1330',
  theme_color: '#0d1330',
  icons: [
    { src: 'assets/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
    { src: 'assets/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
  ],
};
fs.writeFileSync(path.join(OUT, 'manifest.webmanifest'), JSON.stringify(manifest, null, 2));

// 앱이 읽는 파일만 복사 (review.md 같은 작업 기록은 빼고 json만)
const copy = (rel, filter = () => true) => {
  const src = path.join(ROOT, rel);
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const r = path.join(rel, e.name);
    if (e.isDirectory()) copy(r, filter);
    else if (filter(r)) { fs.mkdirSync(path.join(OUT, rel), { recursive: true }); fs.copyFileSync(path.join(ROOT, r), path.join(OUT, r)); }
  }
};
copy('data', (r) => r.endsWith('.json'));
copy('assets');
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');

let n = 0, bytes = 0;
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else { n++; bytes += fs.statSync(p).size; } } };
walk(OUT);
console.log(`dist/ 완성: 파일 ${n}개, ${(bytes / 1048576).toFixed(1)}MB`);
