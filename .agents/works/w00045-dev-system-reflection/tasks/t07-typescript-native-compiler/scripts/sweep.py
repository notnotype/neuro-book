"""找出各包 typecheck 脚本里的纯 tsc 程序（不含 vue-tsc），逐个用给定的 tsc 跑 --noEmit，列退出码与报错行数。

用法：python3 sweep.py <worktree> <tsc 路径> <输出目录>
"""
import json, os, re, subprocess, sys, time
wt, tsc, out = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(out, exist_ok=True)
for pkg in sorted(os.listdir(os.path.join(wt, "packages"))):
    manifest = os.path.join(wt, "packages", pkg, "package.json")
    if pkg == "neuro-book-legacy" or not os.path.exists(manifest):
        continue
    script = json.load(open(manifest)).get("scripts", {}).get("typecheck", "")
    for segment in script.split("&&"):
        words = segment.split()
        if "tsc" not in words:
            continue
        cfg = words[words.index("-p") + 1] if "-p" in words else "tsconfig.json"
        start = time.time()
        r = subprocess.run(["node", tsc, "--noEmit", "-p", cfg], cwd=os.path.dirname(manifest), capture_output=True, text=True)
        text = r.stdout + r.stderr
        name = f"{pkg}--{cfg.replace('/', '_')}"
        open(os.path.join(out, name + ".out"), "w").write(text)
        errors = len(re.findall(r"error TS\d+", text))
        print(f"{name:60} exit={r.returncode} errors={errors} wall={time.time() - start:.1f}s", flush=True)
