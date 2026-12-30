#!/usr/bin/env node
// Where the bytes of a program go, compared with another one: the app made by forge and the same app written by hand.
//
//   node scripts/size-report.mjs <dir>
//
// <dir> holds forge.map and native.map (Visual C++ /MAP, GNU ld -Map or ld64 -map) and forge.bin and native.bin;
// optionally forge.log and native.log (link /VERBOSE), *.sections and *.segments (readelf -SW and -lW), *.dynamic
// (readelf -d), *.size (size -m or -A) and probes/ (small programs, each with .map and .exe). Prints Markdown.
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const lines = (text) => text.split(/\r?\n/);
const base = (path) => path.split(/[\\/]/).pop();

// Every parser returns parts { object, symbol, section, size } that add up to the bytes the map accounts for.
export function parseMap(text) {
  if (text.includes('Publics by Value')) return parseMsvc(text);
  if (text.includes('Linker script and memory map')) return parseGnu(text);
  if (text.includes('# Object files:')) return parseLd64(text);
  throw new Error('unknown map format');
}

function parseMsvc(text) {
  const contributions = [];
  const symbols = [];
  const loadAddress = parseInt(/Preferred load address is ([0-9a-f]+)/.exec(text)?.[1] ?? '0', 16);
  for (const line of lines(text)) {
    let match = /^ ([0-9a-f]{4}):([0-9a-f]{8}) ([0-9a-f]{8})H (\S+)/.exec(line);
    if (match) {
      contributions.push({ segment: match[1], at: parseInt(match[2], 16), size: parseInt(match[3], 16), name: match[4] });
      continue;
    }
    match = /^ ([0-9a-f]{4}):([0-9a-f]{8})\s+(\S+)\s+([0-9a-f]{16})\s+(?:[fi]\s+)*(\S+)$/.exec(line);
    if (match && match[1] !== '0000') symbols.push({ segment: match[1], at: parseInt(match[2], 16), name: match[3], rva: parseInt(match[4], 16) - loadAddress, object: match[5] });
  }
  const parts = [];
  for (const { segment, at, size, name } of contributions) {
    if (name === '.bss' || size === 0) continue; // .bss takes memory, not file bytes
    const end = at + size;
    // A symbol ends at the next one or at the end of its own contribution, never further.
    const inside = symbols.filter((s) => s.segment === segment && s.at >= at && s.at < end).sort((a, b) => a.at - b.at);
    // Identical code folding gives several names to one address: the first listed keeps the bytes.
    const starts = inside.filter((s, i) => i === 0 || s.at !== inside[i - 1].at);
    const nobody = name.startsWith('.rsrc') ? '(resources)' : `(no owner) ${name}`;
    const first = starts.length > 0 ? starts[0].at : end;
    if (first > at) parts.push({ object: nobody, symbol: name, section: name, size: first - at });
    starts.forEach((s, i) => {
      const object = s.object === '<linker-defined>' ? `(linker) ${name}` : s.object;
      parts.push({ object, symbol: s.name, section: name, rva: s.rva, size: (starts[i + 1]?.at ?? end) - s.at });
    });
  }
  return parts;
}

/** The .pdata of a Windows .exe has one entry per function and the map does not say whose: the .exe does. */
export function ownPdata(parts, exe) {
  const header = exe.readUInt32LE(0x3c);
  const entry = exe.readUInt16LE(header + 4) === 0x8664 ? 12 : 8; // x64, otherwise arm64
  const first = header + 24 + exe.readUInt16LE(header + 20);
  const sections = Array.from({ length: exe.readUInt16LE(header + 6) }, (_, i) => first + i * 40);
  const pdata = sections.find((at) => exe.toString('latin1', at, at + 6) === '.pdata');
  if (pdata === undefined) return parts;
  const functions = parts.filter((part) => part.rva !== undefined);
  const owned = [];
  const start = exe.readUInt32LE(pdata + 20);
  for (let at = start; at + entry <= start + exe.readUInt32LE(pdata + 8); at += entry) {
    const rva = exe.readUInt32LE(at);
    const code = functions.find((part) => rva >= part.rva && rva < part.rva + part.size);
    if (code) owned.push({ object: code.object, symbol: `.pdata of ${code.symbol}`, section: '.pdata', size: entry });
  }
  let taken = owned.reduce((total, part) => total + part.size, 0);
  const rest = parts.map((part) => {
    if (part.section !== '.pdata' || !part.object.startsWith('(no owner)')) return part;
    const used = Math.min(taken, part.size);
    taken -= used;
    return { ...part, size: part.size - used };
  });
  return [...rest.filter((part) => part.size > 0), ...owned];
}

