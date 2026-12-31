#pragma once
enum { uPD8255A_LEFTBIT = 0x80, uPD8255A_RIGHTBIT = 0x20 };
#ifdef __cplusplus
extern "C" {
#endif
UINT8 mousemng_getstat(SINT16 *x, SINT16 *y, int clear);
#ifdef __cplusplus
}
#endif
