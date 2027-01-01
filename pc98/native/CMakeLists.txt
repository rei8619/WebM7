cmake_minimum_required(VERSION 3.13)
project(web98 LANGUAGES C CXX)
set(CMAKE_CXX_STANDARD 14)
# Where build.sh put the sources
set(NP2 "" CACHE PATH "np2-wasm/src with np2.patch applied")
set(KAI "" CACHE PATH "NP2kai with np2kai.patch applied")
set(MUNT "" CACHE PATH "munt/mt32emu/src")

# ---- NP2kai: more sound boards and image formats, 386 and later
set(P ${KAI})
file(GLOB_RECURSE COMMON_SOURCES ${P}/bios/*.c ${P}/common/*.c ${P}/diskimage/fd/*.c ${P}/fdd/*.c ${P}/font/*.c
  ${P}/io/*.c ${P}/lio/*.c ${P}/mem/*.c ${P}/sound/getsnd/*.c ${P}/sound/fmgen/*.cpp ${P}/sound/mamebsd/*.cpp ${P}/trap/*.c ${P}/vram/*.c)
file(GLOB CODEC_SOURCES ${P}/codecnv/*.c)
file(GLOB CBUS_SOURCES ${P}/cbus/*.c)
file(GLOB SOUND_SOURCES ${P}/sound/*.c)
list(APPEND COMMON_SOURCES ${CODEC_SOURCES} ${CBUS_SOURCES} ${SOUND_SOURCES}
  ${CMAKE_SOURCE_DIR}/kai/w98.c ${P}/sdl/dosio.c ${P}/sdl/timemng.c
  ${P}/calendar.c ${P}/keystat.c ${P}/nevent.c ${P}/pccore.c ${P}/statsave.c ${P}/timing.c
  ${P}/diskimage/cddfile.c ${P}/diskimage/fddfile.c ${P}/diskimage/img_strres.c
  ${P}/diskimage/cd/cdd_ccd.c ${P}/diskimage/cd/cdd_cue.c ${P}/diskimage/cd/cdd_iso.c
  ${P}/diskimage/cd/cdd_mds.c ${P}/diskimage/cd/cdd_nrg.c
  ${P}/generic/cmjasts.c ${P}/generic/cmndraw.c ${P}/generic/cmver.c ${P}/generic/keydisp.c
  ${P}/generic/np2info.c ${P}/generic/unasm.c)
file(GLOB I286C_SOURCES ${P}/i286c/*.c)
list(APPEND I286C_SOURCES ${P}/debugsub.c)
# The GPL parts (sound/mame, fpemul_dosbox*) stay out
file(GLOB IA32_SOURCES ${P}/i386c/*.c ${P}/i386c/ia32/*.c ${P}/i386c/ia32/instructions/*.c
  ${P}/i386c/ia32/instructions/fpu/softfloat3/*.c)
set(I ${P}/i386c/ia32/instructions)
list(APPEND IA32_SOURCES ${P}/debugsub386.c ${I}/fpu/fpdummy.c ${I}/fpu/fpemul_softfloat3.cpp ${I}/mmx/mmx.c ${I}/mmx/3dnow.c
  ${I}/sse/sse.c ${I}/sse2/sse2.c ${I}/sse3/sse3.c ${I}/ssse3/ssse3.c ${I}/sse4/sse4_1.c ${I}/sse4/sse4_2.c ${I}/sse4a/sse4a.c)
set(KAI_DEFINES W98 BIOS_IO_EMULATION OSLANG_UTF8 OSLINEBREAK_LF SUPPORT_16BPP SUPPORT_CRT15KHZ SUPPORT_FAST_MEMORYCHECK
  SUPPORT_KAI_IMAGES SUPPORT_LARGE_HDD SUPPORT_NORMALDISP SUPPORT_PC9861K SUPPORT_PX SUPPORT_EMU_SOUNDBIOS SUPPORT_SASI SUPPORT_SCSI
  SUPPORT_SOUND_SB16 SUPPORT_FMGEN SUPPORT_SWSEEKSND SUPPORT_SMPU98 SUPPORT_STATSAVE=10 SUPPORT_UTF8 SUPPORT_V30EXT SUPPORT_V30ORIGINAL SUPPORT_VPCVHD USE_MAME USE_MAME_BSD
  VAEG_FIX SUPPORT_SOFTKBD=0 NP2KAI_GIT_TAG="web98" NP2KAI_GIT_HASH="5939e0c")
set(IA32_DEFINES CPUCORE_IA32 IA32_PAGING_EACHSIZE IA32_REBOOT_ON_PANIC SUPPORT_CRT31KHZ SUPPORT_PC9801_119 SUPPORT_PC9821
  SUPPORT_IDEIO SUPPORT_LARGE_MEMORY SUPPORT_PEGC SUPPORT_GAMEPORT SUPPORT_FPU_SOFTFLOAT3 USE_FPU USE_MMX USE_TSC USE_FASTPAGING USE_VME)
set(LINK -sENVIRONMENT=web,worker,node -sMODULARIZE=1 -sEXPORT_ES6=1 -sALLOW_MEMORY_GROWTH=1 -sSTACK_SIZE=1MB
  -sEXPORTED_RUNTIME_METHODS=FS,ccall,UTF8ToString,stringToUTF8,HEAP8,HEAPU8,HEAP16,HEAPU16,HEAP32,HEAPU32)

function(kai_target name)
  add_executable(${name} ${COMMON_SOURCES} ${ARGN})
  target_include_directories(${name} PRIVATE kai include ${P} ${P}/sdl ${P}/common ${P}/cbus ${P}/sound ${P}/vram ${P}/io ${P}/mem)
  target_compile_definitions(${name} PRIVATE ${KAI_DEFINES})
  target_compile_options(${name} PRIVATE -O3 -w -Wno-incompatible-function-pointer-types)
  target_link_options(${name} PRIVATE -O3 ${LINK} -sFORCE_FILESYSTEM=1)
endfunction()
kai_target(np2kai ${I286C_SOURCES})
target_include_directories(np2kai PRIVATE ${P}/i286c)
kai_target(np21kai ${IA32_SOURCES})
target_include_directories(np21kai PRIVATE ${P}/i386c ${P}/i386c/ia32)
target_compile_definitions(np21kai PRIVATE ${IA32_DEFINES})

# ---- Neko Project II 0.86 (np2-wasm): the original
set(P ${NP2})
file(GLOB NP2_SOURCES ${P}/bios/*.c ${P}/cbus/*.c ${P}/codecnv/*.c ${P}/fdd/*.c ${P}/font/*.c ${P}/io/*.c ${P}/lio/*.c
  ${P}/mem/*.c ${P}/sound/*.c ${P}/sound/getsnd/*.c ${KAI}/sound/fmgen/*.cpp ${P}/vram/*.c ${P}/i286c/*.c)
foreach(name _memory bmpdata lstarray milstr mimpidef parts profile rect resize strres textfile wavefile)
  list(APPEND NP2_SOURCES ${P}/common/${name}.c)
endforeach()
foreach(name cmndraw cmjasts cmver keydisp np2info unasm hostdrv hostdrvs)
  list(APPEND NP2_SOURCES ${P}/generic/${name}.c)
endforeach()
add_executable(np2 np2/w98.c ${NP2_SOURCES} ${P}/sdl2/dosio.c ${P}/sdl2/timemng.c ${P}/debugsub.c
  ${P}/calendar.c ${P}/keystat.c ${P}/nevent.c ${P}/pccore.c ${P}/statsave.c ${P}/timing.c)
target_include_directories(np2 PRIVATE np2 include ${P} ${P}/common ${P}/cbus ${P}/generic ${P}/io ${P}/mem ${P}/sound
  ${P}/vram ${P}/sdl2 ${P}/i286c ${KAI}/sound/fmgen)
target_compile_definitions(np2 PRIVATE SUPPORT_FMGEN SUPPORT_SWSEEKSND)
target_compile_options(np2 PRIVATE -O3 -w)
target_link_options(np2 PRIVATE -O3 ${LINK} -sFORCE_FILESYSTEM=1)

# MT-32 / CM-32L (LGPL): a module of its own
file(GLOB MUNT_SOURCES ${MUNT}/*.cpp ${MUNT}/sha1/*.cpp ${MUNT}/c_interface/*.cpp
  ${MUNT}/srchelper/InternalResampler.cpp ${MUNT}/srchelper/srctools/src/*.cpp)
configure_file(include/mt32config.h ${CMAKE_BINARY_DIR}/mt32inc/config.h COPYONLY)
add_executable(mt32 mt32.cpp ${MUNT_SOURCES})
target_include_directories(mt32 PRIVATE ${CMAKE_BINARY_DIR}/mt32inc ${MUNT} ${MUNT}/srchelper/srctools/include)
target_compile_options(mt32 PRIVATE -O3 -w -Wno-incompatible-function-pointer-types)
target_compile_definitions(mt32 PRIVATE MT32EMU_WITH_INTERNAL_RESAMPLER)
target_link_options(mt32 PRIVATE -O3 ${LINK} -sFILESYSTEM=0)

# The same with ROMs made up for the tests; not part of the page
add_executable(mt32test EXCLUDE_FROM_ALL mt32.cpp ${MUNT_SOURCES} ${MUNT}/test/FakeROMs.cpp)
target_include_directories(mt32test PRIVATE ${CMAKE_BINARY_DIR}/mt32inc ${MUNT} ${MUNT}/srchelper/srctools/include)
target_compile_options(mt32test PRIVATE -O3 -w -Wno-incompatible-function-pointer-types)
target_compile_definitions(mt32test PRIVATE MT32EMU_WITH_INTERNAL_RESAMPLER W98_FAKE_ROMS MT32EMU_WITH_TESTING)
target_link_options(mt32test PRIVATE -O3 ${LINK} -sFILESYSTEM=0)

# SC-55 (GPL): a module of its own
set(SC55 "" CACHE PATH "Nuked-SC55/src/backend")
set(NUKED_ENABLE_ASIO OFF)
set(NUKED_ENABLE_DECODER2 ON)
set(NUKED_SOURCE "https://github.com/jcmoyer/Nuked-SC55")
configure_file(${SC55}/config.h.in ${CMAKE_BINARY_DIR}/sc55inc/config.h @ONLY)
file(GLOB SC55_SOURCES ${SC55}/*.cpp ${SC55}/decoder2/*.cpp ${SC55}/sha/*.c)
list(REMOVE_ITEM SC55_SOURCES ${SC55}/config.cpp)
add_executable(sc55 sc55.cpp ${SC55_SOURCES})
set_target_properties(sc55 PROPERTIES CXX_STANDARD 23)
target_include_directories(sc55 PRIVATE ${CMAKE_BINARY_DIR}/sc55inc ${SC55})
target_compile_options(sc55 PRIVATE -O3 -w -Wno-incompatible-function-pointer-types)
target_link_options(sc55 PRIVATE -O3 ${LINK} -sINITIAL_MEMORY=64MB)
