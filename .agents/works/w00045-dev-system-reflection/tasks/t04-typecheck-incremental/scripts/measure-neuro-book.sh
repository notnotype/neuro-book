#!/usr/bin/env bash
# 量 packages/neuro-book 的三个类型检查程序：不开增量、开增量冷启动、开增量无改动重跑、开增量改一个文件后重跑。
# 用法：measure-neuro-book.sh <worktree 根>；输出每步耗时与退出码。
set -u
cd "$1/packages/neuro-book" || exit 2
C=node_modules/.cache/tsbuildinfo
progs=("tsc --noEmit" "vue-tsc --noEmit -p tsconfig.web.json" "vue-tsc --noEmit -p tsconfig.browser-test.json")
names=(node web browser-test)
t() { local s=$EPOCHREALTIME; bunx $1 >/tmp/w45t04-out.txt 2>&1; local e=$?; printf "%-14s %-12s %6.1fs exit=%d\n" "$2" "$3" "$(python3 -c "print($EPOCHREALTIME-$s)")" $e; }
echo "load: $(cat /proc/loadavg)"
for i in 0 1 2; do t "${progs[$i]}" "${names[$i]}" plain; done
rm -rf $C; mkdir -p $C
for i in 0 1 2; do t "${progs[$i]} --incremental --tsBuildInfoFile $C/${names[$i]}.tsbuildinfo" "${names[$i]}" inc-cold; done
for i in 0 1 2; do t "${progs[$i]} --incremental --tsBuildInfoFile $C/${names[$i]}.tsbuildinfo" "${names[$i]}" inc-warm; done
echo "// touch" >> src/plugins/workbench/web/layout-drag.ts
for i in 0 1 2; do t "${progs[$i]} --incremental --tsBuildInfoFile $C/${names[$i]}.tsbuildinfo" "${names[$i]}" inc-1file; done
git checkout -- src/plugins/workbench/web/layout-drag.ts
s=$EPOCHREALTIME
for i in 0 1 2; do bunx ${progs[$i]} --incremental --tsBuildInfoFile $C/${names[$i]}.tsbuildinfo >/dev/null 2>&1 & done; wait
printf "parallel-warm-all3 %6.1fs\n" "$(python3 -c "print($EPOCHREALTIME-$s)")"
echo "load: $(cat /proc/loadavg)"
echo MEASURE-DONE
