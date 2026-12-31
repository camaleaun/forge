import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { generateProject, runtimeFilesFor } from '../../src/gen/index.ts';
import { generateCmakeWindows } from '../../src/gen/cmake-windows.ts';
import { generateSetupInfo } from '../../src/gen/windows-setup.ts';
import { generateManifest, generateResources, upgradeCode, windowsVersion } from '../../src/gen/windows-resources.ts';
import { generateWindowsUi } from '../../src/gen/windows.ts';
import { ICO_SIZES, buildIco } from '../../src/icon/ico.ts';
import { decodePng, svgOf } from '../icon/helpers.ts';
import { helloI18nIr, helloI18nOptions, helloIr, node, serializers, variantsIr } from './helpers.ts';
import { stepsIr } from './native/steps-irs.ts';

const golden = (folder: string, name: string) => fileURLToPath(new URL(`../golden/${folder}/${name}`, import.meta.url));

describe('given the hello IR and the windows target', () => {
  const files = generateProject(helloIr(), 'windows');
  for (const name of ['ui_windows.cpp', 'setup.cpp', 'CMakeLists.txt', 'app.rc', 'app.manifest']) {
    it(`when generating, then ${name} matches golden/ir-hello-windows`, (t) => {
      t.assert.fileSnapshot(files.get(name) as string, golden('ir-hello-windows', name), { serializers });
    });
  }
  it('when generating, then there is nothing of the other targets', () => {
    assert.deepEqual([...files.keys()].sort(), ['CMakeLists.txt', 'actions.cpp', 'app.manifest', 'app.rc', 'cli_router.cpp', 'forge_app.hpp', 'msi-patch.xml', 'setup.cpp', 'ui_windows.cpp']);
  });
  it('when the runtime files are listed, then the window kit, the console and the setup are there, and no HTTP', () => {
    assert.deepEqual(runtimeFilesFor(undefined, 'windows'), ['main.cpp', 'cli_surface.hpp', 'win_kit.hpp', 'win_theme.hpp', 'win_theme.cpp', 'win_console.cpp', 'win_setup.hpp', 'win_setup.cpp', 'win_wizard.hpp', 'win_wizard.cpp']);
  });
});

describe('given the hello IR with language packs and the windows target', () => {
  it('when generating the UI, then it matches golden/ir-hello-i18n-windows/ui_windows.cpp', (t) => {
    t.assert.fileSnapshot(generateWindowsUi(helloI18nIr(), helloI18nOptions()), golden('ir-hello-i18n-windows', 'ui_windows.cpp'), { serializers });
  });
  it('when the Language menu is off, then no menu is made', () => {
    assert.ok(generateWindowsUi(helloI18nIr(), helloI18nOptions()).includes('const char* const menu_values[] = {"", "en", "pt-BR"};'));
    assert.doesNotMatch(generateWindowsUi(helloI18nIr(), helloI18nOptions({ menu: false })), /menu/i);
  });
  it('when downloads are possible, then WinHTTP is linked and its adapter copied; a bundled language needs neither', () => {
    const bundled = helloI18nOptions({ bundle: { tag: 'pt-BR', text: 'x' } });
    assert.ok(runtimeFilesFor(helloI18nOptions(), 'windows').includes('http_windows.cpp'));
    assert.ok(!runtimeFilesFor(bundled, 'windows').includes('http_windows.cpp'));
    assert.match(generateProject(helloI18nIr(), 'windows', { i18n: helloI18nOptions() }).get('CMakeLists.txt') as string, /winhttp/);
    assert.doesNotMatch(generateProject(helloI18nIr(), 'windows', { i18n: bundled }).get('CMakeLists.txt') as string, /http/);
  });
  it('when a language dropdown has no pack to offer, then it is an error', () => {
    assert.throws(() => generateWindowsUi(helloI18nIr()), /<select language> needs at least one language pack/);
  });
});

