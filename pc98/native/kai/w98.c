/*
 * web98: the host side of Neko Project II for a web page.
 * The page runs the machine frame by frame and takes picture, sound and MIDI
 * from memory. No SDL.
 */
#define W98_STATE_IMPL
#include <compiler.h>
#include <np2.h>
#include <dosio.h>
#include <commng.h>
#include <fontmng.h>
#include <mousemng.h>
#include <joymng.h>
#include <scrnmng.h>
#include <soundmng.h>
#include <sysmng.h>
#include <taskmng.h>
#include <cpucore.h>
#include <pccore.h>
#include <statsave.h>
#include <io/iocore.h>
#include <vram/scrndraw.h>
#include <vram/palettes.h>
#include <fdd/diskdrv.h>
#include <diskimage/fddfile.h>
#include <fdd/fdd_mtr.h>
#include <fdd/sxsi.h>
#include <timing.h>
#include <keystat.h>
#include "sound/sound.h"
#include "sound/fmboard.h"
#include "sound/beep.h"
#include "sound/tms3631.h"
#include "sound/pcm86.h"
#include "cbus/mpu98ii.h"
#include "sound/cs4231.h"
#if defined(SUPPORT_SOUND_SB16)
#include "sound/ct1741.h"
#include "cbus/ct1741io.h"
#endif
#if defined(SUPPORT_IDEIO)
#include "cbus/ideio.h"
#endif
#include "w98state.h"

#define API EMSCRIPTEN_KEEPALIVE

#define SCREEN_W	640
#define SCREEN_H	480

void fddd88_flushall(void);
UINT sound_take(SINT16 *dst);
UINT sound_pos(void);

NP2OSCFG np2oscfg;
unsigned int w98_access;
UINT8 w98_nosndrom;

void msgbox(const char *title, const char *msg) { fprintf(stderr, "%s: %s\n", title, msg); }

/* fonts come from the font file, there are none of the host */
void *fontmng_create(int size, UINT type, const char *face) { (void)size; (void)type; (void)face; return NULL; }
BRESULT fontmng_getsize(void *hdl, const char *string, POINT_T *pt) { (void)hdl; (void)string; (void)pt; return FAILURE; }
BRESULT fontmng_getdrawsize(void *hdl, const char *string, POINT_T *pt) { return fontmng_getsize(hdl, string, pt); }
void fontmng_destroy(void *hdl) { (void)hdl; }
FNTDAT fontmng_get(void *hdl, const char *string) { (void)hdl; (void)string; return NULL; }

/* parts of the desktop program that are not here */
void wabrly_initialize(void) {}
void softkbd_led(REG8 led) { (void)led; }

/* ---- time: counted in frames, not taken from the host */

static double s_msec;
unsigned int w98_tick(void) { return (unsigned int)s_msec; }

/* ---- screen */

static UINT16 s_screen[SCREEN_W * SCREEN_H];
static UINT32 s_rgba[SCREEN_W * SCREEN_H];
static UINT32 s_lut[0x10000];
static SCRNSURF s_surf;
static int s_width = 640, s_height = 400;
static int s_drawn;

void scrnmng_initialize(void) {
	int i;
	for (i = 0; i < 0x10000; i++) {
		UINT32 r = i >> 11, g = (i >> 5) & 63, b = i & 31;
		r = (r << 3) | (r >> 2);
		g = (g << 2) | (g >> 4);
		b = (b << 3) | (b >> 2);
		s_lut[i] = 0xff000000 | (b << 16) | (g << 8) | r;
	}
}
RGB16 scrnmng_makepal16(RGB32 pal32) {
	return (RGB16)(((pal32.p.r & 0xf8) << 8) | ((pal32.p.g & 0xfc) << 3) | (pal32.p.b >> 3));
}
void scrnmng_getsize(int *pw, int *ph) { *pw = s_width; *ph = s_height; }
void scrnmng_setwidth(int posx, int width) { s_width = MIN(width, SCREEN_W); (void)posx; }
void scrnmng_setheight(int posy, int height) { s_height = MIN(height, SCREEN_H); (void)posy; }
const SCRNSURF *scrnmng_surflock(void) {
	s_surf.ptr = (UINT8 *)s_screen;
	s_surf.xalign = 2;
	s_surf.yalign = SCREEN_W * 2;
	s_surf.width = s_width;
	s_surf.height = s_height;
	s_surf.bpp = 16;
	s_surf.extend = 0;
	return &s_surf;
}
void scrnmng_surfunlock(const SCRNSURF *surf) { s_drawn = 1; (void)surf; }

