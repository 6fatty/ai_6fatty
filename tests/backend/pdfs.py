"""The PDF files of the tests. They are made here, so the repo has no 講義 of anybody."""

import io

from pypdf import PdfReader, PdfWriter


def pdf(*pages: str) -> bytes:
    """One page for each text, one line for each line of it. A page with "" has no text, like a scan."""
    objects = ["<< /Type /Catalog /Pages 2 0 R >>",
               f"<< /Type /Pages /Count {len(pages)} /Kids [{' '.join(f'{6 + 2 * n} 0 R' for n in range(len(pages)))}] >>",
               "<< /Type /Font /Subtype /Type0 /BaseFont /MadeUp /Encoding /Identity-H /DescendantFonts [4 0 R] /ToUnicode 5 0 R >>",
               "<< /Type /Font /Subtype /CIDFontType2 /BaseFont /MadeUp /DW 1000"
               " /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> >>",
               stream("begincmap 1 begincodespacerange <0000> <FFFF> endcodespacerange "
                      "1 beginbfrange <0000> <FFFF> <0000> endbfrange endcmap")]
    for number, text in enumerate(pages):
        lines = [f"<{line.encode('utf-16-be').hex()}> Tj T*" for line in text.split("\n") if text]
        objects += [f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents {7 + 2 * number} 0 R"
                    " /Resources << /Font << /F 3 0 R >> >> >>",
                    stream(f"BT /F 12 Tf 16 TL 50 780 Td {' '.join(lines)} ET")]
    made, places = "%PDF-1.7\n", []
    for number, content in enumerate(objects, 1):
        places.append(len(made))
        made += f"{number} 0 obj\n{content}\nendobj\n"
    table = "".join(f"{place:010} 00000 n \n" for place in places)
    return (f"{made}xref\n0 {len(objects) + 1}\n0000000000 65535 f \n{table}"
            f"trailer << /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{len(made)}\n%%EOF\n").encode()


def stream(text: str) -> str:
    return f"<< /Length {len(text)} >>\nstream\n{text}\nendstream"


def with_password(content: bytes) -> bytes:
    writer, made = PdfWriter(clone_from=PdfReader(io.BytesIO(content))), io.BytesIO()
    writer.encrypt("abc", algorithm="RC4-128")
    writer.write(made)
    return made.getvalue()
