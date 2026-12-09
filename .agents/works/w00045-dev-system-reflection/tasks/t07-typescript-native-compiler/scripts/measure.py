"""对比 TS 6（现用，增量）与 TS 7（原生）检查同一批纯 TS 程序：冷启动、无改动重跑、改一个文件后重跑。

用法：python3 measure.py <worktree> <ts7 的 tsc 路径> <输出目录>
每次运行单独起一个 meas.py 子进程，maxrss 才是这一次的峰值。tsbuildinfo 放在输出目录，不碰包里的缓存。
"""
import os, shutil, subprocess, sys
wt, ts7, out = sys.argv[1], sys.argv[2], sys.argv[3]
meas = os.path.join(os.path.dirname(os.path.abspath(__file__)), "meas.py")
programs = [  # 包, tsconfig, 改动时追加导出的文件
    ("neuro-book", "tsconfig.json", "src/server/bun-gate.ts"),
    ("nb-story", "tsconfig.json", "src/core/api.ts"),
    ("nb-story", "tsconfig.core.json", "src/core/api.ts"),
    ("nb-layout", "tsconfig.json", "src/dev-checks.ts"),
    ("dev-panel", "tsconfig.json", "src/audit-init.ts"),
    ("nb-canon", "tsconfig.json", "src/schema.ts"),
    ("nb-runtime", "tsconfig.json", "src/index.ts"),
]
only = os.environ.get("ONLY")
os.makedirs(out, exist_ok=True)
for pkg, cfg, edit in programs:
    if only and pkg != only:
        continue
    d = os.path.join(wt, "packages", pkg)
    ts6 = os.path.join(d, "node_modules/typescript/bin/tsc")
    if not os.path.exists(ts6):
        ts6 = os.path.join(wt, "node_modules/typescript/bin/tsc")
    for ver, tsc in (("6", ts6), ("7", ts7)):
        name = f"{pkg}-{cfg.replace('.json', '')}-ts{ver}"
        bi = os.path.join(out, "tsbuildinfo", name + ".tsbuildinfo")
        if os.path.exists(bi):
            os.remove(bi)
        cmd = ["node", tsc, "--noEmit", "-p", cfg, "--incremental", "--tsBuildInfoFile", bi]
        target = os.path.join(d, edit)
        original = open(target).read()
        for stage in ("cold", "warm", "edit"):
            if stage == "edit":
                open(target, "w").write(original + "\nexport const __t07Probe: number = 1;\n")
            try:
                env = dict(os.environ, MEAS_OUT=os.path.join(out, f"{name}-{stage}.out"))
                r = subprocess.run(["python3", meas, d] + cmd, env=env, capture_output=True, text=True)
            finally:
                open(target, "w").write(original)
            print(f"{name:40} {stage:5} {r.stdout.strip()}", flush=True)
        print(f"{name:40} load {open('/proc/loadavg').read().split()[0]}", flush=True)
