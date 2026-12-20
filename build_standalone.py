#!/usr/bin/env python3
"""Bundle ABYSSAL STATION IX (Three.js r160 + OrbitControls + CSS + all src/*.js)
into a 100% standalone single-file HTML for both offline double-click playback
(深渊九号_ABYSSAL_STATION_IX.html) and GitHub Pages hosting (docs/index.html)."""

import os
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def read_text(rel_path: str) -> str:
    return (ROOT / rel_path).read_text(encoding="utf-8")


def convert_three(src: str) -> str:
    idx = src.rfind("export {")
    assert idx != -1, "Could not find export block in three.module.js"
    body = src[:idx]
    export_tail = src[idx:].replace("export {", "return {", 1)
    wrapped = "window.THREE = (function() {\n" + body + "\n" + export_tail + "\n})();\n"
    return wrapped.replace("</script>", "<\\/script>")


def convert_orbit_controls(src: str) -> str:
    m = re.match(r"^\s*import\s*\{([\s\S]*?)\}\s*from\s*['\"]three['\"]\s*;", src)
    assert m, "Could not find three import in OrbitControls.js"
    names = m.group(1).strip()
    body = src[m.end():]
    idx = body.rfind("export {")
    assert idx != -1, "Could not find export block in OrbitControls.js"
    tail = body[idx:].replace("export {", "return {", 1)
    wrapped = (
        '__M["OrbitControls"] = (function() {\n'
        f"const {{ {names} }} = window.THREE;\n"
        + body[:idx]
        + "\n"
        + tail
        + "\n})();\n"
    )
    return wrapped.replace("</script>", "<\\/script>")


def convert_module(mod_name: str, src: str) -> str:
    lines = src.splitlines()
    out = []
    exports = []
    i = 0
    while i < len(lines):
        line = lines[i]
        if re.match(r"^\s*import\b", line):
            stmt = line
            while ";" not in stmt and i + 1 < len(lines):
                i += 1
                stmt += "\n" + lines[i]
            m_star = re.match(r"^\s*import\s+\*\s+as\s+(\w+)\s+from\s+['\"]([^'\"]+)['\"]\s*;", stmt)
            m_named = re.match(r"^\s*import\s*\{([\s\S]*?)\}\s*from\s+['\"]([^'\"]+)['\"]\s*;", stmt)
            if m_star:
                alias, target = m_star.group(1), m_star.group(2)
                if target == "three":
                    out.append(f"const {alias} = window.THREE;")
                else:
                    key = os.path.basename(target).replace(".js", "")
                    out.append(f'const {alias} = __M["{key}"];')
            elif m_named:
                names, target = m_named.group(1).strip(), m_named.group(2)
                if target == "three":
                    names_js = re.sub(r"\b(\w+)\s+as\s+(\w+)\b", r"\1: \2", names)
                    out.append(f"const {{ {names_js} }} = window.THREE;")
                else:
                    key = os.path.basename(target).replace(".js", "")
                    names_js = re.sub(r"\b(\w+)\s+as\s+(\w+)\b", r"\1: \2", names)
                    out.append(f'const {{ {names_js} }} = __M["{key}"];')
            else:
                raise ValueError(f"Unsupported import in {mod_name}: {stmt}")
            i += 1
            continue

        m_exp = re.match(r"^(\s*)export\s+(const|let|var|function|class)\s+(\w+)(.*)$", line)
        if m_exp:
            indent, kw, name, rest = m_exp.groups()
            exports.append(name)
            out.append(f"{indent}{kw} {name}{rest}")
            i += 1
            continue

        out.append(line)
        i += 1

    body = "\n".join(out)
    exp_obj = ", ".join(exports)
    if mod_name == "main":
        wrapped = (
            "try {\n"
            "  (function() {\n"
            + body
            + "\n  })();\n"
            "} catch (err) {\n"
            '  console.error("ABYSSAL STATION IX init error:", err);\n'
            "}\n"
        )
    else:
        wrapped = (
            f'__M["{mod_name}"] = (function() {{\n'
            + body
            + f"\nreturn {{ {exp_obj} }};\n"
            + "})();\n"
        )
    return wrapped.replace("</script>", "<\\/script>")


def main():
    html = read_text("index.html")
    css = read_text("styles.css").replace("</style>", "<\\/style>")
    three_js = convert_three(read_text("vendor/three.module.js"))
    orbit_js = convert_orbit_controls(read_text("vendor/OrbitControls.js"))

    mod_entries = [
        ("config", "src/config.js"),
        ("textures", "src/textures.js"),
        ("shaders", "src/shaders.js"),
        ("postfx", "src/postfx.js"),
        ("audio", "src/audio.js"),
        ("ui", "src/ui.js"),
        ("terrainAndEnv", "src/modules/terrainAndEnv.js"),
        ("mainBase", "src/modules/mainBase.js"),
        ("constructionPlatform", "src/modules/constructionPlatform.js"),
        ("dockAndInfra", "src/modules/dockAndInfra.js"),
        ("fleetAndActors", "src/modules/fleetAndActors.js"),
        ("main", "src/main.js"),
    ]

    bundled = ["const __M = {};", orbit_js]
    for name, rel in mod_entries:
        bundled.append(f"// === {rel} ===\n" + convert_module(name, read_text(rel)))
    app_js = "\n".join(bundled)

    standalone = html
    standalone = re.sub(
        r'\s*<link\s+rel="stylesheet"\s+href="\./styles\.css"\s*/?>',
        lambda _: f"\n  <style>\n{css}\n  </style>",
        standalone,
    )
    standalone = re.sub(r'\s*<script\s+type="importmap">[\s\S]*?</script>', "", standalone)
    standalone = re.sub(
        r'\s*<script\s+type="module"\s+src="\./src/main\.js"></script>',
        lambda _: f"\n  <script>\n{three_js}\n  </script>\n  <script>\n{app_js}\n  </script>",
        standalone,
    )

    out_root = ROOT / "深渊九号_ABYSSAL_STATION_IX.html"
    out_docs = ROOT / "docs" / "index.html"
    out_docs.parent.mkdir(parents=True, exist_ok=True)
    (out_docs.parent / ".nojekyll").write_text("", encoding="utf-8")

    out_root.write_text(standalone, encoding="utf-8")
    out_docs.write_text(standalone, encoding="utf-8")

    size_mib = out_root.stat().st_size / (1024 * 1024)
    print(f"Built {out_root.name} & docs/index.html ({out_root.stat().st_size:,} bytes / {size_mib:.2f} MiB)")


if __name__ == "__main__":
    main()
