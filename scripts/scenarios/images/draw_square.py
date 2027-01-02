"""Draw a plain square as a PNG, with the standard library only.

    python3 draw_square.py <file.png> [red|green|blue]

``image-self-made`` has the agent run this, then look at what it drew: a small
model that writes its own PNG encoder gets it wrong too often to test with.
"""

import struct
import sys
import zlib

SIZE, MARGIN = 160, 30
COLOURS = {"red": b"\xdc\x1e\x1e", "green": b"\x1e\xa0\x3c", "blue": b"\x1e\x50\xdc"}


def chunk(kind: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))


def square(colour: str) -> bytes:
    def pixel(x: int, y: int) -> bytes:
        inside = all(MARGIN <= v < SIZE - MARGIN for v in (x, y))
        return COLOURS[colour] if inside else b"\xff\xff\xff"

    rows = b"".join(b"\0" + b"".join(pixel(x, y) for x in range(SIZE)) for y in range(SIZE))
    header = struct.pack(">IIBBBBB", SIZE, SIZE, 8, 2, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(rows))
        + chunk(b"IEND", b"")
    )


if __name__ == "__main__":
    with open(sys.argv[1], "wb") as out:
        out.write(square(sys.argv[2] if len(sys.argv) > 2 else "red"))
    print(f"drew {sys.argv[1]}")
