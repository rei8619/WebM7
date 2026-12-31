# Makes a hard disk image of each kind from the test disk: hdimages.py test.xdf <directory>
import struct, sys, pathlib
boot = pathlib.Path(sys.argv[1]).read_bytes()[:1024]
out = pathlib.Path(sys.argv[2])
def body(n): return boot + bytes(n - 1024)
C, H, S, B = 153, 4, 33, 256
n = C * H * S * B
(out / 'test.hdi').write_bytes(struct.pack('<8I', 0, 0, 4096, n, B, S, H, C).ljust(4096, b'\0') + body(n))
(out / 'test.nhd').write_bytes(b'T98HDDIMAGE.R0\0\0'.ljust(0x110, b'\0') + struct.pack('<IIHHH', 512, C, H, S, B).ljust(512 - 0x110, b'\0') + body(n))
(out / 'test.thd').write_bytes(struct.pack('<H', C).ljust(256, b'\0') + body(C * 8 * S * B))
c, h, s = 40, 8, 32
(out / 'test.hdd').write_bytes((b'VHD1.00\0' + bytes(128) + bytes(4) + struct.pack('<HHBBHI', 2, 256, s, h, c, c * h * s)).ljust(220, b'\0') + body(c * h * s * 256))
