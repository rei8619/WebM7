#pragma once
#ifdef __cplusplus
extern "C" {
#endif
void taskmng_exit(void);
#define taskmng_isavail()	(TRUE)
#define taskmng_rol()
#define taskmng_sleep(tick)	(TRUE)
#ifdef __cplusplus
}
#endif
