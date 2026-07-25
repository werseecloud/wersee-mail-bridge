#!/usr/bin/env bash
set -euo pipefail

repo_name="${1:-wersee-mail-bridge}"
owner="${GITHUB_OWNER:-werseecloud}"
visibility="${GITHUB_VISIBILITY:-public}"

fail() { printf 'Error: %s\n' "$*" >&2; exit 1; }
command -v git >/dev/null 2>&1 || fail "git is required"
command -v gh >/dev/null 2>&1 || fail "GitHub CLI is required"
gh auth status >/dev/null 2>&1 || fail "authenticate GitHub CLI first"
[[ "$visibility" == "public" || "$visibility" == "private" ]] || fail "GITHUB_VISIBILITY must be public or private"
[[ "$owner" =~ ^[A-Za-z0-9-]+$ ]] || fail "invalid GitHub owner"
[[ "$repo_name" =~ ^[A-Za-z0-9._-]+$ ]] || fail "invalid repository name"

root="$(git rev-parse --show-toplevel 2>/dev/null)" || fail "run inside a Git repository"
cd "$root"
git rev-parse --verify HEAD >/dev/null 2>&1 || fail "create at least one commit first"
[[ -z "$(git status --porcelain)" ]] || fail "commit or discard changes first"
git diff --check || fail "git diff --check failed"

secret_pattern='(re_[A-Za-z0-9_-]{20,}|whsec_[A-Za-z0-9+/=_-]{20,}|sb_(secret|publishable)_[A-Za-z0-9_-]{20,}|sbp_[A-Za-z0-9_-]{20,}|github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}|-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----)'
scan_file="$(mktemp "${TMPDIR:-/tmp}/wersee-mail-bridge-secret-scan.XXXXXX")"
trap 'rm -f "$scan_file"' EXIT
if git grep -I -n -E "$secret_pattern" -- . ':(exclude).env.example' >"$scan_file" 2>/dev/null; then
  cat "$scan_file" >&2
  fail "possible live secret found"
fi

full_name="$owner/$repo_name"
expected_https="https://github.com/$full_name.git"
expected_ssh="git@github.com:$full_name.git"

if gh repo view "$full_name" --json visibility >/dev/null 2>&1; then
  actual="$(gh repo view "$full_name" --json visibility --jq '.visibility | ascii_downcase')"
  [[ "$actual" == "$visibility" ]] || fail "$full_name is $actual, expected $visibility"
else
  gh repo create "$full_name" "--$visibility" --description "Secure Wersee email control plane for Resend, Supabase, STRATO, Outlook and Vercel"
fi

git branch -M main
if git remote get-url origin >/dev/null 2>&1; then
  origin="$(git remote get-url origin)"
  case "$origin" in
    "$expected_https"|"${expected_https%.git}"|"$expected_ssh"|"${expected_ssh%.git}") ;;
    *) fail "origin points to $origin, not $full_name" ;;
  esac
else
  git remote add origin "$expected_https"
fi

git push --set-upstream origin main
printf 'Published %s repository: %s\n' "$visibility" "$full_name"
