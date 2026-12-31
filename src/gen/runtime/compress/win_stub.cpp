// The download of an app built with "forge": { "windows": { "compress": "xz" | "lzms" } }: a small program that
// carries the real one compressed, writes it to a folder of this account and runs it, with nothing to see.
//
//   the folder   Temp of this account\forge-<app id>-<hash of the program>, which only this account and the
//                administrators write. Run as an administrator: a new folder that only administrators write.
//   the file     keeps the name of the download (the program reads it: <name>.exe is the app, another name the setup).
//                Its SHA-256 is checked through a handle that lets nobody else write, rename or delete it, held while
//                the program runs.
//   afterwards   the file and the folder are removed; what a stopped run left is removed by the next one.
//
// Nothing is loaded in memory by hand and no code is rewritten: a file is written and started by Windows as any other.
#include "win_payload.hpp"

#include <aclapi.h>
#include <sddl.h>
#include <shlobj.h>

#ifdef FORGE_XZ
#include "../lzma/Bra.h"
#include "../lzma/LzmaDec.h"
#else
#include <compressapi.h>
#endif

#include <cstring>
#include <cwchar>
#include <initializer_list>

#ifndef FORGE_APP_ID
#error FORGE_APP_ID names the folders of the app
#endif
#define FORGE_WIDE2(text) L##text
#define FORGE_WIDE(text) FORGE_WIDE2(text)

namespace {

constexpr wchar_t kPrefix[] = L"forge-" FORGE_WIDE(FORGE_APP_ID) L"-";

// Paths without std::wstring, which would more than double the size of this program.
constexpr int kLong = 1024;
using Path = wchar_t[kLong];

bool join(Path& out, std::initializer_list<const wchar_t*> parts) {
  int length = 0;
  for (const wchar_t* part : parts) {
    const int more = lstrlenW(part);
    if (length + more >= kLong) return false;
    std::memcpy(out + length, part, static_cast<std::size_t>(more) * sizeof(wchar_t));
    length += more;
  }
  out[length] = L'\0';
  return true;
}

bool administrator() {
  SID_IDENTIFIER_AUTHORITY authority = SECURITY_NT_AUTHORITY;
  PSID group = nullptr;
  BOOL member = FALSE;
  if (AllocateAndInitializeSid(&authority, 2, SECURITY_BUILTIN_DOMAIN_RID, DOMAIN_ALIAS_RID_ADMINS, 0, 0, 0, 0, 0, 0, &group)) {
    CheckTokenMembership(nullptr, group, &member);
    FreeSid(group);
  }
  return member != FALSE;
}

// Who owns the folders of this run, as text: the administrators, or this account.
bool owner(Path& out) {
  if (administrator()) return join(out, {L"S-1-5-32-544"});
  HANDLE token = nullptr;
  alignas(TOKEN_USER) unsigned char user[256];
  DWORD size = 0;
  if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token)) return false;
  LPWSTR text = nullptr;
  bool ok = false;
  if (GetTokenInformation(token, TokenUser, user, sizeof user, &size) && ConvertSidToStringSidW(reinterpret_cast<TOKEN_USER*>(user)->User.Sid, &text)) {
    ok = join(out, {text});
    LocalFree(text);
  }
  CloseHandle(token);
  return ok;
}

bool create_folder(const wchar_t* path, const wchar_t* sid, bool elevated) {
  // Nothing inherited from the folder above: TEMP may be anywhere.
  Path rules;
  if (!join(rules, {L"O:", sid, L"D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;", elevated ? L"0x1200a9;;;BU" : L"FA;;;", elevated ? L"" : sid, L")"})) return false;
  SECURITY_ATTRIBUTES security = {sizeof security, nullptr, FALSE};
  if (!ConvertStringSecurityDescriptorToSecurityDescriptorW(rules, SDDL_REVISION_1, &security.lpSecurityDescriptor, nullptr)) return false;
  const bool made = CreateDirectoryW(path, &security) != FALSE;
  LocalFree(security.lpSecurityDescriptor);
  return made;
}

