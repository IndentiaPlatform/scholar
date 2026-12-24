"""Het samengestelde image, op een klein image van niets."""

import gzip
import hashlib
import importlib.util
import json
import pathlib
import tarfile
import tempfile
import unittest

HIER = pathlib.Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("beeld", HIER.parent / "dataset/beeld.py")
beeld = importlib.util.module_from_spec(spec)
spec.loader.exec_module(beeld)


class TestBeeld(unittest.TestCase):
    def setUp(self):
        self.m = tempfile.TemporaryDirectory()
        self.addCleanup(self.m.cleanup)
        w = pathlib.Path(self.m.name)
        self.v, self.l = w / "verzameling", w / "layout"
        d = []
        for i, vak in (("a-1", "0"), ("b-2", "f")):
            p = self.v / "pdf" / vak / f"{i}.pdf"
            p.parent.mkdir(parents=True)
            p.write_bytes(b"%PDF " + i.encode() * 100)
            d.append({"id": i, "vak": vak, "sha256": hashlib.sha256(p.read_bytes()).hexdigest()})
        (self.v / "catalogus.json.gz").write_bytes(gzip.compress(json.dumps({"documenten": d}).encode()))
        b = self.l / "blobs/sha256"
        b.mkdir(parents=True)

        def zet(x):
            x = json.dumps(x).encode()
            s = hashlib.sha256(x).hexdigest()
            (b / s).write_bytes(x)
            return {"digest": f"sha256:{s}", "size": len(x)}

        c = zet({"os": "linux", "architecture": "amd64", "config": {}, "rootfs": {"type": "layers", "diff_ids": []}})
        m = zet({"schemaVersion": 2, "mediaType": "application/vnd.oci.image.manifest.v1+json", "config": {**c, "mediaType": "application/vnd.oci.image.config.v1+json"}, "layers": []})
        (self.l / "index.json").write_text(json.dumps({"schemaVersion": 2, "manifests": [{**m, "annotations": {"org.opencontainers.image.ref.name": "basis"}}]}))

    def lees(self, digest):
        b = (self.l / "blobs/sha256" / digest.removeprefix("sha256:")).read_bytes()
        self.assertEqual(f"sha256:{hashlib.sha256(b).hexdigest()}", digest)
        return b

    def test_lagen_en_inhoud(self):
        u = beeld.bouw(self.l, self.v)
        self.assertEqual((u["documenten"], u["lagen"]), (2, 3))
        m = json.loads(self.lees(u["digest"]))
        c = json.loads(self.lees(m["config"]["digest"]))
        namen = []
        for laag, kaal in zip(m["layers"], c["rootfs"]["diff_ids"], strict=True):
            b = self.lees(laag["digest"])
            self.assertEqual(len(b), laag["size"])
            self.assertEqual(f"sha256:{hashlib.sha256(gzip.decompress(b)).hexdigest()}", kaal)
            with tarfile.open(self.l / "blobs/sha256" / laag["digest"].removeprefix("sha256:")) as t:
                namen += [i.name for i in t if i.isfile()]
        self.assertEqual(sorted(namen), ["dataset/catalogus.json.gz", "dataset/pdf/0/a-1.pdf", "dataset/pdf/f/b-2.pdf"])
        self.assertTrue(all(str(w).isascii() for w in c["config"]["Labels"].values()))  # Quay weigert andere tekens
        self.assertEqual(beeld.bouw(self.l, self.v)["digest"], u["digest"])  # nog eens geeft hetzelfde image

    def test_laag_voor_laag_geeft_hetzelfde_image(self):
        heel, gestuurd = beeld.bouw(self.l, self.v, naar="heel"), []

        def stuur(laatste):
            i = json.loads((self.l / "index.json").read_text())["manifests"]
            lagen = json.loads(self.lees(next(m["digest"] for m in i if m["annotations"]["org.opencontainers.image.ref.name"] == "compleet")))["layers"]
            self.lees(lagen[-1]["digest"])  # de nieuwe laag staat er nog, die ervoor zijn weg
            gestuurd.append((laatste, [(self.l / "blobs/sha256" / x["digest"].removeprefix("sha256:")).exists() for x in lagen]))

        self.assertEqual(beeld.bouw(self.l, self.v, stuur=stuur)["digest"], heel["digest"])
        self.assertEqual([x[0] for x in gestuurd], [False, False, True])
        self.assertEqual(gestuurd[1][1], [False, True])

    def test_weigert_een_ander_rapport(self):
        (self.v / "pdf/0/a-1.pdf").write_bytes(b"anders")
        with self.assertRaises(SystemExit):
            beeld.bouw(self.l, self.v)

    def test_weigert_een_rapport_dat_niet_in_de_catalogus_staat(self):
        (self.v / "pdf/0/geheim.pdf").write_bytes(b"x")
        with self.assertRaises(SystemExit):
            beeld.bouw(self.l, self.v)


if __name__ == "__main__":
    unittest.main()