API int w98_width(void) { return s_width; }
API int w98_height(void) { return s_height; }
/* The picture as RGBA when it changed since the last call, or NULL. */
API UINT32 *w98_picture(void) {
	int i, n = SCREEN_W * s_height;
	if (!s_drawn) return NULL;
	s_drawn = 0;
	for (i = 0; i < n; i++) s_rgba[i] = s_lut[s_screen[i]];
	return s_rgba;
}

/* ---- sound */

#define SOUND_SAMPLES 16384
static SINT16 s_pcm[(SOUND_SAMPLES + 8192) * 2];
static UINT s_pcmcount;

UINT soundmng_create(UINT rate, UINT ms) { (void)rate; (void)ms; return SOUND_SAMPLES; }
API SINT16 *w98_pcm(void) { return s_pcm; }
API int w98_pcm_count(void) { return (int)s_pcmcount; }

/* ---- MIDI out of the MPU-PC98II: bytes with their place in the samples */

#define MIDI_MAX 16384
static UINT32 s_midi[MIDI_MAX];		/* place << 8 | byte */
static UINT s_midicount;

static UINT mread(COMMNG self, UINT8 *data) { (void)self; (void)data; return 0; }
static UINT mwrite(COMMNG self, UINT8 data) {
	(void)self;
	if (s_midicount < MIDI_MAX) s_midi[s_midicount++] = (sound_pos() << 8) | data;
	return 1;
}
static UINT8 mgetstat(COMMNG self) { (void)self; return 0; }
static UINT8 ncgetstat(COMMNG self) { (void)self; return 0xf0; }
static UINT ncwrite(COMMNG self, UINT8 data) { (void)self; (void)data; return 0; }
static INTPTR mmsg(COMMNG self, UINT msg, INTPTR param) { (void)self; (void)msg; (void)param; return 0; }
static void mrelease(COMMNG self) { (void)self; }
static UINT mretry(COMMNG self) { (void)self; return 1; }
static void mblock(COMMNG self) { (void)self; }
static _COMMNG com_midi = {.connect = COMCONNECT_MIDI, .read = mread, .write = mwrite, .writeretry = mretry,
	.beginblocktranster = mblock, .endblocktranster = mblock, .lastwritesuccess = mretry,
	.getstat = mgetstat, .msg = mmsg, .release = mrelease};
static _COMMNG com_nc = {.connect = COMCONNECT_OFF, .read = mread, .write = ncwrite, .writeretry = mretry,
	.beginblocktranster = mblock, .endblocktranster = mblock, .lastwritesuccess = mretry,
	.getstat = ncgetstat, .msg = mmsg, .release = mrelease};

COMMNG commng_create(UINT device, BOOL onReset) {
	(void)onReset;
	return (device == COMCREATE_MPU98II) ? &com_midi : &com_nc;
}
void commng_destroy(COMMNG hdl) { (void)hdl; }
API UINT32 *w98_midi(void) { return s_midi; }
API int w98_midi_count(void) { return (int)s_midicount; }

/* ---- input */

static UINT8 s_joy = 0xff;
static int s_mx, s_my;
static UINT8 s_mbtn = uPD8255A_LEFTBIT | uPD8255A_RIGHTBIT;

UINT8 joymng_getstat(void) { return s_joy; }
UINT8 mousemng_getstat(SINT16 *x, SINT16 *y, int clear) {
	*x = (SINT16)s_mx;
	*y = (SINT16)s_my;
	if (clear) s_mx = s_my = 0;
	return s_mbtn;
}
API void w98_joy(int lines) { s_joy = (UINT8)lines; }
API void w98_mouse(int dx, int dy, int buttons) {
	s_mx += dx;
	s_my += dy;
	s_mbtn = (UINT8)(((buttons & 1) ? 0 : uPD8255A_LEFTBIT) | ((buttons & 2) ? 0 : uPD8255A_RIGHTBIT));
}
API void w98_key(int code, int down) { keystat_senddata((REG8)(down ? code : (code | 0x80))); }
/* Let go of a key that was held when a state was taken. */
API void w98_key_break(int code) {
	keystat.ref[code & 0x7f] = NKEYREF_USER;
	keystat_releasekey((REG8)code);
}
API int w98_locks(void) {		/* 1 CAPS, 2 kana */
	return ((keystat.ref[0x71] != NKEYREF_NC) ? 1 : 0) | ((keystat.ref[0x72] != NKEYREF_NC) ? 2 : 0);
}

