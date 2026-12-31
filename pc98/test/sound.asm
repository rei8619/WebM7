; A boot disk for the sound test: plays the wave at 0x800 through the PCM of the 86 board, by polling
; or by interrupts, or sets the registers of the SSG. The test fills in the numbers at 0x3F0.
	bits 16
	org 0
	mov ax, 0x5000
	mov ss, ax
	mov sp, 0x0f00
	cld
	mov ax, 0x3000		; the first two sides of the disk, then go on there
	mov es, ax
	xor bp, bp
	mov bx, 0x2000
	mov cx, 0x0300
	mov dx, 0x0001
	xor ax, ax
	mov ds, ax
	mov al, [0x584]
	mov ah, 0x76
	int 0x1b
	mov bp, 0x2000
	mov dx, 0x0101
	mov ah, 0x76
	int 0x1b
	jmp 0x3000:main
main:	mov ax, cs
	mov ds, ax
	cmp byte [mode], 3
	je steps
	cmp byte [mode], 2
	jne pcm
	mov si, ssg
.o:	lodsw
	cmp ax, 0xffff
	je idle
	mov dx, 0x188
	out dx, al
	call wait_
	mov al, ah
	mov dx, 0x18a
	out dx, al
	call wait_
	jmp .o
idle:	jmp idle
steps:	mov dx, 0x188		; a square wave made of volumes, as games play PCM on the SSG
	mov al, 7
	out dx, al
	call wait_
	mov dx, 0x18a
	mov al, 0xbf
	out dx, al
	call wait_
	mov dx, 0x188
	mov al, 10
	out dx, al
	mov dx, 0x18a
.s:	mov al, 15
	out dx, al
	call long_
	xor al, al
	out dx, al
	call long_
	jmp .s
long_:	mov cx, 5000
	loop $
	ret
pcm:	mov dx, 0xa460
	in al, dx
	or al, 1
	out dx, al
	mov dx, 0xa466
	mov al, 0xa0
	out dx, al
	mov dx, 0xa468
	xor al, al
	out dx, al
	mov dx, 0xa46a
	mov al, [dac]
	out dx, al
	mov dx, 0xa468
	mov al, [rate]
	or al, 8
	out dx, al
	and al, 0xf7
	out dx, al
	mov si, wave
	cmp byte [mode], 1
	je by_irq
	mov cx, 0x4000
	call feed
	mov al, [rate]
	or al, 0x80
	mov dx, 0xa468
	out dx, al
.poll:	mov dx, 0xa466
	in al, dx
	test al, 0x80
	jnz .poll
	mov cx, 1
	call feed
	jmp .poll
by_irq:	cli
	xor ax, ax
	mov es, ax
	mov word [es:0x14*4], irq
	mov [es:0x14*4+2], cs
	in al, 0x0a
	and al, 0xef
	out 0x0a, al
	mov dx, 0xa468
	mov al, [rate]
	or al, 0x20
	out dx, al
	mov dx, 0xa46a
	mov al, 0x0f		; at 2048 bytes left
	out dx, al
	mov cx, 0x2000
	call feed
	mov dx, 0xa468
	mov al, [rate]
	or al, 0xb0
	out dx, al
	sti
	jmp idle
irq:	push ax
	push cx
	push dx
	mov dx, 0xa468
	in al, dx
	test al, 0x10
	jz .no
	mov cx, 0x1000
	call feed
	mov dx, 0xa468
	in al, dx
	and al, 0xef
	out dx, al
	or al, 0x10
	out dx, al
.no:	mov al, 0x20
	out 0x08, al
	out 0x00, al
	pop dx
	pop cx
	pop ax
	iret
feed:	mov dx, 0xa46c
.f:	lodsb
	out dx, al
	cmp si, [last]
	jb .n
	mov si, wave
.n:	loop .f
	ret
wait_:	mov cx, 20
.w:	out 0x5f, al
	loop .w
	ret
	times 0x3f0-($-$$) db 0
mode:	db 0
rate:	db 0
dac:	db 0
	db 0
last:	dw 0
ssg:	times 0x800-($-$$) db 0xff
wave:	times 77*2*8*1024-($-$$) db 0
