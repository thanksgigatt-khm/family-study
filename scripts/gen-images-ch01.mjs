// 1장 그림 일괄 생성 — 터미널의 OpenAI Codex(codex exec, 이미지 생성 기능)를 부른다.
//   node scripts/gen-images-ch01.mjs            → image/에 없는 그림만 만든다
//   node scripts/gen-images-ch01.mjs char_wiman → 지정한 그림만 (다시) 만든다
// 프롬프트 원문: docs/한국사앱_그림_프롬프트_1장.md (공통 화풍 문장은 그 문서와 똑같이 유지)
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const IMG = path.join(ROOT, 'image');
const RAW = path.join(IMG, '_raw');
fs.mkdirSync(RAW, { recursive: true });

const STYLE = '2D cartoon mobile game sticker illustration, chunky cute proportions (big head, short sturdy body), thick bold black outline as the outermost edge (no white sticker border, no outer glow), vibrant saturated colors, soft cel shading with glossy highlights, Korean traditional cloud swirl pattern accents, playful heroic action-game look, full body, dynamic confident pose, clear readable silhouette, centered, transparent background, high detail, no text.';
const BG_STYLE = '2D cartoon mobile game environment illustration matching the sticker character style, thick dark outlines, vibrant saturated colors, chunky rounded shapes, soft cel shading, bright playful lighting, top-down three-quarter view like a game arena map, clear open ground in the center for characters, no characters, no text, no UI, wide 16:9.';
const NEG = 'realistic, photograph, horror, blood, gore, text, letters, watermark, logo, Joseon dynasty hanbok, gat hat, Chinese costume, Japanese costume, modern objects, extra fingers, deformed hands, white sticker border, white outline around the character, outer glow';
const HAECHI = 'A small chubby haechi (Korean mythical lion-dog guardian) as a friendly time-travel guide, round fluffy mane, tiny horn on the forehead, big sparkling eyes, wearing a small explorer satchel and a glowing hourglass pendant, cheerful pointing pose.';

const ITEMS = [
  { name: 'char_guide_haechi_proud', kind: 'char', same: true, body: `${HAECHI} proud thumbs-up expression.` },
  { name: 'char_guide_haechi_thinking', kind: 'char', same: true, body: `${HAECHI} thinking with paw on chin.` },
  { name: 'char_paleolithic_hunter', kind: 'char', body: 'A prehistoric Paleolithic hunter-gatherer from ancient Korea, simple animal-hide clothing, holding a stone hand axe, wild hair tied back, barefoot, adventurous pose. Earthy brown and grass green colors.' },
  { name: 'char_neolithic_villager', kind: 'char', body: 'A Neolithic villager from ancient Korea, simple woven hemp clothing, carrying a pointed-bottom clay pot with comb-pattern lines, a spindle whorl tied at the waist, friendly smiling pose. River teal and clay orange colors.' },
  { name: 'char_bronze_chief', kind: 'char', body: 'A Bronze Age tribal chief from ancient Korea, layered hemp robes with bronze ornaments, a mandolin-shaped bronze dagger at the waist, a round bronze mirror on the chest, commanding pose with one arm raised. Golden bronze colors.' },
  { name: 'char_wiman', kind: 'char', body: 'Wiman, an ambitious ancient warrior-leader arriving in Gojoseon, hair in a topknot, ancient Gojoseon-style robe with a leather belt, iron sword at the side, leading pose with one hand forward, confident smirk. Deep navy and iron gray colors.' },
  { name: 'char_ugeo', kind: 'char', body: 'King Ugeo, the last king of Gojoseon, determined brave face, ancient royal armor with bronze and iron plates, a simple royal headband (no crown of later dynasties), holding a shield and spear, defending stance on castle walls. Deep navy, iron gray and bronze gold colors.' },
  { name: 'bg_ch01_paleolithic', kind: 'bg', body: 'A Paleolithic riverside in ancient Korea, rocky cave entrance, simple branch-and-hide shelter, river with stones, campfire, wild deer in the distance. Earthy brown and grass green.' },
  { name: 'bg_ch01_neolithic', kind: 'bg', body: 'A Neolithic village by a wide river, round pit houses with conical thatched roofs, clay pots drying, small millet field, fishing nets. River teal and clay orange.' },
  { name: 'bg_ch01_bronze', kind: 'bg', body: 'A Bronze Age hilltop village with rice paddies below, a large table-shaped dolmen stone tomb in the center, wooden fence, smoke from bronze-casting fire. Golden bronze.' },
  { name: 'bg_ch01_gojoseon', kind: 'bg', body: 'The ancient Gojoseon capital Wanggeomseong, earthen walls and wooden gate, simple wooden palace hall (not Joseon palace), banners in deep navy, sacred altar with bronze mirror. Deep navy and bronze gold.' },
  { name: 'bg_ch01_siege', kind: 'bg', body: 'Wanggeomseong under siege at sunset, earthen fortress walls, distant enemy camp tents and banners, dust and arrow streak effects, dramatic but kid-friendly, no blood. Dusk orange and navy.' },
  { name: 'bg_ch01_cover', kind: 'bg', body: 'Chapter 1 cover scene: a glowing time portal opening over a prehistoric Korean landscape that blends from cave to pit houses to dolmen to fortress, epic and inviting.' },
  { name: 'ui_card_frame', kind: 'frame', body: 'Stylized 3D cartoon collectible character card frame, thick rounded border, bronze metal with navy gems, empty center, empty name banner at bottom, transparent background, no text.' },
];

