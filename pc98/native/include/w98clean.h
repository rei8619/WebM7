/* web98: games play PCM on the SSG by writing its volumes thousands of times a second.
   When the user asks for it, those channels are taken from the sound engine and played here:
   without the steps between the samples, and with the volume of the PCM.
   Part of opna.c in both cores. */
#include <math.h>

typedef struct {
	float	level, ground;		/* sum of the volumes now, its mean */
	float	z[4];				/* two biquads */
	float	b[2], a1[2], a2[2];
	float	period, made;		/* samples from one write to the next: now, and of the filter */
	UINT	since;
	UINT8	quiet;
} W98CLEAN;

static W98CLEAN s_clean[OPNA_MAX];
static UINT8 s_cleanon = 0;
static int s_cleanvol = 64;

static W98CLEAN *clean_of(POPNA opna) { return &s_clean[(opna - g_opna) % OPNA_MAX]; }

/* Neither tone nor noise, and no envelope: the channel stands at its volume */
static int clean_dac(POPNA opna, int ch) {
	return (((opna->s.reg[7] >> ch) & 9) == 9) && !(opna->s.reg[8 + ch] & 0x10);
}

static void clean_filter(W98CLEAN *c) {
	static const float q[2] = {0.5412f, 1.3066f};		/* Butterworth, 4th order */
	float	w, s, k, n;
	int		i;

	c->made = c->period;
	w = 0.45f / c->period;
	if (w > 0.4f) w = 0.4f;
	s = sinf(w * 6.2831853f);
	k = cosf(w * 6.2831853f);
	for (i = 0; i < 2; i++) {
		float al = s / (2 * q[i]);
		n = 1 / (1 + al);
		c->b[i] = (1 - k) * 0.5f * n;
		c->a1[i] = -2 * k * n;
		c->a2[i] = (1 - al) * n;
	}
}

/* What the engine gets of a volume */
static REG8 clean_engine(POPNA opna, int ch) {
	return (s_cleanon && clean_dac(opna, ch)) ? 0 : opna->s.reg[8 + ch];
}

static void clean_level(POPNA opna) {
	W98CLEAN *c = clean_of(opna);
	float	v = 0;
	int		ch;

	for (ch = 0; ch < 3; ch++) {
		int n = opna->s.reg[8 + ch] & 15;
		if (n && clean_dac(opna, ch)) v += 3072.0f * powf(1.41492f, (float)(n - 15));
	}
	if (c->period < 1) c->period = 1;
	if (c->since < 64) c->period += ((float)c->since - c->period) * 0.03f;
	c->since = 0;
	c->level = v;
	c->quiet = 0;
}

static void SOUNDCALL clean_getpcm(POPNA opna, SINT32 *pcm, UINT count) {
	W98CLEAN *c = clean_of(opna);
	float	gain, x, y;
	int		i;

	if (!s_cleanon) return;
	c->since += count;
	if (c->quiet) return;
	if (c->period < 1) c->period = 1;
	if (fabsf(c->period - c->made) > c->made * 0.02f) clean_filter(c);
	gain = s_cleanvol / 32.0f;
	while (count--) {
		x = c->level;
		for (i = 0; i < 2; i++) {
			y = c->b[i] * x + c->z[i * 2];
			c->z[i * 2] = 2 * c->b[i] * x - c->a1[i] * y + c->z[i * 2 + 1];
			c->z[i * 2 + 1] = c->b[i] * x - c->a2[i] * y;
			x = y;
		}
		c->ground += (x - c->ground) / 1024;
		x = (x - c->ground) * gain;
		pcm[0] += (SINT32)x;
		pcm[1] += (SINT32)x;
		pcm += 2;
	}
	if (c->since > 44100 && fabsf(c->level - c->ground) < 0.01f) c->quiet = 1;
}