/* ---- system */

static int s_off;
void taskmng_exit(void) { s_off = 1; }
API int w98_poweroff(void) { int r = s_off; s_off = 0; return r; }
API int w98_lamps(void) { int r = (int)w98_access; w98_access = 0; return r; }
/* A tune of the CD or a stream of PCM is playing: a game reads the disk for it, so nothing may run faster. */
API int w98_streaming(void) {
#if defined(SUPPORT_IDEIO)
	if (ideio.daplaying) return 1;
#endif
#if defined(SUPPORT_SOUND_SB16)
	if (g_sb16.dsp_info.mode == CT1741_DSPMODE_DMA && g_sb16.dsp_info.dma.bufdatas > 8) return 1;
#endif
	if (cs4231.reg.iface & 1) return 1;
	return (g_pcm86.fifo & 0x80) && g_pcm86.realbuf > g_pcm86.stepmask;
}

/* ---- settings: the page gives each value that it wants to be different */

UINT32 w98_hold;	/* the part of the time that the CPU waits, 0 to 65535 */
UINT8 w98_sounded;	/* the FM or the SSG has played since the reset */
API int w98_has_sounded(void) { return w98_sounded; }
void iocore_setbusclock(UINT clock);
/* Let the CPU wait for more of the time, for a while. The ports are as slow as the CPU is. */
API void w98_wait(UINT32 hold, UINT32 usual) {
	UINT32 clock = (UINT32)(((UINT64)pccore.multiple * (65536 - hold)) / (65536 - usual));
	w98_hold = hold;
	iocore_setbusclock(clock ? clock : 1);
}
/* The FM engine of the machine that runs: take a state and put it back after it. */
API void w98_engine(int on) {
	opna_engine((UINT8)(on ? 1 : 0));
	np2cfg.usefmgen = on ? 1 : 0;
}
/* Another clock for the machine that runs, on the same base: what waits for a time still comes at that time. */
API void w98_clock(UINT32 multiple) {
	const UINT32 old = pccore.multiple;

	np2cfg.multiple = multiple;
	if ((!multiple) || (!old) || (multiple == old)) return;
	sound_sync();
	pccore.multiple = pccore.maxmultiple = multiple;
	pccore.realclock = pccore.baseclock * multiple;
	pcm86_changeclock(old);
	nevent_changeclock(old, multiple);
	sound_changeclock();
	beep_changeclock();
	mpu98ii_changeclock();
	keyboard_changeclock();
	mouseif_changeclock();
	gdc_updateclock();
}
#include "w98adapt.h"