// Sections that ld makes itself and files under the first object it read (Scrt1.o).
const LD_MADE = /^\.(interp|gnu\.hash|gnu\.version|dynsym|dynstr|dynamic|got|plt|rela?\.|eh_frame_hdr|note\.gnu\.build-id)/;

function parseGnu(text) {
  const all = lines(text);
  const parts = [];
  let output = null; // { name, loaded, end }
  let pending = null; // a section name too long for its line
  for (let i = all.indexOf('Linker script and memory map') + 1; i < all.length; i++) {
    const line = all[i];
    let match = /^(\.\S+)(?:\s+0x([0-9a-f]+)\s+0x([0-9a-f]+))?/.exec(line);
    if (match) {
      const next = /^\s+0x([0-9a-f]+)\s+0x([0-9a-f]+)/.exec(all[i + 1] ?? '');
      const address = parseInt(match[2] ?? next?.[1] ?? '0', 16);
      const length = parseInt(match[3] ?? next?.[2] ?? '0', 16);
      output = { name: match[1], loaded: address !== 0 && !/^\.t?bss/.test(match[1]), end: address + length };
      pending = null;
      continue;
    }
    match = /^ (\*fill\*|COMMON|\.\S+)(?:\s+0x([0-9a-f]+)\s+0x([0-9a-f]+)(?:\s+(.*))?)?$/.exec(line);
    let entry = null;
    if (match) {
      if (match[2] === undefined) pending = match[1];
      else entry = { name: match[1], at: parseInt(match[2], 16), size: parseInt(match[3], 16), file: match[4]?.trim() };
    } else if (pending) {
      match = /^\s+0x([0-9a-f]+)\s+0x([0-9a-f]+)\s+(\S.*)$/.exec(line);
      if (match) entry = { name: pending, at: parseInt(match[1], 16), size: parseInt(match[2], 16), file: match[3] };
    }
    if (!entry) continue;
    pending = null;
    if (!output?.loaded) continue;
    // Merged strings: the first input holds the whole pool, the others sit at the end with their old sizes.
    entry.size = Math.min(entry.size, output.end - entry.at);
    if (entry.size <= 0) continue;
    let object = '(padding)';
    if (/\.str\d+\.\d+$/.test(entry.name)) object = '(merged strings)';
    else if (entry.name !== '*fill*') {
      const file = base(entry.file ?? '(linker)');
      // A one-step g++ build compiles to a temporary object with a random name.
      object = LD_MADE.test(entry.name) ? `(linker) ${output.name}` : /^cc\w{6}\.o$/.test(file) ? 'main.o' : file;
    }
    parts.push({ object, symbol: entry.name, section: output.name, size: entry.size });
  }
  return parts;
}

