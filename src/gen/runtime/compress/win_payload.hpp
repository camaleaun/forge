// The compressed program inside the download ("forge": { "windows": { "compress": "xz" | "lzms" } }): what
// win_pack.cpp writes at build time and win_stub.cpp reads. A header, then the compressed bytes.
#pragma once

#include <windows.h>

#include <bcrypt.h>

namespace forge_pack {

constexpr DWORD kMagic = 0x314b5046;  // "FPK1"
constexpr WORD kResource = 101;       // the RCDATA of the stub

struct Header {
  DWORD magic;
  DWORD size;              // of the program
  unsigned char hash[32];  // SHA-256 of the program
  unsigned char packed[32];  // SHA-256 of what follows: a damaged file never reaches the decompressor
  unsigned char props[8];  // what the decoder of LZMA asks for (5 bytes); zero with LZMS
};

inline bool sha256(const void* data, DWORD size, unsigned char (&out)[32]) {
  return BCryptHash(BCRYPT_SHA256_ALG_HANDLE, nullptr, 0, static_cast<PUCHAR>(const_cast<void*>(data)), size, out, sizeof out) >= 0;
}

}  // namespace forge_pack