// A folder that is what it says: not a link to somewhere else, and of the expected owner. The handle keeps anybody from
// renaming or deleting it. INVALID_HANDLE_VALUE otherwise.
HANDLE hold_folder(const wchar_t* path, const wchar_t* sid) {
  const HANDLE folder = CreateFileW(path, READ_CONTROL | FILE_READ_ATTRIBUTES | FILE_LIST_DIRECTORY, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_EXISTING,
                                    FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT, nullptr);
  if (folder == INVALID_HANDLE_VALUE) return folder;
  BY_HANDLE_FILE_INFORMATION info = {};
  PSID found = nullptr;
  PSECURITY_DESCRIPTOR descriptor = nullptr;
  LPWSTR text = nullptr;
  const bool ours = GetFileInformationByHandle(folder, &info) && (info.dwFileAttributes & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT)) == FILE_ATTRIBUTE_DIRECTORY &&
                    GetSecurityInfo(folder, SE_FILE_OBJECT, OWNER_SECURITY_INFORMATION, &found, nullptr, nullptr, nullptr, &descriptor) == ERROR_SUCCESS &&
                    ConvertSidToStringSidW(found, &text) && lstrcmpW(sid, text) == 0;
  LocalFree(text);
  LocalFree(descriptor);
  if (ours) return folder;
  CloseHandle(folder);
  return INVALID_HANDLE_VALUE;
}

// The folders that other versions and stopped runs left. What is running stays: Windows does not delete it.
void sweep(const wchar_t* base, const wchar_t* keep, const wchar_t* sid) {
  Path pattern, path, inside;
  WIN32_FIND_DATAW entry;
  if (!join(pattern, {base, L"\\", kPrefix, L"*"})) return;
  const HANDLE search = FindFirstFileW(pattern, &entry);
  if (search == INVALID_HANDLE_VALUE) return;
  do {
    // The id of another app may start as this one does: only 16 hexadecimal digits follow.
    const wchar_t* rest = entry.cFileName + lstrlenW(kPrefix);
    if (std::wcslen(rest) != 16 || std::wcsspn(rest, L"0123456789abcdef") != 16) continue;
    if (!join(path, {base, L"\\", entry.cFileName}) || lstrcmpiW(path, keep) == 0 || !join(inside, {path, L"\\*"})) continue;
    const HANDLE folder = hold_folder(path, sid);
    if (folder == INVALID_HANDLE_VALUE) continue;
    WIN32_FIND_DATAW file;
    const HANDLE files = FindFirstFileW(inside, &file);
    if (files != INVALID_HANDLE_VALUE) {
      do {
        if (!(file.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) && join(inside, {path, L"\\", file.cFileName})) DeleteFileW(inside);
      } while (FindNextFileW(files, &file));
      FindClose(files);
    }
    CloseHandle(folder);
    RemoveDirectoryW(path);
  } while (FindNextFileW(search, &entry));
  FindClose(search);
}

// The file, opened so that it cannot change, when it is the program; INVALID_HANDLE_VALUE otherwise.
HANDLE hold_program(const wchar_t* path, const forge_pack::Header& header, unsigned char* buffer) {
  const HANDLE file = CreateFileW(path, GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, 0, nullptr);
  if (file == INVALID_HANDLE_VALUE) return file;
  unsigned char hash[32];
  DWORD done = 0;
  if (GetFileSize(file, nullptr) == header.size && ReadFile(file, buffer, header.size, &done, nullptr) && done == header.size && forge_pack::sha256(buffer, done, hash) &&
      std::memcmp(hash, header.hash, sizeof hash) == 0) {
    return file;
  }
  CloseHandle(file);
  return INVALID_HANDLE_VALUE;
}

#ifdef FORGE_XZ
void* take(ISzAllocPtr, size_t size) { return HeapAlloc(GetProcessHeap(), 0, size); }
void give(ISzAllocPtr, void* memory) {
  if (memory) HeapFree(GetProcessHeap(), 0, memory);
}
const ISzAlloc kAlloc = {take, give};

bool expand(const forge_pack::Header& header, const unsigned char* data, SIZE_T length, unsigned char* out) {
  SizeT size = header.size, read = length;
  ELzmaStatus status;
  if (LzmaDecode(out, &size, data, &read, header.props, 5, LZMA_FINISH_END, &status, &kAlloc) != SZ_OK || size != header.size) return false;
#ifdef _M_ARM64
  z7_BranchConv_ARM64_Dec(out, size, 0);
#else
  UInt32 state = Z7_BRANCH_CONV_ST_X86_STATE_INIT_VAL;
  z7_BranchConvSt_X86_Dec(out, size, 0, &state);
#endif
  return true;
}
#else
bool expand(const forge_pack::Header& header, const unsigned char* data, SIZE_T length, unsigned char* out) {
  DECOMPRESSOR_HANDLE decompressor = nullptr;
  if (!CreateDecompressor(COMPRESS_ALGORITHM_LZMS, nullptr, &decompressor)) return false;
  SIZE_T size = 0;
  const bool ok = Decompress(decompressor, data, length, out, header.size, &size) != FALSE && size == header.size;
  CloseDecompressor(decompressor);
  return ok;
}
#endif

