"""Check Jerry bundle selection against inert, temporary fixtures on macOS.

No installed application is opened. Only a probe compiled from the real
launcher and a minimal view model is executed.
"""
import plistlib
from pathlib import Path
import subprocess
import tempfile


def run(*args):
    subprocess.run(args, check=True)


with tempfile.TemporaryDirectory() as directory:
    root = Path(directory)
    source = Path(__file__).resolve().parents[1] / "Jerry.swift"
    main, check = root / "main.swift", root / "inspect"
    main.write_text("""
import SwiftUI
@MainActor final class Genie: ObservableObject {
    func l(_ en: String, _ he: String) -> String {en}
}
let home = URL(fileURLWithPath:CommandLine.arguments[1])
switch JerryInstall.inspect(home:home) {
case .missing: print("missing")
case .invalid: print("invalid")
case .available(let url):
    precondition(url.path == home.appendingPathComponent("Applications/Jerry.app").path)
    print("available")
}
""")
    run("swiftc", "-warnings-as-errors", "-target", "arm64-apple-macos14.4", main, source, "-o", check)

    def expect(expected):
        assert subprocess.check_output([check, root], text=True).strip() == expected

    expect("missing")
    app = root / "Applications/Jerry.app"
    binary = app / "Contents/MacOS/Jerry"
    binary.parent.mkdir(parents=True, mode=0o755)
    program = root / "stub.c"
    program.write_text("int main(void) {return 1;}")
    run("clang", program, "-o", binary)
    info = app / "Contents/Info.plist"
    payload = dict(CFBundleIdentifier="local.companion.Jerry", CFBundleExecutable="Jerry", CFBundlePackageType="APPL")
    info.write_bytes(plistlib.dumps(payload))
    expect("invalid")
    run("codesign", "--force", "--sign", "-", app)
    expect("available")
    app.chmod(0o777)
    expect("invalid")
    app.chmod(0o755)
    for item in [app, app / "Contents", binary.parent, binary, info]:
        displaced = item.with_suffix(".elsewhere")
        item.rename(displaced)
        item.symlink_to(displaced)
        expect("invalid")
        item.unlink()
        displaced.rename(item)
    expect("available")
    binary.write_bytes(binary.read_bytes() + b"changed")
    expect("invalid")
    run("clang", program, "-o", binary)
    info.write_bytes(plistlib.dumps(dict(payload, CFBundleIdentifier="not.jerry")))
    run("codesign", "--force", "--sign", "-", app)
    expect("invalid")
    print("Jerry launcher: missing, local signature, ownership modes, symlinks, changed binary and wrong bundle passed")
