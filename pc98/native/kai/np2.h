#pragma once
#include <compiler.h>
#include <commng.h>
typedef struct { UINT8 xrollkey; UINT8 jastsnd; UINT8 I286SAVE; UINT8 snddrv; UINT8 NOWAIT; UINT8 DRAW_SKIP; UINT8 KEYBOARD; UINT8 readonly; } NP2OSCFG;
#ifdef __cplusplus
extern "C" {
#endif
extern NP2OSCFG np2oscfg;
#ifdef __cplusplus
}
#endif
