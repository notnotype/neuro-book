"""量各类型检查程序装进了哪些文件，以及程序之间重复了多少。在仓库根运行。

用法：python3 overlap.py
对 measure.py 列出的每个程序跑 `--listFilesOnly`（只解析不检查），按文件来源分三类：
本包源码、其它工作区包的源码（经 workspace 链接解析到 packages/ 下的 .ts、.vue）、node_modules 里的声明。
.d.ts 在 skipLibCheck 下不检查，重复主要是解析开销；.ts 与 .vue 每个程序都各查一遍。
"""
import os, subprocess, sys
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from measure import binary, programs

ROOT = os.getcwd()


def files_of(program):
    directory = os.path.join(ROOT, program["dir"])
    run = subprocess.run([binary(program["dir"], program["tool"]), "--noEmit", "-p", program["config"], "--listFilesOnly"],
                         cwd=directory, capture_output=True, text=True)
    return {os.path.realpath(line) for line in run.stdout.splitlines() if line.startswith("/") and os.path.isfile(line)}


def owner(path):
    relative = os.path.relpath(path, ROOT)
    if "node_modules" in relative.split(os.sep) or relative.startswith(".."):
        return "deps"
    parts = relative.split(os.sep)
    return parts[1] if parts[0] == "packages" else "root"


selected = programs()
with ThreadPoolExecutor(3) as pool:
    listed = list(pool.map(files_of, selected))

print("程序\t本包源码\t其它工作区包源码\t依赖声明")
checked = Counter()
for program, files in zip(selected, listed):
    home = program["pkg"] if program["dir"] != "." else "root"
    sources = [f for f in files if not f.endswith((".d.ts", ".d.mts", ".d.cts"))]
    own = sum(owner(f) == home for f in sources)
    foreign = sum(owner(f) not in (home, "deps") for f in sources)
    print(f"{program['pkg']} {program['config']}\t{own}\t{foreign}\t{len(files) - own - foreign}")
    checked.update(f for f in sources if owner(f) != "deps")

total = sum(checked.values())
print(f"\n全仓：工作区源码文件 {len(checked)} 个，各程序合计装入 {total} 次，平均每个文件查 {total / max(len(checked), 1):.1f} 遍")
for count, number in sorted(Counter(checked.values()).items()):
    print(f"  查 {count} 遍的文件 {number} 个")

neuro = {p["config"]: f for p, f in zip(selected, listed) if p["pkg"] == "neuro-book"}
source = {k: {f for f in v if not f.endswith(".d.ts") and owner(f) != "deps"} for k, v in neuro.items()}
names = list(source)
print("\nneuro-book 三个程序的工作区源码：" + "，".join(f"{n} {len(source[n])}" for n in names))
for i, a in enumerate(names):
    for b in names[i + 1:]:
        print(f"  {a} 与 {b} 重叠 {len(source[a] & source[b])}")
print(f"  三个并集 {len(set.union(*source.values()))}，合计 {sum(map(len, source.values()))}")
