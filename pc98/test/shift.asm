; A boot disk for the shift test: every shift and rotate, 8 and 16 bits, in a
; register and in memory, by CL and by a number, for the counts 0 to 40.
; The results stand after the mark, 6 words for a count and an operation.
	cpu 186
	bits 16
	org 0
	mov ax, 0x1fc0
	mov ss, ax
	mov sp, 0x0f00
	mov ax, cs
	mov ds, ax
	mov ax, 0x3000
	mov es, ax
	cld
	xor di, di
	mov ax, 0xBEEF
	stosw
	mov ax, 0xCAFE
	stosw
	xor si, si		; operation << 3
r_op:	xor bx, bx		; count
r_count:	mov ax, si
	or al, 0xC0		; with AL / AX
	mov [p_r8+1], al
	mov [p_r16+1], al
	mov [p_i8+1], al
	mov [p_i16+1], al
	mov ax, si
	or al, 0x06		; with [temp]
	mov [p_m8+1], al
	mov [p_m16+1], al
	mov [p_i8+2], bl
	mov [p_i16+2], bl
	jmp short $+2
	mov cl, bl
	mov ax, 0xA5C3
	clc
p_r8:	db 0xD2, 0xC0
	stosw
	mov ax, 0xA5C3
	clc
p_r16:	db 0xD3, 0xC0
	stosw
	mov word [temp], 0xA5C3
	clc
p_m8:	db 0xD2, 0x06
	dw temp
	mov ax, [temp]
	stosw
	mov word [temp], 0xA5C3
	clc
p_m16:	db 0xD3, 0x06
	dw temp
	mov ax, [temp]
	stosw
	mov ax, 0xA5C3
	clc
p_i8:	db 0xC0, 0xC0, 0
	stosw
	mov ax, 0xA5C3
	clc
p_i16:	db 0xC1, 0xC0, 0
	stosw
	inc bx
	cmp bx, 41
	jb r_count
	add si, 8
	cmp si, 64
	jb r_op
	mov word [es:di], 0x600D
idle:	jmp idle
temp:	dw 0
	times 77*2*8*1024-($-$$) db 0
