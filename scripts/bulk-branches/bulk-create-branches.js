#!/usr/bin/env node
/**
 * Bulk branch creation from a CSV (Swadhaar admin, Branch Management).
 *
 * Creates each row through the same API as "Add Branch" in the admin portal
 * (POST /user/v1/masters/branch/create), so the same rules apply: one code per tenant, one name per district,
 * the branch gets the next branch id, and it shows in Branch Management straight away.
 *
 * CSV columns (header row required, any order, see branches-template.csv):
 *   state, district, branch_code, branch_name
 * State and district are matched by name (case and extra spaces ignored) against the tenant's master list.
 *
 * Usage:
 *   node bulk-create-branches.js branches.csv            check only: validates every row, creates nothing
 *   node bulk-create-branches.js branches.csv --apply    creates the branches
 *
 * Settings (environment variables):
 *   API_BASE        middleware URL, e.g. https://swadhaar-middleware-qa.tekdinext.com
 *   TENANT_ID       Swadhaar tenant id
 *   CHANNEL_ID      optional, default swadhaar-channel
 *   ADMIN_USERNAME + ADMIN_PASSWORD   an admin login (the script signs in), or
 *   TOKEN           an admin access token instead of the login
 *
 * A result file <csv name>.result.csv is written next to the CSV with each row's status:
 *   created / exists (already there, skipped) / error / ok (check only).
 * Re-running the same file is safe: branches already created come back as "exists".
 * Needs Node 18 or later (built-in fetch); no packages to install.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/;
const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 .'()-]*$/;
const NAME_MAX = 100;
const COLUMNS = ['state', 'district', 'branch_code', 'branch_name'];

const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
const key = (value) => clean(value).toLowerCase();

/** RFC 4180 CSV: quoted fields, "" escapes, commas and line breaks inside quotes, BOM from Excel */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const input = text.replace(/^﻿/, '');
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"' && input[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => clean(f) !== ''));
}

const csvField = (value) => {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

function fail(message) {
  console.error(`\nError: ${message}\n`);
  process.exit(1);
}

function readSettings() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith('--'));
  if (!file) fail('give the CSV file: node bulk-create-branches.js branches.csv [--apply]');
  const settings = {
    file: path.resolve(file),
    apply: args.includes('--apply'),
    apiBase: clean(process.env.API_BASE).replace(/\/+$/, ''),
    tenantId: clean(process.env.TENANT_ID),
    channelId: clean(process.env.CHANNEL_ID) || 'swadhaar-channel',
    token: clean(process.env.TOKEN).replace(/^Bearer\s+/i, ''),
    username: clean(process.env.ADMIN_USERNAME),
    password: process.env.ADMIN_PASSWORD || '',
  };
  if (!fs.existsSync(settings.file)) fail(`file not found: ${settings.file}`);
  if (!settings.apiBase) fail('set API_BASE (the middleware URL)');
  if (!settings.tenantId) fail('set TENANT_ID');
  if (!settings.token && !(settings.username && settings.password)) {
    fail('set ADMIN_USERNAME and ADMIN_PASSWORD (or TOKEN)');
  }
  return settings;
}

