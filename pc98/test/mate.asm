; A boot disk for the tests: what games for the PC-9821 and the Sound Blaster 16 ask the machine for.
; Results are words at 'WEB98 MATE:' + 16; then a picture in 256 colours stays on the screen.
	bits 16
	cpu 386
	org 0
	mov ax, 0x1fc0
	mov ss, ax
	mov sp, 0xf000
	mov ax, cs
	mov ds, ax
	mov es, ax
	mov bx, 7 * 1024		; the other sectors of this track and side
	mov bp, 1024
	mov cx, 0x0300
	mov dx, 0x0002
	push ds
	xor ax, ax
	mov ds, ax
	mov al, [0x584]
	pop ds
	mov ah, 0x76
	int 0x1b
	jmp start
	times 1024 - ($ - $$) db 0
start:
; ---- 1: the timers of the OPL, as AdLib drivers look for it, at 20D2h and at 28D2h
	mov dx, 0x20d2
	mov di, r.opl20
	call oplfind
	mov dx, 0x28d2
	mov di, r.opl28
	call oplfind
; ---- 2: DSP reset, version
	mov dx, 0x26d2
	mov al, 1
	out dx, al
	call wait_
	mov al, 0
	out dx, al
	call dspget
	mov [r.reset], al
	mov al, 0xe1
	call dspput
	call dspget
	mov [r.ver + 1], al
	call dspget
	mov [r.ver], al
; ---- 3: a block of 8-bit sound by DMA 3, with its interrupt (INT1 = IRQ5 = vector 0Dh)
	cli
	xor ax, ax
	mov es, ax
	mov word [es:0x0d * 4], irq
	mov [es:0x0d * 4 + 2], cs
	in al, 0x02
	and al, 0xdf
	out 0x02, al
	sti
	mov ax, 0x3000
	mov es, ax
	xor di, di
	mov cx, 4000
.w:	mov ax, di
	and al, 16
	jz .l
	mov al, 0xc0
	jmp .s
.l:	mov al, 0x40
.s:	stosb
	loop .w
	mov al, 0xd1			; speaker on
	call dspput
	mov word [r.irqs], 0
	mov al, 0x14
	call play
	mov al, 0x91			; once more, high speed
	call play
; ---- 4: MIDI by the board (80D2h) and by the MPU-PC98II (E0D0h)
	mov dx, 0x81d2
	mov al, 0xff
	out dx, al
	call wait_
	mov al, 0x3f
	out dx, al
	call wait_
	mov dx, 0x80d2
	mov si, note
	mov cx, 3
.m:	lodsb
	out dx, al
	call wait_
	loop .m
	mov dx, 0xe0d2
	mov al, 0xff
	out dx, al
	call wait_
	mov al, 0x3f
	out dx, al
	call wait_
	in al, dx
	mov [r.mpu], al
	mov dx, 0xe0d0
	in al, dx
	mov [r.mpu + 1], al
	mov cx, 3
.n:	lodsb
	out dx, al
	call wait_
	loop .n
; ---- 5: 256 colours
	mov ah, 0x0d			; text off
	int 0x18
	mov ah, 0x42
	mov ch, 0xc0
	int 0x18
	mov ah, 0x40
	int 0x18
	mov al, 7
	out 0x6a, al
	mov al, 0x21
	out 0x6a, al
	mov al, 0x68
	out 0x6a, al
	xor cx, cx			; palette n: green n, red 255 - n, blue n * 4
.p:	mov al, cl
	out 0xa8, al
	out 0xaa, al
	not al
	out 0xac, al
	mov al, cl
	shl al, 2
	out 0xae, al
	inc cl
	jnz .p
	mov ax, 0xe000
	mov es, ax
	mov byte [es:0x100], 0		; packed pixels
	mov byte [es:0x102], 0
	mov ax, 0xa800
	mov fs, ax
	xor bx, bx			; bank
	xor si, si			; x
.b:	mov [es:4], bl
	xor di, di
