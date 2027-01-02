; A boot disk for the tests: a game for 8 colours on a machine that was left in the mode of 16.
; Key 4: turns 16 on and sets one for 8, over and over, as a flashing title does. Key 5: colours that count up, 3 black.
; Key 6: palettes for 8 in every way: all ports or one, colours over 7, black ones, and 6A between.
; Key 7: only the ports AC and AE. Key 8: only AE, with 4 in light blue: nothing in it shows that it is for 8.
; Key 1: sets a palette for 8 colours again. Key 2: one of 16. Key 3: for 8 and 16, one after the other.
	bits 16
	cpu 286
	org 0
	mov ax, cs
	mov ds, ax
	mov ss, ax
	mov sp, 0x1f00
	mov ah, 0x40		; graphics on
	int 0x18
	mov ah, 0x42
	mov ch, 0xc0		; 640x400
	int 0x18
	mov ax, 0xa800		; colours 0 to 7, 8 dots each
	mov bx, 0xaaaa
	call plane
	mov ax, 0xb000
	mov bx, 0xcccc
	call plane
	mov ax, 0xb800
	mov bx, 0xf0f0
	call plane
	mov al, 1
	out 0x6a, al		; as the BIOS leaves it
main:
	mov ah, 0
	int 0x18
	cmp al, '1'
	je eight
	cmp al, '2'
	je sixteen
	cmp al, '4'
	je flash
	cmp al, '6'
	je wild
	cmp al, '7'
	je two
	cmp al, '8'
	je one
	cmp al, '5'
	je count
	cmp al, '3'
	jne main
	mov al, 1
	out 0x6a, al
	call set8
	call set16
	jmp main
one:
	mov al, 5
	out 0xae, al
	jmp main
two:
	mov al, 0x13
	out 0xac, al
	mov al, 0x05
	out 0xae, al
	jmp main
wild:				; a fixed row of random numbers: port, value
	mov si, 1
.again:
	mov ax, si
	mov cx, 25173
	mul cx
	add ax, 13849
	mov si, ax
	mov bl, ah
	and bl, 15
	mov al, ah
	mov cl, 4
	shr al, cl
	mov bh, al		; 0 to 15
	mov al, bh
	shl al, cl
	or al, bh		; the same twice
	cmp bl, 3
	jb .all
	cmp bl, 5
	jb .mode
	cmp bl, 8
	jb .low
	and bl, 3		; one port
	shl bl, 1
	add bl, 0xa8
	mov dl, bl
	xor dh, dh
	out dx, al
	jmp .wait
.low:
	mov al, bh
	and al, 7		; #3 and the others black
.all:
	out 0xa8, al
	out 0xaa, al
	out 0xac, al
	out 0xae, al
	jmp .wait
.mode:
	mov al, 1
	out 0x6a, al
.wait:
	mov cx, 0x3000
	loop $
	jmp .again
flash:
	mov al, 1
	out 0x6a, al
	mov cx, 0x4000
	loop $
	call set8
	mov cx, 0x4000
	loop $
	jmp flash
count:
	xor dl, dl
.more:
	mov al, dl
	out 0xa8, al
	mov al, 0x13
	out 0xaa, al
	mov al, 0x26
	out 0xac, al
	mov al, 0x04
	out 0xae, al
	inc dl
	cmp dl, 8
	jne .more
	jmp main
eight:
	call set8
	jmp main
sixteen:
	call set16
	jmp main
set8:				; 3 is light blue and 5 purple, the others as usual
	mov al, 0x57
	out 0xa8, al
	mov al, 0x13
	out 0xaa, al
	mov al, 0x26
	out 0xac, al
	mov al, 0x04
	out 0xae, al
	ret
set16:				; green = number, red = 15 - number, blue = 5
	xor cl, cl
.next:
	mov al, cl
	out 0xa8, al
	out 0xaa, al
	xor al, 15
	out 0xac, al
	mov al, 5
	out 0xae, al
	inc cl
	cmp cl, 16
	jne .next
	ret
plane:				; ax = where, bx = the dots of a byte, one dot for each bit
	mov es, ax
	xor di, di
	mov cx, 0x4000
	mov ax, bx
	rep stosw
	ret
	times 1024*1232-($-$$) db 0
