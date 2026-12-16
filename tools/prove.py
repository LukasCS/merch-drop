"""Re-measures every number the README states. Exit 0 = all match.

    python3 tools/prove.py
"""
import json
import re
import subprocess
import sys
from pathlib import Path

# Windows: npm and npx are .cmd files that subprocess finds only by full path, and program
# output is UTF-8 while Python reads it as the Windows code page by default.
if sys.platform == "win32":
    import shutil as _shutil
    _subprocess_run = subprocess.run
    _subprocess_popen = subprocess.Popen

    def _win_args(cmd, kw):
        if isinstance(cmd, (list, tuple)) and cmd and not kw.get("shell"):
            found = _shutil.which(str(cmd[0]))
            if found:
                cmd = [found, *cmd[1:]]
        if kw.get("text") or kw.get("universal_newlines"):
            kw.setdefault("encoding", "utf-8")
            kw.setdefault("errors", "replace")
        return cmd, kw

    def _run(cmd, *args, **kw):
        cmd, kw = _win_args(cmd, kw)
        return _subprocess_run(cmd, *args, **kw)

    class _Popen(_subprocess_popen):
        def __init__(self, cmd, *args, **kw):
            cmd, kw = _win_args(cmd, kw)
            super().__init__(cmd, *args, **kw)

    subprocess.run = _run
    subprocess.Popen = _Popen


ROOT = Path(__file__).resolve().parent.parent
README_CLAIMS = {
    "products": 6,
    "drop_products": 4,
    "sold_out_variants": 1,
    "theme_files_no_problems": 41,
    "app_tests": 19,
    "pages": 15,
    "preview_checks": "14 of 14",
}
ok_all = True


def claim(name, expected, measured):
    global ok_all
    ok = expected == measured
    ok_all &= ok
    print(f"{'PASS' if ok else 'FAIL'}  {name}: README says {expected}, measured {measured}")


def run(*cmd, cwd=ROOT):
    return subprocess.run(list(cmd), cwd=cwd, capture_output=True, text=True)


def main():
    catalog = json.loads((ROOT / "data" / "products.json").read_text())
    claim("invented products", README_CLAIMS["products"], len(catalog["products"]))
    claim("products in the drop (tag drop)", README_CLAIMS["drop_products"], sum("drop" in p["tags"] for p in catalog["products"]))
    claim("sold-out sizes", README_CLAIMS["sold_out_variants"], sum(v["inventory"] == 0 for p in catalog["products"] for v in p["variants"]))

    report = json.loads(run("npx", "shopify", "theme", "check", "--path", "theme", "--output", "json").stdout)
    files = len([p for p in (ROOT / "theme").rglob("*") if p.is_file() and p.suffix != ".zip"])
    clean = report["valid"] and report["errorCount"] == 0 and report["warningCount"] == 0
    claim("theme files, Theme Check with no problems", README_CLAIMS["theme_files_no_problems"], files if clean else f"{files} files, not clean")

    tests = run("npm", "test", "--silent", cwd=ROOT / "app").stdout
    m = re.search(r"(?:#|\u2139) pass (\d+)", tests)
    f = re.search(r"(?:#|\u2139) fail (\d+)", tests)
    claim("app tests passing", README_CLAIMS["app_tests"], int(m.group(1)) if m and f and f.group(1) == "0" else tests[-200:])

    render = run("node", "tools/render_store.mjs").stdout
    m = re.search(r"rendered (\d+) pages", render)
    claim("preview pages rendered", README_CLAIMS["pages"], int(m.group(1)) if m else render[-200:])

    checks = run("node", "tools/preview_checks.mjs").stdout
    m = re.search(r"(\d+ of \d+) preview checks passed", checks)
    claim("browser checks of the preview", README_CLAIMS["preview_checks"], m.group(1) if m else checks[-200:])
    return 0 if ok_all else 1


if __name__ == "__main__":
    sys.exit(main())