function promptFor(it) {
  const rawRel = `image/_raw/${it.name}.png`;
  const ref = it.same
    ? 'REFERENCE: The attached images show this exact haechi character. Draw the SAME character (same design, colors, satchel, hourglass pendant, cape, markings) and the same art style; change only the expression and pose as described.'
    : 'STYLE REFERENCE: The attached haechi images are the style reference only. Match their art style exactly: same thick bold black outline as the outermost edge with NO white sticker border, same chunky cute proportions, same glossy cel shading, same saturation, same Korean cloud-swirl accents. Do NOT draw the haechi.';
  const spec = {
    char: `Square 1024x1024 (or the closest square size), transparent background.\n\nPROMPT:\n${STYLE} ${it.body}`,
    frame: `Portrait card shape on a transparent background.\n\nPROMPT:\n${it.body}`,
    bg: `Widest landscape size available (wide 16:9 composition, no transparency).\n\nPROMPT:\n${BG_STYLE} ${it.body}`,
  }[it.kind];
  return `Generate exactly ONE image with your image generation tool, then copy the generated file unchanged to ${rawRel} (relative to the current working directory). Do not resize, crop or edit it, do not write code to draw it, and do not create or modify any other file.

${ref}

${spec}

MUST NOT INCLUDE: ${NEG}. Do not copy any existing game's characters or logos.

When finished, reply with only the saved file path.`;
}

function ps(script, args) {
  const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'scripts', script), ...args], { cwd: ROOT, encoding: 'buffer' });
  return new TextDecoder('euc-kr').decode(r.stdout).trim() + new TextDecoder('euc-kr').decode(r.stderr).trim();
}

// 고증 수정(부분 수정 모드): 지금 그림을 첫 번째 참고 이미지로 넣고, 적힌 부분만 바꾼다.
//   node scripts/gen-images-ch01.mjs --edit bg_ch01_neolithic char_paleolithic_hunter …
// 수정 전 원본은 image/_raw/<이름>.v<번호>.png로 남긴다.
const EDITS = {
  bg_ch01_neolithic: 'In the lower-left corner, replace the rice-like grain plants with foxtail millet: small, round, fuzzy grain heads made of tiny beads that droop and bow down on thin stalks (millet, not rice, not wheat, not corn).',
  char_paleolithic_hunter: 'Replace the stone axe tied to a wooden handle with a hand axe held directly in the hand with NO handle: a teardrop-shaped chipped stone, rough flaked surface, pointed top and rounded bottom, gripped in the fist. Keep the same character, pose and clothing.',
  bg_ch01_bronze: 'Remove the large temple-style bell and the three-legged bronze cauldron. In their place put a few small bronze rattles/bells and a simple two-piece stone casting mold for bronze daggers next to the casting fire. Keep everything else the same.',
  char_bronze_chief: 'Replace the Y-shaped / antler-shaped head ornament with a simple plain bronze headband around the forehead (no crown, no antlers, no prongs, no feathers sticking up). Keep the same character, pose and clothing.',
  bg_ch01_cover: 'In the lower-left corner, remove the deer/animal painting on the wall inside the cave entrance; the inner cave wall must be plain bare rock texture with no drawings. Keep everything else exactly the same.',
  bg_ch01_paleolithic: 'Remove the mammoth and animal paintings inside the cave; the cave wall must be plain bare rock with no drawings. Keep everything else the same.',
};

