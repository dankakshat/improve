#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

export const VALID_STATUSES = ['open', 'in_progress', 'done', 'blocked', 'retired'];
export const VALID_PRIORITIES = ['P0', 'P1', 'P2', 'P3'];
export const VALID_EFFORTS = ['XS', 'S', 'M', 'L', 'XL'];
export const REQUIRED_SECTIONS = [
  'Context & Evidence',
  'Scope & Non-Goals',
  'Implementation Steps',
  'Verification',
  'Acceptance Criteria',
];

const PLAN_FILENAME_RE = /^(\d{3})-([a-z0-9-]+)\.md$/;
const PRIORITY_RANK = { P0: 0, P1: 1, P2: 2, P3: 3 };

const SECRET_PATTERNS = [
  { name: 'AWS access key', regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'GitHub token', regex: /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/ },
  { name: 'API secret key', regex: /\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{20,}\b/ },
  { name: 'Private key block', regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/ },
  { name: 'Slack token', regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
];

const FALLBACK_PLAN_TEMPLATE = `---
id: "{{ID}}"
title: "{{TITLE}}"
status: open
priority: {{PRIORITY}}
effort: {{EFFORT}}
category: {{CATEGORY}}
targets:
  - path/to/target/file
depends_on: []
---

# {{ID}}: {{TITLE}}

## Context & Evidence

Describe the verified problem and observed locations.

## Scope & Non-Goals

### In Scope
- Describe the exact change.

### Out of Scope (Do Not Touch)
- Do not modify unrelated modules.

## Implementation Steps

1. Describe ordered implementation steps.

## Verification

\`\`\`bash
# Replace with exact repo verification commands
\`\`\`

## Acceptance Criteria

- [ ] Describe objective done criteria.
`;

const FALLBACK_INDEX_TEMPLATE = `# Improvement Plans

Generated and maintained by \`/improve\`. Each plan is a self-contained implementation spec designed for zero-context execution by another agent or engineer.

<!-- PLANS_SUMMARY_START -->
- **Open:** 0 | **In Progress:** 0 | **Blocked:** 0 | **Done:** 0 | **Retired:** 0
- **Next Recommended:** None
<!-- PLANS_SUMMARY_END -->

## Backlog

<!-- PLANS_TABLE_START -->
| ID | Priority | Effort | Status | Category | Title | Plan |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| — | — | — | — | — | No plans yet | — |
<!-- PLANS_TABLE_END -->
`;

function loadAssetTemplate(filename, fallback) {
  const assetPath = path.resolve(import.meta.dirname, '..', 'assets', filename);
  if (fs.existsSync(assetPath)) {
    return fs.readFileSync(assetPath, 'utf8');
  }
  return fallback;
}

export function slugify(text) {
  const cleaned = String(text ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
  return cleaned || 'plan';
}

function unquoteScalar(value) {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseInlineArray(raw) {
  const inner = raw.slice(1, -1).trim();
  if (!inner) return [];
  return inner
    .split(',')
    .map((item) => unquoteScalar(item))
    .filter((item) => item.length > 0);
}

/**
 * Parses YAML frontmatter at the top of a Markdown file without external dependencies.
 */
export function parseFrontmatter(markdown) {
  const normalized = String(markdown ?? '').replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---(?:\n|$)([\s\S]*)$/);
  if (!match) {
    return { data: null, body: normalized, rawFrontmatter: null };
  }

  const rawFrontmatter = match[1];
  const body = match[2];
  const data = {};
  let currentArrayKey = null;

  for (const line of rawFrontmatter.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const listMatch = line.match(/^\s*-\s+(.*)$/);
    if (listMatch && currentArrayKey) {
      data[currentArrayKey].push(unquoteScalar(listMatch[1]));
      continue;
    }

    const keyMatch = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!keyMatch) {
      currentArrayKey = null;
      continue;
    }

    const [, key, rawValue] = keyMatch;
    if (rawValue === '') {
      data[key] = [];
      currentArrayKey = key;
    } else if (rawValue.startsWith('[') && rawValue.endsWith(']')) {
      data[key] = parseInlineArray(rawValue);
      currentArrayKey = null;
    } else {
      data[key] = unquoteScalar(rawValue);
      currentArrayKey = null;
    }
  }

  return { data, body, rawFrontmatter };
}

/**
 * Extracts level-2 markdown sections while ignoring headings inside fenced code blocks.
 */
export function extractSections(markdownBody) {
  const sections = new Map();
  let currentHeading = null;
  let buffer = [];
  let activeFence = null;

  for (const line of String(markdownBody ?? '').replace(/\r\n/g, '\n').split('\n')) {
    const fenceMatch = line.match(/^\s*(```+|~~~+)/);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!activeFence) {
        activeFence = marker;
      } else if (activeFence === marker) {
        activeFence = null;
      }
    }

    if (!activeFence) {
      const h2Match = line.match(/^##\s+(.+?)\s*$/);
      if (h2Match) {
        if (currentHeading !== null) {
          sections.set(currentHeading, buffer.join('\n').trim());
        }
        currentHeading = h2Match[1];
        buffer = [];
        continue;
      }
    }

    if (currentHeading !== null) {
      buffer.push(line);
    }
  }

  if (currentHeading !== null) {
    sections.set(currentHeading, buffer.join('\n').trim());
  }

  return sections;
}

export function listPlanFiles(plansDir) {
  if (!fs.existsSync(plansDir)) {
    return [];
  }
  return fs
    .readdirSync(plansDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md') && entry.name !== 'README.md')
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));
}

export function initPlansDir(plansDir) {
  fs.mkdirSync(plansDir, { recursive: true });
  const readmePath = path.join(plansDir, 'README.md');
  let createdReadme = false;
  if (!fs.existsSync(readmePath)) {
    const template = loadAssetTemplate('index-template.md', FALLBACK_INDEX_TEMPLATE);
    fs.writeFileSync(readmePath, template, 'utf8');
    createdReadme = true;
  }
  return { plansDir, readmePath, createdReadme };
}

export function getNextId(plansDir) {
  let maxId = 0;
  for (const file of listPlanFiles(plansDir)) {
    const match = file.match(PLAN_FILENAME_RE);
    if (match) {
      const num = Number.parseInt(match[1], 10);
      if (num > maxId) maxId = num;
    }
  }
  return String(maxId + 1).padStart(3, '0');
}

function escapeYamlString(value) {
  return String(value ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function replaceBlockList(markdown, key, items) {
  if (!items || items.length === 0) return markdown;
  const serialized = `${key}:\n${items.map((item) => `  - ${item}`).join('\n')}`;
  const regex = new RegExp(`^${key}:(?:\\s*\\[\\]|(?:\\n\\s*-\\s+.*)+)`, 'm');
  return markdown.replace(regex, serialized);
}

function replaceInlineArray(markdown, key, items) {
  if (!items || items.length === 0) return markdown;
  const serialized = `${key}: [${items.map((item) => `"${escapeYamlString(item)}"`).join(', ')}]`;
  const regex = new RegExp(`^${key}:\\s*\\[.*\\]$`, 'm');
  return markdown.replace(regex, serialized);
}

export function createPlan({
  dir,
  title,
  category = 'general',
  priority = 'P2',
  effort = 'S',
  targets = [],
  dependsOn = [],
}) {
  if (!title || !String(title).trim()) {
    throw new Error('Plan title is required (--title).');
  }
  if (!VALID_PRIORITIES.includes(priority)) {
    throw new Error(`Invalid priority "${priority}". Expected one of: ${VALID_PRIORITIES.join(', ')}`);
  }
  if (!VALID_EFFORTS.includes(effort)) {
    throw new Error(`Invalid effort "${effort}". Expected one of: ${VALID_EFFORTS.join(', ')}`);
  }

  initPlansDir(dir);
  const id = getNextId(dir);
  const slug = slugify(title);
  const filename = `${id}-${slug}.md`;
  const filePath = path.join(dir, filename);

  let content = loadAssetTemplate('plan-template.md', FALLBACK_PLAN_TEMPLATE)
    .replaceAll('{{ID}}', id)
    .replaceAll('{{TITLE}}', escapeYamlString(title.trim()))
    .replaceAll('{{PRIORITY}}', priority)
    .replaceAll('{{EFFORT}}', effort)
    .replaceAll('{{CATEGORY}}', slugify(category));

  if (targets.length > 0) {
    content = replaceBlockList(content, 'targets', targets);
  }
  if (dependsOn.length > 0) {
    content = replaceInlineArray(content, 'depends_on', dependsOn);
  }

  fs.writeFileSync(filePath, content, 'utf8');
  updateIndexFile(dir);

  return { id, filename, filePath };
}

export function validatePlanContent(filename, content) {
  const errors = [];
  const warnings = [];

  const fileMatch = filename.match(PLAN_FILENAME_RE);
  if (!fileMatch) {
    errors.push(`Filename "${filename}" must match NNN-kebab-slug.md (e.g., 001-fix-n-plus-one.md).`);
  }

  const { data, body } = parseFrontmatter(content);
  if (!data) {
    errors.push('Missing YAML frontmatter block (--- ... ---).');
    return { errors, warnings, data: null };
  }

  for (const field of ['id', 'title', 'status', 'priority', 'effort', 'category']) {
    if (!data[field] || String(data[field]).trim() === '') {
      errors.push(`Missing required frontmatter field "${field}".`);
    }
  }

  if (fileMatch && data.id && String(data.id) !== fileMatch[1]) {
    errors.push(`Frontmatter id "${data.id}" does not match filename prefix "${fileMatch[1]}".`);
  }
  if (data.status && !VALID_STATUSES.includes(data.status)) {
    errors.push(`Invalid status "${data.status}". Expected one of: ${VALID_STATUSES.join(', ')}.`);
  }
  if (data.priority && !VALID_PRIORITIES.includes(data.priority)) {
    errors.push(`Invalid priority "${data.priority}". Expected one of: ${VALID_PRIORITIES.join(', ')}.`);
  }
  if (data.effort && !VALID_EFFORTS.includes(data.effort)) {
    errors.push(`Invalid effort "${data.effort}". Expected one of: ${VALID_EFFORTS.join(', ')}.`);
  }

  if (/\{\{[A-Z0-9_]+\}\}/.test(content)) {
    errors.push('Contains unfilled template placeholder ({{...}}).');
  }
  if (/\bpath\/to\/target\/file\b/.test(content)) {
    errors.push('Contains default placeholder path "path/to/target/file".');
  }

  for (const { name, regex } of SECRET_PATTERNS) {
    if (regex.test(content)) {
      errors.push(`Potential secret detected (${name}). Plans must never include real credentials.`);
    }
  }

  const sections = extractSections(body);
  for (const section of REQUIRED_SECTIONS) {
    if (!sections.has(section)) {
      errors.push(`Missing required section "## ${section}".`);
    }
  }

  if (sections.has('Acceptance Criteria')) {
    const acText = sections.get('Acceptance Criteria');
    if (!/^\s*-\s+\[[ xX]\]\s+.+/m.test(acText)) {
      errors.push('Section "## Acceptance Criteria" must contain at least one "- [ ] ..." checklist item.');
    }
  }

  if (sections.has('Verification')) {
    const verText = sections.get('Verification').replace(/```[\s\S]*?```/g, (block) =>
      block
        .split('\n')
        .filter((l) => !l.trim().startsWith('#') && !l.trim().startsWith('```'))
        .join('\n'),
    );
    if (verText.trim().length === 0) {
      errors.push('Section "## Verification" must include at least one concrete verification command or check.');
    }
  }

  if (!Array.isArray(data.targets) || data.targets.length === 0) {
    warnings.push('Frontmatter "targets" is empty; listing target files improves executor accuracy.');
  }

  return { errors, warnings, data };
}

export function validatePlansDir(plansDir) {
  if (!fs.existsSync(plansDir)) {
    return {
      valid: false,
      files: [],
      errors: [{ file: plansDir, message: `Directory does not exist: ${plansDir}` }],
      warnings: [],
    };
  }

  const files = listPlanFiles(plansDir);
  const errors = [];
  const warnings = [];
  const idMap = new Map();
  const parsedRecords = [];

  for (const file of files) {
    const fullPath = path.join(plansDir, file);
    const content = fs.readFileSync(fullPath, 'utf8');
    const result = validatePlanContent(file, content);

    for (const message of result.errors) {
      errors.push({ file, message });
    }
    for (const message of result.warnings) {
      warnings.push({ file, message });
    }

    if (result.data?.id) {
      const id = String(result.data.id);
      if (idMap.has(id)) {
        errors.push({ file, message: `Duplicate plan id "${id}" (already defined in ${idMap.get(id)}).` });
      } else {
        idMap.set(id, file);
      }
      parsedRecords.push({ file, data: result.data });
    }
  }

  for (const record of parsedRecords) {
    const deps = Array.isArray(record.data.depends_on) ? record.data.depends_on : [];
    for (const dep of deps) {
      if (!idMap.has(String(dep))) {
        errors.push({
          file: record.file,
          message: `Unknown dependency "${dep}" in depends_on.`,
        });
      }
    }
  }

  return {
    valid: errors.length === 0,
    files,
    errors,
    warnings,
  };
}

function readPlanMetadata(plansDir) {
  const records = [];
  for (const file of listPlanFiles(plansDir)) {
    const content = fs.readFileSync(path.join(plansDir, file), 'utf8');
    const { data } = parseFrontmatter(content);
    if (!data) continue;
    records.push({
      id: String(data.id ?? ''),
      title: String(data.title ?? file),
      status: String(data.status ?? 'open'),
      priority: String(data.priority ?? 'P2'),
      effort: String(data.effort ?? 'S'),
      category: String(data.category ?? 'general'),
      targets: Array.isArray(data.targets) ? data.targets : [],
      depends_on: Array.isArray(data.depends_on) ? data.depends_on.map(String) : [],
      filename: file,
    });
  }
  return records.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
}

export function getStatus(plansDir) {
  const plans = readPlanMetadata(plansDir);
  const counts = {
    open: 0,
    in_progress: 0,
    blocked: 0,
    done: 0,
    retired: 0,
  };
  const statusById = new Map();

  for (const plan of plans) {
    if (Object.hasOwn(counts, plan.status)) {
      counts[plan.status] += 1;
    }
    statusById.set(plan.id, plan.status);
  }

  const actionable = plans
    .filter((plan) => plan.status === 'open')
    .filter((plan) => plan.depends_on.every((dep) => statusById.get(dep) === 'done'))
    .sort((a, b) => {
      const rankDiff = (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9);
      if (rankDiff !== 0) return rankDiff;
      return a.id.localeCompare(b.id, undefined, { numeric: true });
    });

  return {
    total: plans.length,
    counts,
    nextRecommended: actionable[0] ?? null,
    plans,
  };
}

function escapeTableCell(text) {
  return String(text ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

function replaceMarkedBlock(content, startMarker, endMarker, innerBlock) {
  const pattern = new RegExp(`(${startMarker}\\r?\\n)[\\s\\S]*?(\\r?\\n${endMarker})`);
  if (pattern.test(content)) {
    return content.replace(pattern, `$1${innerBlock}$2`);
  }
  return null;
}

export function updateIndexFile(plansDir) {
  initPlansDir(plansDir);
  const readmePath = path.join(plansDir, 'README.md');
  const existing = fs.readFileSync(readmePath, 'utf8');
  const status = getStatus(plansDir);

  const nextText = status.nextRecommended
    ? `\`${status.nextRecommended.id}\` — [${escapeTableCell(status.nextRecommended.title)}](./${status.nextRecommended.filename})`
    : 'None';

  const summaryBlock = [
    `- **Open:** ${status.counts.open} | **In Progress:** ${status.counts.in_progress} | **Blocked:** ${status.counts.blocked} | **Done:** ${status.counts.done} | **Retired:** ${status.counts.retired}`,
    `- **Next Recommended:** ${nextText}`,
  ].join('\n');

  const tableHeader = [
    '| ID | Priority | Effort | Status | Category | Title | Plan |',
    '| :--- | :--- | :--- | :--- | :--- | :--- | :--- |',
  ];
  const tableRows =
    status.plans.length === 0
      ? ['| — | — | — | — | — | No plans yet | — |']
      : status.plans.map(
          (p) =>
            `| ${p.id} | ${p.priority} | ${p.effort} | ${p.status} | ${escapeTableCell(p.category)} | ${escapeTableCell(p.title)} | [${p.filename}](./${p.filename}) |`,
        );
  const tableBlock = [...tableHeader, ...tableRows].join('\n');

  let updated = existing;
  const withSummary = replaceMarkedBlock(updated, '<!-- PLANS_SUMMARY_START -->', '<!-- PLANS_SUMMARY_END -->', summaryBlock);
  const withTable = replaceMarkedBlock(
    withSummary ?? updated,
    '<!-- PLANS_TABLE_START -->',
    '<!-- PLANS_TABLE_END -->',
    tableBlock,
  );

  if (withSummary !== null && withTable !== null) {
    updated = withTable;
  } else {
    let base = loadAssetTemplate('index-template.md', FALLBACK_INDEX_TEMPLATE);
    base = replaceMarkedBlock(base, '<!-- PLANS_SUMMARY_START -->', '<!-- PLANS_SUMMARY_END -->', summaryBlock);
    base = replaceMarkedBlock(base, '<!-- PLANS_TABLE_START -->', '<!-- PLANS_TABLE_END -->', tableBlock);
    updated = base;
  }

  fs.writeFileSync(readmePath, updated, 'utf8');
  return { readmePath, status };
}

export function setPlanStatus(plansDir, idOrFilename, newStatus) {
  if (!VALID_STATUSES.includes(newStatus)) {
    throw new Error(`Invalid status "${newStatus}". Expected one of: ${VALID_STATUSES.join(', ')}`);
  }
  if (!fs.existsSync(plansDir)) {
    throw new Error(`Plans directory does not exist: ${plansDir}`);
  }

  const normalizedQuery = String(idOrFilename ?? '').trim();
  const paddedId = /^\d+$/.test(normalizedQuery) ? normalizedQuery.padStart(3, '0') : null;
  const files = listPlanFiles(plansDir);

  const match = files.find((file) => {
    if (file === normalizedQuery || file === `${normalizedQuery}.md`) return true;
    if (paddedId && file.startsWith(`${paddedId}-`)) return true;
    return false;
  });

  if (!match) {
    throw new Error(`No plan matching "${idOrFilename}" found in ${plansDir}`);
  }

  const filePath = path.join(plansDir, match);
  const original = fs.readFileSync(filePath, 'utf8');
  const lineEnding = original.includes('\r\n') ? '\r\n' : '\n';
  const normalized = original.replace(/\r\n/g, '\n');

  if (!/^status:\s*.+$/m.test(normalized)) {
    throw new Error(`Plan "${match}" is missing a "status:" line in frontmatter.`);
  }

  const updated = normalized.replace(/^status:\s*.+$/m, `status: ${newStatus}`).replace(/\n/g, lineEnding);
  fs.writeFileSync(filePath, updated, 'utf8');
  updateIndexFile(plansDir);

  return { filePath, filename: match, status: newStatus };
}

function parseCliArgs(argv) {
  const positionals = [];
  const flags = {};

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      flags.help = true;
      continue;
    }
    if (arg.startsWith('--')) {
      const eqIdx = arg.indexOf('=');
      if (eqIdx !== -1) {
        flags[arg.slice(2, eqIdx)] = arg.slice(eqIdx + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next === undefined || next.startsWith('--')) {
          flags[key] = true;
        } else {
          flags[key] = next;
          i += 1;
        }
      }
      continue;
    }
    positionals.push(arg);
  }

  return { positionals, flags };
}

function printHelp() {
  console.log(`Usage: plans.mjs <command> [options]

Commands:
  init [dir]                     Initialize plans/ and plans/README.md
  next-id [dir]                  Print the next sequential 3-digit plan ID
  create --title <text> [opts]   Create a new plan file from the template
    --dir <path>                 Plans directory (default: ./plans)
    --category <name>            Category slug (default: general)
    --priority <P0|P1|P2|P3>     Priority level (default: P2)
    --effort <XS|S|M|L|XL>       Estimated effort (default: S)
    --targets <a,b>              Comma-separated target file paths
    --depends-on <001,002>       Comma-separated prerequisite plan IDs
  validate [dir] [--json]        Validate plan files, sections, and secret hygiene
  index [dir]                    Rebuild plans/README.md summary and backlog table
  status [dir] [--json]          Print backlog counts and next recommended plan
  set-status <id> <status> [dir] Update a plan status (${VALID_STATUSES.join('|')})`);
}

function runCli(argv) {
  const { positionals, flags } = parseCliArgs(argv);
  const command = positionals[0];

  if (!command || flags.help) {
    printHelp();
    return flags.help ? 0 : 1;
  }

  const resolveDir = (posIndex = 1) => path.resolve(flags.dir ?? positionals[posIndex] ?? 'plans');

  switch (command) {
    case 'init': {
      const res = initPlansDir(resolveDir(1));
      console.log(`Initialized ${res.plansDir}${res.createdReadme ? ' (created README.md)' : ''}`);
      return 0;
    }
    case 'next-id': {
      console.log(getNextId(resolveDir(1)));
      return 0;
    }
    case 'create': {
      const targets = typeof flags.targets === 'string' ? flags.targets.split(',').map((s) => s.trim()).filter(Boolean) : [];
      const dependsOn =
        typeof flags['depends-on'] === 'string'
          ? flags['depends-on'].split(',').map((s) => s.trim()).filter(Boolean)
          : [];
      const res = createPlan({
        dir: resolveDir(1),
        title: flags.title,
        category: typeof flags.category === 'string' ? flags.category : 'general',
        priority: typeof flags.priority === 'string' ? flags.priority : 'P2',
        effort: typeof flags.effort === 'string' ? flags.effort : 'S',
        targets,
        dependsOn,
      });
      console.log(res.filePath);
      return 0;
    }
    case 'validate': {
      const result = validatePlansDir(resolveDir(1));
      if (flags.json) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        for (const warn of result.warnings) {
          console.warn(`WARN [${warn.file}]: ${warn.message}`);
        }
        for (const err of result.errors) {
          console.error(`ERROR [${err.file}]: ${err.message}`);
        }
        if (result.valid) {
          console.log(`Validated ${result.files.length} plan(s): OK`);
        }
      }
      return result.valid ? 0 : 1;
    }
    case 'index': {
      const { readmePath, status } = updateIndexFile(resolveDir(1));
      console.log(`Updated ${readmePath} (${status.total} plans)`);
      return 0;
    }
    case 'status': {
      const status = getStatus(resolveDir(1));
      if (flags.json) {
        console.log(JSON.stringify(status, null, 2));
      } else {
        console.log(
          `Plans: ${status.total} total (open=${status.counts.open}, in_progress=${status.counts.in_progress}, blocked=${status.counts.blocked}, done=${status.counts.done}, retired=${status.counts.retired})`,
        );
        console.log(
          `Next recommended: ${status.nextRecommended ? `${status.nextRecommended.id} (${status.nextRecommended.priority}) - ${status.nextRecommended.title}` : 'None'}`,
        );
      }
      return 0;
    }
    case 'set-status': {
      const [, idArg, statusArg] = positionals;
      if (!idArg || !statusArg) {
        console.error('Usage: plans.mjs set-status <id> <status> [dir]');
        return 1;
      }
      const res = setPlanStatus(resolveDir(3), idArg, statusArg);
      console.log(`Updated ${res.filename} -> ${res.status}`);
      return 0;
    }
    default: {
      console.error(`Unknown command: ${command}`);
      printHelp();
      return 1;
    }
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  try {
    process.exitCode = runCli(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  }
}