enum { T_STR, T_BYTES, T_U8, T_U16, T_U32, T_BOOL };
static const struct { const char *name; int type; void *at; int size; } s_settings[] = {
	{"fontfile", T_STR, np2cfg.fontfile, sizeof(np2cfg.fontfile)},
	{"biospath", T_STR, np2cfg.biospath, sizeof(np2cfg.biospath)},
	{"pc_model", T_STR, np2cfg.model, sizeof(np2cfg.model)},
	{"clk_base", T_U32, &np2cfg.baseclock, 0},
	{"clk_mult", T_U32, &np2cfg.multiple, 0},
	{"clk_hold", T_U32, &w98_hold, 0},
	{"DIPswtch", T_BYTES, np2cfg.dipsw, 3},
	{"MEMswtch", T_BYTES, np2cfg.memsw, 8},
#if defined(SUPPORT_LARGE_MEMORY)
	{"ExMemory", T_U16, &np2cfg.EXTMEM, 0},
#else
	{"ExMemory", T_U8, &np2cfg.EXTMEM, 0},
#endif
	{"ITF_WORK", T_BOOL, &np2cfg.ITF_WORK, 0},
	{"SampleHz", T_U32, &np2cfg.samplingrate, 0},
	{"SNDnoROM", T_U8, &w98_nosndrom, 0},
	{"SNDboard", T_U8, &np2cfg.SOUND_SW, 0},
	{"USEFMGEN", T_U8, &np2cfg.usefmgen, 0},
	{"BEEP_vol", T_U8, &np2cfg.BEEP_VOL, 0},
	{"opt26BRD", T_U8, &np2cfg.snd26opt, 0},
	{"opt86BRD", T_U8, &np2cfg.snd86opt, 0},
	{"optSPBRD", T_U8, &np2cfg.spbopt, 0},
	{"opt118io", T_U16, &np2cfg.snd118io, 0},
	{"opt118dm", T_U8, &np2cfg.snd118dma, 0},
	{"opt118if", T_U8, &np2cfg.snd118irqf, 0},
	{"opt118ip", T_U8, &np2cfg.snd118irqp, 0},
	{"opt118id", T_U8, &np2cfg.snd118id, 0},
	{"optwssid", T_U8, &np2cfg.sndwssid, 0},
	{"optwssdm", T_U8, &np2cfg.sndwssdma, 0},
	{"optwssip", T_U8, &np2cfg.sndwssirq, 0},
	{"optsb16p", T_U8, &np2cfg.sndsb16io, 0},
	{"optsb16d", T_U8, &np2cfg.sndsb16dma, 0},
	{"optsb16i", T_U8, &np2cfg.sndsb16irq, 0},
	{"USEMPU98", T_BOOL, &np2cfg.mpuenable, 0},
	{"optMPU98", T_U8, &np2cfg.mpuopt, 0},
	{"volume_F", T_U8, &np2cfg.vol_fm, 0},
	{"volume_S", T_U8, &np2cfg.vol_ssg, 0},
	{"volume_A", T_U8, &np2cfg.vol_adpcm, 0},
	{"volume_P", T_U8, &np2cfg.vol_pcm, 0},
	{"volume_R", T_U8, &np2cfg.vol_rhythm, 0},
	{"DAVOLUME", T_U8, &np2cfg.davolume, 0},
	{"Seek_Snd", T_BOOL, &np2cfg.MOTOR, 0},
	{"btn_MODE", T_BOOL, &np2cfg.BTN_MODE, 0},
	{"VRAMwait", T_BYTES, np2cfg.wait, 6},
	{"DispSync", T_BOOL, &np2cfg.DISPSYNC, 0},
	{"Real_Pal", T_BOOL, &np2cfg.RASTER, 0},
	{"uPD72020", T_BOOL, &np2cfg.uPD72020, 0},
	{"GRCG_EGC", T_U8, &np2cfg.grcg, 0},
	{"color16b", T_BOOL, &np2cfg.color16, 0},
	{"skipline", T_BOOL, &np2cfg.skipline, 0},
	{"LCD_MODE", T_U8, &np2cfg.LCD_MODE, 0},
	{"calendar", T_BOOL, &np2cfg.calendar, 0},
	{"USE144FD", T_BOOL, &np2cfg.usefd144, 0},
	{"fddequip", T_U8, &np2cfg.fddequip, 0},
#if defined(SUPPORT_IDEIO)
	{"ide_type", T_BYTES, np2cfg.idetype, 4},
#endif
	{"cpu_fami", T_U32, &np2cfg.cpu_family, 0},
	{"cpu_mode", T_U32, &np2cfg.cpu_model, 0},
	{"cpu_step", T_U32, &np2cfg.cpu_stepping, 0},
	{"cpu_feat", T_U32, &np2cfg.cpu_feature, 0},
	{"cpu_f_ex", T_U32, &np2cfg.cpu_feature_ex, 0},
};
static void w98_settings(void) {
	int i;
	for (i = 0; i < (int)NELEMENTS(s_settings); i++) {
		EM_ASM({ Module.getConfig($0, $1, $2, $3); }, s_settings[i].name, s_settings[i].type, s_settings[i].at, s_settings[i].size);
	}
}

/* ---- volumes: in percent of what the emulator has by itself, while it runs */

enum { V_FM, V_SSG, V_RHYTHM, V_ADPCM, V_PCM, V_BEEP, V_CD, V_DRIVE, V_COUNT };
int w98_beep = 64;
static int s_volbase[V_COUNT];
void amd98_setvol(UINT vol);
void fddmtrsnd_setvol(UINT vol);

