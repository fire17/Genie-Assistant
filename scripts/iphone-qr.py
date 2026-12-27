"""Vendor the optional, QR-only camera decoder. No network access during app builds.

Regenerate from the reviewed upstream artifact with
  npm pack --ignore-scripts jsqr@1.4.0 --pack-destination TEMP_DIR
  python3 -B scripts/iphone-qr.py TEMP_DIR/jsqr-1.4.0.tgz
"""
import base64
import hashlib
import sys
import tarfile
from pathlib import Path

package = Path(sys.argv[1])
expected = 'dxLob7q65Xg2DvstYkRpkYtmKm2sPJ9oFhrhmudT1dZvNFFTlroai3AWSpLey/w5vMcLBXRgOJsbXpdN9HzU/A=='
if hashlib.sha512(package.read_bytes()).digest() != base64.b64decode(expected):
    raise SystemExit("Unexpected jsqr@1.4.0 tarball")
with tarfile.open(package) as archive:
    license_text = archive.extractfile("package/LICENSE").read().decode()
    source = archive.extractfile("package/dist/jsQR.js").read().decode()

# Keep the license and source in one offline asset. The isolated ES module
# exposes only the decoder and never installs a global or uses a remote CDN.
module = f"""/* jsQR 1.4.0 · https://github.com/cozmo/jsQR
Genie modifications: wrap as a local ES module and normalize trailing whitespace.
Reproducible from the SHA-512 pin in scripts/iphone-qr.py.
{license_text}
*/
const module={{exports:{{}}}},exports=module.exports;
{source}
export default module.exports;
"""
out = Path(__file__).resolve().parents[1] / "docs/iphone/qr-only.mjs"
out.write_text("\n".join(line.rstrip() for line in module.splitlines())+"\n")