// Writes beside and renames, so the file is never there in half.
bool write_program(const wchar_t* path, const unsigned char* bytes, DWORD size) {
  wchar_t id[16];
  wsprintfW(id, L".%lu.tmp", GetCurrentProcessId());
  Path fresh;
  if (!join(fresh, {path, id})) return false;
  const HANDLE file = CreateFileW(fresh, GENERIC_WRITE, 0, nullptr, CREATE_NEW, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (file == INVALID_HANDLE_VALUE) return false;
  DWORD done = 0;
  const bool ok = WriteFile(file, bytes, size, &done, nullptr) && done == size;
  CloseHandle(file);
  if (ok && MoveFileExW(fresh, path, MOVEFILE_REPLACE_EXISTING)) return true;
  DeleteFileW(fresh);
  return false;
}

// Says why, where the caller looks: its pipe or console, or a window when there is neither.
int fail(const wchar_t* reason, bool quiet) {
  char line[512];
  const int length = WideCharToMultiByte(CP_UTF8, 0, reason, -1, line, sizeof line - 1, nullptr, nullptr);
  const HANDLE error = GetStdHandle(STD_ERROR_HANDLE);
  DWORD done = 0;
  if (GetFileType(error) != FILE_TYPE_UNKNOWN) {
    line[length - 1] = '\n';
    WriteFile(error, line, static_cast<DWORD>(length), &done, nullptr);
  } else if (!quiet) {
    MessageBoxW(nullptr, reason, nullptr, MB_ICONERROR);
  }
  return 1;
}

// Starts the program as this one was started, waits for it and returns its exit code.
int run(const wchar_t* program, const wchar_t* outer, bool quiet) {
  STARTUPINFOW startup = {};
  GetStartupInfoW(&startup);
  const HANDLE input = GetStdHandle(STD_INPUT_HANDLE), output = GetStdHandle(STD_OUTPUT_HANDLE), error = GetStdHandle(STD_ERROR_HANDLE);
  // The program borrows the console of its parent, which is now this one: take the console of the caller first, for a
  // run with arguments. The handles of the caller are kept, so what had none still has none.
  if (__argc > 1) {
    AttachConsole(ATTACH_PARENT_PROCESS);
    SetStdHandle(STD_INPUT_HANDLE, input);
    SetStdHandle(STD_OUTPUT_HANDLE, output);
    SetStdHandle(STD_ERROR_HANDLE, error);
  }
  startup.dwFlags |= STARTF_USESTDHANDLES;
  startup.hStdInput = input;
  startup.hStdOutput = output;
  startup.hStdError = error;
  // For what the program writes about itself, such as the start with Windows: the download, not the copy in Temp.
  static wchar_t packed[33800];
  lstrcpyW(packed, program);
  lstrcatW(packed, L"|");
  lstrcatW(packed, outer);
  SetEnvironmentVariableW(L"FORGE_PACKED", packed);
  PROCESS_INFORMATION process = {};
  // The command line goes untouched: every argument as it came.
  if (!CreateProcessW(program, GetCommandLineW(), nullptr, nullptr, TRUE, 0, nullptr, nullptr, &startup, &process)) return fail(L"The program could not be started.", quiet);
  // Ending this one ends the program, as if they were one; what the program starts goes on.
  const HANDLE job = CreateJobObjectW(nullptr, nullptr);
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits = {};
  limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK;
  if (job && SetInformationJobObject(job, JobObjectExtendedLimitInformation, &limits, sizeof limits)) AssignProcessToJobObject(job, process.hProcess);
  AllowSetForegroundWindow(process.dwProcessId);
  // Takes a message of its own, so Windows does not show the busy pointer for this process, which has no window.
  MSG message;
  PostThreadMessageW(GetCurrentThreadId(), WM_NULL, 0, 0);
  GetMessageW(&message, nullptr, 0, 0);
  WaitForSingleObject(process.hProcess, INFINITE);
  DWORD code = 1;
  GetExitCodeProcess(process.hProcess, &code);
  CloseHandle(process.hThread);
  CloseHandle(process.hProcess);
  return static_cast<int>(code);
}

}  // namespace