static void volumes_init(void) {
	s_volbase[V_FM] = np2cfg.vol_fm;
	s_volbase[V_SSG] = np2cfg.vol_ssg;
	s_volbase[V_RHYTHM] = np2cfg.vol_rhythm;
	s_volbase[V_ADPCM] = np2cfg.vol_adpcm;
	s_volbase[V_PCM] = np2cfg.vol_pcm;
	s_volbase[V_BEEP] = w98_beep;
	s_volbase[V_CD] = np2cfg.davolume;
	s_volbase[V_DRIVE] = 40;
	np2cfg.MOTORVOL = 0;
}
/* PCM that games play on the SSG: smooth, and with the volume of the PCM. No part of a state. */
extern void w98_cleanset(int on, int vol);
static int s_clean, s_cleanvol = 100;
API void w98_volumes(void) {
	UINT i;
	sound_sync();
	(void)i;
	fmboard_updatevolume();
	tms3631_setvol(np2cfg.vol14);
	amd98_setvol(np2cfg.vol_rhythm);
	fddmtrsnd_setvol(np2cfg.MOTORVOL);
	w98_cleanset(s_clean, s_volbase[V_SSG] * s_cleanvol / 100);
}
API void w98_volume(int which, int percent) {
	int v;
	if (which < 0 || which >= V_COUNT) return;
	v = (s_volbase[which] * percent + 50) / 100;
	if (v > 255) v = 255;
	switch (which) {
		case V_FM: np2cfg.vol_fm = (UINT8)v; break;
		case V_SSG: np2cfg.vol_ssg = (UINT8)v; break;
		case V_RHYTHM: np2cfg.vol_rhythm = (UINT8)v; break;
		case V_ADPCM: np2cfg.vol_adpcm = (UINT8)v; break;
		case V_PCM: np2cfg.vol_pcm = (UINT8)v; s_cleanvol = percent; break;
		case V_BEEP: w98_beep = v; break;
		case V_CD: np2cfg.davolume = (UINT8)v; break;
		case V_DRIVE: np2cfg.MOTORVOL = (UINT8)v; break;
	}
}
API void w98_clean(int on) { s_clean = on; w98_volumes(); }
/* PC-9801-14: left, right, and the four registers, 0 to 15 each */
API void w98_volume14(int which, int v) { if (which >= 0 && which < 6) np2cfg.vol14[which] = (UINT8)(v & 15); }

int main(void) {
	np2cfg.usefmgen = 0;		/* the sound of Neko Project II, unless the page asks for fmgen */
#if defined(SUPPORT_PEGC)
	np2cfg.usepegcplane = 1;	/* the PC-9821 of 256 colours has the plane mode too */
#endif
	volumes_init();
	w98_settings();
	keystat_initialize();
	scrnmng_initialize();
	pccore_init();
	scrndraw_redraw();
	pccore_reset();
	return 0;
}

API void w98_reset(void) {
	keystat_allrelease();
	pccore_cfgupdate();
	pccore_reset();
	w98_volumes();
	w98_sounded = 0;
}

/* The text of the screen: 80 x 25 words, characters in the machine's codes. */
API const UINT8 *w98_text(void) { return mem + 0xa0000; }
/* 0: find out, 1: always 8 colours, 2: as the program says (native/include/w98pal.h) */
void w98pal_frame(void);
void w98pal_loading(void);
void w98pal_loaded(void);
void w98pal_want(int want);
API void w98_colours(int want) { w98pal_want(want); }
int w98pal_found(void);
API int w98_colours_found(void) { return w98pal_found(); }
/* Games of 200 lines leave every other line of the screen empty. light: how bright those are, 0 to 255 (255 = as the line above). */
API void w98_lines(int light) {
	np2cfg.skipline = light > 0;
	np2cfg.skiplight = (UINT16)light;
	pal_makeskiptable();
	pal_change(1);
	scrndraw_redraw();
}
/* The memory, for looking at values and holding them: the first 640 KB, and what lies above 1 MB. */
API UINT8 *w98_ram(void) { return mem; }
API UINT8 *w98_ext(void) { return CPU_EXTMEM; }
API UINT32 w98_ext_size(void) { return CPU_EXTMEM ? (UINT32)CPU_EXTMEMSIZE : 0; }

/* Take the DIP and memory switches, as the setup menu left them, into the settings. */
API void w98_switches(void) { pccore_cfgupdate(); }

/* Length of a frame in seconds, as the program on the machine set it up. */
API double w98_frame_seconds(void) {
	double clocks = (double)gdc.dispclock + (double)gdc.vsyncclock;
	double s = clocks / (double)pccore.realclock;
	return ((s > 0.005) && (s < 0.05)) ? s : 1 / 56.4;
}

API void w98_frame(int draw) {
	s_midicount = 0;
	pccore_exec((BOOL)draw);
	w98pal_frame();
	s_pcmcount = sound_take(s_pcm);
	s_msec += w98_frame_seconds() * 1000;
	fddmtr_callback(w98_tick());
}

