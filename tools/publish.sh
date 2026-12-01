#!/bin/sh
# Publish to a public remote as ONE squashed commit. Internal history (messages, trailers, identities) never leaves
# this machine: the public repo only ever receives commits built here, in a fresh repo, from the allowlisted tree.
#
#   tools/publish.sh                               build and scrub the export; push nothing
#   tools/publish.sh <remote-url>                  the same, plus the merge with the remote's main; push nothing
#   tools/publish.sh <remote-url> --push [msg]     build, merge, scrub, then push it as the next commit on the remote's main
#
# The public repo has a second publisher: the CLI release writes packages/cli and the listing files at the root
# (tools/scrub/allowlist.json `external`). So the new commit is this repo's export PLUS every external path exactly as
# the remote's main has it (tools/scrub/public-repo.mjs keep). It REFUSES when the remote's main holds a change to a
# platform path that no platform publish made (public-repo.mjs guard: a change on GitHub the export would overwrite;
# port it here first, or set HERMOSO_PUBLISH_ACCEPT=<that commit> after reviewing it), and unless lint and tests (on
# the working tree, on the exported tree, and on the merged tree) and the scrub of the merged tree AND of the new
# commit all pass. Nothing runs this automatically: publishing is a human decision.
set -eu
ROOT=$(git rev-parse --show-toplevel)
cd "$ROOT"
REMOTE="${1:-}"
PUSH="${2:-}"
MSG="${3:-Hermoso platform $(date -u +%Y-%m-%d)}"
NAME="hermoso-dev"
EMAIL="${HERMOSO_PUBLISH_EMAIL:-$(git config user.email)}"

fail() { echo "publish: REFUSED: $1" >&2; exit 1; }
case "$MSG" in "Hermoso platform"*) ;; *) fail "the commit message must start with \"Hermoso platform\" (tools/scrub/public-repo.mjs guard reads it)" ;; esac
case "$EMAIL" in *@hermoso.ai|hermoso-dev@users.noreply.github.com) ;; *) fail "the publish identity must be a hermoso.ai address (set HERMOSO_PUBLISH_EMAIL)" ;; esac

echo "publish: lint and tests (working tree)"
node tools/lint.mjs || fail "lint"
npm test --silent || fail "tests"

EXPORT=$(mktemp -d "${TMPDIR:-/tmp}/hermoso-export.XXXXXX")
echo "publish: exporting the allowlisted tree of HEAD to $EXPORT"
node tools/scrub/export.mjs --ref HEAD --out "$EXPORT" || fail "export"

cd "$EXPORT"
git init -q -b main
git config user.name "$NAME"
git config user.email "$EMAIL"
git config commit.gpgsign false
git add -A
PARENT=""
if [ -n "$REMOTE" ]; then
  if git ls-remote --exit-code --heads "$REMOTE" main >/dev/null 2>&1; then
    git fetch -q "$REMOTE" main || fail "could not fetch main from $REMOTE"
    PARENT="-p FETCH_HEAD"
    echo "publish: merging with $REMOTE main ($(git rev-parse --short FETCH_HEAD)): the CLI release paths are kept as they are there"
    node "$ROOT/tools/scrub/public-repo.mjs" guard --repo "$EXPORT" --rev FETCH_HEAD ${HERMOSO_PUBLISH_ACCEPT:+--accept "$HERMOSO_PUBLISH_ACCEPT"} || fail "the remote's main has platform changes no publish made"
    KEEP="$EXPORT/.git/keep-external"
    node "$ROOT/tools/scrub/public-repo.mjs" keep --repo "$EXPORT" --rev FETCH_HEAD > "$KEEP" || fail "could not list the CLI release paths on the remote"
    git update-index -z --add --index-info < "$KEEP" || fail "could not carry the CLI release paths over"
    rm -f "$KEEP"
  else
    echo "publish: $REMOTE has no main yet: this is its first commit"
  fi
fi
TREE=$(git write-tree)
# shellcheck disable=SC2086
COMMIT=$(GIT_AUTHOR_NAME="$NAME" GIT_AUTHOR_EMAIL="$EMAIL" GIT_COMMITTER_NAME="$NAME" GIT_COMMITTER_EMAIL="$EMAIL" git commit-tree "$TREE" $PARENT -m "$MSG")
git update-ref refs/heads/main "$COMMIT"
git reset -q --hard main
git config core.hooksPath tools/hooks

echo "publish: lint and tests on the merged tree (the export with code comments stripped, plus the CLI release paths)"
(cd "$EXPORT" && node tools/lint.mjs) || fail "lint on the merged tree. Export kept at $EXPORT"
cp -a "$ROOT/node_modules" "$EXPORT/node_modules" || fail "could not stage node_modules for the export tests"
(cd "$EXPORT" && npm test --silent) || fail "tests on the merged tree. Export kept at $EXPORT"
rm -rf "$EXPORT/node_modules"
git clean -qfdx

echo "publish: scrubbing the merged tree (files, media metadata, and the one new commit)"
set +e
node tools/scrub/scrub.mjs --root "$EXPORT" --ref main --commits "$COMMIT^!"
code=$?
set -e
[ "$code" -eq 0 ] || fail "scrub exit $code (1 = findings, 2 = could not tell; neither is a pass). Export kept at $EXPORT"

if [ -z "$REMOTE" ] || [ "$PUSH" != "--push" ]; then
  echo "publish: every gate passed. The merged commit $COMMIT is at $EXPORT. Nothing was pushed (pass <remote-url> --push to publish)."
  exit 0
fi
echo "publish: pushing $COMMIT to $REMOTE main (the pre-push hook scrubs it again)"
git push "$REMOTE" main
