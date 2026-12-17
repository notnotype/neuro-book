"""试跑：把 neuro-book 的 web 与 browser-test 两个 vue-tsc 程序合成一个，看省多少、多报什么。在仓库根运行。

用法：python3 merge_trial.py <shard-nb.jsonl>
临时 tsconfig 的 files 取两个程序装入的非依赖文件并集，编译选项照 browser-test（多了 Bun 类型与 allowImportingTsExtensions），
跑一次冷启动后删掉。与两个现行程序的 extendedDiagnostics 对比：Types、Instantiations 不随机器负载变化。
"""
import json, os, re, subprocess, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from measure import binary, load1

ROOT = os.getcwd()
DIRECTORY = os.path.join(ROOT, "packages/neuro-book")
TOOL = binary("packages/neuro-book", "vue-tsc")
MERGED = os.path.join(DIRECTORY, "tsconfig.w00054-merged.json")

files = set()
for config in ("tsconfig.web.json", "tsconfig.browser-test.json"):
    listed = subprocess.run([TOOL, "--noEmit", "-p", config, "--listFilesOnly"], cwd=DIRECTORY, capture_output=True, text=True, check=True)
    files.update(line for line in listed.stdout.splitlines() if line.startswith("/") and "/node_modules/" not in line and os.path.isfile(line))

with open(MERGED, "w") as handle:
    json.dump({"extends": "./tsconfig.browser-test.json", "files": sorted(files), "include": []}, handle)
try:
    before, started = load1(), time.time()
    process = subprocess.Popen([TOOL, "--noEmit", "-p", MERGED, "--extendedDiagnostics", "--pretty", "false"], cwd=DIRECTORY,
                               stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                               env=dict(os.environ, NODE_OPTIONS="--max-old-space-size=6144"))
    text = process.stdout.read()
    _, status, usage = os.wait4(process.pid, 0)
    wall = time.time() - started
finally:
    os.remove(MERGED)

keys = ("Files", "Types", "Instantiations", "Memory used", "Check time", "Total time")
merged = dict(re.findall(r"^([A-Za-z][A-Za-z ]*?):\s+([\d.]+[KMs]?)\s*$", text, re.M))
records = [json.loads(line) for line in open(sys.argv[1])]
current = {r["config"]: r for r in records if r["compiler"] == "vue-tsc" and r["stage"] == "cold"}
errors = [line for line in text.splitlines() if re.search(r"error TS\d+", line)]
print(f"合并程序 exit={os.waitstatus_to_exitcode(status)} wall={wall:.1f}s cpu={usage.ru_utime + usage.ru_stime:.1f}s "
      f"maxrss={usage.ru_maxrss / 1024:.0f}MB load={before} 报错 {len(errors)} 条")
print("指标\tweb\tbrowser-test\t合并")
for key in keys:
    print(f"{key}\t{current['tsconfig.web.json']['diagnostics'].get(key)}\t{current['tsconfig.browser-test.json']['diagnostics'].get(key)}\t{merged.get(key)}")
print(f"cpu\t{current['tsconfig.web.json']['cpu']}\t{current['tsconfig.browser-test.json']['cpu']}\t{usage.ru_utime + usage.ru_stime:.1f}")
for line in errors[:15]:
    print("  " + line[:220])
