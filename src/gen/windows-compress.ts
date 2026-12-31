// "forge": { "windows": { "compress": "upx" | "xz" | "lzms" } }: the release .exe is compressed. The program that the
// app is, and that the .msi installs, is built as always.
//   upx        the program packed by the UPX of the machine that builds: it unpacks itself in memory.
//   xz, lzms   a stub of forge's (runtime/compress/win_stub.cpp) that carries the program compressed, writes it to
//              Temp and runs it; xz is LZMA (runtime/lzma/), lzms the Compression API of Windows.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export type CompressMethod = 'upx' | 'xz' | 'lzms';
export const COMPRESS_METHODS: CompressMethod[] = ['upx', 'xz', 'lzms'];

const RUNTIME = new URL('./runtime/', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, RUNTIME), 'utf8');
export const RESOURCE_ID = 101; // forge_pack::kResource
const PAYLOAD = 'forge-payload.bin';

// What the stub adds to the project: the sources of the packer and of the stub, and the resources of the stub.
export function compressFiles(method: CompressMethod | undefined, resources: string): [string, string][] {
  if (method === undefined || method === 'upx') return [];
  const names = ['win_pack.cpp', 'win_payload.hpp', 'win_stub.cpp'].map((name) => `compress/${name}`);
  if (method === 'xz') names.push(...readdirSync(new URL('lzma/', RUNTIME)).map((name) => `lzma/${name}`));
  return [...names.map((name): [string, string] => [name, read(name)]), ['stub.rc', `${resources}\n${RESOURCE_ID} RCDATA "${PAYLOAD}"\n`]];
}

const ENCODER = ['LzmaEnc.c', 'LzFind.c', 'LzFindOpt.c', 'CpuArch.c', 'Bra86.c', 'Bra.c'];
const DECODER = ['LzmaDec.c', 'Bra86.c', 'Bra.c'];
const lines = (names: string[]): string => names.map((name) => `  ${name}`).join('\n');

// What makes the release file, `release`, out of the program `name`: in place of the plain copy.
export function compressCmake(method: CompressMethod, name: string, appId: string, release: string): string {
  if (method === 'upx') {
    const how = 'Get it from https://github.com/upx/upx/releases (or: winget install upx.upx) and put it on PATH, or pass -DFORGE_UPX=<path to upx.exe>. forge does not download it.';
    return `# "compress": "upx"
find_program(FORGE_UPX NAMES upx)
if(NOT FORGE_UPX)
  message(FATAL_ERROR "forge.windows.compress \\"upx\\" needs UPX 5.3 or later, which is not on this machine. ${how}")
endif()
execute_process(COMMAND "\${FORGE_UPX}" --version OUTPUT_VARIABLE upx_version)
string(REGEX MATCH "^upx ([0-9]+\\\\.[0-9]+)" upx_found "\${upx_version}")
if(NOT upx_found OR CMAKE_MATCH_1 VERSION_LESS 5.3)
  message(FATAL_ERROR "forge.windows.compress \\"upx\\" needs UPX 5.3 or later (\${FORGE_UPX} is older or is not UPX). ${how}")
endif()

add_custom_command(TARGET ${name} POST_BUILD VERBATIM
  COMMAND "\${CMAKE_COMMAND}" -E rm -f ${release}
  COMMAND "\${FORGE_UPX}" --best --lzma -q -o ${release} "$<TARGET_FILE:${name}>")`;
  }
  const xz = method === 'xz';
  const encoder = xz ? ENCODER.map((file) => `lzma/${file}`) : [];
  const decoder = xz ? DECODER.map((file) => `lzma/${file}`) : [];
  const defines = `${xz ? 'FORGE_XZ Z7_ST ' : ''}UNICODE NOMINMAX WIN32_LEAN_AND_MEAN _HAS_EXCEPTIONS=0 _CRT_SECURE_NO_WARNINGS`;
  const libraries = ['bcrypt', ...(xz ? [] : ['cabinet'])];
  const options = '$<$<COMPILE_LANGUAGE:CXX>:/GR- /Gy /Gw /utf-8 /W4 /wd4100>';
  return `# "compress": "${method}". forge-pack runs here, while building: it is made for the machine the app is made for.
add_executable(forge-pack
${lines(['compress/win_pack.cpp', ...encoder])}
)
target_compile_definitions(forge-pack PRIVATE ${defines})
target_compile_options(forge-pack PRIVATE ${options})
target_link_libraries(forge-pack PRIVATE ${libraries.join(' ')})
add_custom_command(OUTPUT "\${CMAKE_BINARY_DIR}/${PAYLOAD}"
  COMMAND forge-pack "$<TARGET_FILE:${name}>" "\${CMAKE_BINARY_DIR}/${PAYLOAD}"
  DEPENDS ${name} forge-pack VERBATIM)
add_custom_target(forge-payload DEPENDS "\${CMAKE_BINARY_DIR}/${PAYLOAD}")

# The download: it carries the program compressed, with its icon, manifest and version. It runs from the folder of the
# download, so its DLLs come from System32, never from beside it.
add_executable(forge-stub WIN32
${lines(['compress/win_stub.cpp', 'stub.rc', ...decoder])}
)
add_dependencies(forge-stub forge-payload)
set_source_files_properties(stub.rc PROPERTIES OBJECT_DEPENDS "\${CMAKE_BINARY_DIR}/${PAYLOAD}")
target_include_directories(forge-stub PRIVATE "\${CMAKE_BINARY_DIR}")
target_compile_definitions(forge-stub PRIVATE "FORGE_APP_ID=\\"${appId}\\"" ${defines})
target_compile_options(forge-stub PRIVATE ${options})
target_link_options(forge-stub PRIVATE /ENTRY:mainCRTStartup /MANIFEST:NO /INCREMENTAL:NO /OPT:REF /OPT:ICF /NODEFAULTLIB:libucrt.lib /DEFAULTLIB:ucrt.lib /DEPENDENTLOADFLAG:0x800)
target_link_libraries(forge-stub PRIVATE user32 advapi32 ole32 shell32 ${libraries.join(' ')})

add_custom_command(TARGET forge-stub POST_BUILD VERBATIM
  COMMAND "\${CMAKE_COMMAND}" -E copy_if_different "$<TARGET_FILE:forge-stub>" ${release})`;
}
