// Rooftop Derby — make.fun entry packer.
// When run, copies game/ and screenshots/ from beside this file into the output
// directory named by MAKEFUN_OUTPUT_DIR (fallback /output), then writes
// /output/dossier.json by calling buildDossier from ./vendor/makefun-game.ts.
// Node 22, standard library only. Deterministic: two runs produce byte-identical
// output. Exits 0 on success.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

function copyTree(src, dest) {
  if (!existsSync(src)) throw new Error('missing input directory: ' + src);
  mkdirSync(dest, { recursive: true });
  for (const name of readdirSync(src).sort()) {
    const s = join(src, name);
    const d = join(dest, name);
    if (statSync(s).isDirectory()) copyTree(s, d);
    else cpSync(s, d);
  }
}

if (existsSync(outDir)) {
  // Clear only the entries inside the output dir — never remove, recreate,
  // or chmod the dir itself: the grader runs as uid 65534 with /output a
  // root-owned mount point, so rmSync(outDir) fails EACCES.
  for (const name of readdirSync(outDir)) rmSync(join(outDir, name), { recursive: true, force: true });
} else {
  mkdirSync(outDir, { recursive: true });
}
copyTree(join(here, 'game'), join(outDir, 'game'));
copyTree(join(here, 'screenshots'), join(outDir, 'screenshots'));

const dossier = buildDossier(outDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
});
writeFileSync(join(outDir, 'dossier.json'), dossier);
console.log('rooftop-derby: wrote ' + outDir + ' (dossier.json ' + dossier.length + ' bytes)');
