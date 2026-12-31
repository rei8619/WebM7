#pragma once
enum { SOUND_PCMSEEK, SOUND_PCMSEEK1, SOUND_RELAY1, SOUND_MAXPCM };
#ifdef __cplusplus
extern "C" {
#endif
UINT soundmng_create(UINT rate, UINT ms);
#define soundmng_destroy()
#define soundmng_reset()
#define soundmng_play()
#define soundmng_stop()
#define soundmng_sync()
#define soundmng_setreverse(reverse)
#define soundmng_pcmplay(num, loop)
#define soundmng_pcmstop(num)
#define soundmng_pcmvolume(num, volume)
#ifdef __cplusplus
}
#endif