.d:	mov ax, si
	shr ax, 1
	cmp si, 512
	jb .o
	xor ax, ax
.o:	mov [fs:di], al
	inc si
	cmp si, 640
	jb .x
	xor si, si
.x:	inc di
	cmp di, 0x8000
	jb .d
	inc bx
	cmp bx, 8
	jb .b
	mov byte [es:4], 1		; what was written is read back
	mov al, [fs:0]
	mov [r.back], al
	mov byte [es:0x100], 1		; planes: does the mode stay?
	mov al, [es:0x100]
	mov [r.plane], al
	mov word [es:0x104], 0xfff0	; write only the low four
	mov byte [es:0x100], 0
	in al, 0x5c
	mov word [r.done], 1
.idle:	jmp .idle

play:	push ax
	mov al, 7			; DMA 3: stop, memory to board, 3000:0000, 4000 bytes
	out 0x15, al
	mov al, 0x4b
	out 0x17, al
	out 0x19, al
	xor al, al
	out 0x0d, al
	out 0x0d, al
	mov al, 3
	out 0x25, al
	mov al, (3999 & 255)
	out 0x0f, al
	mov al, (3999 >> 8)
	out 0x0f, al
	mov al, 3
	out 0x15, al
	mov al, 0x40
	call dspput
	mov al, 165			; 11 kHz
	call dspput
	pop ax
	cmp al, 0x14
	je .a
	push ax
	mov al, 0x48
	call dspput
	mov al, (3999 & 255)
	call dspput
	mov al, (3999 >> 8)
	call dspput
	pop ax
	call dspput
	jmp .t
.a:	call dspput
	mov al, (3999 & 255)
	call dspput
	mov al, (3999 >> 8)
	call dspput
.t:	mov bx, [r.irqs]
	mov cx, 60			; one second at most
.v:	in al, 0x60
	test al, 0x20
	jnz .v
.u:	in al, 0x60
	test al, 0x20
	jz .u
	cmp bx, [r.irqs]
	jne .e
	loop .v
.e:	mov ax, 60
	sub ax, cx
	mov [r.frames], ax
	ret
irq:	push ax
	push dx
	mov dx, 0x2ed2
	in al, dx
	inc word [cs:r.irqs]
	mov al, 0x20
	out 0, al
	pop dx
	pop ax
	iret
dspput:	push dx
	push ax
	mov dx, 0x2cd2
.a:	in al, dx
	test al, 0x80
	jnz .a
	pop ax
	out dx, al
	pop dx
	ret
dspget:	push dx
	push cx
	mov cx, 0xffff
	mov dx, 0x2ed2
.a:	in al, dx
	test al, 0x80
	loopz .a
	mov dx, 0x2ad2
	in al, dx
	pop cx
	pop dx
	ret
oplput:	out dx, al			; register al, value ah
	call wait_
	mov al, ah
	add dx, 0x100
	out dx, al
	sub dx, 0x100
	call wait_
	ret
oplfind: mov ax, 0x6004
	call oplput
	mov ax, 0x8004
	call oplput
	in al, dx
	mov [di], al
	mov ax, 0xff02
	call oplput
	mov ax, 0x2104
	call oplput
	mov cx, 10
.a:	call wait_
	loop .a
	in al, dx
	mov [di + 1], al
	mov ax, 0x6004
	call oplput
	mov ax, 0x8004
	call oplput
	ret
wait_:	push cx
	mov cx, 30
.w:	out 0x5f, al
	loop .w
	pop cx
	ret
note:	db 0x90, 60, 100, 0x91, 64, 101
	align 16
	db 'WEB98 MATE:     '
r:
.opl20:	dw 0
.opl28:	dw 0
.reset:	dw 0
.ver:	dw 0
.irqs:	dw 0
.frames: dw 0
.mpu:	dw 0
.back:	dw 0
.plane:	dw 0
.done:	dw 0
	times 1261568 - ($ - $$) db 0
