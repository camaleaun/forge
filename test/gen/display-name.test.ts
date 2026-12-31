import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateProject } from '../../src/gen/index.ts';
import { buildProjectIr } from '../../src/project/build.ts';
import { appIdFor } from '../../src/project/app-id.ts';
import { helloIr } from './helpers.ts';

const ID = 'io.github.example.hello';
const named = () => {
  const ir = helloIr();
  ir.app.displayName = 'Hello Forge';
  return ir;
};
const file = (target: string, name: string, ir = named(), appId = ID) => generateProject(ir, target, { appId }).get(name) as string;

describe('given an app with a display name', () => {
  it('when generating for macOS, then the bundle, the menu, the volume and the installed .app show it, and the program keeps the technical name', () => {
    const cmake = file('macos', 'CMakeLists.txt');
    assert.match(cmake, /add_executable\(hello MACOSX_BUNDLE/);
    assert.match(cmake, /MACOSX_BUNDLE_BUNDLE_NAME "Hello Forge"/);
    assert.match(cmake, /MACOSX_BUNDLE_GUI_IDENTIFIER "io\.github\.example\.hello"/);
    assert.match(cmake, /install\(DIRECTORY "\$<TARGET_BUNDLE_DIR:hello>\/" DESTINATION "Hello Forge\.app" USE_SOURCE_PERMISSIONS\)/);
    assert.match(cmake, /set\(CPACK_DMG_VOLUME_NAME "Hello Forge"\)/);
    assert.match(cmake, /set\(CPACK_PACKAGE_FILE_NAME "hello-0\.1\.0-Darwin"\)/);
    assert.match(file('macos', 'ui_macos.mm'), /@"Quit Hello Forge"/);
    const dmg = file('macos', 'dmg/setup.applescript');
    assert.match(dmg, /tell disk "Hello Forge"/);
    assert.match(dmg, /item "Hello Forge\.app"/);
  });

  it('when generating for Windows, then the file properties, the setup and the .msi show it, and files and folders do not', () => {
    const rc = file('windows', 'app.rc');
    assert.match(rc, /VALUE "ProductName", "Hello Forge"/);
    assert.match(rc, /VALUE "FileDescription", "Hello Forge"/);
    assert.match(rc, /VALUE "OriginalFilename", "hello\.exe"/);
    assert.match(file('windows', 'setup.cpp'), /"io\.github\.example\.hello", "hello", "0\.1\.0", [^,]+, nullptr, 0, "", "Hello Forge"\};/);
    const cmake = file('windows', 'CMakeLists.txt');
    assert.match(cmake, /set\(CPACK_PACKAGE_NAME "Hello Forge"\)/);
    assert.match(cmake, /set\(CPACK_PACKAGE_INSTALL_DIRECTORY "hello"\)/);
    assert.match(cmake, /set\(CPACK_PACKAGE_EXECUTABLES hello "Hello Forge"\)/);
  });

  it('when generating for Linux, then the launcher, the metainfo and the snap show it', () => {
    assert.match(file('linux', `${ID}.desktop`), /\nName=Hello Forge\nExec=hello\n/);
    assert.match(file('linux', `${ID}.metainfo.xml`), /<name>Hello Forge<\/name>/);
    assert.match(file('linux', 'snap/snapcraft.yaml'), /\ntitle: "Hello Forge"\n/);
  });

  it('when the window has no title, then the display name is the title', () => {
    const ir = named();
    delete ir.root.title;
    assert.match(file('macos', 'ui_macos.mm', ir), /setTitle:@"Hello Forge"/);
    assert.match(file('windows', 'ui_windows.cpp', ir), /L"forge-window", L"Hello Forge"/);
    assert.match(file('linux', 'ui_linux.cpp', ir), /gtk_window_set_title\(GTK_WINDOW\(window\), "Hello Forge"\)/);
  });
});

describe('given forge.appId and forge.displayName in package.json', () => {
  it('when the target is any of the three, then the custom id is used (macOS takes no "_", Linux no "-")', () => {
    const pkg = { name: 'hello', forge: { appId: 'org.example.My_App-x' } };
    assert.equal(appIdFor(pkg, 'macos'), 'org.example.My-App-x');
    assert.equal(appIdFor(pkg, 'windows'), 'org.example.My_App-x');
    assert.equal(appIdFor(pkg, 'linux'), 'org.example.My_App_x');
  });

  const fixture = fileURLToPath(new URL('../fixtures/hello-app', import.meta.url));
  const withForge = async (forge: unknown) => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-name-'));
    try {
      cpSync(fixture, dir, { recursive: true });
      const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ ...pkg, forge }));
      return await buildProjectIr(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it('when the display name is good, then the IR carries it', async () => {
    assert.equal((await withForge({ displayName: 'fTorrent' })).ir!.app.displayName, 'fTorrent');
    assert.equal((await withForge({})).ir!.app.displayName, undefined);
  });

  it('when it could break a file name or a generated file, then the build names the setting', async () => {
    for (const bad of ['', ' x', 'x.', 'a/b', 'a\\b', 'a"b', 'a\nb', 'a;b', 'a$b', 'x'.repeat(65), 7]) {
      const { errors } = await withForge({ displayName: bad });
      assert.match(errors[0] ?? '', /^package\.json: forge\.displayName/, JSON.stringify(bad));
    }
  });
});
