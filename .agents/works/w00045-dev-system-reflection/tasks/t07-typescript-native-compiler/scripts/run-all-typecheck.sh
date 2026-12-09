#!/usr/bin/env bash
# 逐包跑两遍 bun run typecheck（第一遍没有 tsbuildinfo、第二遍有），记退出码与墙钟秒数。用法：run-all-typecheck.sh <worktree 根>
set -u
cd "$1" || exit 2
find packages -path '*/node_modules/.cache/tsbuildinfo' -prune -exec rm -r {} + 2>/dev/null
echo "load: $(cat /proc/loadavg)"
for pass in cold warm; do
  for p in packages/*/; do
    p=${p%/}; [ "$p" = packages/neuro-book-legacy ] && continue
    grep -q '"typecheck"' $p/package.json || continue
    s=$EPOCHREALTIME
    (cd $p && bun run typecheck > /tmp/w45t07-tc-$(basename $p).txt 2>&1); e=$?
    printf '%-5s %-28s %6.1fs exit=%d\n' $pass $(basename $p) "$(python3 -c "print($EPOCHREALTIME-$s)")" $e
  done
done
echo "load: $(cat /proc/loadavg)"
echo RUN-ALL-DONE
