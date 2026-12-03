#!/usr/bin/env python3
"""Keep every cliver-playbook module on one version.

Usage:
    python3 scripts/version.py --check [--tag X.Y.Z]
    python3 scripts/version.py --set X.Y.Z
    python3 scripts/version.py --self-test

Backend distributions, the frontend packages, and the workspace root share a
single version. The release tag is that version number exactly (``0.2.0``),
so the same value is the version and the git ref.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import tempfile
import tomllib
from pathlib import Path

BACKEND_PACKAGES = ("basic", "user", "rag", "rag-governance", "mcp")
FRONTEND_PACKAGES = ("basic", "user", "rag", "rag-governance", "mcp")

VERSION_PATTERN = re.compile(r"^\d+\.\d+\.\d+(?:(?:a|b|rc)\d+)?$")
PY_VERSION_LINE = re.compile(r'(?m)^version = "([^"]+)"$')
PY_VERSION_REPLACE = re.compile(r'(?m)^(version = ")[^"]+(")$')
PACKAGE_NAME = r"cliver-playbook-app-(?:rag-governance|basic|user|rag|mcp)"
PY_PIN = re.compile(rf'"({PACKAGE_NAME})([^"]*)"')
EXAMPLE_REVISION_LINE = re.compile(
    r'^([ \t]*)revision:[ \t]*"([^"]+)"', re.MULTILINE
)
PY_PIN_REPLACE = re.compile(rf'("{PACKAGE_NAME})==[^"]+(")')
JSON_VERSION_REPLACE = re.compile(r'(?m)^(\s*"version":\s*")[^"]+(")')
JSON_DEP_REPLACE = re.compile(
    r'("cliver-playbook-app-(?:basic|user|rag|rag-governance|mcp)":\s*")(?!workspace:)[^"]+(")'
)


def _backend_manifests(root: Path) -> list[Path]:
    return [
        root / "packages" / "backend" / f"cliver-playbook-app-{name}" / "pyproject.toml"
        for name in BACKEND_PACKAGES
    ]


def _frontend_manifests(root: Path) -> list[Path]:
    paths = [root / "package.json"]
    for name in FRONTEND_PACKAGES:
        base = root / "packages" / "frontend" / f"cliver-playbook-app-{name}"
        paths.extend([base / "package.json", base / "dev" / "package.json"])
    return paths


def _root_manifests(root: Path) -> list[Path]:
    return [root / "pyproject.toml"]


def _example_manifests(root: Path) -> list[Path]:
    """Scaffold example manifests — each pins the playbook release it demos.

    The examples are the skill's "nearest starting point": a stale pin makes
    `--apply` of an example as-is generate a project whose declared packages
    predate the rendered templates, so the pin must always equal the version
    being released.
    """
    examples = root / "scaffold" / "examples"
    if not examples.is_dir():
        return []
    return sorted(examples.glob("*.yaml"))


def _example_revision(text: str) -> str | None:
    match = EXAMPLE_REVISION_LINE.search(text)
    return match.group(2) if match else None


def _manifest_paths(root: Path) -> list[Path]:
    return [
        *_root_manifests(root),
        *_backend_manifests(root),
        *_frontend_manifests(root),
    ]


def collect_versions(root: Path) -> dict[str, str]:
    """Return manifest path -> declared version."""
    versions: dict[str, str] = {}
    for path in _manifest_paths(root):
        text = path.read_text(encoding="utf-8")
        if path.name == "pyproject.toml":
            match = PY_VERSION_LINE.search(text)
            version = match.group(1) if match else None
        else:
            version = json.loads(text).get("version")
        if not isinstance(version, str):
            raise TypeError(f"{path}: version must be a string")
        versions[path.relative_to(root).as_posix()] = version
    return versions


def _loaded_versions(root: Path) -> tuple[str | None, list[str]]:
    errors: list[str] = []
    try:
        versions = collect_versions(root)
    except (OSError, TypeError, ValueError, json.JSONDecodeError) as exc:
        return None, [str(exc)]
    unique = sorted(set(versions.values()))
    if len(unique) != 1:
        for path, version in sorted(versions.items()):
            errors.append(f"{path}: version {version!r}")
        errors.append(f"expected one shared version, found {unique}")
        return None, errors
    return unique[0], errors


def check_versions(root: Path, tag: str | None = None) -> list[str]:
    """Return human-readable inconsistencies; empty means every module agrees."""
    version, errors = _loaded_versions(root)
    if version is None:
        return errors

    if tag is not None and tag != version:
        errors.append(f"tag {tag!r} does not match version {version!r}")

    for path in _backend_manifests(root):
        text = path.read_text(encoding="utf-8")
        try:
            tomllib.loads(text)
        except tomllib.TOMLDecodeError as exc:
            errors.append(f"{path.relative_to(root)}: invalid TOML: {exc}")
            continue
        for line in text.splitlines():
            if not line.strip().startswith('"'):
                continue
            for package, specifier in PY_PIN.findall(line):
                if specifier != f"=={version}":
                    errors.append(
                        f"{path.relative_to(root)}: {package} must be pinned "
                        f"to =={version}, found {specifier!r}"
                    )

    for path in _frontend_manifests(root):
        data = json.loads(path.read_text(encoding="utf-8"))
        for section in ("dependencies", "devDependencies"):
            for package, specifier in data.get(section, {}).items():
                if not package.startswith("cliver-playbook-app-"):
                    continue
                if isinstance(specifier, str) and specifier.startswith("workspace:"):
                    continue
                if specifier != version:
                    errors.append(
                        f"{path.relative_to(root)}: {package} must depend on "
                        f"{version!r}, found {specifier!r}"
                    )

    for path in _example_manifests(root):
        text = path.read_text(encoding="utf-8")
        revision = _example_revision(text)
        if revision is None:
            errors.append(f"{path.relative_to(root)}: no playbook revision pin found")
        elif revision != version:
            errors.append(
                f"{path.relative_to(root)}: playbook.revision must be {version!r}, "
                f"found {revision!r}"
            )
    return errors


def set_version(root: Path, version: str) -> list[str]:
    """Rewrite every manifest to ``version``; return the changed paths."""
    if not VERSION_PATTERN.fullmatch(version):
        raise ValueError(f"invalid version {version!r}; expected X.Y.Z")

    changed: list[str] = []
    for path in _backend_manifests(root):
        text = path.read_text(encoding="utf-8")
        text, count = PY_VERSION_REPLACE.subn(rf"\g<1>{version}\g<2>", text, count=1)
        if count != 1:
            raise ValueError(f"{path}: no [project] version line found")
        text = PY_PIN_REPLACE.sub(rf"\g<1>=={version}\g<2>", text)
        path.write_text(text, encoding="utf-8")
        changed.append(path.relative_to(root).as_posix())

    for path in _frontend_manifests(root):
        text = path.read_text(encoding="utf-8")
        text, count = JSON_VERSION_REPLACE.subn(rf"\g<1>{version}\g<2>", text, count=1)
        if count != 1:
            raise ValueError(f"{path}: no version field found")
        text = JSON_DEP_REPLACE.sub(rf"\g<1>{version}\g<2>", text)
        path.write_text(text, encoding="utf-8")
        changed.append(path.relative_to(root).as_posix())

    for path in _root_manifests(root):
        text = path.read_text(encoding="utf-8")
        text, count = PY_VERSION_REPLACE.subn(rf"\g<1>{version}\g<2>", text, count=1)
        if count != 1:
            raise ValueError(f"{path}: no [project] version line found")
        path.write_text(text, encoding="utf-8")
        changed.append(path.relative_to(root).as_posix())

    for path in _example_manifests(root):
        text = path.read_text(encoding="utf-8")
        if _example_revision(text) is None:
            raise ValueError(f"{path}: no playbook revision pin found")
        new_text = EXAMPLE_REVISION_LINE.sub(
            rf'\g<1>revision: "{version}"', text, count=1
        )
        if new_text != text:
            path.write_text(new_text, encoding="utf-8")
            changed.append(path.relative_to(root).as_posix())

    errors = check_versions(root)
    if errors:
        raise RuntimeError("version update left inconsistencies:\n" + "\n".join(errors))
    return changed


def _self_test() -> int:
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        for name in BACKEND_PACKAGES:
            path = (
                root
                / "packages/backend"
                / f"cliver-playbook-app-{name}"
                / "pyproject.toml"
            )
            path.parent.mkdir(parents=True)
            path.write_text(
                '[project]\nname = "cliver-playbook-app-basic"\n'
                'version = "0.1.0"\n'
                "dependencies = [\n"
                '    "cliver-playbook-app-basic==0.1.0",\n'
                "]\n",
                encoding="utf-8",
            )
        root.joinpath("package.json").write_text(
            '{\n  "name": "root",\n  "version": "0.1.0"\n}\n', encoding="utf-8"
        )
        root.joinpath("pyproject.toml").write_text(
            '[project]\nname = "root"\nversion = "0.1.0"\n', encoding="utf-8"
        )
        for name in FRONTEND_PACKAGES:
            base = root / "packages/frontend" / f"cliver-playbook-app-{name}"
            base.mkdir(parents=True)
            base.joinpath("package.json").write_text(
                json.dumps(
                    {
                        "name": f"cliver-playbook-app-{name}",
                        "version": "0.1.0",
                        "dependencies": {"cliver-playbook-app-basic": "0.1.0"},
                    },
                    indent=2,
                ),
                encoding="utf-8",
            )
            dev = base / "dev"
            dev.mkdir()
            dev.joinpath("package.json").write_text(
                json.dumps(
                    {
                        "name": f"cliver-playbook-app-{name}-dev",
                        "version": "0.1.0",
                        "dependencies": {"cliver-playbook-app-basic": "workspace:*"},
                    },
                    indent=2,
                ),
                encoding="utf-8",
            )

        examples = root / "scaffold" / "examples"
        examples.mkdir(parents=True)
        example = examples.joinpath("ai-web.yaml")
        example.write_text(
            "project: example-ai-web\n"
            "playbook:\n"
            "  source: https://github.com/cliver-project/cliver-playbook\n"
            '  revision: "0.1.0"\n',
            encoding="utf-8",
        )

        assert not check_versions(root, "0.1.0")

        example.write_text(
            example.read_text(encoding="utf-8").replace('revision: "0.1.0"', 'revision: "0.0.9"'),
            encoding="utf-8",
        )
        stale_errors = check_versions(root, "0.1.0")
        assert any("playbook.revision" in error for error in stale_errors), stale_errors

        set_version(root, "0.2.0")
        assert set(collect_versions(root).values()) == {"0.2.0"}
        example_text = example.read_text(encoding="utf-8")
        assert _example_revision(example_text) == "0.2.0"
        # The rewrite must preserve the line's indentation: `revision` lives
        # inside the `playbook:` block, and a de-indented line silently
        # changes the manifest's structure.
        assert '  revision: "0.2.0"' in example_text
        for name in BACKEND_PACKAGES:
            manifest = (
                root
                / "packages/backend"
                / f"cliver-playbook-app-{name}"
                / "pyproject.toml"
            )
            data = tomllib.loads(manifest.read_text(encoding="utf-8"))
            assert data["project"]["dependencies"] == [
                "cliver-playbook-app-basic==0.2.0"
            ]
        for name in FRONTEND_PACKAGES:
            manifest = (
                root
                / "packages/frontend"
                / f"cliver-playbook-app-{name}"
                / "package.json"
            )
            data = json.loads(manifest.read_text(encoding="utf-8"))
            assert data["dependencies"]["cliver-playbook-app-basic"] == "0.2.0"
        assert not check_versions(root, "0.2.0")
        assert tomllib.loads(
            root.joinpath("pyproject.toml").read_text(encoding="utf-8")
        )["project"]["version"] == "0.2.0"
        assert check_versions(root, "0.1.0")
        assert check_versions(root, "v0.2.0")
        dev_manifest = (
            root / "packages/frontend/cliver-playbook-app-basic/dev/package.json"
        )
        assert (
            json.loads(dev_manifest.read_text())["dependencies"][
                "cliver-playbook-app-basic"
            ]
            == "workspace:*"
        )

        broken = root / "packages/backend/cliver-playbook-app-basic/pyproject.toml"
        broken.write_text(
            '[project]\nversion = "0.2.0"\ndependencies = ["x",\n', encoding="utf-8"
        )
        assert any("invalid TOML" in error for error in check_versions(root))
    print("self-test: OK")
    return 0


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--root", type=Path, default=Path(__file__).resolve().parent.parent
    )
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument("--check", action="store_true")
    action.add_argument("--set", metavar="VERSION")
    action.add_argument("--self-test", action="store_true")
    parser.add_argument("--tag", help="release tag that must match the version")
    args = parser.parse_args(argv[1:])

    root = args.root.resolve()
    if args.self_test:
        return _self_test()

    if args.set:
        try:
            changed = set_version(root, args.set)
        except (OSError, TypeError, ValueError, RuntimeError) as exc:
            print(str(exc), file=sys.stderr)
            return 1
        for path in changed:
            print(f"updated {path}")
        print(
            f"Version set to {args.set}. Next: commit, then run `make release` "
            f"to check, tag {args.set}, and push."
        )
        return 0

    errors = check_versions(root, args.tag)
    if errors:
        for error in errors:
            print(error, file=sys.stderr)
        return 1
    version, _ = _loaded_versions(root)
    print(f"version OK: {version}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
