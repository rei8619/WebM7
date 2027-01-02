/* web98: games from before the 16 colours, on a BIOS that turns those on by itself.
   Four ports set the palette. With 8 colours each takes two colours (#3#7, #1#5, #2#6, #0#4);
   with 16 the first takes a number, 0 to 15, and the others its green, red and blue. A game that only
   knows the first way gets dark and wrong colours on the second. What it writes tells the two apart:
   37 15 26 04 is no palette number. The machine then goes back to 8 colours.
   Part of gdc.c in both cores, before the ports of the palette. */
#define W98PAL_WAIT 10		/* frames: a program for both ways writes its 16 colours right after */

static int s_palwant = 0;			/* 0: find out, 1: always 8 colours, 2: as the program says */
static UINT8 s_palreg[4], s_palgot, s_palauto, s_palwait, s_palrun;
static UINT8 s_palset[4][4];		/* the last sets that could be for 16 colours */
static UINT16 s_palnums;			/* palette numbers used since the 16 colours are on */

static void IOOUTCALL gdc_o6a(UINT port, REG8 dat);

static void w98pal_clear(void) { s_palgot = s_palwait = s_palrun = 0; s_palnums = 0; }
void w98pal_reset(void) { w98pal_clear(); s_palauto = 0; }

static void w98pal_to8(void) {
	int		i;

	gdc_o6a(0x6a, 0);
	for (i = 0; i < 4; i++) gdc_setdegpalpack(i, s_palreg[i]);
	w98pal_clear();
	s_palauto = 1;
}

/* A write to one of the ports: 3 = A8, 1 = AA, 2 = AC, 0 = AE. TRUE: it is done */
static BOOL w98pal_write(int reg, REG8 dat) {
	int		i, n;
	REG8	num;

	if (s_palwant || (gdc.analog & ~(1 << GDCANALOG_16))) return FALSE;
	s_palreg[reg] = (UINT8)dat;
	s_palgot |= 1 << reg;
	if (s_palgot != 15) return FALSE;
	s_palgot = 0;
	num = s_palreg[3];
	if (gdc.analog & (1 << GDCANALOG_16)) {
		if (num < 16) {
			s_palnums |= 1 << num;
		}
		else if (!((num | s_palreg[0] | s_palreg[1] | s_palreg[2]) & 0x88)) {
			for (i = n = 0; i < 16; i++) n += (s_palnums >> i) & 1;
			if (n >= 4) return FALSE;
			if (s_palauto) {
				w98pal_to8();
				return TRUE;
			}
			s_palwait = W98PAL_WAIT;
			return FALSE;
		}
		/* four numbers: it does know the 16 colours */
		for (i = n = 0; i < 16; i++) n += (s_palnums >> i) & 1;
		if (n >= 4) s_palwait = 0;
	}
	else if (s_palauto) {
		/* wrong after all? Four numbers in a row are a palette of 16 */
		if ((num > 15) || (s_palrun && (num != s_palset[s_palrun - 1][3] + 1))) s_palrun = 0;
		if (num > 15) return FALSE;
		CopyMemory(s_palset[s_palrun++], s_palreg, 4);
		if (s_palrun == 4) {
			w98pal_reset();
			gdc_o6a(0x6a, 1);
			for (i = 0; i < 4; i++) {
				num = s_palset[i][3];
				s_palnums |= 1 << num;
#if defined(SUPPORT_PC9821)
				gdc.anareg[num * 3 + 0] = s_palset[i][1];
				gdc.anareg[num * 3 + 1] = s_palset[i][2];
				gdc.anareg[num * 3 + 2] = s_palset[i][0];
#endif
				gdc_setanalogpal(num, offsetof(RGB32, p.g), s_palset[i][1]);
				gdc_setanalogpal(num, offsetof(RGB32, p.r), s_palset[i][2]);
				gdc_setanalogpal(num, offsetof(RGB32, p.b), s_palset[i][0]);
			}
			gdc.palnum = num;
			return TRUE;
		}
	}
	return FALSE;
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