function editPromptFor(it) {
  return `Use your image generation tool to EDIT the FIRST attached image (it is the current version of this picture). Change ONLY what is described below and keep everything else identical: same composition, layout, characters, colors, art style, outlines and ${it.kind === 'bg' ? 'aspect ratio (wide landscape, no transparency)' : 'transparent background, with the thick bold black outline as the outermost edge and NO white sticker border'}. The other attached images are the art-style reference only.

CHANGE:
${EDITS[it.name]}

MUST NOT INCLUDE: ${NEG}.

Generate exactly ONE image, then copy the generated file unchanged to image/_raw/${it.name}.png (relative to the current working directory). Do not resize, crop or edit it with code, and do not create or modify any other file. When finished, reply with only the saved file path.`;
}

const args = process.argv.slice(2);
const editMode = args.includes('--edit');
const only = args.filter((a) => a !== '--edit');
const todo = ITEMS.filter((it) => (only.length ? only.includes(it.name) : !fs.existsSync(path.join(IMG, `${it.name}.png`))));
if (editMode) for (const it of todo) if (!EDITS[it.name]) { console.error(`수정 내용 없음: ${it.name}`); process.exit(1); }
const log = [];
for (const it of todo) {
  const raw = path.join(RAW, `${it.name}.png`);
  const imgArgs = [];
  if (editMode) {
    if (!fs.existsSync(raw)) { console.error(`원본 없음: ${raw}`); continue; }
    let v = 1;
    while (fs.existsSync(path.join(RAW, `${it.name}.v${v}.png`))) v++;
    const prev = path.join(RAW, `${it.name}.v${v}.png`);
    fs.renameSync(raw, prev);
    imgArgs.push('-i', path.relative(ROOT, prev).replace(/\\/g, '/'));
  } else if (fs.existsSync(raw)) fs.rmSync(raw);
  const t0 = Date.now();
  process.stdout.write(`▶ ${it.name} ${editMode ? '수정' : '생성'} 중… `);
  const r = spawnSync('codex', ['exec', '-s', 'workspace-write', '--skip-git-repo-check',
    ...imgArgs, '-i', 'image/char_guide_haechi.png', '-i', 'image/char_guide_haechi_surprised.png', '-'],
    { cwd: ROOT, input: editMode ? editPromptFor(it) : promptFor(it), encoding: 'utf8', shell: true, maxBuffer: 64 * 1024 * 1024, timeout: 15 * 60 * 1000 });
  const tokens = (r.stdout.match(/tokens used\s*\n?\s*([\d,]+)/) || [])[1] ?? '?';
  if (!fs.existsSync(raw)) {
    console.log(`실패 (${Math.round((Date.now() - t0) / 1000)}초)`);
    log.push({ name: it.name, ok: false, tail: (r.stdout + r.stderr).slice(-800) });
    continue;
  }
  const out = path.join('image', `${it.name}.png`);
  const post = it.kind === 'bg'
    ? ps('fit-16x9.ps1', ['-In', raw, '-Out', out, '-MinWidth', '1600'])
    : ps('strip-white-border.ps1', ['-In', raw, '-Out', out, ...(it.kind === 'char' ? ['-Size', '1024'] : [])]);
  console.log(`완료 ${Math.round((Date.now() - t0) / 1000)}초, Codex 토큰 ${tokens} | ${post}`);
  log.push({ name: it.name, ok: true, tokens, post });
}
fs.writeFileSync(path.join(RAW, 'log.json'), JSON.stringify(log, null, 2));
console.log(`\n끝: 성공 ${log.filter((l) => l.ok).length} / ${log.length}`);
