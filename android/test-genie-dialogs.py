"""Keep Genie-owned Android and chat browser confirmations on the shared theme."""
from pathlib import Path
import re
from xml.etree import ElementTree

root = Path(__file__).resolve().parent
factory = root / "app/GenieDialogs.java"
constructor = re.compile(r"\b(?:AlertDialog(?:\s*\.\s*Builder)?|MaterialAlertDialogBuilder)\s*\(")
builder_import = re.compile(r"\bimport\s+[\w.]*AlertDialog\.Builder(?:[ \t]+as[ \t]+(\w+))?")


def stock_calls(text):
    patterns = [constructor]
    for alias in builder_import.findall(text):
        patterns.append(re.compile(r"\b" + (alias or "Builder") + r"\s*\("))
    for pattern in patterns:
        for match in pattern.finditer(text):
            yield 1 + text.count("\n", 0, match.start())


def check():
    failures = []
    prompts = 0
    for source in sorted(root.rglob("*")):
        if source.suffix not in {".java", ".kt"} or source == factory:
            continue
        text = source.read_text(encoding="utf-8")
        prompts += text.count("GenieDialogs.builder(")
        for line in stock_calls(text):
            failures.append(f"{source.relative_to(root)}:{line} use GenieDialogs.builder(context)")
    # Browser prompts block the main thread and bypass the shared chat UI.
    stock = re.compile(r"(?<![\w$.])(?:(?:window|globalThis)\s*\??\.\s*)?(?:alert|confirm|prompt)\s*\(")
    for folder in (root.parent / "src/chat", root / "app", root.parent / "src/whatsapp/cmd/desktop"):
        for source in sorted(folder.glob("*.js")):
            text = source.read_text(encoding="utf-8")
            for match in stock.finditer(text):
                if text[text.rfind("\n", 0, match.start()) + 1:match.start()].lstrip().startswith("//"):
                    continue
                line = 1 + text.count("\n", 0, match.start())
                failures.append(f"{source.relative_to(root.parent)}:{line} use the shared Genie dialog")
    if failures:
        raise SystemExit("\n".join(failures))
    assert prompts > 0
    helper = factory.read_text(encoding="utf-8")
    assert len(list(stock_calls(helper))) == 1
    assert "style(dialog)" in helper and "setBackgroundDrawable" in helper
    assert "setOnClickListener" not in helper and "setOnTouchListener" not in helper
    styles = ElementTree.parse(root / "res/values/styles.xml")
    assert styles.findtext("style[@name='GenieTheme']/item[@name='android:alertDialogTheme']") == "@style/GenieDialogTheme"
    assert styles.find("style[@name='GenieDialogTheme']") is not None
    print(f"All {prompts} native alert sites use GenieDialogs")


if __name__ == "__main__":
    check()
