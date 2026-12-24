from pathlib import Path

OUT = Path(__file__).parent

def escape(value):
    return value.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")

def make_pdf(filename, heading, subtitle, rows, diagram=False):
    commands = []
    def text(x, y, size, value, bold=False, color="0.15 0.19 0.24"):
        font = "F2" if bold else "F1"
        commands.append(f"BT /{font} {size} Tf {color} rg 1 0 0 1 {x} {y} Tm ({escape(value)}) Tj ET")
    def box(x, y, w, h, color):
        commands.append(f"{color} rg {x} {y} {w} {h} re f")
    box(0, 770, 595, 72, "0.12 0.20 0.29")
    text(42, 805, 14, "SAMPLE - FICTIONAL TEST DOCUMENT", True, "1 1 1")
    text(42, 785, 9, "REALTIQ UPLOAD DEMONSTRATION", False, "0.85 0.90 0.96")
    text(42, 728, 22, heading, True)
    text(42, 704, 11, subtitle)
    box(42, 684, 511, 2, "0.18 0.42 0.58")
    y = 654
    for label, value in rows:
        text(42, y, 10, label, True)
        text(215, y, 11, value)
        y -= 30
    if diagram:
        text(42, y - 8, 12, "Illustrative plot layout", True)
        commands.append("0.20 0.42 0.56 RG 1.5 w 185 245 220 145 re S")
        commands.append("0.87 0.91 0.94 rg 225 279 135 77 re f")
        text(245, 313, 10, "House footprint")
        text(210, 229, 9, "Concept only - not to scale")
    box(42, 94, 511, 48, "0.95 0.91 0.84")
    text(54, 122, 11, "SAMPLE ONLY - NO LEGAL OR SURVEY VALIDITY", True)
    text(54, 105, 9, "Fictional data. No issuing authority, registration or signature.")
    stream = "\n".join(commands).encode("ascii")
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
        f"<< /Length {len(stream)} >>\nstream\n".encode() + stream + b"\nendstream",
    ]
    pdf = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for i, obj in enumerate(objects, 1):
        offsets.append(len(pdf))
        pdf.extend(f"{i} 0 obj\n".encode() + obj + b"\nendobj\n")
    xref = len(pdf)
    pdf.extend(f"xref\n0 {len(offsets)}\n0000000000 65535 f \n".encode())
    for offset in offsets[1:]:
        pdf.extend(f"{offset:010d} 00000 n \n".encode())
    pdf.extend(f"trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode())
    (OUT / filename).write_bytes(pdf)

common = [
    ("Property", "Four-Bedroom Detached Duplex"),
    ("Address", "14 Cedar Fern Close, Gwarinpa"),
    ("Location", "Abuja, Federal Capital Territory"),
    ("Land area", "600 square metres"),
    ("Internal floor area", "360 square metres"),
]
make_pdf("05-sample-occupancy.pdf", "Sample occupancy record",
         "Illustration for the Certificate of Occupancy upload category",
         common + [("Record status", "Fictional example only"), ("Holder", "Sample holder (fictional)")])
make_pdf("06-sample-survey.pdf", "Sample survey record",
         "Illustration for the Registered Survey upload category",
         common + [("Survey status", "Unregistered fictional example")], diagram=True)
