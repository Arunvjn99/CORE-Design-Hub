#!/usr/bin/env python3
"""Idempotent text patcher for the SHARED Caddy stack on the server (no YAML library needed).

  edge_patch.py caddyfile <file> --import PATH [--write | --check]
  edge_patch.py compose   <file> --ports 9443,9444 --volume HOST:CONTAINER --network edge [--write | --check]

Without --write it prints the patched text to stdout. --check exits 0 when the file is already patched, 1 when not.
Only the `caddy` service block is touched. Anything unexpected aborts with exit code 2 (nothing is written).
"""
import argparse
import re
import sys

MARK = "core-design-hub edge"


class PatchError(Exception):
    pass


def patch_caddyfile(text: str, import_path: str) -> str:
    line = f"import {import_path}"
    if re.search(rf"^\s*{re.escape(line)}\s*$", text, re.M):
        return text
    if not text.endswith("\n"):
        text += "\n"
    return text + f"\n# {MARK}: our sites are in a separate file (scripts/deploy/install-edge.sh)\n{line}\n"


def _service_block(lines, name):
    start = next((i for i, l in enumerate(lines) if re.match(rf"^  {re.escape(name)}:\s*$", l)), None)
    if start is None:
        raise PatchError(f"service '{name}' not found")
    end = len(lines)
    for i in range(start + 1, len(lines)):
        if re.match(r"^\S", lines[i]) or re.match(r"^  [A-Za-z0-9_.-]+:\s*(#.*)?$", lines[i]):
            end = i
            break
    # Trim trailing blank lines from the block.
    while end - 1 > start and lines[end - 1].strip() == "":
        end -= 1
    return start, end


def patch_compose(text: str, ports, volume: str, network: str) -> str:
    lines = text.split("\n")
    start, end = _service_block(lines, "caddy")
    block = lines[start:end]
    body_indent = "    "

    # ---- ports ----
    pi = next((i for i, l in enumerate(block) if re.match(r"^\s+ports:", l)), None)
    if pi is None:
        raise PatchError("caddy has no ports: entry")
    m = re.match(r"^(\s+ports:\s*)\[(.*)\]\s*(#.*)?$", block[pi])
    if m:
        items = [x.strip() for x in m.group(2).split(",") if x.strip()]
        for p in ports:
            entry = f'"{p}:{p}"'
            if not any(re.sub(r"['\"]", "", it) == f"{p}:{p}" for it in items):
                items.append(entry)
        block[pi] = f"{m.group(1)}[{', '.join(items)}]"
    else:
        # block style:  ports:\n      - "80:80"
        j = pi + 1
        last = pi
        existing = []
        while j < len(block) and re.match(r"^\s+-\s", block[j]):
            existing.append(re.sub(r"['\"\s-]", "", block[j]))
            last = j
            j += 1
        add = [f'      - "{p}:{p}"' for p in ports if f"{p}:{p}" not in existing]
        block[last + 1:last + 1] = add

    # ---- volumes ----
    vi = next((i for i, l in enumerate(block) if re.match(r"^\s+volumes:\s*$", l)), None)
    if vi is None:
        raise PatchError("caddy has no block-style volumes: entry")
    j = vi + 1
    last = vi
    have = False
    while j < len(block) and re.match(r"^\s+-\s", block[j]):
        if volume in block[j]:
            have = True
        last = j
        j += 1
    if not have:
        block.insert(last + 1, f"      - {volume}:ro")

    # ---- networks (service level) ----
    ni = next((i for i, l in enumerate(block) if re.match(r"^\s+networks:", l)), None)
    if ni is None:
        ri = next((i for i, l in enumerate(block) if re.match(r"^\s+restart:", l)), 0)
        block.insert(ri + 1, f"{body_indent}networks: [default, {network}]")
    else:
        m = re.match(r"^(\s+networks:\s*)\[(.*)\]\s*$", block[ni])
        if not m:
            raise PatchError("caddy networks: is not an inline list; patch by hand")
        items = [x.strip() for x in m.group(2).split(",") if x.strip()]
        if network not in items:
            items.append(network)
            if "default" not in items:
                items.insert(0, "default")
        block[ni] = f"{m.group(1)}[{', '.join(items)}]"

    lines[start:end] = block
    out = "\n".join(lines)

    # ---- top-level networks ----
    if not re.search(rf"^networks:\s*$[\s\S]*?^  {re.escape(network)}:", out, re.M):
        if re.search(r"^networks:\s*$", out, re.M):
            out = re.sub(r"^networks:\s*$", f"networks:\n  {network}:\n    name: {network}\n    external: true", out, count=1, flags=re.M)
        else:
            if not out.endswith("\n"):
                out += "\n"
            out += f"\nnetworks:\n  {network}:\n    name: {network}\n    external: true\n"
    return out


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument("kind", choices=["caddyfile", "compose"])
    ap.add_argument("file")
    ap.add_argument("--import", dest="import_path")
    ap.add_argument("--ports", default="")
    ap.add_argument("--volume")
    ap.add_argument("--network", default="edge")
    ap.add_argument("--write", action="store_true")
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args(argv)
    text = open(a.file, encoding="utf-8").read()
    try:
        if a.kind == "caddyfile":
            if not a.import_path:
                raise PatchError("--import is required")
            new = patch_caddyfile(text, a.import_path)
        else:
            ports = [p for p in a.ports.split(",") if p]
            if not a.volume or not ports:
                raise PatchError("--ports and --volume are required")
            new = patch_compose(text, ports, a.volume, a.network)
    except PatchError as e:
        print(f"edge_patch: {e}", file=sys.stderr)
        return 2
    if a.check:
        return 0 if new == text else 1
    if a.write:
        if new != text:
            open(a.file, "w", encoding="utf-8").write(new)
        return 0
    sys.stdout.write(new)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
