; A boot disk for the tests: counts the presses of the mouse buttons (left: line 1, right: line 2) in reversed cells,
; and shows a held button at the right end of its line.
	bits 16
	org 0
start:	mov ax, cs
	mov ds, ax
	mov ax, 0xa000
	mov es, ax
	mov dx, 0x7fdf
	mov al, 0x93
	out dx, al
	mov ah, 0x0c
	int 0x18
	xor di, di
	xor ax, ax
	mov cx, 2000
	rep stosw
	mov di, 0x2000
	mov ax, 0xe1
	mov cx, 2000
	rep stosw
	mov byte [last], 0xa0
next:	mov dx, 0x7fd9
	in al, dx
	and al, 0xa0
	mov ah, [last]
	mov [last], al
	xor ah, al		; changed
	mov bl, al
	not bl
	and ah, bl		; and now pressed
	mov di, [left]
	test ah, 0x80
	jz .r
	mov byte [es:di + 0x2000], 0xe5
	add word [left], 2
.r:	mov di, [right]
	test ah, 0x20
	jz .held
	mov byte [es:di + 0x2000], 0xe5
	add word [right], 2
.held:	mov ah, 0xe1
	test al, 0x80
	jnz .a
	mov ah, 0xe5
.a:	mov [es:0x2000 + 158], ah
	mov ah, 0xe1
	test al, 0x20
	jnz .b
	mov ah, 0xe5
.b:	mov [es:0x2000 + 318], ah
	mov cx, 2000
	loop $
	jmp next
left:	dw 0
right:	dw 160
last:	db 0
	times 1261568 - ($ - $$) db 0
