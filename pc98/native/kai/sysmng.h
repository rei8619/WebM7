#pragma once
enum {
	SYS_UPDATECFG		= 0x0001,
	SYS_UPDATEOSCFG		= 0x0002,
	SYS_UPDATECLOCK		= 0x0004,
	SYS_UPDATERATE		= 0x0008,
	SYS_UPDATESBUF		= 0x0010,
	SYS_UPDATEMIDI		= 0x0020,
	SYS_UPDATESBOARD	= 0x0040,
	SYS_UPDATEFDD		= 0x0080,
	SYS_UPDATEHDD		= 0x0100,
	SYS_UPDATEMEMORY	= 0x0200,
	SYS_UPDATESERIAL1	= 0x0400
};
enum {
	SYS_UPDATECAPTION_FDD	= 0x01,
	SYS_UPDATECAPTION_CLK	= 0x02,
	SYS_UPDATECAPTION_MISC	= 0x04,
	SYS_UPDATECAPTION_ALL	= 0xff
};
#ifdef __cplusplus
extern "C" {
#endif
extern unsigned int w98_access;
#define sysmng_update(update)
#define sysmng_cpureset()
#define sysmng_updatecaption(flag)
#define sysmng_fddaccess(a)	(w98_access |= 1u << ((a) & 3))
#define sysmng_hddaccess(a)	(w98_access |= 0x10)
#ifdef __cplusplus
}
#endif
