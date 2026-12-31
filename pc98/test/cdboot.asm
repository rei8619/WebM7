; A boot disk for the tests: reads sector 16 of the CD-ROM with ATAPI, then plays audio from sector 500.
	bits 16
	org 0
start:	mov ax, cs
	mov ds, ax
	mov es, ax
	cld
	mov al, 1
	mov dx, 0x432
	out dx, al		; the second channel
again:	mov si, read10
	call packet
	jc .no
	mov di, sector
	mov dx, 0x640
	mov cx, 1024
	rep insw
	mov ax, [sector]
	mov [result], ax
	mov ax, [sector + 2]
	mov [result + 2], ax
	mov ax, [sector + 4]
	mov [result + 4], ax
	mov si, play
	call packet
	jmp $
.no:	mov si, ready		; takes the news of a changed disc
	call packet
	jmp again
packet:	mov dx, 0x64c
	mov al, 0xa0
	out dx, al
	call idle
	mov dx, 0x642
	xor al, al
	out dx, al
	mov dx, 0x648
	out dx, al
	mov dx, 0x64a
	mov al, 8
	out dx, al
	mov dx, 0x64e
	mov al, 0xa0
	out dx, al
	call idle
	mov dx, 0x640
	mov cx, 6
.w:	lodsw
	out dx, ax
	loop .w
	call idle
	mov dx, 0x64e
	in al, dx
	test al, 1
	jnz .bad
	clc
	ret
.bad:	stc
	ret
idle:	mov cx, 200
.i:	out 0x5f, al
	loop .i
.j:	mov dx, 0x64e
	in al, dx
	test al, 0x80
	jnz .j
	ret
read10:	db 0x28, 0, 0, 0, 0, 16, 0, 0, 1, 0, 0, 0
ready:	db 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0
play:	db 0x45, 0, 0, 0, 0x01, 0xf4, 0, 0x03, 0, 0, 0, 0
	align 16
	db 'WEB98 CDROM:   '
	align 16
result:	dw 0, 0, 0
	times 1024 - ($ - $$) db 0
sector:	times 1261568 - ($ - $$) db 0
