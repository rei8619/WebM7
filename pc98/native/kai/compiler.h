/* web98: compiler.h of the host side (see compiler_base.h of NP2kai) */
#pragma once
#define MAX_PATH 256
#include "compiler_base.h"
#include <unistd.h>
#include <assert.h>
#include <emscripten.h>

#ifdef __cplusplus
extern "C" {
#endif
unsigned int w98_tick(void);
void msgbox(const char *title, const char *msg);
#ifdef __cplusplus
}
#endif
#define GETTICK()	w98_tick()
#define __ASSERT(s)
#define SOUNDRESERVE	100
#define SCREEN_BPP	16
#include "common/milstr.h"
#include "trace.h"
