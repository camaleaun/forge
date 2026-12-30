import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { elfLayout, ownPdata, parseMap, totals, whyLoaded } from '../../scripts/size-report.mjs';

const script = fileURLToPath(new URL('../../scripts/size-report.mjs', import.meta.url));
const fixture = (name: string): string => fileURLToPath(new URL(`../fixtures/size-report/${name}`, import.meta.url));
const read = (name: string): string => readFileSync(fixture(name), 'utf8');
const byObject = (name: string) => Object.fromEntries(totals(parseMap(read(name)), 'object'));
const sum = (values: number[]): number => values.reduce((a, b) => a + b, 0);

describe('size-report: Visual C++ map', () => {
  const sizes = byObject('msvc.map');
  it('ends each symbol at its contribution and gives the rest to an explicit "no owner"', () => {
    assert.equal(sizes['main.obj'], 0x40);
    assert.equal(sizes['libcpmt:xthrow.obj'], 0x30); // two folded names, counted once
    assert.equal(sizes['ucrt:api-ms-win-crt-heap-l1-1-0.dll'], 0x10); // up to the next symbol, a static one
    assert.equal(sizes['ui_windows.obj'], 0x80);
    assert.equal(sizes['libvcruntime:undname.obj'], 0x30); // not beyond .rdata
    assert.equal(sizes['(no owner) .rdata'], 0x10);
    assert.equal(sizes['(no owner) .pdata'], 0x18);
    assert.equal(sizes['(no owner) .idata$6'], 0x20); // the symbol at ffff8000 is outside every contribution
    assert.equal(sizes['(linker) .rdata$voltmd'], 0x18);
    assert.equal(sizes['(resources)'], 0x80);
  });
  it('accounts for every byte of the contributions, without .bss, and accepts CRLF', () => {
    assert.equal(sum(Object.values(sizes)), 0x100 + 0x40 + 0x18 + 0x20 + 0x18 + 0x80);
    const crlf = parseMap(read('msvc.map').replaceAll('\n', '\r\n'));
    assert.equal(sum(crlf.map((part) => part.size)), sum(Object.values(sizes)));
  });
  it('gives each .pdata entry to the object of its function, which only the .exe says', () => {
    const exe = Buffer.alloc(0x400);
    exe.writeUInt32LE(0x80, 0x3c); // e_lfanew
    exe.writeUInt32LE(0x4550, 0x80);
    exe.writeUInt16LE(0x8664, 0x84);
    exe.writeUInt16LE(1, 0x86); // one section, no optional header
    exe.write('.pdata', 0x98);
    exe.writeUInt32LE(24, 0x98 + 8);
    exe.writeUInt32LE(0x200, 0x98 + 20);
    exe.writeUInt32LE(0x1000, 0x200); // main
    exe.writeUInt32LE(0x1080, 0x200 + 12); // build
    const owned = Object.fromEntries(totals(ownPdata(parseMap(read('msvc.map')), exe), 'object'));
    assert.equal(owned['main.obj'], 0x40 + 12);
    assert.equal(owned['ui_windows.obj'], 0x80 + 12);
    assert.equal(owned['(no owner) .pdata'], undefined);
  });
  it('says what made the linker load an object, up to the first cause', () => {
    assert.deepEqual(whyLoaded(read('msvc-verbose.log'), 'undname.obj').map((step) => `${step.loaded} <- ${step.symbol} <- ${step.by ?? ''}`), [
      'libvcruntime.lib(undname.obj) <- __unDName <- libvcruntime.lib(std_type_info.obj)',
      'libvcruntime.lib(std_type_info.obj) <- __std_type_info_destroy_list <- LIBCMT.lib(tncleanup.obj)',
      'LIBCMT.lib(tncleanup.obj) <- __scrt_uninitialize_type_info <- LIBCMT.lib(exe_main.obj)',
      'LIBCMT.lib(exe_main.obj) <- mainCRTStartup <- ',
    ]);
    assert.deepEqual(whyLoaded(read('msvc-verbose.log'), 'absent.obj'), []);
  });
});

describe('size-report: GNU ld and ld64 maps', () => {
  it('reads GNU ld input sections, wrapped names and padding, without discarded or unloaded ones', () => {
    // ld files the whole merged string pool under its first input and lists the others past the end of the section.
    assert.deepEqual(byObject('gnu.map'), { '(linker) .interp': 0x1c, 'main.o': 0x40, '(merged strings)': 0x20, '(padding)': 6, 'ui_linux.cpp.o': 0xa });
  });
  it('reads ld64 symbols, without dead-stripped or zero-fill ones', () => {
    assert.deepEqual(byObject('ld64.map'), { 'main.cpp.o': 0xa0 });
  });
  it('splits an ELF file into section bytes and the rest', () => {
    const layout = elfLayout(read('elf.sections'), 0x3000);
    assert.equal(layout.content, 0x1c + 0x1b + 0x117);
    assert.equal(layout.rest, 0x3000 - layout.content);
  });
});

describe('size-report: command', () => {
  it('writes the differences by object and symbol, with every row', () => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-size-'));
    try {
      const many = Array.from({ length: 40 }, (_, i) => ` 0001:${(i * 4).toString(16).padStart(8, '0')}       f${i}   0000000140001000 f   o${i}.obj`);
      writeFileSync(join(dir, 'forge.map'), read('msvc.map').replace(/^ 0001:[0-9a-f]{8} {7}.*\n/gm, '').replace('Static symbols\n', `Static symbols\n${many.join('\n')}\n`));
      copyFileSync(fixture('msvc.map'), join(dir, 'native.map'));
      writeFileSync(join(dir, 'forge.bin'), Buffer.alloc(2048));
      writeFileSync(join(dir, 'native.bin'), Buffer.alloc(1024));
      const run = spawnSync(process.execPath, [script, dir], { encoding: 'utf8' });
      assert.equal(run.status, 0, run.stderr);
      assert.match(run.stdout, /\| file \| 2,048 \| 1,024 \| \+1,024 \|/);
      assert.match(run.stdout, /\| o39\.obj \| 100 \| 0 \| \+100 \|/);
      assert.match(run.stdout, /\| main\.obj \| 0 \| 64 \| -64 \|/);
      for (let i = 0; i < 39; i++) assert.ok(run.stdout.includes(`| o${i}.obj f${i} |`), `symbol f${i}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
