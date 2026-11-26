import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import {
  createPlan,
  extractSections,
  getNextId,
  getStatus,
  initPlansDir,
  parseFrontmatter,
  setPlanStatus,
  slugify,
  updateIndexFile,
  validatePlanContent,
  validatePlansDir,
} from '../skills/improve/scripts/plans.mjs';

const SCRIPT_PATH = path.resolve(import.meta.dirname, '..', 'skills', 'improve', 'scripts', 'plans.mjs');
const EXAMPLE_PLAN = path.resolve(
  import.meta.dirname,
  '..',
  'skills',
  'improve',
  'examples',
  '001-fix-n-plus-one.md',
);

function withTempDir(fn) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'improve-plans-test-'));
  try {
    return fn(tmpDir);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

test('slugify normalizes accents, punctuation, and whitespace', () => {
  assert.equal(slugify('Fix N+1 user query!'), 'fix-n-1-user-query');
  assert.equal(slugify('  Café --- Auth  '), 'cafe-auth');
  assert.equal(slugify('***'), 'plan');
});

test('parseFrontmatter parses scalars, inline arrays, and multiline lists with CRLF', () => {
  const md = [
    '---',
    'id: "001"',
    'title: "Test: plan"',
    'status: open',
    'targets:',
    '  - src/a.ts',
    '  - src/b.ts',
    'depends_on: ["000"]',
    '---',
    '',
    '# Heading',
  ].join('\r\n');

  const { data, body } = parseFrontmatter(md);
  assert.equal(data.id, '001');
  assert.equal(data.title, 'Test: plan');
  assert.equal(data.status, 'open');
  assert.deepEqual(data.targets, ['src/a.ts', 'src/b.ts']);
  assert.deepEqual(data.depends_on, ['000']);
  assert.match(body, /# Heading/);
});

test('extractSections ignores headings inside fenced code blocks', () => {
  const body = `
## Context & Evidence

Real context.

\`\`\`markdown
## Verification
Fake heading inside fence.
\`\`\`

## Verification

\`\`\`bash
npm test
\`\`\`
`;
  const sections = extractSections(body);
  assert.equal(sections.size, 2);
  assert.match(sections.get('Context & Evidence'), /Real context\./);
  assert.match(sections.get('Verification'), /npm test/);
});

test('reference example plan passes validation cleanly', () => {
  const content = fs.readFileSync(EXAMPLE_PLAN, 'utf8');
  const result = validatePlanContent('001-fix-n-plus-one.md', content);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, []);
});

test('init, getNextId, createPlan, setPlanStatus, and getStatus full lifecycle', () => {
  withTempDir((tmpDir) => {
    const plansDir = path.join(tmpDir, 'plans');
    const initResult = initPlansDir(plansDir);
    assert.equal(initResult.createdReadme, true);
    assert.equal(getNextId(plansDir), '001');

    const created1 = createPlan({
      dir: plansDir,
      title: 'Fix missing auth guard',
      category: 'security',
      priority: 'P0',
      effort: 'S',
      targets: ['src/routes/admin.ts'],
    });
    assert.equal(created1.id, '001');
    assert.equal(created1.filename, '001-fix-missing-auth-guard.md');

    const created2 = createPlan({
      dir: plansDir,
      title: 'Add index on users email',
      category: 'performance',
      priority: 'P1',
      effort: 'XS',
      targets: ['prisma/schema.prisma'],
      dependsOn: ['001'],
    });
    assert.equal(created2.id, '002');
    assert.equal(getNextId(plansDir), '003');

    // Unedited scaffold should fail validation until template placeholders are replaced
    const preFillValidation = validatePlansDir(plansDir);
    assert.equal(preFillValidation.valid, false);
    assert.ok(
      preFillValidation.errors.some((e) => e.message.includes('path/to/target/file')),
    );

    // Fill target path placeholders in both scaffolded plans so validate passes
    const targetReplacements = [
      [created1.filePath, 'src/routes/admin.ts'],
      [created2.filePath, 'prisma/schema.prisma'],
    ];
    for (const [filePath, target] of targetReplacements) {
      const updated = fs
        .readFileSync(filePath, 'utf8')
        .replaceAll('path/to/target/file', target)
        .replace(/# Replace with exact verified repo commands\r?\n/, '');
      fs.writeFileSync(filePath, updated, 'utf8');
    }

    const validation = validatePlansDir(plansDir);
    assert.equal(validation.valid, true, JSON.stringify(validation.errors));

    // Plan 002 depends on 001 (open), so nextRecommended must be 001
    let status = getStatus(plansDir);
    assert.equal(status.counts.open, 2);
    assert.equal(status.nextRecommended?.id, '001');

    setPlanStatus(plansDir, '001', 'done');
    status = getStatus(plansDir);
    assert.equal(status.counts.done, 1);
    assert.equal(status.counts.open, 1);
    assert.equal(status.nextRecommended?.id, '002');

    const readme = fs.readFileSync(path.join(plansDir, 'README.md'), 'utf8');
    assert.match(readme, /\*\*Done:\*\* 1/);
    assert.match(readme, /001-fix-missing-auth-guard\.md/);
    assert.match(readme, /002-add-index-on-users-email\.md/);
  });
});

test('validatePlanContent rejects placeholders, missing sections, and secret leaks', () => {
  const badPlan = `---
id: "002"
title: "Broken plan"
status: invalid_status
priority: P1
effort: S
category: security
---

## Context & Evidence
Leaked key: AKIAIOSFODNN7EXAMPLE and {{TITLE}}

## Verification
\`\`\`bash
# comment only
\`\`\`
`;
  const result = validatePlanContent('001-wrong-prefix.md', badPlan);
  assert.ok(result.errors.some((e) => e.includes('does not match filename prefix')));
  assert.ok(result.errors.some((e) => e.includes('Invalid status')));
  assert.ok(result.errors.some((e) => e.includes('unfilled template placeholder')));
  assert.ok(result.errors.some((e) => e.includes('Potential secret detected')));
  assert.ok(result.errors.some((e) => e.includes('Missing required section "## Scope & Non-Goals"')));
  assert.ok(result.errors.some((e) => e.includes('concrete verification command')));
});

test('validatePlansDir catches duplicate IDs and unknown depends_on references', () => {
  withTempDir((tmpDir) => {
    const plansDir = path.join(tmpDir, 'plans');
    fs.mkdirSync(plansDir);
    const sample = fs.readFileSync(EXAMPLE_PLAN, 'utf8');
    fs.writeFileSync(path.join(plansDir, '001-alpha.md'), sample, 'utf8');
    fs.writeFileSync(
      path.join(plansDir, '001-beta.md'),
      sample.replace('depends_on: []', 'depends_on: ["999"]'),
      'utf8',
    );

    const validation = validatePlansDir(plansDir);
    assert.equal(validation.valid, false);
    assert.ok(validation.errors.some((e) => e.message.includes('Duplicate plan id "001"')));
    assert.ok(validation.errors.some((e) => e.message.includes('Unknown dependency "999"')));
  });
});

test('updateIndexFile preserves custom header text outside markers', () => {
  withTempDir((tmpDir) => {
    const plansDir = path.join(tmpDir, 'plans');
    initPlansDir(plansDir);
    const readmePath = path.join(plansDir, 'README.md');
    const customIntro = fs.readFileSync(readmePath, 'utf8').replace('# Improvement Plans', '# Custom Repo Plans');
    fs.writeFileSync(readmePath, customIntro, 'utf8');

    createPlan({ dir: plansDir, title: 'Verify custom header', targets: ['src/index.ts'] });
    updateIndexFile(plansDir);

    const after = fs.readFileSync(readmePath, 'utf8');
    assert.match(after, /^# Custom Repo Plans/);
    assert.match(after, /001-verify-custom-header\.md/);
  });
});

test('CLI --help exits 0 and end-to-end commands succeed', () => {
  const helpOut = execFileSync(process.execPath, [SCRIPT_PATH, '--help'], { encoding: 'utf8' });
  assert.match(helpOut, /Usage: plans\.mjs/);

  withTempDir((tmpDir) => {
    const plansDir = path.join(tmpDir, 'plans');
    execFileSync(process.execPath, [SCRIPT_PATH, 'init', plansDir], { encoding: 'utf8' });
    const nextId = execFileSync(process.execPath, [SCRIPT_PATH, 'next-id', plansDir], { encoding: 'utf8' }).trim();
    assert.equal(nextId, '001');

    execFileSync(
      process.execPath,
      [
        SCRIPT_PATH,
        'create',
        '--dir',
        plansDir,
        '--title',
        'Harden webhook signature check',
        '--category',
        'security',
        '--priority',
        'P0',
        '--effort',
        'S',
        '--targets',
        'src/webhooks.ts,tests/webhooks.test.ts',
      ],
      { encoding: 'utf8' },
    );

    const statusJson = JSON.parse(
      execFileSync(process.execPath, [SCRIPT_PATH, 'status', plansDir, '--json'], { encoding: 'utf8' }),
    );
    assert.equal(statusJson.total, 1);
    assert.equal(statusJson.nextRecommended.id, '001');
  });
});
