#!/usr/bin/env bash
# Copy pinned skills into ./skills with `gh skill` (tag pins).
# The pins are defined in skill-pins.env at the repository root.
# Usage: scripts/sync-skills.sh [--force]
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SKILLS_DIR="$ROOT/skills"
LOCK_FILE="$ROOT/skills.lock"
PINS_FILE="$ROOT/skill-pins.env"
FORCE=0

SMALLTALK_DEV_PLUGIN_REPO="mumez/smalltalk-dev-plugin"
PDS_SKILL_REPO="mumez/pharo-dev-spaces"
PDS_SKILL_NAME="pharo-dev-spaces"
METEOR_SCOPE_REPO="mumez/MeteorScope"
METEOR_SCOPE_SKILL_NAME="meteor-scope"

# Pins: SMALLTALK_DEV_PLUGIN_PIN, PDS_SKILL_PIN, METEOR_SCOPE_SKILL_PIN
# shellcheck source=../skill-pins.env
source "$PINS_FILE"
: "${SMALLTALK_DEV_PLUGIN_PIN:?SMALLTALK_DEV_PLUGIN_PIN is not set in $PINS_FILE}"
: "${PDS_SKILL_PIN:?PDS_SKILL_PIN is not set in $PINS_FILE}"
: "${METEOR_SCOPE_SKILL_PIN:?METEOR_SCOPE_SKILL_PIN is not set in $PINS_FILE}"

for arg in "$@"; do
  case "$arg" in
    --force|-f) FORCE=1 ;;
    -h|--help)
      echo "Usage: $0 [--force]"
      echo "Requires: gh (with skill preview commands)."
      exit 0
      ;;
    *)
      echo "Unknown argument: $arg" >&2
      exit 2
      ;;
  esac
done

if ! command -v gh >/dev/null 2>&1; then
  echo "gh is required" >&2
  exit 1
fi

if ! gh skill install --help >/dev/null 2>&1; then
  echo "gh skill is required (upgrade GitHub CLI)" >&2
  exit 1
fi

export GH_PAGER=cat
export PAGER=cat

mkdir -p "$SKILLS_DIR"

install_flags=(--dir "$SKILLS_DIR")
if [[ "$FORCE" -eq 1 ]]; then
  install_flags+=(--force)
fi

echo "Syncing $SMALLTALK_DEV_PLUGIN_REPO@$SMALLTALK_DEV_PLUGIN_PIN (all skills) → $SKILLS_DIR"
gh skill install "$SMALLTALK_DEV_PLUGIN_REPO" --all --pin "$SMALLTALK_DEV_PLUGIN_PIN" "${install_flags[@]}"

echo "Syncing $PDS_SKILL_REPO@$PDS_SKILL_PIN ($PDS_SKILL_NAME) → $SKILLS_DIR"
gh skill install "$PDS_SKILL_REPO" "$PDS_SKILL_NAME" --pin "$PDS_SKILL_PIN" "${install_flags[@]}"

echo "Syncing $METEOR_SCOPE_REPO@$METEOR_SCOPE_SKILL_PIN ($METEOR_SCOPE_SKILL_NAME) → $SKILLS_DIR"
gh skill install "$METEOR_SCOPE_REPO" "$METEOR_SCOPE_SKILL_NAME" --pin "$METEOR_SCOPE_SKILL_PIN" "${install_flags[@]}"

python3 - "$SKILLS_DIR" "$LOCK_FILE" "$SMALLTALK_DEV_PLUGIN_REPO" "$SMALLTALK_DEV_PLUGIN_PIN" "$PDS_SKILL_REPO" "$PDS_SKILL_PIN" "$METEOR_SCOPE_REPO" "$METEOR_SCOPE_SKILL_PIN" <<'PY'
import json, re, sys
from pathlib import Path

skills_dir = Path(sys.argv[1])
lock_path = Path(sys.argv[2])
plugin_repo, plugin_pin, pds_repo, pds_pin, meteor_repo, meteor_pin = sys.argv[3:9]

frontmatter = re.compile(r"^---\n(.*?)\n---\n", re.S)

def parse_meta(text: str) -> dict:
    match = frontmatter.match(text)
    if not match:
        return {}
    meta = {}
    for line in match.group(1).splitlines():
        if ":" not in line:
            continue
        key, _, value = line.partition(":")
        key = key.strip()
        value = value.strip()
        if key in {
            "name",
            "github-repo",
            "github-pinned",
            "github-ref",
            "github-tree-sha",
            "github-path",
        }:
            meta[key] = value
    return meta

by_source: dict[str, dict] = {}
skills = []
for skill_md in sorted(skills_dir.glob("*/SKILL.md")):
    meta = parse_meta(skill_md.read_text(encoding="utf-8"))
    name = meta.get("name") or skill_md.parent.name
    repo = meta.get("github-repo", "")
    entry = {
        "name": name,
        "path": str(skill_md.parent.relative_to(skills_dir.parent)).replace("\\", "/"),
        "github-repo": repo,
        "github-pinned": meta.get("github-pinned"),
        "github-ref": meta.get("github-ref"),
        "github-tree-sha": meta.get("github-tree-sha"),
        "github-path": meta.get("github-path"),
    }
    skills.append(entry)
    key = repo or "unknown"
    bucket = by_source.setdefault(
        key,
        {"repository": repo, "pin": meta.get("github-pinned"), "skills": []},
    )
    bucket["skills"].append(name)

# Prefer script pins when frontmatter is missing
expected = [
    {"repository": f"https://github.com/{plugin_repo}", "pin": plugin_pin},
    {"repository": f"https://github.com/{pds_repo}", "pin": pds_pin},
    {"repository": f"https://github.com/{meteor_repo}", "pin": meteor_pin},
]
for expected_source in expected:
    repo = expected_source["repository"]
    if repo not in by_source:
        by_source[repo] = {
            "repository": repo,
            "pin": expected_source["pin"],
            "skills": [],
        }
    elif not by_source[repo].get("pin"):
        by_source[repo]["pin"] = expected_source["pin"]

lock = {
    "generatedBy": "scripts/sync-skills.sh",
    "sources": [
        {
            "repository": "mumez/smalltalk-dev-plugin",
            "pin": plugin_pin,
            "skills": sorted(
                s["name"]
                for s in skills
                if "smalltalk-dev-plugin" in (s.get("github-repo") or "")
            ),
        },
        {
            "repository": "mumez/pharo-dev-spaces",
            "pin": pds_pin,
            "skills": sorted(
                s["name"]
                for s in skills
                if "pharo-dev-spaces" in (s.get("github-repo") or "")
            ),
        },
        {
            "repository": "mumez/MeteorScope",
            "pin": meteor_pin,
            "skills": sorted(
                s["name"]
                for s in skills
                if "MeteorScope" in (s.get("github-repo") or "")
            ),
        },
    ],
    "skills": skills,
}

lock_path.write_text(json.dumps(lock, indent=2) + "\n", encoding="utf-8")
print(f"Wrote {lock_path} ({len(skills)} skills)")
PY

echo "Done."
