#!/usr/bin/env node
/**
 * Zero-dependency security, privacy, manifest, and syntax verification script.
 * Safe to run locally (`node scripts/verify.mjs`) and in GitHub Actions CI.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

function checkAppsScriptAndTemplates() {
  const manifest = JSON.parse(fs.readFileSync('apps-script/appsscript.json', 'utf8'));
  assert.equal(manifest?.webapp?.access, 'MYSELF', 'Web App access must stay MYSELF');
  assert.equal(
    manifest?.webapp?.executeAs,
    'USER_DEPLOYING',
    'Web App executeAs must stay USER_DEPLOYING'
  );

  const claspExample = JSON.parse(fs.readFileSync('.clasp.example.json', 'utf8'));
  assert.equal(claspExample.rootDir, './apps-script', '.clasp.example.json rootDir must be ./apps-script');
  assert.equal(
    claspExample.scriptId,
    'REPLACE_WITH_YOUR_SCRIPT_ID',
    '.clasp.example.json must keep placeholder scriptId'
  );

  const codeGs = fs.readFileSync('apps-script/Code.gs', 'utf8');
  new vm.Script(codeGs, { filename: 'apps-script/Code.gs' });
  assert.ok(!/function\s+doPost\b/.test(codeGs), 'doPost endpoint is forbidden');

  const html = fs.readFileSync('apps-script/Index.html', 'utf8');
  const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)];
  assert.ok(scripts.length >= 1, 'Expected inline <script> block in apps-script/Index.html');
  scripts.forEach((m, i) => {
    new vm.Script(m[1], { filename: `apps-script/Index.html#script${i}` });
  });

  execFileSync('node', ['--check', 'scripts/buylist.mjs'], { stdio: 'inherit' });
  const buylistSrc = fs.readFileSync('scripts/buylist.mjs', 'utf8');
  assert.match(
    buylistSrc,
    /export const DEFAULT_SPREADSHEET_ID = '';/,
    'scripts/buylist.mjs must not hardcode a Spreadsheet ID'
  );

  const skillPath = '.agents/skills/shopping-atlas/SKILL.md';
  assert.ok(fs.existsSync(skillPath), `Missing skill template at ${skillPath}`);
  const skillContent = fs.readFileSync(skillPath, 'utf8');
  assert.match(
    skillContent,
    /^---\r?\n[\s\S]*?\bname:\s*shopping-atlas\b[\s\S]*?\r?\n---/,
    `${skillPath} must begin with YAML frontmatter containing "name: shopping-atlas"`
  );
}

function listTrackedFiles() {
  const raw = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' });
  return raw.split('\0').filter(Boolean);
}

function checkForbiddenTrackedFiles(files) {
  const rules = [
    { name: 'local clasp config', re: /(^|\/)\.clasp\.json$/ },
    { name: 'clasp credentials', re: /(^|\/)\.clasprc\.json$/ },
    {
      name: 'env file',
      re: /(^|\/)\.env(\..+)?$/,
      allow: /(^|\/)\.env\.example$/,
    },
    { name: 'service account json', re: /service-account.*\.json$/i },
    { name: 'credentials json', re: /credentials.*\.json$/i },
    { name: 'token json', re: /token.*\.json$/i },
    { name: 'secret json', re: /secret.*\.json$/i },
    { name: 'private key/cert', re: /\.(pem|key|p12)$/i },
    { name: 'data export file', re: /\.(csv|tsv|xlsx|xls|ods)$/i },
  ];

  const violations = [];
  for (const file of files) {
    for (const rule of rules) {
      if (rule.re.test(file) && (!rule.allow || !rule.allow.test(file))) {
        violations.push(`${file} (${rule.name})`);
      }
    }
  }
  assert.equal(
    violations.length,
    0,
    `Forbidden tracked files detected:\n  - ${violations.join('\n  - ')}`
  );
}

function checkSecretAndIdPatterns(files) {
  // Build sensitive prefixes dynamically so this verifier does not trigger self-matches in scanners.
  const patterns = [
    {
      name: 'Google Sheet URL with real ID',
      re: /docs\.google\.com\/spreadsheets\/d\/[A-Za-z0-9_-]{20,}/g,
    },
    {
      name: 'Apps Script deployment ID',
      re: new RegExp(['AK', 'fycb'].join('') + '[A-Za-z0-9_-]{20,}', 'g'),
    },
    {
      name: 'Google API key',
      re: new RegExp(['AI', 'za'].join('') + '[0-9A-Za-z_-]{35}', 'g'),
    },
    {
      name: 'Google OAuth refresh token',
      re: new RegExp(['1', '//'].join('') + '[0-9A-Za-z_-]{20,}', 'g'),
    },
    {
      name: 'GitHub classic PAT',
      re: new RegExp(['gh', 'p_'].join('') + '[A-Za-z0-9]{20,}', 'g'),
    },
    {
      name: 'GitHub OAuth token',
      re: new RegExp(['gh', 'o_'].join('') + '[A-Za-z0-9]{20,}', 'g'),
    },
    {
      name: 'GitHub fine-grained PAT',
      re: new RegExp(['github', '_pat_'].join('') + '[A-Za-z0-9_]{20,}', 'g'),
    },
    {
      name: 'PEM private key header',
      re: new RegExp(['-----BEGIN ', '[A-Z ]*PRIVATE KEY-----'].join(''), 'g'),
    },
  ];

  const violations = [];
  for (const file of files) {
    if (path.normalize(file) === path.normalize('scripts/verify.mjs')) continue;
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) continue;
    const content = fs.readFileSync(file, 'utf8');
    if (content.includes('\0')) continue;
    for (const pattern of patterns) {
      pattern.re.lastIndex = 0;
      if (pattern.re.test(content)) {
        violations.push(`${file} (${pattern.name})`);
      }
    }
  }
  assert.equal(
    violations.length,
    0,
    `Secret or personal ID patterns detected:\n  - ${violations.join('\n  - ')}`
  );
}

function main() {
  checkAppsScriptAndTemplates();
  const files = listTrackedFiles();
  checkForbiddenTrackedFiles(files);
  checkSecretAndIdPatterns(files);
  console.log(`All Shopping Atlas verification checks passed (${files.length} tracked files scanned).`);
}

main();