function makeApi(settings) {
  let token = settings.token;
  const headers = () => ({
    'Content-Type': 'application/json',
    Accept: 'application/json',
    Authorization: `Bearer ${token}`,
    tenantid: settings.tenantId,
    'X-Tenant-Id': settings.tenantId,
    'X-Channel-Id': settings.channelId,
  });

  async function call(route, body) {
    const res = await fetch(`${settings.apiBase}${route}`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify(body ?? {}),
    });
    let json = null;
    try {
      json = await res.json();
    } catch {
      // non-JSON error page
    }
    if (!res.ok) {
      const message = json?.params?.errmsg || json?.message || json?.error || res.statusText;
      const error = new Error(Array.isArray(message) ? message.join('; ') : String(message));
      error.status = res.status;
      throw error;
    }
    return json?.result;
  }

  async function login() {
    if (token) return;
    const res = await fetch(`${settings.apiBase}/user/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', tenantid: settings.tenantId },
      body: JSON.stringify({ username: settings.username, password: settings.password }),
    });
    const json = await res.json().catch(() => null);
    token = json?.result?.access_token;
    if (!res.ok || !token) fail(`login failed: ${json?.params?.errmsg || res.statusText}`);
  }

  return { call, login };
}

/** Reads and checks the CSV rows on their own (before any lookup) */
function readRows(file) {
  const table = parseCsv(fs.readFileSync(file, 'utf8'));
  if (table.length < 2) fail('the CSV has no rows under the header');
  const header = table[0].map((h) => key(h).replace(/[\s-]+/g, '_'));
  const missing = COLUMNS.filter((c) => !header.includes(c));
  if (missing.length) fail(`missing column(s): ${missing.join(', ')}. Expected: ${COLUMNS.join(', ')}`);
  const at = Object.fromEntries(COLUMNS.map((c) => [c, header.indexOf(c)]));

  const codesSeen = new Map();
  const namesSeen = new Map();
  return table.slice(1).map((cells, i) => {
    const row = {
      line: i + 2,
      state: clean(cells[at.state]),
      district: clean(cells[at.district]),
      code: clean(cells[at.branch_code]).toUpperCase(),
      name: clean(cells[at.branch_name]),
      status: '',
      message: '',
      branchId: '',
    };
    const problems = [];
    if (!row.state) problems.push('state is empty');
    if (!row.district) problems.push('district is empty');
    if (!row.code) problems.push('branch_code is empty');
    else if (!CODE_PATTERN.test(row.code)) problems.push('branch_code must be 1-20 letters, digits, hyphens or underscores');
    if (!row.name) problems.push('branch_name is empty');
    else if (row.name.length > NAME_MAX) problems.push(`branch_name is longer than ${NAME_MAX} characters`);
    else if (!NAME_PATTERN.test(row.name)) problems.push("branch_name may use letters, digits, spaces and . ' ( ) -");

    if (row.code) {
      if (codesSeen.has(row.code)) problems.push(`branch_code repeats line ${codesSeen.get(row.code)}`);
      else codesSeen.set(row.code, row.line);
    }
    const nameKey = `${key(row.state)}|${key(row.district)}|${key(row.name)}`;
    if (row.name && row.district) {
      if (namesSeen.has(nameKey)) problems.push(`same branch name in this district on line ${namesSeen.get(nameKey)}`);
      else namesSeen.set(nameKey, row.line);
    }
    if (problems.length) {
      row.status = 'error';
      row.message = problems.join('; ');
    }
    return row;
  });
}

/** State and district names to their master-list values */
async function resolveLocations(api, rows) {
  const states = await api.call('/user/v1/masters/state/list', {});
  const districts = await api.call('/user/v1/masters/district/list', {});
  const stateByName = new Map((states || []).map((s) => [key(s.name), s]));
  const districtByState = new Map();
  (districts || []).forEach((d) => {
    const list = districtByState.get(d.stateValue) || new Map();
    list.set(key(d.name), d);
    districtByState.set(d.stateValue, list);
  });

  rows.forEach((row) => {
    if (row.status) return;
    const state = stateByName.get(key(row.state));
    if (!state) {
      row.status = 'error';
      row.message = `state "${row.state}" not found`;
      return;
    }
    const inState = districtByState.get(state.value) || new Map();
    const district = inState.get(key(row.district));
    if (!district) {
      const close = [...inState.values()]
        .map((d) => d.name)
        .filter((n) => key(n).startsWith(key(row.district).slice(0, 3)))
        .slice(0, 5);
      row.status = 'error';
      row.message = `district "${row.district}" not found in ${state.name}` + (close.length ? ` (did you mean: ${close.join(', ')})` : '');
      return;
    }
    row.districtValue = district.value;
  });
}

function writeResult(file, rows) {
  const out = file.replace(/\.csv$/i, '') + '.result.csv';
  const lines = [
    ['line', 'state', 'district', 'branch_code', 'branch_name', 'status', 'branch_id', 'message'].join(','),
    ...rows.map((r) =>
      [r.line, r.state, r.district, r.code, r.name, r.status, r.branchId, r.message].map(csvField).join(',')
    ),
  ];
  fs.writeFileSync(out, lines.join('\n') + '\n');
  return out;
}

async function main() {
  const settings = readSettings();
  const rows = readRows(settings.file);
  const api = makeApi(settings);
  await api.login();
  await resolveLocations(api, rows);

  const ready = rows.filter((r) => !r.status);
  console.log(`\n${rows.length} row(s): ${ready.length} ready, ${rows.length - ready.length} with problems.`);

  if (!settings.apply) {
    ready.forEach((r) => {
      r.status = 'ok';
      r.message = 'ready to create (run again with --apply)';
    });
  } else {
    for (const [i, row] of ready.entries()) {
      try {
        const created = await api.call('/user/v1/masters/branch/create', {
          districtValue: row.districtValue,
          code: row.code,
          name: row.name,
        });
        row.status = 'created';
        row.branchId = created?.value ?? '';
      } catch (error) {
        // 409: the code is taken, or the district already has a branch with this name
        row.status = error.status === 409 ? 'exists' : 'error';
        row.message = error.message;
        if (error.status === 401 || error.status === 403) {
          fail(`not allowed (${error.status}): ${error.message}. Use a Swadhaar admin login.`);
        }
      }
      process.stdout.write(`\r  ${i + 1}/${ready.length} done`);
    }
    process.stdout.write('\n');
  }

  const counts = rows.reduce((acc, r) => ({ ...acc, [r.status]: (acc[r.status] || 0) + 1 }), {});
  rows
    .filter((r) => r.status === 'error' || r.status === 'exists')
    .forEach((r) => console.log(`  line ${r.line} [${r.status}] ${r.code} ${r.name}: ${r.message}`));
  console.log(`\nResult: ${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', ')}`);
  console.log(`Details: ${writeResult(settings.file, rows)}`);
  if (!settings.apply) console.log('Nothing was created. Run again with --apply to create the "ok" rows.\n');
}

main().catch((error) => fail(error.message));
