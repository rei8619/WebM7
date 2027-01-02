/* web98: go on from a state on a machine with other settings. Part of w98.c of both cores.
   The page calls w98_keep() on the machine with the new settings, loads the state (which makes it the
   old machine), and w98_adapt() puts the chosen parts of the new one in. Then it takes a state and
   loads it, which binds the ports and the sound again. */
enum { ADAPT_BIOS = 1, ADAPT_BOARD = 2, ADAPT_CPU = 4, ADAPT_MEMORY = 8, ADAPT_MIDI = 16, ADAPT_SWITCHES = 32,
	HAS_86 = 64, HAS_CS4231 = 128, HAS_SB16 = 256 };		/* both boards have this part, with the same settings */

static struct {
	UINT8 *rom;
	UINT8 type;
	PCCORE pccore;
#if defined(CPUCORE_IA32)
	I386CPUID cpuid;
#endif
} s_kept;
static const struct { UINT32 at, size; } s_roms[] = {{0x0e8000, 0x18000}, {0x1c0000, 0x8000}, {0x1e8000, 0x10000}};

static void adapt_rom(int back) {
	UINT i;
	UINT8 *p = s_kept.rom;
	for (i = 0; i < NELEMENTS(s_roms); i++) {
		if (back) CopyMemory(mem + s_roms[i].at, p, s_roms[i].size); else CopyMemory(p, mem + s_roms[i].at, s_roms[i].size);
		p += s_roms[i].size;
	}
}

API void w98_keep(void) {
	if (s_kept.rom == NULL) s_kept.rom = (UINT8 *)malloc(0x30000);
	if (s_kept.rom != NULL) adapt_rom(0);
	s_kept.type = (UINT8)CPU_TYPE;
	s_kept.pccore = pccore;
#if defined(CPUCORE_IA32)
	s_kept.cpuid = i386cpuid;
#endif
}

/* The new board starts as after a reset. The FM and the SSG of the old one play on, when it has them. */
static void adapt_board(int what) {
	struct tagOpnaState old[OPNA_MAX];
	static _PCM86 pcm86;
	static _CS4231 cs;
#if defined(SUPPORT_SOUND_SB16)
	static SB16 sb16;
#endif
	UINT i;

	for (i = 0; i < OPNA_MAX; i++) old[i] = g_opna[i].s;
	pcm86 = g_pcm86;
	cs = cs4231;
	if (!(what & HAS_86)) nevent_reset(NEVENT_86PCM);
	if (!(what & HAS_CS4231)) nevent_reset(NEVENT_CS4231);
#if defined(SUPPORT_SOUND_SB16)
	sb16 = g_sb16;
	if (!(what & HAS_SB16)) nevent_reset(NEVENT_CT1741);
#endif
	pccore.sound = s_kept.pccore.sound;
	fmboard_reset(&np2cfg, pccore.sound);
	for (i = 0; i < OPNA_MAX; i++) {
		struct tagOpnaState *s = &g_opna[i].s;
		if ((!(s->cCaps & OPNA_HAS_PSG)) || (!(old[i].cCaps & OPNA_HAS_PSG))) continue;
		s->addrl = old[i].addrl;
		s->addrh = old[i].addrh;
		s->data = old[i].data;
		s->status = old[i].status;
		CopyMemory(s->keyreg, old[i].keyreg, sizeof(s->keyreg));
		CopyMemory(s->reg, old[i].reg, sizeof(s->reg));
	}
	if (what & HAS_86) g_pcm86 = pcm86;
	if (what & HAS_CS4231) cs4231 = cs;
#if defined(SUPPORT_SOUND_SB16)
	if (what & HAS_SB16) g_sb16 = sb16;
#endif
}

static void adapt_memory(void) {
	const UINT32 had = CPU_EXTMEM ? (UINT32)CPU_EXTMEMSIZE : 0;
	const UINT32 now = (UINT32)s_kept.pccore.extmem << 20, both = (had < now) ? had : now;
	UINT8 *old = both ? (UINT8 *)malloc(both) : NULL;

	if (old) CopyMemory(old, CPU_EXTMEM, both);
	pccore.extmem = s_kept.pccore.extmem;
	CPU_SETEXTSIZE((UINT32)pccore.extmem);
	if (CPU_EXTMEM && (now > both)) ZeroMemory(CPU_EXTMEM + both, now - both);
	if (old) {
		CopyMemory(CPU_EXTMEM, old, both);
		free(old);
	}
}

API void w98_adapt(int what) {
	UINT i;
	if ((what & ADAPT_BIOS) && (s_kept.rom != NULL)) {
		adapt_rom(1);
		pccore.rom = s_kept.pccore.rom;
	}
	if (what & ADAPT_CPU) {
		CPU_TYPE = s_kept.type;
#if defined(CPUCORE_IA32)
		i386cpuid = s_kept.cpuid;
#endif
	}
	if (what & ADAPT_MEMORY) adapt_memory();
	if (what & ADAPT_BOARD) adapt_board(what);
	if (what & ADAPT_MIDI) {
		mpu98ii_reset(&np2cfg);
		pccore.device = s_kept.pccore.device;
	}
	if (what & ADAPT_SWITCHES) {		/* for the next start */
		CopyMemory(pccore.dipsw, s_kept.pccore.dipsw, 3);
		for (i = 0; i < 8; i++) mem[0xa3fe2 + i * 4] = np2cfg.memsw[i];
	}
}
