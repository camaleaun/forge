// Runs while the app is built, never on the machine of who uses it: compresses the program into the payload of the
// stub. FORGE_XZ: LZMA, the method of xz (lzma/, public domain); otherwise LZMS of Windows (cabinet.dll).
//   forge-pack <program.exe> <payload.bin>
#include "win_payload.hpp"

#ifdef FORGE_XZ
#include "../lzma/Bra.h"
#include "../lzma/LzmaEnc.h"
#else
#include <compressapi.h>
#endif

#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>

namespace {

using Bytes = std::vector<unsigned char>;

#ifdef FORGE_XZ
void* take(ISzAllocPtr, size_t size) { return std::malloc(size); }
void give(ISzAllocPtr, void* memory) { std::free(memory); }
const ISzAlloc kAlloc = {take, give};

bool compress(Bytes data, Bytes& out, forge_pack::Header& header) {
  // Turns the relative addresses of calls into absolute ones, which repeat and so compress better.
#ifdef _M_ARM64
  z7_BranchConv_ARM64_Enc(data.data(), data.size(), 0);
#else
  UInt32 state = Z7_BRANCH_CONV_ST_X86_STATE_INIT_VAL;
  z7_BranchConvSt_X86_Enc(data.data(), data.size(), 0, &state);
#endif
  CLzmaEncProps props;
  LzmaEncProps_Init(&props);
  props.level = 9;
  props.fb = 273;
#ifdef _M_ARM64
  props.lc = 2;  // instructions are 4 bytes long
  props.lp = 2;
#endif
  props.numThreads = 1;
  props.dictSize = 1 << 16;
  while (props.dictSize < data.size()) props.dictSize <<= 1;
  out.resize(data.size() + data.size() / 2 + 65536);
  SizeT size = out.size(), count = 5;
  if (LzmaEncode(out.data(), &size, data.data(), data.size(), &props, header.props, &count, 0, nullptr, &kAlloc, &kAlloc) != SZ_OK) return false;
  out.resize(size);
  return true;
}
#else
bool compress(const Bytes& data, Bytes& out, forge_pack::Header&) {
  COMPRESSOR_HANDLE compressor = nullptr;
  if (!CreateCompressor(COMPRESS_ALGORITHM_LZMS, nullptr, &compressor)) return false;
  DWORD block = 1 << 20;  // one block for the whole program compresses better
  SetCompressorInformation(compressor, COMPRESS_INFORMATION_CLASS_BLOCK_SIZE, &block, sizeof block);
  out.resize(data.size() + data.size() / 2 + 65536);
  SIZE_T size = 0;
  const bool ok = Compress(compressor, data.data(), data.size(), out.data(), out.size(), &size) != FALSE;
  CloseCompressor(compressor);
  out.resize(ok ? size : 0);
  return ok;
}
#endif

int fail(const char* what, const char* path) {
  std::fprintf(stderr, "forge-pack: %s %s\n", what, path);
  return 1;
}

}  // namespace

int main(int argc, char** argv) {
  if (argc != 3) return fail("usage:", "forge-pack <program.exe> <payload.bin>");
  FILE* in = std::fopen(argv[1], "rb");
  if (!in) return fail("cannot read", argv[1]);
  std::fseek(in, 0, SEEK_END);
  Bytes program(static_cast<std::size_t>(std::ftell(in)));
  std::fseek(in, 0, SEEK_SET);
  const bool read = std::fread(program.data(), 1, program.size(), in) == program.size();
  std::fclose(in);
  if (!read || program.empty()) return fail("cannot read", argv[1]);
  forge_pack::Header header = {};
  header.magic = forge_pack::kMagic;
  header.size = static_cast<DWORD>(program.size());
  Bytes packed;
  if (!forge_pack::sha256(program.data(), header.size, header.hash) || !compress(program, packed, header)) return fail("cannot compress", argv[1]);
  if (!forge_pack::sha256(packed.data(), static_cast<DWORD>(packed.size()), header.packed)) return fail("cannot compress", argv[1]);
  FILE* out = std::fopen(argv[2], "wb");
  if (!out) return fail("cannot write", argv[2]);
  const bool written = std::fwrite(&header, sizeof header, 1, out) == 1 && std::fwrite(packed.data(), 1, packed.size(), out) == packed.size();
  if (std::fclose(out) != 0 || !written) return fail("cannot write", argv[2]);
  std::printf("forge-pack: %zu bytes compressed to %zu\n", program.size(), packed.size());
  return 0;
}