API void w98_setclock(int multiple) { np2cfg.multiple = multiple; }

/* ---- disks */

API void w98_fdd(int drv, const char *name) {
	fddd88_flushall();
	diskdrv_setfddex((REG8)drv, name, FTYPE_NONE, 0);
}
API int w98_fdd_ready(int drv) { return fdd_diskready((REG8)drv); }
API void w98_hdd(int drv, const char *name) { diskdrv_setsxsi((REG8)drv, name); }
/* The CD-ROM drive is the first drive on the second IDE channel. */
API void w98_cd(const char *name) {
#if defined(SUPPORT_IDEIO)
	sxsi_devopen(2, NULL);
	if (name != NULL) sxsi_devopen(2, name);
#else
	(void)name;
#endif
}
/* Write everything held in memory to the image files. */
API void w98_flush(void) {
	fddd88_flushall();
	sxsi_allflash();
}

/* ---- state */

static UINT8 *s_state;
static UINT s_stcap, s_stsize, s_stpos;
static int s_stopen;
#define STATEH ((FILEH)&s_state)

static int st_reserve(UINT size) {
	if (size > s_stcap) {
		UINT cap = (size + 0x7ffff) & ~0x3ffffu;
		UINT8 *p = (UINT8 *)realloc(s_state, cap);
		if (p == NULL) return 0;
		s_state = p;
		s_stcap = cap;
	}
	return 1;
}
FILEH w98s_open(const OEMCHAR *path) {
	if (path[0] != '@') return file_open_rb(path);
	s_stpos = 0;
	return STATEH;
}
FILEH w98s_create(const OEMCHAR *path) {
	(void)path;
	s_stpos = s_stsize = 0;
	return STATEH;
}
FILEPOS w98s_seek(FILEH h, FILEPOS pos, int method) {
	if (h != STATEH) return file_seek(h, pos, method);
	s_stpos = (UINT)pos;
	return pos;
}
UINT w98s_read(FILEH h, void *data, UINT len) {
	if (h != STATEH) return file_read(h, data, len);
	if (s_stpos >= s_stsize) return 0;
	len = MIN(len, s_stsize - s_stpos);
	memcpy(data, s_state + s_stpos, len);
	s_stpos += len;
	return len;
}
UINT w98s_write(FILEH h, const void *data, UINT len) {
	if (h != STATEH) return file_write(h, data, len);
	if (!st_reserve(s_stpos + len)) return 0;
	if (s_stpos > s_stsize) memset(s_state + s_stsize, 0, s_stpos - s_stsize);
	memcpy(s_state + s_stpos, data, len);
	s_stpos += len;
	s_stsize = MAX(s_stsize, s_stpos);
	return len;
}
short w98s_close(FILEH h) { return (h != STATEH) ? file_close(h) : 0; }

/* Take the state; returns its size, or 0. */
API int w98_state_save(void) {
	w98_flush();
	statsave_save("@");		/* keeps the name */
	return (statsave_save_d() & STATFLAG_FAILURE) ? 0 : (int)s_stsize;
}
API UINT8 *w98_state_data(void) { return s_state; }
/* Room to put a state of this size. */
API UINT8 *w98_state_room(int size) {
	if (!st_reserve((UINT)size)) return NULL;
	s_stsize = (UINT)size;
	return s_state;
}
/* 0 when this program can read the state that was put there. */
API int w98_state_check(void) { return statsave_check("@", NULL, 0) & ~STATFLAG_DISKCHG; }
/* Let go of all disks: call it before changing the image files. */
API void w98_state_prepare(void) {
	int i;
	w98_flush();
	for (i = 0; i < 4; i++) {
		diskdrv_setfddex((REG8)i, NULL, FTYPE_NONE, 0);
		fdd_eject((REG8)i);
	}
	sxsi_alltrash();
}
API int w98_state_load(void) {
	int r;
	w98pal_loading();
	statsave_load("@");		/* keeps the name */
	r = statsave_load_d();
	/* keys held are not part of the state, the locks are */
	memset(keystat.ref, NKEYREF_NC, sizeof(keystat.ref));
	keystat.ref[0x71] = keyctrl.capsref;
	keystat.ref[0x72] = keyctrl.kanaref;
	w98pal_loaded();
	w98_volumes();
	scrndraw_redraw();
	return r;
}
