#pragma once
#ifdef __cplusplus
extern "C" {
#endif
UINT8 joymng_getstat(void);
#define joymng_available()	((REG8)1)
#ifdef __cplusplus
}
#endif
