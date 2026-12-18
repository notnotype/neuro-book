"""把 measure.py 的 jsonl 汇总成表。在仓库根运行：python3 summarize.py <evidences 目录>

同一（包、配置、编译器、冷热）有多次时各指标取最低值。
"""
import glob, json, os, sys
from collections import defaultdict

best = {}
for path in sorted(glob.glob(os.path.join(sys.argv[1], "shard-*.jsonl"))):
    for line in open(path):
        r = json.loads(line)
        key = (r["pkg"], r["config"], r["compiler"], r["stage"])
        kept = best.get(key)
        if kept is None:
            best[key] = dict(r)
        else:
            for name in ("wall", "cpu", "maxrssMB"):
                kept[name] = min(kept[name], r[name])
            kept["exit"] = kept["exit"] or r["exit"]

current = ("ts7", "vue-tsc")
rows = defaultdict(dict)
for (pkg, config, compiler, stage), r in best.items():
    rows[(pkg, config, compiler)][stage] = r
programs = {(pkg, config) for pkg, config, compiler in rows if compiler in current}
print(f"现行配置：{len(programs)} 个程序，退出码非 0 的 {sum(r['exit'] != 0 for r in best.values())} 次")

print("\n## 按工具合计（现行配置，秒）")
for tool in current:
    picked = [v for (p, c, k), v in rows.items() if k == tool]
    print(f"{tool:8} 程序 {len(picked):3}  冷 CPU {sum(v['cold']['cpu'] for v in picked):6.0f}  冷墙钟 {sum(v['cold']['wall'] for v in picked):6.0f}"
          f"  热 CPU {sum(v['warm']['cpu'] for v in picked):5.0f}  热墙钟 {sum(v['warm']['wall'] for v in picked):5.0f}")

per_package = defaultdict(lambda: [0.0, 0.0, 0, 0])
for (pkg, config, compiler), v in rows.items():
    if compiler in current:
        total = per_package[pkg]
        total[0] += v["cold"]["cpu"]
        total[1] += v["warm"]["cpu"]
        total[2] = max(total[2], v["cold"]["maxrssMB"])
        total[3] += 1
everything = sum(t[0] for t in per_package.values())
print("\n## 按包（现行配置；冷 CPU 秒降序前 15）\n包\t程序数\t冷 CPU\t占比\t热 CPU\t峰值 MB")
for pkg, t in sorted(per_package.items(), key=lambda item: -item[1][0])[:15]:
    print(f"{pkg}\t{t[3]}\t{t[0]:.0f}\t{t[0] / everything:.0%}\t{t[1]:.0f}\t{t[2]}")

for title, base, other in (("TS 6 对 TS 7（纯 TS 程序）", "ts6", "ts7"), ("vue-tsc：5.9.3（现行）对 6.0.3", "vue6", "vue-tsc")):
    print(f"\n## {title}\n包 配置\t冷 CPU\t冷墙钟\t热 CPU\t热墙钟\t峰值 MB")
    sums = defaultdict(float)
    for (pkg, config, compiler), v in sorted(rows.items()):
        if compiler != base or (pkg, config, other) not in rows:
            continue
        o = rows[(pkg, config, other)]
        cells = []
        for stage in ("cold", "warm"):
            for name in ("cpu", "wall"):
                sums[(stage, name, "base")] += v[stage][name]
                sums[(stage, name, "other")] += o[stage][name]
                cells.append(f"{v[stage][name]:.1f}→{o[stage][name]:.1f}")
        print(f"{pkg} {config}\t" + "\t".join(cells) + f"\t{v['cold']['maxrssMB']}→{o['cold']['maxrssMB']}")
    print("合计倍率（前者除以后者）：" + "，".join(
        f"{'冷' if s == 'cold' else '热'} {n} {sums[(s, n, 'base')] / sums[(s, n, 'other')]:.1f}x" for s in ("cold", "warm") for n in ("cpu", "wall")))
