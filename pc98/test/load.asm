; A boot disk for the quick loading test: 300 frames of loading (a sector and
; then two frames of work, 150 times), then idle. Frames counted at text 0.
	bits 16
	org 0
	mov ax, 0x1fc0
	mov ss, ax
	mov sp, 0x0f00
	mov ax, cs
	mov ds, ax
	mov cx, 150
.load:	push cx
	push ds
	pop es
	mov bx, 1024
	mov cx, 0x0302
	mov dx, 0x0001
	mov bp, 0x1000
	xor ax, ax
	mov ds, ax
	mov al, [0x584]
	push cs
	pop ds
	mov ah, 0x76
	int 0x1b
	call vsync
	call vsync
	pop cx
	inc word [done]
	loop .load
.idle:	jmp .idle
vsync:	in al, 0x60
	test al, 0x20
	jnz vsync
.b:	in al, 0x60
	test al, 0x20
	jz .b
	ret
	dw 0xBEEF, 0xCAFE
done:	dw 0
	times 77*2*8*1024-($-$$) db 0
