# Makes an image of each kind from the test disk: formats.py test.xdf <directory>
import struct, sys, pathlib
raw = pathlib.Path(sys.argv[1]).read_bytes()
out = pathlib.Path(sys.argv[2])
T, S, B = 154, 8, 1024
assert len(raw) == T * S * B
sec = lambda t, s: raw[(t * S + s) * B:(t * S + s + 1) * B]
w = lambda name, b: (out / name).write_bytes(b)
w('fd.hdm', raw)
w('fd.dip', bytes(256) + raw)
w('fd.fdi', struct.pack('<8I', 0, 0x90, 4096, len(raw), B, S, 2, 77).ljust(4096, b'\0') + raw)
w('fd.dcp', bytes([1]) + bytes([1] * T).ljust(160, b'\0') + bytes([1]) + raw)
# D88
size = 688 + T * S * (16 + B)
b = bytearray(size); struct.pack_into('<BBI', b, 26, 0, 0x20, size)
for t in range(T):
    at = 688 + t * S * (16 + B); struct.pack_into('<I', b, 32 + 4 * t, at)
    for s in range(S):
        struct.pack_into('<BBBBHBBBBxxxBH', b, at, t >> 1, t & 1, s + 1, 3, S, 0, 0, 0, 0, 0, B); b[at + 16:at + 16 + B] = sec(t, s); at += 16 + B
w('fd.d88', bytes(b))
# NFD r0, r1
sid = lambda t, s, pda: bytes([t >> 1, t & 1, s + 1, 3, 1, 0, 0, 0, 0, 0, pda, 0, 0, 0, 0, 0])
heads = b''.join(sid(t, s, 0x90) if t < T and s < S else b'\xff' * 16 for t in range(163) for s in range(26)) + bytes(16)
w('fd.nfd', b'T98FDDIMAGE.R0\0\0' + bytes(256) + struct.pack('<IBB10x', 288 + len(heads), 0, 2) + heads + raw)
ptr, tracks = [], b''
for t in range(T):
    ptr.append(0x3c0 + len(tracks)); tracks += struct.pack('<HH12x', S, 0)
    for s in range(S): tracks += bytes([t >> 1, t & 1, s + 1, 3, 1, 0, 0, 0, 0, 0, 0, 0x90, 0, 0, 0, 0])
ptr += [0] * (164 - T)
w('fd1.nfd', (b'T98FDDIMAGE.R1\0\0' + bytes(256) + struct.pack('<IBB10x', 0x3c0 + len(tracks), 0, 2) + struct.pack('<164I', *ptr)).ljust(0x3c0, b'\0') + tracks + raw)
# VFDD
H = 220 + 12 * 160 * 26 + 32
ids = b''.join(struct.pack('<8Bi', t >> 1, t & 1, s + 1, 3, 0xe5, 0, 1, 1, H + (t * S + s) * B) if t < T and s < S else b'\xff' * 8 + struct.pack('<i', -1) for t in range(160) for s in range(26))
w('vf.fdd', b'VFD1.00\0' + bytes(212) + ids + bytes(32) + raw)

# ---- hard disks
boot = raw[:1024]
def body(n): return boot + bytes(n - 1024)
C, H, S, B = 153, 4, 33, 256
n = C * H * S * B
w('hd.hdi', struct.pack('<8I', 0, 0, 4096, n, B, S, H, C).ljust(4096, b'\0') + body(n))
w('hd.nhd', b'T98HDDIMAGE.R0\0\0'.ljust(0x110, b'\0') + struct.pack('<IIHHH', 512, C, H, S, B).ljust(512 - 0x110, b'\0') + body(n))
w('hd.thd', struct.pack('<H', C).ljust(256, b'\0') + body(C * 8 * S * B))
c, h, s = 40, 8, 32
w('hd.hdd', (b'VHD1.00\0' + bytes(128) + bytes(4) + struct.pack('<HHBBHI', 2, 256, s, h, c, c * h * s)).ljust(220, b'\0') + body(c * h * s * 256))
w('hd.hdn', body(20 * 8 * 25 * 512))
w('hd.hds', body(20 * 8 * 32 * 512))
w('hd.slh', (b'HDIM' + struct.pack('<QIIIII', 153*8*17*512, 512, 153, 8, 17, 0)).ljust(512, b'\0') + body(153 * 8 * 17 * 512))
def vhd(dynamic, n, c, h, s):
    f = bytearray(b'conectix' + struct.pack('>IIQI4sI4sQQHBBI', 2, 0x10000, 512 if dynamic else 0xffffffffffffffff, 0, b'vpc ', 0x50003, b'Wi2k', n, n, c, h, s, 3 if dynamic else 2) + bytes(4 + 16)).ljust(512, b'\0')
    struct.pack_into('>I', f, 64, ~sum(f) & 0xffffffff); return bytes(f)
c, h, s = 40, 8, 17
n = c * h * s * 512
w('hd.vhd', body(n) + vhd(False, n, c, h, s))
bs = 0x80000; blocks = -(-n // bs)
dd = bytearray((b'cxsparse' + struct.pack('>QQIII', 0xffffffffffffffff, 1536, 0x10000, blocks, bs)).ljust(1024, b'\0'))
struct.pack_into('>I', dd, 36, ~sum(dd) & 0xffffffff)
bitmap = b'\xc0'.ljust(512, b'\0')
w('hddyn.vhd', vhd(True, n, c, h, s) + dd + struct.pack('>I', 4).ljust(512, b'\xff') + bitmap + body(bs) + vhd(True, n, c, h, s))
