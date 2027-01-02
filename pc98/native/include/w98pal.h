/* web98: games from before the 16 colours, on a BIOS that turns those on by itself.
   Four ports set the palette. With 8 colours each takes two colours (#3#7, #1#5, #2#6, #0#4);
   with 16 the first takes a number, 0 to 15, and the others its green, red and blue. A game that only
   knows the first way gets dark and wrong colours on the second. What it writes tells the two apart:
   37 15 26 04 is no palette number. The machine then goes back to 8 colours.
   Part of gdc.c in both cores, before the ports of the palette. */
#define W98PAL_WAIT 10		/* frames: a program for both ways writes its 16 colours right after */

static int s_palwant = 0;			/* 0: find out, 1: always 8 colours, 2: as the program says */
static UINT8 s_palreg[4], s_palgot, s_palauto, s_palwait;
static UINT8 s_palseen;				/* ports written in the mode of 16 */
static UINT8 s_palset[16][4];		/* numbers and their colours, in case it is for 16 after all */
static UINT16 s_palnums;			/* which of them */
static UINT8 s_palhigh, s_palknown;	/* more than 8 colours have; it is a program for 16 */

static void IOOUTCALL gdc_o6a(UINT port, REG8 dat);

static void w98pal_forget(void) { s_palnums = 0; s_palhigh = 0; }
static void w98pal_clear(void) { s_palgot = s_palwait = s_palseen = s_palknown = 0; w98pal_forget(); }
void w98pal_reset(void) { w98pal_clear(); s_palauto = 0; }
/* Around the loading of a state, which resets the machine. What was found out stays when
   the state has 8 colours: mostly it is one of the same game */
static UINT8 s_palkeep;
void w98pal_loading(void) { s_palkeep = s_palauto; }

/* The BIOS may turn the 16 colours on with every palette: that would make the picture flicker between the two */
static BOOL w98pal_keeps8(void) { return (s_palwant == 1) || ((s_palwant == 0) && s_palauto); }

static void w98pal_to8(void) {
	int		i;
	UINT8	seen = s_palseen;

	gdc_o6a(0x6a, 0);
	for (i = 0; i < 4; i++) if ((seen >> i) & 1) gdc_setdegpalpack(i, s_palreg[i]);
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
	s_palknown = 1;
}

/* A write to one of the ports: 3 = A8, 1 = AA, 2 = AC, 0 = AE. TRUE: it is done */
static BOOL w98pal_write(int reg, REG8 dat) {
	REG8	num;
	int		i, n;
	BOOL	analog;

	if (s_palwant || s_palknown || (gdc.analog & ~(1 << GDCANALOG_16))) return FALSE;
	analog = (gdc.analog & (1 << GDCANALOG_16)) != 0;
	s_palreg[reg] = (UINT8)dat;
	s_palseen |= 1 << reg;
	if ((dat > 15) && ((reg == 3) || !(dat & 0x88))) {
		/* two colours in one: no number, and no level */
		w98pal_forget();
		s_palgot = 0;
		if (analog && !(dat & 0x88) && !s_palwait) s_palwait = s_palauto ? 1 : W98PAL_WAIT;
		return FALSE;
	}
	if (reg == 3) s_palgot = 0;			/* the number comes first */
	s_palgot |= 1 << reg;
	if (s_palgot != 15) return FALSE;
	s_palgot = 0;
	num = s_palreg[3];
	CopyMemory(s_palset[num], s_palreg, 4);
	s_palnums |= 1 << num;
	if ((num | s_palreg[0] | s_palreg[1] | s_palreg[2]) & 0x88) s_palhigh = 1;
	for (i = n = 0; i < 16; i++) n += (s_palnums >> i) & 1;
	/* several numbers, and more than 8 colours have: it is for 16. Cycling colours with a black #3 look like the numbers alone */
	if ((n < 4) || !s_palhigh) return FALSE;
	if (analog) {
		s_palwait = 0;
		s_palknown = 1;
		return FALSE;
	}
	if (!s_palauto) return FALSE;
	w98pal_to16();
	return TRUE;
}

void w98pal_loaded(void) {
	REG8	num = (REG8)gdc.palnum;
	BOOL	old;
	int		i;

	w98pal_clear();
	if (!(gdc.analog & (1 << GDCANALOG_16))) {
		s_palauto = s_palkeep;
		return;
	}
	s_palauto = 0;
	if (gdc.analog & ~(1 << GDCANALOG_16)) return;
	/* A state with the wrong colours in it: the last "number" was two colours. The game may go on with
	   writes that do not show it any more. The entry it pointed to has the other colours */
	old = (num > 15) && !(num & 0x88);
	for (i = 8; i < 16; i++) {		/* and no palette of 16 was set */
		if ((((gdc.anapal[i].p.g & 15) << 8) | ((gdc.anapal[i].p.r & 15) << 4) | (gdc.anapal[i].p.b & 15)) != defanapal[i]) old = FALSE;
	}
	if (!((s_palwant == 1) || ((s_palwant == 0) && old))) return;
	if (old) {
		s_palreg[3] = num;
		s_palreg[1] = gdc.anapal[num & 15].p.g;
		s_palreg[2] = gdc.anapal[num & 15].p.r;
		s_palreg[0] = gdc.anapal[num & 15].p.b;
		if (s_palreg[1] < 16) s_palreg[1] |= 0x10;		/* only a level: #1 and #2 as usual */
		if (s_palreg[2] < 16) s_palreg[2] |= 0x20;
		s_palseen = 15;
	}
	w98pal_to8();
}

/* A game for 8 colours was found on a machine with the 16 turned on */
int w98pal_found(void) { return (s_palwant == 0) && s_palauto; }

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
