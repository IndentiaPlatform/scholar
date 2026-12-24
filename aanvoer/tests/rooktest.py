"""Draait tijdens het bouwen van het image: Docling moet een bladzijde kunnen lezen met alleen wat er in het image zit."""

import pathlib
import sys
import tempfile

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
import omzetten

INHOUD = b"BT /F1 24 Tf 72 720 Td (Windparken op zee) Tj /F1 11 Tf 0 -40 Td (De onderzoekers maten een jaar lang de trillingen van zes turbines voor de kust.) Tj ET"
DELEN = [b"<</Type/Catalog/Pages 2 0 R>>", b"<</Type/Pages/Kids[3 0 R]/Count 1>>", b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
         b"<</Length %d>>stream\n%s\nendstream" % (len(INHOUD), INHOUD), b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"]
pdf, plek = b"%PDF-1.4\n", []
for n, d in enumerate(DELEN, 1):
    plek.append(len(pdf))
    pdf += b"%d 0 obj%s\nendobj\n" % (n, d)
begin = len(pdf)
pdf += b"xref\n0 6\n0000000000 65535 f \n" + b"".join(b"%010d 00000 n \n" % p for p in plek) + b"trailer<</Size 6/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF" % begin
with tempfile.TemporaryDirectory() as m:
    p = pathlib.Path(m) / "proef.pdf"
    p.write_bytes(pdf)
    for ocr in (False, True):  # ook tekstherkenning heeft haar modellen nodig
        t = omzetten.stuk(str(p), 1, 1, ocr)["bladen"][0]
        if "Windparken" not in t or "turbines" not in t:
            sys.exit(f"Docling las iets anders (ocr={ocr}): {t!r}")
print("Docling werkt:", omzetten.versies(), omzetten.geheugen(), "MB")
