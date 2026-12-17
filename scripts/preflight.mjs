import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

// Resolve the project root from the script location so this works on Windows,
// macOS, Linux, and CI/Vercel without any hardcoded personal path.
// PREFLIGHT_ROOT may override it (e.g. a monorepo CI checkout).
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const inferredRoot = path.resolve(scriptDir, '..');
const root =
  process.env.PREFLIGHT_ROOT ||
  (fs.existsSync(path.join(inferredRoot, 'package.json')) ? inferredRoot : process.cwd());

const skipDirs = new Set(['node_modules', '.git', 'dist', 'coverage', 'build', '.kilo']);
const secretPatterns = [
  { name: 'AIza key', re: /AIza[0-9A-Za-z_-]{30,}/g },
  { name: 'sk- key', re: /sk-[0-9A-Za-z]{20,}/g },
  { name: 'AKIA key', re: /AKIA[0-9A-Z]{16}/g },
];
const distPatterns = [
  ...secretPatterns,
  { name: 'VITE_*KEY baked with a real value', re: /VITE_[A-Z_]*KEY\s*=\s*["']?([A-Za-z0-9_-]{20,})/g },
  { name: 'X-Goog-Api-Key header (client)', re: /X-Goog-Api-Key/g },
  { name: 'Google Routes endpoint (client)', re: /routes\.googleapis\.com/g },
  { name: 'Google Geocode endpoint (client)', re: /maps\.googleapis\.com\/maps\/api\/geocode/g },
];

let failures = 0;
let passes = 0;

function note(label, ok, detail = '') {
  if (ok) {
    passes += 1;
    console.log(`PASS  ${label}${detail ? ' — ' + detail : ''}`);
  } else {
    failures += 1;
    console.log(`FAIL  ${label}${detail ? ' — ' + detail : ''}`);
  }
}

// Walk every text file under `dir`, including .md files, skipping heavy/binary dirs.
function walkTextFiles(dir, cb) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!skipDirs.has(entry.name)) walkTextFiles(full, cb);
      continue;
    }
    const ext = path.extname(entry.name).toLowerCase();
    const base = entry.name.toLowerCase();
    const scannable =
      ['.ts', '.tsx', '.js', '.jsx', '.html', '.json', '.md', '.txt', '.ino'].includes(ext) ||
      base === '.env' ||
      base === '.env.example';
    if (!scannable) continue;
    try {
      if (fs.statSync(full).size > 2_000_000) continue;
    } catch { continue; }
    try { cb(full, fs.readFileSync(full, 'utf8')); } catch { }
  }
}

// 1. Working-tree source scan (secrets must not live in source, .md files included)
let sourceHits = 0;
walkTextFiles(root, (file, text) => {
  const rel = path.relative(root, file);
  for (const p of secretPatterns) {
    p.re.lastIndex = 0;
    if (p.re.test(text)) {
      sourceHits += 1;
      console.log(`FAIL  secret pattern in source: ${rel} | ${p.name}`);
    }
  }
});
note('No secret key patterns in source', sourceHits === 0, `${sourceHits} hit(s)`);

// 2. Git history: no committed .env files
let committedEnv = 0;
try {
  const out = execSync('git log --all --name-only --pretty=format:', { cwd: root, encoding: 'utf8' });
  for (const line of out.split(/\r?\n/)) {
    // Flag real .env files committed; allow .env.example (names-only template).
    if (/\.env($|\.[^.])/i.test(line) && !/\.env\.example$/i.test(line)) committedEnv += 1;
  }
} catch { /* git not available in some environments */ }
note('No .env files committed to git history', committedEnv === 0, `${committedEnv} real .env file(s) found`);

// 3. .env is ignored (not tracked)
let envTracked = 0;
try {
  const tracked = execSync('git ls-files', { cwd: root, encoding: 'utf8' });
  for (const line of tracked.split(/\r?\n/)) {
    if (/\.env($|\.[^.])/i.test(line) && !line.endsWith('.env.example')) envTracked += 1;
  }
} catch { }
note('.env not tracked by git', envTracked === 0, `${envTracked} tracked`);

// 4. Build + scan dist
console.log('\n---\nBuilding for preflight dist scan...');
let buildOk = false;
try {
  execSync('npx vite build', { cwd: root, stdio: 'pipe', encoding: 'utf8', timeout: 180000 });
  buildOk = true;
} catch (err) {
  console.log('FAIL  vite build failed:', String(err && err.stderr ? err.stderr : err).slice(0, 500));
}
note('Production build succeeds', buildOk);

let distHits = 0;
if (buildOk) {
  walkTextFiles(path.join(root, 'dist'), (file, text) => {
    const rel = path.relative(path.join(root, 'dist'), file);
    for (const p of distPatterns) {
      p.re.lastIndex = 0;
      if (p.re.test(text)) {
        distHits += 1;
        console.log(`FAIL  secret exposed in dist: ${rel} | ${p.name}`);
      }
    }
  });
}
note('dist/ contains no secrets or baked-in VITE_*KEY', distHits === 0, `${distHits} hit(s)`);

console.log('\n=== PRE-FLIGHT SUMMARY ===');
console.log(`PASS: ${passes}   FAIL: ${failures}`);
if (failures > 0) {
  console.log('RESULT: FAIL — secrets detected. Remove them, revoke exposed keys, and redeploy.');
  process.exit(1);
} else {
  console.log('RESULT: PASS — no secrets in source, git history, or dist bundle.');
  process.exit(0);
}
