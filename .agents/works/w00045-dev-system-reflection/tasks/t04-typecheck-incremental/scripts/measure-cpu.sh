#!/usr/bin/env bash
# 第二版：量子进程的 CPU 时间（user+sys，受机器负载影响小），并核对增量模式仍能查出新引入的类型错误。
# 用法：measure-cpu.sh <worktree 根>
set -u
cd "$1/packages/neuro-book" || exit 2
C=node_modules/.cache/tsbuildinfo
progs=("tsc --noEmit" "vue-tsc --noEmit -p tsconfig.web.json" "vue-tsc --noEmit -p tsconfig.browser-test.json")
names=(node web browser-test)
cpu() { # 运行命令，打印 CPU 秒数、墙钟秒数与退出码
  local s=$EPOCHREALTIME
  local r; r=$( { bash -c "bunx $1 >/tmp/w45t04-out.txt 2>&1; echo \$? > /tmp/w45t04-exit; times" ; } | tail -1 )
  local u=$(echo "$r" | awk '{print $1}'); local y=$(echo "$r" | awk '{print $2}')
  python3 - "$u" "$y" "$s" "$EPOCHREALTIME" "$2" "$3" "$(cat /tmp/w45t04-exit)" <<'PY'
import sys,re
def sec(x):
    m=re.match(r'(\d+)m([\d.]+)s',x); return int(m[1])*60+float(m[2])
u,y,s,e,n,k,code=sys.argv[1:]
print(f'{n:14s} {k:12s} cpu={sec(u)+sec(y):7.1f}s wall={float(e)-float(s):6.1f}s exit={code}')
PY
}
echo "load: $(cat /proc/loadavg)"
for i in 0 1 2; do cpu "${progs[$i]}" "${names[$i]}" plain; done
rm -rf $C; mkdir -p $C
inc() { echo "${progs[$1]} --incremental --tsBuildInfoFile $C/${names[$1]}.tsbuildinfo"; }
for i in 0 1 2; do cpu "$(inc $i)" "${names[$i]}" inc-cold; done
for i in 0 1 2; do cpu "$(inc $i)" "${names[$i]}" inc-warm; done
F=src/plugins/workbench/web/layout-drag.ts
echo "// touch" >> $F
for i in 0 1 2; do cpu "$(inc $i)" "${names[$i]}" inc-comment; done
git checkout -- $F
# 正确性：.ts 里导出的函数改坏签名，调用方必须报错
printf '\nexport const w45Probe: number = "not a number";\n' >> $F
for i in 0 1 2; do cpu "$(inc $i)" "${names[$i]}" inc-ts-error; done
grep -c 'w45Probe\|layout-drag' /tmp/w45t04-out.txt
git checkout -- $F
# 正确性：.vue 模板里引用不存在的属性
V=$(git ls-files 'src/**/*.vue' | head -1); echo "vue probe: $V"
python3 - "$V" <<'PY'
import sys; p=sys.argv[1]; s=open(p).read(); i=s.index('<template>')+len('<template>')
open(p,'w').write(s[:i]+'\n<div :title="w45NoSuchBinding.x"></div>'+s[i:])
PY
for i in 1 2; do cpu "$(inc $i)" "${names[$i]}" inc-vue-error; grep -c 'w45NoSuchBinding' /tmp/w45t04-out.txt; done
git checkout -- "$V"
for i in 0 1 2; do cpu "$(inc $i)" "${names[$i]}" inc-restored; done
echo "load: $(cat /proc/loadavg)"
echo MEASURE-DONE
