; A boot disk for the tests: keeps the character of every key.
	bits 16
	org 0
start:	mov ax, cs
	mov ds, ax
	mov di, text
next:	mov ah, 0
	int 0x18
	mov [di], al
	inc di
	jmp next
	align 16
	db 'WEB98 KEYS:    '
	align 16
text:	times 1261568 - ($ - $$) db 0
