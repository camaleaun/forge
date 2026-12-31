# "compress": "upx": finds the UPX that packs the release file. -DFORGE_UPX=<program> names one; else a UPX 5.3 or
# later of the machine is used; else the official release is downloaded, once per account, and unpacked into the
# build folder. The downloaded zip is checked against its pinned SHA-256 every time, before anything is unpacked.

set(FORGE_UPX_HOW "Install UPX 5.3 or later (winget install upx.upx) and put it on PATH, or pass -DFORGE_UPX=<path to upx.exe>.")

function(forge_upx_new_enough program result)
  execute_process(COMMAND "${program}" --version OUTPUT_VARIABLE output ERROR_QUIET)
  if(output MATCHES "^upx ([0-9]+\\.[0-9]+)" AND NOT CMAKE_MATCH_1 VERSION_LESS 5.3)
    set(${result} TRUE PARENT_SCOPE)
  else()
    set(${result} FALSE PARENT_SCOPE)
  endif()
endfunction()

# Puts the program in <out>. <url> is a zip that holds <name of the zip>/upx.exe, and <sha256> is its checksum.
function(forge_upx out url sha256)
  if(FORGE_UPX)
    forge_upx_new_enough("${FORGE_UPX}" usable)
    if(NOT usable)
      message(FATAL_ERROR "forge.windows.compress \"upx\" needs UPX 5.3 or later, and FORGE_UPX (${FORGE_UPX}) is older or is not UPX. Point it to a newer one, or remove -DFORGE_UPX so that forge finds or downloads one.")
    endif()
    set(${out} "${FORGE_UPX}" PARENT_SCOPE)
    return()
  endif()

  # Not kept in the CMake cache: every configure looks again.
  find_program(found NAMES upx NO_CACHE)
  if(found)
    forge_upx_new_enough("${found}" usable)
    if(usable)
      set(${out} "${found}" PARENT_SCOPE)
      return()
    endif()
  endif()

  if(FORGE_UPX_CACHE)
    set(cache "${FORGE_UPX_CACHE}")
  elseif(DEFINED ENV{LOCALAPPDATA})
    file(TO_CMAKE_PATH "$ENV{LOCALAPPDATA}/forge/upx" cache)
  else()
    message(FATAL_ERROR "forge.windows.compress \"upx\": there is no LOCALAPPDATA to keep the downloaded UPX in; pass -DFORGE_UPX_CACHE=<folder>. ${FORGE_UPX_HOW}")
  endif()

  get_filename_component(file "${url}" NAME)
  string(REGEX REPLACE "\\.zip$" "" name "${file}")
  set(zip "${cache}/${file}")
  file(MAKE_DIRECTORY "${cache}")
  # One build at a time: the others wait and find it there.
  file(LOCK "${cache}/lock" GUARD FUNCTION TIMEOUT 600)

  if(EXISTS "${zip}")
    file(SHA256 "${zip}" actual)
    if(NOT actual STREQUAL sha256)
      file(REMOVE "${zip}")
    endif()
  endif()

  if(NOT EXISTS "${zip}")
    message(STATUS "forge: downloading UPX from ${url} (once, kept in ${cache})")
    # Under another name until it is checked: an interrupted download never looks like a kept one.
    file(DOWNLOAD "${url}" "${zip}.part" STATUS status TLS_VERIFY ON INACTIVITY_TIMEOUT 60)
    list(GET status 0 code)
    if(NOT code EQUAL 0)
      file(REMOVE "${zip}.part")
      list(GET status 1 reason)
      message(FATAL_ERROR "forge.windows.compress \"upx\": UPX could not be downloaded from ${url} (${reason}). Check the connection to the internet and build again. Without it: ${FORGE_UPX_HOW}")
    endif()
    file(SHA256 "${zip}.part" actual)
    if(NOT actual STREQUAL sha256)
      file(REMOVE "${zip}.part")
      message(FATAL_ERROR "forge.windows.compress \"upx\": the file downloaded from ${url} is not the expected one (SHA-256 ${actual}, expected ${sha256}). It was deleted and nothing of it was run. Build again; if it happens again, something between this machine and GitHub changes the file. ${FORGE_UPX_HOW}")
    endif()
    file(RENAME "${zip}.part" "${zip}")
  endif()

  set(folder "${CMAKE_BINARY_DIR}/forge-upx")
  file(REMOVE_RECURSE "${folder}")
  file(ARCHIVE_EXTRACT INPUT "${zip}" DESTINATION "${folder}")
  set(${out} "${folder}/${name}/upx.exe" PARENT_SCOPE)
endfunction()
