#!/bin/sh
# Keelson installer.
#
#   curl -fsSL https://raw.githubusercontent.com/neux-ai-lab/keelson/main/install.sh | sh
#
# Downloads the prebuilt binary for this machine from GitHub Releases, verifies its
# checksum, puts it on your PATH and installs the Keelson skill for your agents
# (Claude Code, Codex, OpenCode, Gemini CLI) so they know it in every repo.
#
# Environment:
#   KEELSON_VERSION       release tag to install (default: latest), e.g. v0.1.0
#   KEELSON_INSTALL_DIR   where the binary goes (default: ~/.local/bin)
#   KEELSON_NO_SKILL=1    install only the binary, not the agent skill
#   KEELSON_BINARY_URL    download from this URL instead of GitHub (mirrors, testing)
set -eu

REPO="neux-ai-lab/keelson"
VERSION="${KEELSON_VERSION:-latest}"
INSTALL_DIR="${KEELSON_INSTALL_DIR:-$HOME/.local/bin}"

say() { printf '%s\n' "$*"; }
fail() { printf 'keelson install: %s\n' "$*" >&2; exit 1; }

case "$(uname -s)" in
  Darwin) os="darwin" ;;
  Linux) os="linux" ;;
  *) fail "unsupported OS $(uname -s) — build from source: https://github.com/$REPO#development" ;;
esac
case "$(uname -m)" in
  arm64 | aarch64) arch="arm64" ;;
  x86_64 | amd64) arch="x64" ;;
  *) fail "unsupported CPU $(uname -m) — build from source: https://github.com/$REPO#development" ;;
esac

asset="keelson-$os-$arch"
if [ "$VERSION" = "latest" ]; then
  base="https://github.com/$REPO/releases/latest/download"
else
  base="https://github.com/$REPO/releases/download/$VERSION"
fi
url="${KEELSON_BINARY_URL:-$base/$asset}"

fetch() {
  if command -v curl >/dev/null 2>&1; then curl -fsSL "$1" -o "$2"
  elif command -v wget >/dev/null 2>&1; then wget -q "$1" -O "$2"
  else fail "curl or wget is required"
  fi
}

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

say "Downloading $asset ($VERSION)…"
fetch "$url" "$tmp/keelson" || fail "download failed: $url
No release for this platform yet? Build from source: https://github.com/$REPO#development"

# Checksums are published with each release; skipped only for a custom URL.
if [ -z "${KEELSON_BINARY_URL:-}" ]; then
  fetch "$base/SHA256SUMS" "$tmp/SHA256SUMS" || fail "could not download SHA256SUMS"
  expected="$(grep " $asset\$" "$tmp/SHA256SUMS" | cut -d' ' -f1)"
  [ -n "$expected" ] || fail "no checksum for $asset in SHA256SUMS"
  if command -v sha256sum >/dev/null 2>&1; then actual="$(sha256sum "$tmp/keelson" | cut -d' ' -f1)"
  else actual="$(shasum -a 256 "$tmp/keelson" | cut -d' ' -f1)"
  fi
  [ "$expected" = "$actual" ] || fail "checksum mismatch for $asset (expected $expected, got $actual)"
fi

mkdir -p "$INSTALL_DIR"
chmod +x "$tmp/keelson"
mv "$tmp/keelson" "$INSTALL_DIR/keelson"
say "Installed $INSTALL_DIR/keelson"

if [ "${KEELSON_NO_SKILL:-}" != "1" ]; then
  "$INSTALL_DIR/keelson" install --yes
fi

case ":$PATH:" in
  *":$INSTALL_DIR:"*) ;;
  *)
    say ""
    say "Add Keelson to your PATH (your agents call it by name):"
    say "  echo 'export PATH=\"$INSTALL_DIR:\$PATH\"' >> ~/.zshrc   # or ~/.bashrc"
    ;;
esac

say ""
say "Done. Ask your agent to \"open a PR\" in any repo — it runs \`keelson init\` the first time."