function parseLd64(text) {
  const objects = [];
  const sections = [];
  const parts = [];
  let part = '';
  for (const line of lines(text)) {
    if (line.startsWith('# Object files:')) part = 'objects';
    else if (line.startsWith('# Sections:')) part = 'sections';
    else if (line.startsWith('# Symbols:')) part = 'symbols';
    else if (line.startsWith('# Dead Stripped')) break;
    else if (part === 'objects') {
      const match = /^\[\s*(\d+)\]\s+(.+)$/.exec(line);
      if (match) objects[Number(match[1])] = base(match[2]);
    } else if (part === 'sections') {
      const match = /^0x([0-9A-F]+)\s+0x([0-9A-F]+)\s+\S+\s+(\S+)/.exec(line);
      if (match) sections.push({ at: parseInt(match[1], 16), size: parseInt(match[2], 16), name: match[3] });
    } else if (part === 'symbols') {
      const match = /^0x([0-9A-F]+)\s+0x([0-9A-F]+)\s+\[\s*(\d+)\] (.*)$/.exec(line);
      if (!match) continue;
      const at = parseInt(match[1], 16);
      const size = parseInt(match[2], 16);
      const section = sections.find((s) => at >= s.at && at < s.at + s.size)?.name;
      if (!section || size === 0 || section === '__bss' || section === '__common') continue;
      const index = Number(match[3]);
      parts.push({ object: index === 0 ? `(linker) ${section}` : objects[index], symbol: match[4], section, size });
    }
  }
  return parts;
}

/** Bytes per key ('object', 'section' or 'symbol'), largest first. */
export function totals(parts, key) {
  const sums = new Map();
  for (const part of parts) {
    let name = part.object;
    // Anonymous namespaces get a different hash in each build.
    if (key === 'symbol') name = `${part.object} ${part.symbol.replace(/\?A0x[0-9a-f]+/g, '?A')}`;
    else if (key === 'section') name = part.section.replace(/\$.*$/, '');
    sums.set(name, (sums.get(name) ?? 0) + part.size);
  }
  return [...sums].sort((a, b) => b[1] - a[1]);
}

/** Why link /VERBOSE loaded an object: the chain of first references, up to the program's own objects or the entry. */
export function whyLoaded(log, object) {
  const loads = [];
  let found = null;
  for (const line of lines(log)) {
    const text = line.trim();
    let match;
    if (text.startsWith('Found ')) found = { symbol: text.slice(6), by: undefined };
    else if (found && (match = /^Referenced in (.+)$/.exec(text))) found.by ??= match[1];
    else if (found && (match = /^Loaded (.+\))$/.exec(text))) {
      loads.push({ loaded: match[1], ...found });
      found = null;
    }
  }
  const chain = [];
  let step = loads.find((load) => load.loaded.toLowerCase().endsWith(`(${object.toLowerCase()})`));
  while (step && !chain.includes(step)) {
    chain.push(step);
    const by = step.by;
    step = loads.find((load) => load.loaded === by);
  }
  return chain;
}

/** readelf -SW: what the sections hold in the file, and what is left (headers and alignment gaps). */
export function elfLayout(sectionsText, fileSize) {
  const sections = [];
  for (const line of lines(sectionsText)) {
    const match = /^\s*\[\s*\d+\]\s+(\.\S+)\s+(\S+)\s+[0-9a-f]+\s+([0-9a-f]+)\s+([0-9a-f]+)/.exec(line);
    if (match && match[2] !== 'NOBITS') sections.push({ name: match[1], offset: parseInt(match[3], 16), size: parseInt(match[4], 16) });
  }
  const content = sections.reduce((total, s) => total + s.size, 0);
  return { sections, content, rest: fileSize - content };
}

const number = (value) => value.toLocaleString('en-US');
const signed = (value) => (value > 0 ? '+' : '') + number(value);
const cell = (text) => text.replaceAll('|', '\\|');

function table(title, head, rows) {
  return [`### ${title}`, '', `| ${head} | forge | hand-written | difference |`, '|---|---:|---:|---:|',
    ...rows.map(([name, a, b]) => `| ${cell(name)} | ${number(a)} | ${number(b)} | ${signed(a - b)} |`), ''].join('\n');
}

// Rows of [name, forge, hand-written], the largest difference first.
function compare(forge, native) {
  const a = new Map(forge);
  const b = new Map(native);
  return [...new Set([...a.keys(), ...b.keys()])]
    .map((name) => [name, a.get(name) ?? 0, b.get(name) ?? 0])
    .sort((x, y) => y[1] - y[2] - (x[1] - x[2]) || y[1] - x[1]);
}

