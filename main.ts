// Dusk Runner — flight game entrypoint. The game itself lives in game/: plain static files
// (index.html plus ES modules, canvas 2D, zero dependencies, zero network) that a desktop
// Chrome loads straight off disk. This program is the packager: it copies game/ and the
// screenshot set into the submission directory, then writes dossier.json — the summary the
// judge reads — through the vendored make.fun library, after checking the scorer's own caps.
//
// The grader mounts the submission at /output; anywhere else MAKEFUN_OUTPUT_DIR stands in:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Serve the game locally with `node serve.ts`, then open http://localhost:8080 and fly.

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repo = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// What ships: the playable flight and the real frames captured from it.
const gameDir = join(repo, 'game');
const shotsDir = join(repo, 'screenshots');

// The scorer's own limits (reference/gate.json). Only text_max_bytes shapes the dossier text;
// the rest refuse an entry the scorer would refuse anyway: at most 4 screenshots, none over
// 256 KiB; game/ under 993 files and 48 MiB in all, and no single path inside it over 1000
// bytes (game/ counts beside /output's own 1000-entry cap, its screenshots/ and dossier.json).
const CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

// Pack it: game/ always; screenshots/ whenever the folder is there; then the dossier.
mkdirSync(outDir, { recursive: true });
cpSync(gameDir, join(outDir, 'game'), { recursive: true });
mkdirSync(join(outDir, 'screenshots'), { recursive: true });
if (existsSync(shotsDir)) cpSync(shotsDir, join(outDir, 'screenshots'), { recursive: true });

writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, CAPS));
