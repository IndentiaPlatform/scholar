"""Zet bladzijden van een PDF om naar Markdown met Docling. Draait als los proces: loopt Docling vast of vreet het geheugen,
dan stopt werk.py dit proces en begint opnieuw, zonder dat de webapp er last van heeft.

Een regel JSON op stdin is een opdracht, een regel JSON op stdout het antwoord:
    {"doe": "begin", "pdf": pad}                          aantal bladzijden, en of er tekstherkenning nodig is
    {"doe": "stuk", "pdf": pad, "van": 1, "tot": 10, "ocr": false}    Markdown per bladzijde
    {"doe": "kaal", "pdf": pad, "van": 7}                 alleen de tekstlaag, als Docling een bladzijde niet aankan
De instellingen zijn die van pipeline/docling.py, zodat de tekst gelijk is aan die op scholar.indentia.ai.
"""

import importlib.metadata
import json
import os
import resource
import sys

MERK = "<!-- pagina -->"
_omzetters = {}


def geheugen():
    """Het hoogste geheugengebruik tot nu toe, in MB. Linux telt in kilobytes, macOS in bytes."""
    m = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return m // (1 << 20 if sys.platform == "darwin" else 1 << 10)


def omzetter(ocr):
    if ocr not in _omzetters:
        import torch
        from docling.datamodel.accelerator_options import AcceleratorDevice, AcceleratorOptions
        from docling.datamodel.base_models import InputFormat
        from docling.datamodel.object_detection_engine_options import OnnxRuntimeObjectDetectionEngineOptions
        from docling.datamodel.pipeline_options import LayoutObjectDetectionOptions, PdfPipelineOptions, TableFormerMode
        from docling.document_converter import DocumentConverter, PdfFormatOption

        o = PdfPipelineOptions(do_ocr=ocr, do_table_structure=True, artifacts_path=os.environ.get("DOCLING_ARTIFACTS_PATH") or None)
        # Hetzelfde model als docling-serve voor de opmaak, maar in ONNX: op een processor zonder GPU is dat ruim drie keer zo snel.
        o.layout_options = LayoutObjectDetectionOptions(engine_options=OnnxRuntimeObjectDetectionEngineOptions())
        o.table_structure_options.mode = TableFormerMode.ACCURATE
        o.accelerator_options = AcceleratorOptions(num_threads=int(os.environ.get("AANVOER_DRADEN", "4")), device=AcceleratorDevice.CPU)
        _omzetters[ocr] = DocumentConverter(allowed_formats=[InputFormat.PDF], format_options={InputFormat.PDF: PdfFormatOption(pipeline_options=o)})
        _omzetters[ocr].initialize_pipeline(InputFormat.PDF)
        # Tabellen en tekstherkenning rekenen in veel kleine stapjes. Met meer draden wachten die vooral op elkaar, en op een
        # drukke machine staat het werk dan stil. Sneller gaat het met meer omzetters naast elkaar.
        torch.set_num_threads(1)
    return _omzetters[ocr]


def tekstlaag(pdf, van, tot):
    import pypdfium2

    d = pypdfium2.PdfDocument(pdf)
    try:
        return [d[i].get_textpage().get_text_bounded().replace("\r\n", "\n").strip() for i in range(van - 1, tot)]
    finally:
        d.close()


def begin(pdf):
    import pypdfium2

    d = pypdfium2.PdfDocument(pdf)
    n = len(d)
    d.close()
    # Zonder tekstlaag leest Docling de letters uit het beeld. Dat duurt langer en maakt fouten, dus alleen als het moet.
    tekens = 0
    for van in range(1, n + 1, 20):
        tekens += sum(map(len, tekstlaag(pdf, van, min(van + 19, n))))
        if tekens >= 200 * min(n, 5):
            break
    return {"paginas": n, "ocr": tekens < 200 * min(n, 5)}


def stuk(pdf, van, tot, ocr):
    r = omzetter(ocr).convert(pdf, page_range=(van, tot), raises_on_error=True)
    if r.status.value != "success":
        raise RuntimeError(f"Docling: {r.status.value}")
    doc, n = r.document, tot - van + 1
    bladen = doc.export_to_markdown(page_break_placeholder=MERK, image_placeholder="").split(MERK)
    if len(bladen) != n:  # een lege bladzijde krijgt geen grens; schrijf dan elke bladzijde apart
        bladen = [doc.export_to_markdown(page_no=p, image_placeholder="") for p in range(van, tot + 1)]
    return {"bladen": [b.strip() for b in bladen]}


def versies():
    """In het image van Docling heet het pakket `docling-slim`; de code en de nummering zijn dezelfde."""
    uit = {}
    for n in ("docling", "docling-slim", "docling-core"):
        try:
            uit.setdefault(n.removesuffix("-slim"), importlib.metadata.version(n))
        except importlib.metadata.PackageNotFoundError:
            pass
    return uit


def main():
    # Bibliotheken schrijven soms op stdout; dat zou het gesprek met werk.py verstoren.
    uit = os.fdopen(os.dup(1), "w", buffering=1)
    os.dup2(2, 1)
    os.environ.setdefault("HF_HUB_OFFLINE", "1")
    for regel in sys.stdin:
        o = json.loads(regel)
        try:
            if o["doe"] == "begin":
                a = {**begin(o["pdf"]), "docling": versies()}
            elif o["doe"] == "stuk":
                a = stuk(o["pdf"], o["van"], o["tot"], o["ocr"])
            else:
                a = {"bladen": tekstlaag(o["pdf"], o["van"], o["van"])}
        except Exception as e:  # noqa: BLE001 - het antwoord zegt wat er misging, werk.py beslist wat er dan gebeurt
            a = {"fout": f"{type(e).__name__}: {str(e)[:300]}"}
        uit.write(json.dumps({**a, "mb": geheugen()}, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
