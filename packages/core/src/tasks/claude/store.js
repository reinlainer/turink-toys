'use strict';

const fs = require('fs');
const path = require('path');
const { HOME, dirs } = require('../../kernel/paths');
const { fail } = require('../../kernel/errors');
const jsonFile = require('../../kernel/json-file');

// The Claudes a person made: a list of names, and one data folder each that
// holds the sign-in, settings and session list of that Claude. The Claude
// opened from the Dock is always the first entry and keeps the folder the app
// itself uses.

const ROOT = path.join(dirs.support, 'claude');
const FOLDERS = path.join(ROOT, 'profiles');
const FILE = path.join(ROOT, 'profiles.json');

const DEFAULT_ID = 'default';
const DEFAULT_NAME = 'Claude';
const NAME_LIMIT = 60;

// An id is also a folder name, so nothing that could lead out of FOLDERS
// counts as one.
function isId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(value);
}

function folderOf(id) {
  return id === DEFAULT_ID ? path.join(HOME, 'Library', 'Application Support', 'Claude') : path.join(FOLDERS, id);
}

function folderIds() {
  let entries;
  try {
    entries = fs.readdirSync(FOLDERS, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  return entries.filter((entry) => entry.isDirectory() && isId(entry.name)).map((entry) => entry.name).sort();
}

// The saved list, or null with `damaged` when the file does not hold one.
function readFile() {
  try {
    const list = jsonFile.read(FILE);
    if (list === null) return { list: [], damaged: false };
    if (Array.isArray(list)) return { list, damaged: false };
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
  }
  return { list: [], damaged: true };
}

// Reading never writes. A data folder missing from the list, because the file
// was lost or the folder was put back from the Trash, is listed under a name
// made from its id, so a sign-in is never out of reach.
function load() {
  const { list, damaged } = readFile();
  const seen = new Set();
  const claudes = list.filter((entry) => {
    if (!entry || !isId(entry.id) || seen.has(entry.id)) return false;
    seen.add(entry.id);
    return true;
  });
  for (const entry of claudes) if (typeof entry.name !== 'string' || !entry.name.trim()) entry.name = nameFrom(entry.id);
  for (const id of folderIds()) if (!seen.has(id)) claudes.push({ id, name: nameFrom(id) });
  const own = claudes.find((entry) => entry.id === DEFAULT_ID) || { id: DEFAULT_ID, name: DEFAULT_NAME };
  return { claudes: [own, ...claudes.filter((entry) => entry !== own)], damaged };
}

function nameFrom(id) {
  if (id === DEFAULT_ID) return DEFAULT_NAME;
  return id.replace(/^claude-/, 'Claude ');
}

// A damaged file is set aside before a new one takes its place, since it may
// still hold the names.
function save(claudes) {
  if (readFile().damaged) fs.renameSync(FILE, `${FILE}.damaged-${Date.now()}`);
  jsonFile.write(FILE, claudes);
}

function checkName(claudes, value, ownId = null) {
  const name = String(value ?? '').normalize('NFC').trim();
  if (!name || name.length > NAME_LIMIT || /[\u0000-\u001f\u007f]/.test(name)) {
    fail('CLAUDE_NAME_INVALID', `A name needs 1 to ${NAME_LIMIT} characters.`, { hint: 'Pass another --name.' });
  }
  const taken = claudes.some((entry) => entry.id !== ownId && entry.name.normalize('NFC').toLowerCase() === name.toLowerCase());
  if (taken) fail('CLAUDE_NAME_TAKEN', `Another Claude is already named "${name}".`, { hint: 'Pass another --name.' });
  return name;
}

function find(claudes, id) {
  const entry = claudes.find((item) => item.id === id);
  if (!entry) {
    fail('CLAUDE_UNKNOWN', `There is no Claude with the id "${id}".`, {
      hint: 'Run "turink-toys claude.list --json" for the ids.',
    });
  }
  return entry;
}

function add(value) {
  const { claudes } = load();
  const name = checkName(claudes, value);
  let n = 2;
  while (claudes.some((entry) => entry.id === `claude-${n}`) || fs.existsSync(folderOf(`claude-${n}`))) n += 1;
  const entry = { id: `claude-${n}`, name };
  fs.mkdirSync(folderOf(entry.id), { recursive: true, mode: 0o700 });
  save([...claudes, entry]);
  return entry;
}

function rename(id, value) {
  const { claudes } = load();
  const entry = find(claudes, id);
  entry.name = checkName(claudes, value, id);
  save(claudes);
  return entry;
}

// Moves one a person added among the others they added. Position 1 is right
// below the default one, which always stays first, and a number past the end
// means the end.
function reorder(id, position) {
  const { claudes } = load();
  const entry = find(claudes, id);
  if (id === DEFAULT_ID) {
    fail('INVALID_INPUT', 'The Claude opened from the Dock always comes first.', { hint: 'Move one of the others.' });
  }
  const [own, ...added] = claudes.filter((item) => item !== entry);
  const at = Math.min(Math.max(position - 1, 0), added.length);
  added.splice(at, 0, entry);
  save([own, ...added]);
  return { id, position: at + 1 };
}

function forget(id) {
  const { claudes } = load();
  save(claudes.filter((entry) => entry.id !== id));
}

// The settings the app on this folder keeps, which change when it signs in.
function configOf(id) {
  return path.join(folderOf(id), 'config.json');
}

// Whether the Claude on this folder holds a sign-in. Only the names of the
// settings are looked at, never their values. A folder without settings has
// not been used, so nobody is signed in there; settings that cannot be read, or
// are empty because they are being written, say nothing either way.
function signedIn(id) {
  try {
    const text = fs.readFileSync(configOf(id), 'utf8');
    return Object.keys(JSON.parse(text)).some((key) => key.startsWith('oauth:tokenCache'));
  } catch (err) {
    return err.code === 'ENOENT' ? false : null;
  }
}

module.exports = { ROOT, FILE, FOLDERS, DEFAULT_ID, folderOf, configOf, load, find, checkName, add, rename, reorder, forget, signedIn };
