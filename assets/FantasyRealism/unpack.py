#!/usr/bin/env python3
"""Rebuild the exact approved ZIPs from their verified GitHub parts and extract separately."""
from pathlib import Path
import argparse,hashlib,json,zipfile
p=argparse.ArgumentParser()
p.add_argument("--output",required=True,help="New empty destination outside the asset handoff folder")
a=p.parse_args()
root=Path(__file__).resolve().parent
out=Path(a.output).resolve()
assert out!=root and root not in out.parents
out.mkdir(parents=True,exist_ok=True)
if any(out.iterdir()): raise SystemExit("Choose a fresh empty output directory")
idx=json.loads((root/"package-index.json").read_text())
archives=out/"archives";archives.mkdir()
for package in idx["packages"]:
 target=archives/package["archive"]
 with target.open("wb") as f:
  for part in package["parts"]:
   data=(root/part["path"]).read_bytes()
   assert len(data)==part["bytes"] and hashlib.sha256(data).hexdigest()==part["sha256"],part["path"]
   f.write(data)
 assert target.stat().st_size==package["bytes"]
 assert hashlib.sha256(target.read_bytes()).hexdigest()==package["sha256"],target
 dest=out/package["key"];dest.mkdir()
 with zipfile.ZipFile(target) as z:
  for n in z.namelist():
   q=(dest/n).resolve()
   assert q==dest or dest in q.parents,n
  assert z.testzip() is None
  z.extractall(dest)
 print(package["key"],"verified and extracted")
