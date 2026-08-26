#!/usr/bin/env bash
# Link this skill into ~/.claude/skills so Claude Code can use it from any
# directory, not only inside this repository.
set -euo pipefail

src="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
dest="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/skills/higgsfield"

mkdir -p "$(dirname "$dest")"

if [ -e "$dest" ] && [ ! -L "$dest" ]; then
    echo "Refusing to replace $dest - it exists and is not a symlink." >&2
    exit 1
fi

ln -sfn "$src" "$dest"
echo "Linked $dest -> $src"
echo
echo "Next: create an API key at https://platform.higgsfield.ai and export it, e.g."
echo "  set -Ux HF_API_KEY_ID     your-key-id       # fish"
echo "  set -Ux HF_API_KEY_SECRET your-key-secret"
echo "Do not commit the key to this repository."
