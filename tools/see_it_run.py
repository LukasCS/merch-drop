"""Checks that the Merch Drop theme, app and preview work. Exit 0 = every check passed.

    python3 tools/see_it_run.py

1. Shopify Theme Check finds no problems in the theme or in the app's theme app extension.
2. The Shopify CLI packages the theme into a zip and builds the app (both run offline).
3. The theme and the app extension ship the same assets/drop.js.
4. The app's tests pass (Admin API and Shopify CLI replaced by fakes; nothing reaches a store).
5. The preview pages render from the theme with LiquidJS, and the browser checks pass in Chromium.
6. No attribution lines, no e-mail address but the commit author's, every commit by LukasCS.
Nothing here talks to Shopify: the run on a development store is a separate step (see README).
"""
import filecmp
import json
import os
import re
import subprocess
import sys
import zipfile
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
AUTHOR = "LukasCS <212008074+LukasCS@users.noreply.github.com>"
SKIP_DIRS = {"node_modules", ".git", "dist", "__pycache__", ".shopify", "test-results"}
ALLOWED_MAIL = re.compile(r"(212008074\+LukasCS@users\.noreply\.github\.com|[\w.%+-]+@example\.(com|org))$")
ENV = {**os.environ, "SHOPIFY_CLI_NO_ANALYTICS": "1", "NO_COLOR": "1"}
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  ({detail})" if detail else ""), flush=True)


def run(*cmd, cwd=ROOT):
    return subprocess.run(list(cmd), cwd=cwd, env=ENV, capture_output=True, text=True)


def theme_check(path):
    out = run("npx", "shopify", "theme", "check", "--path", path, "--output", "json")
    try:
        report = json.loads(out.stdout)
    except json.JSONDecodeError:
        return None, out.stdout[-300:] + out.stderr[-300:]
    if not report.get("valid") or report.get("errorCount") or report.get("warningCount"):
        return report.get("issues") or ["not valid"], f"{report.get('errorCount')} errors, {report.get('warningCount')} warnings"
    return report.get("issues", []), ""


def repo_files():
    for path in ROOT.rglob("*"):
        rel = path.relative_to(ROOT)
        if path.is_file() and not (set(rel.parts) & SKIP_DIRS) and path.suffix not in {".png", ".zip"}:
            yield path


def repo_checks():
    words = ["Co-" + "Authored-By", "Generated " + "with", "Clau" + "de", "Anthro" + "pic"]
    hits = [f"{p.relative_to(ROOT)}: {w}" for p in repo_files() for w in words if w.lower() in p.read_text(errors="replace").lower()]
    check("no attribution or co-author lines in any file", not hits, "; ".join(hits[:3]))
    # package-lock.json is npm's record of other people's packages (it quotes their deprecation notes), so it is left out.
    mails = {m for p in repo_files() if p.name != "package-lock.json" for m in re.findall(r"[\w.%+-]+@[\w-]+(?:\.[\w-]+)+", p.read_text(errors="replace"))}
    other = sorted(m for m in mails if not ALLOWED_MAIL.match(m) and not m.split("@")[1][0].isdigit())
    check("no e-mail address in the files but the commit author's", not other, ", ".join(other[:5]))
    if (ROOT / ".git").exists():
        log = run("git", "log", "--format=%an <%ae>|%cn <%ce>|%B%x00").stdout
        commits = [c for c in log.split("\x00") if c.strip()]
        people = {part for c in commits for part in c.strip().split("|")[:2]}
        check("every commit authored and committed by " + AUTHOR, people == {AUTHOR}, f"{len(commits)} commits")
        check("no attribution lines in commit messages", not any(w.lower() in log.lower() for w in words))


def main():
    offenses, err = theme_check("theme")
    files = len([p for p in (ROOT / "theme").rglob("*") if p.is_file()])
    check("Theme Check: no problems in the theme", offenses == [], err or f"{files} files")
    offenses, err = theme_check("app/extensions/drop-countdown")
    check("Theme Check: no problems in the app's countdown block", offenses == [], err)

    pkg = run("npx", "shopify", "theme", "package", "--path", "theme")
    zips = sorted((ROOT / "theme").glob("*.zip"))
    names = zipfile.ZipFile(zips[-1]).namelist() if zips else []
    check("Shopify CLI packages the theme", pkg.returncode == 0 and "layout/theme.liquid" in names, f"{len(names)} files in {zips[-1].name if zips else 'no zip'}")
    for z in zips:
        (ROOT / "dist").mkdir(exist_ok=True)
        z.replace(ROOT / "dist" / z.name)
    build = run("npx", "shopify", "app", "build", "--path", "app", "--no-input")
    check("Shopify CLI builds the app (theme app extension bundled)", build.returncode == 0 and "built" in build.stdout + build.stderr, (build.stdout + build.stderr)[-200:] if build.returncode else "")
    lock = ROOT / "app" / "package-lock.json"
    if lock.exists():
        lock.unlink()

    check("theme and app extension ship the same drop.js",
          filecmp.cmp(ROOT / "theme/assets/drop.js", ROOT / "app/extensions/drop-countdown/assets/drop.js", shallow=False))

    tests = run("npm", "test", "--silent", cwd=ROOT / "app")
    passed = re.search(r"(?:#|\u2139) pass (\d+)", tests.stdout)
    failed = re.search(r"(?:#|\u2139) fail (\d+)", tests.stdout)
    check("app tests pass (Admin API and Shopify CLI faked)", tests.returncode == 0 and failed and failed.group(1) == "0",
          f"{passed.group(1) if passed else '?'} passed")

    render = run("node", "tools/render_store.mjs")
    count = re.search(r"rendered (\d+) pages", render.stdout)
    check("preview pages render from the theme with LiquidJS", render.returncode == 0 and count, render.stdout.split(":")[0] if count else render.stderr[-300:])
    missing = [p.name for p in (ROOT / "site").glob("*.html") if "translation missing" in p.read_text()]
    check("no missing translations in the rendered pages", not missing, ", ".join(missing))
    browser = subprocess.run(["node", "tools/preview_checks.mjs", "--json", str(ROOT / "runs" / "preview-checks.json")], cwd=ROOT, env=ENV, capture_output=True, text=True)
    lines = [l for l in browser.stdout.splitlines() if l.startswith(("PASS", "FAIL"))]
    for l in lines:
        print("      " + l)
    summary = re.search(r"(\d+) of (\d+) preview checks passed", browser.stdout)
    check("browser checks of the preview pass in Chromium", browser.returncode == 0 and summary, summary.group(0) if summary else browser.stderr[-300:])

    repo_checks()
    print(f"{sum(results)} of {len(results)} checks passed")
    return 0 if all(results) else 1


if __name__ == "__main__":
    sys.exit(main())
