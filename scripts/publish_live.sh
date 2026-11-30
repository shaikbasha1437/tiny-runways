#!/bin/sh
# Commit the rolling window in $LIVE as a single commit with no parent and force-push it to the
# live-data branch, so the branch always holds one small commit instead of growing forever.
set -e
cd "$LIVE"
git add -A -- '*.json'
tree=$(git write-tree)
commit=$(GIT_AUTHOR_NAME='github-actions[bot]' GIT_AUTHOR_EMAIL='41898282+github-actions[bot]@users.noreply.github.com' \
  GIT_COMMITTER_NAME='github-actions[bot]' GIT_COMMITTER_EMAIL='41898282+github-actions[bot]@users.noreply.github.com' \
  git commit-tree "$tree" -m 'Rolling ADS-B window')
git push -qf origin "$commit:refs/heads/live-data"