// The C++ exception handling and name printing that the C++ runtime can bring into a program.
const RUNTIME = ['undname.obj', 'std_type_info.obj', 'throw_bad_alloc.obj', 'xthrow.obj', 'throw.obj', 'std_exception.obj', 'ehhelpers.obj', 'frame.obj'];

function probes(path) {
  const names = readdirSync(path('probes')).filter((n) => n.endsWith('.map')).map((n) => n.slice(0, -4));
  const out = ['### Probes (bytes kept from each object)', '', `| program | .exe | ${RUNTIME.join(' | ')} |`, `|---|${'---:|'.repeat(RUNTIME.length + 1)}`];
  for (const name of names) {
    const sums = totals(parseMap(readFileSync(path(`probes/${name}.map`), 'utf8')), 'object');
    const bytes = (object) => sums.filter(([key]) => key.endsWith(`:${object}`)).reduce((total, [, size]) => total + size, 0);
    out.push(`| ${name} | ${number(statSync(path(`probes/${name}.exe`)).size)} | ${RUNTIME.map((o) => number(bytes(o))).join(' | ')} |`);
  }
  return [...out, ''];
}

export function report(dir) {
  const path = (name) => join(dir, name);
  const read = (name) => (existsSync(path(name)) ? readFileSync(path(name), 'utf8') : '');
  const sides = ['forge', 'native'];
  const [forge, native] = sides.map((side) => {
    const parts = parseMap(read(`${side}.map`));
    const exe = readFileSync(path(`${side}.bin`));
    return exe.length > 0x40 && exe.toString('latin1', 0, 2) === 'MZ' ? ownPdata(parts, exe) : parts;
  });
  const file = sides.map((side) => statSync(path(`${side}.bin`)).size);
  const mapped = [forge, native].map((parts) => parts.reduce((total, part) => total + part.size, 0));
  const out = [table('File', 'what', [['file', ...file], ['in the map', ...mapped], ['outside it (headers, relocations, alignment, signature)', file[0] - mapped[0], file[1] - mapped[1]]])];
  out.push(table('By section', 'section', compare(totals(forge, 'section'), totals(native, 'section'))));
  out.push(table('By object', 'object', compare(totals(forge, 'object'), totals(native, 'object'))));
  out.push(table('By symbol (only what differs)', 'object and symbol', compare(totals(forge, 'symbol'), totals(native, 'symbol')).filter(([, a, b]) => a !== b)));

  if (read('forge.sections')) {
    const layouts = sides.map((side, i) => elfLayout(read(`${side}.sections`), file[i]));
    out.push(table('ELF file', 'what', [['section contents', layouts[0].content, layouts[1].content], ['headers and alignment gaps', layouts[0].rest, layouts[1].rest]]));
    out.push(table('ELF sections', 'section', compare(...layouts.map((l) => l.sections.map((s) => [s.name, s.size])))));
  }
  const kept = { segments: (line) => /^\s*LOAD/.test(line), dynamic: (line) => line.includes('NEEDED'), size: () => true };
  for (const side of sides) {
    for (const [extra, keep] of Object.entries(kept)) {
      const text = read(`${side}.${extra}`);
      if (text) out.push(`### ${side}: ${extra}`, '', '```', ...lines(text).filter(keep), '```', '');
    }
  }
  for (const side of sides) {
    const log = read(`${side}.log`);
    if (!log) continue;
    out.push(`### ${side}: why the C++ runtime objects were loaded`, '');
    for (const object of RUNTIME) {
      const chain = whyLoaded(log, object);
      if (chain.length > 0) out.push(`- ${object}: ${chain.map((s) => `\`${s.symbol.replaceAll('`', "'")}\` wanted by ${s.by ?? 'the entry point'}`).join(' <- ')}`);
    }
    out.push('');
  }
  if (existsSync(path('probes'))) out.push(...probes(path));
  return out.join('\n');
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) {
    console.error('usage: node scripts/size-report.mjs <dir>');
    process.exit(1);
  }
  console.log(report(process.argv[2]));
}