describe('given @media variants, steps and buttons with colors', () => {
  it('when a variant changes the layout or the paint, then it becomes a condition, the later rule winning', () => {
    const source = generateWindowsUi(variantsIr());
    assert.ok(source.includes('S((g_vw >= 400 && g_vh <= 300 ? 2 : (g_vw <= 500 ? 4 : 12)))'), 'gap, in cascade order');
    assert.ok(source.includes('const bool row_window_0 = (g_vw <= 500 ? true : false);'));
    assert.match(source, /\(g_vw >= 450 \? -1 : (S\(100\)|s100)\)/, 'width: auto');
    assert.ok(source.includes('if ((g_vw <= 500)) fill_round(dc, boxes[0], (g_vw <= 500 ? RGB(0x10, 0x20, 0x30) : theme::color(COLOR_3DFACE)), S((g_vw <= 500 ? 6 : 0)));'), source);
  });
  it('when the app has steps, then each one is a screen with its size, and a missing side is the root size', () => {
    const source = generateWindowsUi(stepsIr());
    assert.ok(source.includes('static constexpr SIZE screens[] = {{420, 180}, {600, 200}};'));
    assert.match(source, /\.go_step = \[\]\(StepId id\) \{ show_step\(/);
  });
  it('when a button has a background, then forge draws it; a plain one keeps the look of the system', () => {
    const ir = helloIr();
    ir.root.children.push(node('button', 'red', { content: { kind: 'literal', value: 'Red' }, style: { background: '#ff0000ff' } }));
    const source = generateWindowsUi(ir);
    assert.match(source, /L"Red", WS_VISIBLE \| WS_TABSTOP \| BS_OWNERDRAW/);
    assert.match(source, /L"Greet", WS_VISIBLE \| WS_TABSTOP,/);
  });
});

describe('given an app without a button that runs an action', () => {
  // /W4 warns about a switch with only a default (C4065).
  it('when the windows target is generated, then there is no command to handle', () => {
    const ir = helloIr();
    ir.root.children = [node('text', 't1', { content: { kind: 'literal', value: 'T' } })];
    ir.handlers = [];
    assert.doesNotMatch(generateWindowsUi(ir), /WM_COMMAND:/);
  });
});

describe('given the version of the app', () => {
  it('when it becomes a Windows version, then release candidates come in order and before the final one', () => {
    assert.deepEqual(windowsVersion('0.5.0-rc.1'), [0, 5, 0, 1]);
    assert.deepEqual(windowsVersion('0.5.0-rc.12+build'), [0, 5, 0, 12]);
    assert.deepEqual(windowsVersion('0.5.0'), [0, 5, 0, 65535]);
    assert.deepEqual(windowsVersion('1.2.3-beta'), [1, 2, 3, 0]);
  });
  it('when it has a prerelease, then CMake gets the numbers and the file name and the properties the whole version', () => {
    const ir = helloIr();
    ir.app.version = '0.5.0-rc.1';
    const cmake = generateCmakeWindows(ir);
    assert.ok(cmake.includes('project(hello VERSION 0.5.0 LANGUAGES CXX RC)'));
    assert.ok(cmake.includes('set(CPACK_PACKAGE_FILE_NAME "hello-0.5.0-rc.1-windows-${FORGE_ARCH}${FORGE_VARIANT_SUFFIX}")'));
    const rc = generateResources(ir, false);
    assert.ok(rc.includes('FILEVERSION 0,5,0,1'));
    assert.ok(rc.includes('VALUE "ProductVersion", "0.5.0-rc.1"'));
  });
});

describe('given the resources of a Windows app', () => {
  it('when the description has quotes and accents, then the script escapes the quotes', () => {
    assert.ok(generateResources(helloIr(), true, { description: 'A "small" olá' }).includes('VALUE "Comments", "A ""small"" olá"'));
  });
  it('when the manifest is read, then it asks for the modern controls, UTF-8, per-monitor DPI and no administrator', () => {
    const manifest = generateManifest('local.forge.hello');
    for (const text of ['Microsoft.Windows.Common-Controls', '>UTF-8</activeCodePage>', '>PerMonitorV2</dpiAwareness>', 'level="asInvoker"', 'name="local.forge.hello"']) assert.ok(manifest.includes(text), text);
  });
  it('when the manifest is written, then it spends nothing on a declaration or on indentation', () => {
    const manifest = generateManifest('local.forge.hello');
    assert.match(manifest, /^<assembly /);
    assert.doesNotMatch(manifest, />\s+</);
    assert.ok(Buffer.byteLength(manifest) <= 1100, `${Buffer.byteLength(manifest)} bytes`);
  });
  // CMake's Visual Studio generator asks for frame pointers (/Oy-); on arm64 they cost one more 512-byte block or two.
  it('when the program is compiled, then it keeps no frame pointers', () => {
    assert.ok(generateCmakeWindows(helloIr()).includes('set(CMAKE_CXX_FLAGS_RELEASE "/O1 /Oy /DNDEBUG")'));
  });
  it('when the app has an icon, then app.ico holds a PNG of every size and app.rc refers to it', () => {
    const ico = Buffer.from(buildIco(svgOf('<rect width="100" height="100" fill="orange"/>')));
    assert.deepEqual([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)], [0, 1, ICO_SIZES.length]);
    ICO_SIZES.forEach((size, index) => {
      const at = 6 + 16 * index;
      const [length, offset] = [ico.readUInt32LE(at + 8), ico.readUInt32LE(at + 12)];
      assert.equal(ico[at], size % 256);
      assert.equal(decodePng(ico.subarray(offset, offset + length)).width, size);
    });
    assert.ok(generateResources(helloIr(), true).includes('1 ICON "app.ico"'));
    assert.ok(!generateResources(helloIr(), false).includes('ICON'));
  });
});

describe('given the installers of a Windows app', () => {
  it('when the upgrade code is made, then it is a version 5 UUID that depends only on the app id, forever the same', () => {
    assert.equal(upgradeCode('local.forge.hello'), upgradeCode('local.forge.hello'));
    assert.notEqual(upgradeCode('local.forge.hello'), upgradeCode('local.forge.other'));
    assert.match(upgradeCode('local.forge.hello'), /^[0-9A-F]{8}-[0-9A-F]{4}-5[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/);
    // The RFC 9562 example: DNS name space, www.example.com.
    assert.equal(upgradeCode('www.example.com'), '2ED6657D-E927-568B-95E1-2665A8AEA6A2');
  });
  it('when the app is built, then the program gets the name of the release file, and only the .msi comes from CPack', () => {
    const cmake = generateCmakeWindows(helloIr(), false, { appId: 'local.forge.hello' });
    assert.ok(cmake.includes('COMMAND "${CMAKE_COMMAND}" -E copy_if_different "$<TARGET_FILE:hello>" "${CMAKE_BINARY_DIR}/hello-0.1.0-windows-${FORGE_ARCH}${FORGE_VARIANT_SUFFIX}.exe"'));
    assert.ok(cmake.includes('set(CPACK_GENERATOR "WIX")'));
    assert.doesNotMatch(cmake, /INNO|ZIP/);
    assert.ok(cmake.includes('set(CPACK_PACKAGE_INSTALL_REGISTRY_KEY "local.forge.hello")'));
    assert.ok(cmake.includes('set(CPACK_WIX_INSTALL_SCOPE perMachine)'));
    assert.ok(cmake.includes(`set(CPACK_WIX_UPGRADE_GUID "${upgradeCode('local.forge.hello')}")`));
  });
  it('when the app has an icon, then the installers use it', () => {
    assert.ok(generateCmakeWindows(helloIr(), false, { icon: true }).includes('set(CPACK_WIX_PRODUCT_ICON "${CMAKE_CURRENT_SOURCE_DIR}/app.ico")'));
    assert.ok(!generateCmakeWindows(helloIr()).includes('app.ico'));
  });
  it('when the C library is linked, then the Universal CRT is the one of Windows and the rest is inside the program', () => {
    const cmake = generateCmakeWindows(helloIr());
    assert.ok(cmake.includes('set(CMAKE_MSVC_RUNTIME_LIBRARY MultiThreaded)'));
    assert.ok(cmake.includes('/NODEFAULTLIB:libucrt.lib /DEFAULTLIB:ucrt.lib'));
  });
  it('when the app speaks other languages, then the setup knows their names, and which one the program carries', () => {
    const source = generateSetupInfo(helloI18nIr(), 'local.forge.hello', helloI18nOptions({ bundle: { tag: 'pt-BR', text: 'x' } }));
    assert.match(source, /\{"en", "English"\},\s+\{"pt-BR", "Portugu/);
    assert.match(source, /, languages, 2, "pt-BR"\};/);
    assert.match(generateSetupInfo(helloIr(), 'local.forge.hello'), /, nullptr, 0, ""\};/);
  });
  it('when the program knows itself, then a newer version has a bigger number', () => {
    const number = (version: string) => {
      const ir = helloIr();
      ir.app.version = version;
      const source = generateSetupInfo(ir, 'local.forge.hello');
      assert.ok(source.includes(`"local.forge.hello", "hello", "${version}"`), source);
      return BigInt(/0x[0-9a-f]{16}/.exec(source)![0]);
    };
    const order = ['0.4.9', '0.5.0-rc.1', '0.5.0-rc.12', '0.5.0', '0.10.0', '1.0.0'].map(number);
    order.slice(1).forEach((value, index) => assert.ok(value > order[index], String(index)));
  });
});

describe('given an app with a long column of labels and buttons', () => {
  const column = (count: number): ReturnType<typeof helloIr> => {
    const ir = helloIr();
    for (let i = 0; i < count; ++i) ir.root.children.push(node('text', `label${i}`, { content: { kind: 'literal', value: `Label ${i}` } }));
    return ir;
  };

  // Sizes: a table and one loop instead of a measure and a move written out for each control.
  it('when the windows target is generated, then the column is written as data; a short one is written out', () => {
    assert.match(generateWindowsUi(column(30)), /stack_column\(h, fonts, stack_window_0_0, 32, /);
    assert.doesNotMatch(generateWindowsUi(column(30)), /measure_text\(h\[5\]/);
    assert.doesNotMatch(generateWindowsUi(column(3)), /stack_column/);
  });
});

describe('given a long column that also holds what a table cannot', () => {
  it('when the windows target is generated, then each long run between those is still written as data', () => {
    const ir = helloIr();
    const labels = (from: number) => Array.from({ length: 10 }, (_, i) => node('text', `label${from + i}`, { content: { kind: 'literal', value: 'L' } }));
    ir.root.children = [...labels(0), node('view', 'spacer', { style: { flex: 1 } }), ...labels(10)];
    ir.states = [];
    const source = generateWindowsUi(ir);
    assert.equal(source.match(/static constexpr Stacked /g)?.length, 2);
    assert.match(source, /at_window_0 = stack_column\(h, fonts, stack_window_0_0, 10, /);
  });
});

describe('given steps with many labels', () => {
  // What is in a step is shown with it: the step's own condition guards the table as well.
  it('when the windows target is generated, then each step writes its column as data', () => {
    const ir = helloIr();
    const step = (id: string) => node('step', id, { children: Array.from({ length: 10 }, (_, i) => node('text', `${id}${i}`, { content: { kind: 'literal', value: 'L' } })) });
    ir.root.children = [node('steps', 'steps_1', { children: [step('one'), step('two')] })];
    ir.states = [];
    ir.handlers = [];
    ir.commands = [];
    const out = generateWindowsUi(ir);
    assert.equal(out.match(/stack_column\(h, fonts, /g)?.length, 2);
    // The size a step needs comes from the same table: nothing of it is measured control by control.
    assert.equal(out.match(/stack_size\(h, fonts, stack_(one|two)_0, 10, /g)?.length, 2);
    assert.doesNotMatch(out, /measure_text\(h\[/);
    assert.equal(out.match(/static constexpr Stacked /g)?.length, 2);
    // Controls shown under the same condition are shown by one loop.
    assert.match(out, /for \(int i = 0; i < 10; \+\+i\) ShowWindow\(h\[i\], g_step == 0 \? SW_SHOWNA : SW_HIDE\);/);
    assert.match(out, /for \(int i = 10; i < 20; \+\+i\) ShowWindow\(h\[i\], g_step == 1 \? /);
    assert.equal(out.match(/ShowWindow\(h\[/g)?.length, 2);
  });
});
