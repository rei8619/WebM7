/* The "file" that statsave.c reads and writes is a block of memory. */
#pragma once
FILEH w98s_open(const OEMCHAR *path);
FILEH w98s_create(const OEMCHAR *path);
FILEPOS w98s_seek(FILEH h, FILEPOS pos, int method);
UINT w98s_read(FILEH h, void *data, UINT len);
UINT w98s_write(FILEH h, const void *data, UINT len);
short w98s_close(FILEH h);
#if !defined(W98_STATE_IMPL)
#define file_open_rb	w98s_open
#define file_create		w98s_create
#define file_seek		w98s_seek
#define file_read		w98s_read
#define file_write		w98s_write
#define file_close		w98s_close
#endif
