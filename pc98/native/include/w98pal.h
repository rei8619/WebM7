/* web98: games from before the 16 colours, on a BIOS that turns those on by itself.
   Four ports set the palette. With 8 colours each takes two colours (#3#7, #1#5, #2#6, #0#4);
   with 16 the first takes a number, 0 to 15, and the others its green, red and blue. A game that only
   knows the first way gets dark and wrong colours on the second. What it writes tells the two apart:
   37 15 26 04 is no palette number. The machine then goes back to 8 colours.
   Part of gdc.c in both cores, before the ports of the palette. */
#define W98PAL_WAIT 10		/* frames: a program for both ways writes its 16 colours right after */

static int s_palwant = 0;			/* 0: find out, 1: always 8 colours, 2: as the program says */
static UINT8 s_palreg[4], s_palgot, s_palauto, s_palwait;
static UINT8 s_palset[16][4];		/* numbers and their colours, in case it is for 16 after all */
static UINT16 s_palnums;			/* which of them */

static void IOOUTCALL gdc_o6a(UINT port, REG8 dat);

static void w98pal_clear(void) { s_palgot = s_palwait = 0; s_palnums = 0; }
void w98pal_reset(void) { w98pal_clear(); s_palauto = 0; }

/* The BIOS may turn the 16 colours on with every palette: that would make the picture flicker between the two */
static BOOL w98pal_keeps8(void) { return (s_palwant == 1) || ((s_palwant == 0) && s_palauto); }

static void w98pal_to8(void) {
	int		i;

	gdc_o6a(0x6a, 0);
	for (i = 0; i < 4; i++) gdc_setdegpalpack(i, s_palreg[i]);
	w98pal_clear();
	s_palauto = 1;
}

static void w98pal_to16(void) {
	UINT16	nums = s_palnums;
	int		n;

	w98pal_reset();
	gdc_o6a(0x6a, 1);
	for (n = 0; n < 16; n++) {
		if (!((nums >> n) & 1)) continue;
#if defined(SUPPORT_PC9821)
		gdc.anareg[n * 3 + 0] = s_palset[n][1];
		gdc.anareg[n * 3 + 1] = s_palset[n][2];
		gdc.anareg[n * 3 + 2] = s_palset[n][0];
#endif
		gdc_setanalogpal(n, offsetof(RGB32, p.g), s_palset[n][1]);
		gdc_setanalogpal(n, offsetof(RGB32, p.r), s_palset[n][2]);
		gdc_setanalogpal(n, offsetof(RGB32, p.b), s_palset[n][0]);
	}
	gdc.palnum = s_palreg[3];
	s_palnums = 0xffff;
}

/* A write to one of the ports: 3 = A8, 1 = AA, 2 = AC, 0 = AE. TRUE: it is done */
static BOOL w98pal_write(int reg, REG8 dat) {
	REG8	num;
	BOOL	high;
	BOOL	analog;

	if (s_palwant || (gdc.analog & ~(1 << GDCANALOG_16))) return FALSE;
	s_palreg[reg] = (UINT8)dat;
	s_palgot |= 1 << reg;
	if (s_palgot != 15) return FALSE;
	s_palgot = 0;
	num = s_palreg[3];
	analog = (gdc.analog & (1 << GDCANALOG_16)) != 0;
	high = ((num | s_palreg[0] | s_palreg[1] | s_palreg[2]) & 0x88) != 0;	/* no colour of 8 has this */
	if (num > 15) {
		if (high) return FALSE;
		if (!analog) {
			s_palnums = 0;
			return FALSE;
		}
		if (s_palnums == 0xffff) return FALSE;		/* it knows the 16 colours */
		s_palwait = W98PAL_WAIT;
		return FALSE;
	}
	/* a number, or 8 colours with a black #3 */
	CopyMemory(s_palset[num], s_palreg, 4);
	s_palnums |= 1 << num;
	if (!high) return FALSE;
	if (analog) {
		s_palnums = 0xffff;
		s_palwait = 0;
		return FALSE;
	}
	if (!s_palauto) return FALSE;
	w98pal_to16();
	return TRUE;
}

/* Once a frame */
void w98pal_frame(void) {
	if (!s_palwait || --s_palwait) return;
	if ((gdc.analog & ~(1 << GDCANALOG_16)) || !(gdc.analog & (1 << GDCANALOG_16))) return;
	w98pal_to8();
}

void w98pal_want(int want) {
	s_palwant = want;
	w98pal_reset();
	if (want == 1 && !(gdc.analog & ~(1 << GDCANALOG_16))) gdc_o6a(0x6a, 0);
}