int main(int argc, char** argv) {
  // Signing out ends the programs in order: this one after the app (0x280 by default), which may be saving.
  SetProcessShutdownParameters(0x100, 0);
  bool quiet = false;
  for (int i = 1; i < argc; ++i) quiet = quiet || std::strcmp(argv[i], "--quiet") == 0;
  static wchar_t outer[32768];
  const DWORD written = GetModuleFileNameW(nullptr, outer, 32768);
  if (written == 0 || written >= 32768) return fail(L"The program could not be started.", quiet);
  const wchar_t* name = std::wcsrchr(outer, L'\\') + 1;

  const HRSRC resource = FindResourceW(nullptr, MAKEINTRESOURCEW(forge_pack::kResource), RT_RCDATA);
  const HGLOBAL loaded = resource ? LoadResource(nullptr, resource) : nullptr;
  const auto* payload = static_cast<const unsigned char*>(loaded ? LockResource(loaded) : nullptr);
  const DWORD length = payload ? SizeofResource(nullptr, resource) : 0;
  forge_pack::Header header = {};
  if (length > sizeof header) std::memcpy(&header, payload, sizeof header);
  constexpr DWORD kLargest = 256u << 20;
  unsigned char checked[32];
  if (header.magic != forge_pack::kMagic || header.size == 0 || header.size > kLargest ||
      !forge_pack::sha256(payload + sizeof header, static_cast<DWORD>(length - sizeof header), checked) || std::memcmp(checked, header.packed, sizeof checked) != 0) {
    return fail(L"This file is damaged. Download it again.", quiet);
  }

  auto* bytes = static_cast<unsigned char*>(VirtualAlloc(nullptr, header.size, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE));
  if (!bytes) return fail(L"Not enough memory.", quiet);

  const bool elevated = administrator();
  Path sid, base;
  PWSTR local = nullptr;
  const bool found = SUCCEEDED(SHGetKnownFolderPath(FOLDERID_LocalAppData, 0, nullptr, &local)) && join(base, {local, L"\\Temp"});
  CoTaskMemFree(local);
  if (!found || !owner(sid)) return fail(L"The temporary folder of this account was not found.", quiet);
  CreateDirectoryW(base, nullptr);

  // The same folder for the same program, so what Windows keeps by path (the firewall) is asked once. A new one for an
  // administrator, and when the usual one cannot be used.
  Path folder_path, program;
  HANDLE folder = INVALID_HANDLE_VALUE, held = INVALID_HANDLE_VALUE;
  for (int attempt = 0; attempt < 4 && held == INVALID_HANDLE_VALUE; ++attempt) {
    unsigned char random[8] = {};
    const bool fresh = elevated || attempt >= 2;
    if (fresh) BCryptGenRandom(nullptr, random, sizeof random, BCRYPT_USE_SYSTEM_PREFERRED_RNG);
    const unsigned char* from = fresh ? random : header.hash;
    wchar_t hex[17] = L"";
    for (int i = 0; i < 8; ++i) {
      hex[2 * i] = L"0123456789abcdef"[from[i] >> 4];
      hex[2 * i + 1] = L"0123456789abcdef"[from[i] & 15];
    }
    if (!join(folder_path, {base, L"\\", kPrefix, hex}) || !join(program, {folder_path, L"\\", name})) break;
    create_folder(folder_path, sid, elevated);
    folder = hold_folder(folder_path, sid);
    if (folder == INVALID_HANDLE_VALUE) continue;
    held = hold_program(program, header, bytes);
    if (held == INVALID_HANDLE_VALUE) {
      unsigned char hash[32];
      if (!expand(header, payload + sizeof header, length - sizeof header, bytes) || !forge_pack::sha256(bytes, header.size, hash) || std::memcmp(hash, header.hash, sizeof hash) != 0) {
        CloseHandle(folder);
        RemoveDirectoryW(folder_path);
        return fail(L"This file is damaged. Download it again.", quiet);
      }
      if (write_program(program, bytes, header.size)) held = hold_program(program, header, bytes);
    }
    if (held == INVALID_HANDLE_VALUE) CloseHandle(folder);
  }
  VirtualFree(bytes, 0, MEM_RELEASE);
  if (held == INVALID_HANDLE_VALUE) return fail(L"The program could not be written to the temporary folder.", quiet);
  sweep(base, folder_path, sid);

  const int code = run(program, outer, quiet);

  CloseHandle(held);
  // Windows keeps a program that just ended busy for a moment. Another run of the same download holds the file, and
  // removes it when it ends; what stays anyway is removed by a next run.
  for (int tries = 0; tries < 10 && !DeleteFileW(program); ++tries) {
    const DWORD why = GetLastError();
    if (why == ERROR_FILE_NOT_FOUND || why == ERROR_SHARING_VIOLATION) break;
    Sleep(50);
  }
  CloseHandle(folder);
  RemoveDirectoryW(folder_path);
  return code;
}
