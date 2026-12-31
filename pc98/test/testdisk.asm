; A boot disk for the tests: counts, reads keys and the mouse, plays FM notes
; and MIDI, and writes a sector. Everything it knows is on the screen.
	bits 16
	org 0
start:
	mov ax, 0x1fc0
	mov ss, ax
	mov sp, 0x0f00
	mov ax, cs
	mov ds, ax
	xor ax, ax
	mov es, ax
	mov ah, 0x0c		; text on
	int 0x18
	mov ah, 0x40		; graphics on
	int 0x18
	mov ah, 0x42
	mov ch, 0xc0		; 640x400
	int 0x18
	mov ax, 0xa800		; a pattern on the blue plane
	mov es, ax
	xor di, di
	mov cx, 0x4000
	mov ax, 0x00ff
	rep stosw
	mov al, 0x7f		; MPU to UART mode
	mov dx, 0xe0d2
	mov al, 0x3f
	out dx, al
	; read back the counter kept on the disk
	call rdsec
	mov ax, [0x1000]
	mov [saved], ax
main:
	inc word [count]
	mov ax, [count]
	mov di, 0
	call hex
	mov ax, [lastkey]
	mov di, 20
	call hex
	mov ax, [saved]
	mov di, 40
	call hex
	mov ah, 1		; key?
	int 0x18
	or bh, bh
	jz .nokey
	mov ah, 0
	int 0x18
	mov [lastkey], ax
	cmp al, 'w'
	jne .nokey
	mov ax, [count]
	mov [0x1000], ax
	mov [saved], ax
	call wrsec
.nokey:
	; a note every 32 frames, on the FM chip and on MIDI
	mov ax, [count]
	test al, 0x1f
	jnz .wait
	mov bl, al
	mov cl, 5
	shr bl, cl
	and bl, 7
	add bl, 60
	mov al, 0x90
	call midi
	mov al, bl
	call midi
	mov al, 100
	call midi
	mov si, fmtab
.fm:	lodsw
	cmp ax, 0xffff
	je .wait
	call opn
	jmp .fm
.wait:	; next frame
	in al, 0x60
	test al, 0x20
	jnz .wait
.w2:	in al, 0x60
	test al, 0x20
	jz .w2
	jmp main
midi:	push dx
	push ax
	mov dx, 0xe0d2
.b:	in al, dx
	test al, 0x40
	jnz .b
	pop ax
	mov dx, 0xe0d0
	out dx, al
	pop dx
	ret
opn:	push ax			; al register, ah value
	mov dx, 0x188
	out dx, al
	mov cx, 20
.d:	out 0x5f, al
	loop .d
	pop ax
	mov al, ah
	mov dx, 0x18a
	out dx, al
	mov cx, 40
.e:	out 0x5f, al
	loop .e
	ret
hex:	push es			; ax at column di/2
	mov bx, 0xa000
	mov es, bx
	mov cx, 4
.n:	rol ax, 1
	rol ax, 1
	rol ax, 1
	rol ax, 1
	push ax
	and al, 15
	add al, '0'
	cmp al, '9'
	jbe .o
	add al, 7
.o:	xor ah, ah
	mov [es:di], ax
	mov byte [es:di+0x2000], 0xe1
	add di, 2
	pop ax
	loop .n
	pop es
	ret
rdsec:	mov ah, 0x76
	jmp rw
wrsec:	mov ah, 0x75
rw:	push es
	push ds
	xor bx, bx
	mov ds, bx
	mov al, [0x584]
	pop ds
	push ds
	pop es
	mov bx, 1024
	mov cx, 0x0302		; C=2 N=3
	mov dx, 0x0001		; H=0 R=1
	mov bp, 0x1000
	test al, 0x10		; a hard disk: cylinder 1, 256 bytes at a time
	jnz .go
	and ah, 0x0f
	mov cx, 1
	mov dx, 0
	mov bx, 256
.go:	int 0x1b
	pop es
	ret
count:	dw 0
lastkey: dw 0
saved:	dw 0
fmtab:	db 0x07,0xbe, 0x00,0x80, 0x01,0x01, 0x08,0x0f		; SSG channel A
	dw 0xffff
	times 1024-($-$$) db 0
	times 77*2*8*1024-($-$$) db 0
