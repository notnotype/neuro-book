"""逐个程序量各包 typecheck 的耗时与构成。在仓库根运行。

用法：
  python3 measure.py run <输出.jsonl> [--only 包,包] [--configs tsconfig.json,…] [--compilers current,ts6,vue6] [--reps N] [--label 说明]
  python3 measure.py list

程序表从各包 package.json 的 typecheck 脚本里拆出来（旧应用除外），另加根 scripts/tsconfig.json。
每个程序：删掉专用 tsbuildinfo 跑一遍（cold），原样再跑一遍（warm）。tsbuildinfo 放 node_modules/.cache/w00054/，不碰包里的缓存。
vue6 是让 vue-tsc 改用包里解析到的 TS 6（t02-ts7-trial/scripts/vue-tsc-ts6.cjs），只用于对比。
每个程序经 scripts/cli/heavy.ts 取重任务槽后才开始计时，等槽与等负载的时间不计入。
CPU 时间（user+sys）对同机负载比墙钟稳，两个都记。
"""
import argparse, json, os, re, subprocess, sys, time

ROOT = os.getcwd()
HERE = os.path.abspath(__file__)
LOAD_TARGET = float(os.environ.get("LOAD_TARGET", "10"))
LOAD_WAIT = float(os.environ.get("LOAD_WAIT", "90"))


def programs():
    found = []
    for pkg in sorted(os.listdir("packages")):
        manifest = os.path.join("packages", pkg, "package.json")
        if pkg == "neuro-book-legacy" or not os.path.exists(manifest):
            continue
        script = json.load(open(manifest)).get("scripts", {}).get("typecheck", "")
        for segment in script.split("&&"):
            words = segment.split()
            tool = next((w for w in words if w in ("tsc", "tsc-native", "vue-tsc")), None)
            if tool is None:
                continue
            cfg = words[words.index("-p") + 1] if "-p" in words else "tsconfig.json"
            found.append({"pkg": pkg, "dir": os.path.join("packages", pkg), "tool": tool, "config": cfg})
    found.append({"pkg": "scripts", "dir": ".", "tool": "tsc-native", "config": "scripts/tsconfig.json"})
    return found


def binary(directory, name):
    """与 `bun run` 的 PATH 一致：先找包自己的 .bin，再找根目录的。"""
    for base in (directory, "."):
        path = os.path.join(ROOT, base, "node_modules", ".bin", name)
        if os.path.exists(path):
            return path
    raise SystemExit(f"找不到 {name}（{directory}）")


VUE_TSC_TS6 = os.path.join(os.path.dirname(HERE), "..", "..", "t02-ts7-trial", "scripts", "vue-tsc-ts6.cjs")


def load1():
    return float(open("/proc/loadavg").read().split()[0])


def wait_for_load():
    deadline = time.time() + LOAD_WAIT
    while load1() > LOAD_TARGET and time.time() < deadline:
        time.sleep(5)


def run_one(spec):
    directory = os.path.join(ROOT, spec["dir"])
    info = os.path.join(directory, "node_modules", ".cache", "w00054",
                        f"{spec['config'].replace('/', '_')}.{spec['compiler']}.tsbuildinfo")
    tool = ["node", os.path.normpath(VUE_TSC_TS6)] if spec["compiler"] == "vue6" else [binary(spec["dir"], spec["bin"])]
    command = [*tool, "--noEmit", "-p", spec["config"],
               "--incremental", "--tsBuildInfoFile", info, "--extendedDiagnostics", "--pretty", "false"]
    for rep in range(spec["reps"]):
        for stage in ("cold", "warm"):
            if stage == "cold" and os.path.exists(info):
                os.remove(info)
            before = load1()
            started = time.time()
            process = subprocess.Popen(command, cwd=directory, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
            text = process.stdout.read()
            _, status, usage = os.wait4(process.pid, 0)
            wall = time.time() - started
            diagnostics = dict(re.findall(r"^([A-Za-z][A-Za-z0-9 /()-]*?):\s+([\d.]+[KMs]?)\s*$", text, re.M))
            errors = [line for line in text.splitlines() if re.search(r"error TS\d+", line)]
            record = {
                "pkg": spec["pkg"], "config": spec["config"], "compiler": spec["compiler"], "bin": spec["bin"],
                "stage": stage, "rep": rep, "label": spec["label"],
                "exit": os.waitstatus_to_exitcode(status), "wall": round(wall, 2),
                "cpu": round(usage.ru_utime + usage.ru_stime, 2), "maxrssMB": round(usage.ru_maxrss / 1024),
                "load": before, "errors": errors[:40], "errorCount": len(errors), "diagnostics": diagnostics,
            }
            with open(spec["out"], "a") as handle:
                handle.write(json.dumps(record, ensure_ascii=False) + "\n")
            print(f"{spec['pkg']:28} {spec['config']:26} {spec['compiler']:7} {stage:4} exit={record['exit']} "
                  f"wall={wall:6.1f}s cpu={record['cpu']:6.1f}s rss={record['maxrssMB']:5}MB err={len(errors)} load={before}", flush=True)


def run(args):
    only = args.only.split(",") if args.only else None
    configs = args.configs.split(",") if args.configs else None
    out = os.path.abspath(args.output)
    for program in programs():
        if only and program["pkg"] not in only or configs and program["config"] not in configs:
            continue
        for compiler in args.compilers.split(","):
            if compiler == "current":
                name, binary_name = {"tsc-native": "ts7", "vue-tsc": "vue-tsc", "tsc": "tsc"}[program["tool"]], program["tool"]
            elif compiler == "ts6":
                if program["tool"] == "vue-tsc":
                    continue
                name, binary_name = "ts6", "tsc"
            elif compiler == "vue6":
                if program["tool"] != "vue-tsc":
                    continue
                name, binary_name = "vue6", "vue-tsc"
            elif compiler == "ts7":
                if program["tool"] != "tsc":
                    continue
                name, binary_name = "ts7", "tsc-native"
            else:
                raise SystemExit(f"不认得 {compiler}")
            spec = dict(program, compiler=name, bin=binary_name, reps=args.reps, label=args.label, out=out)
            wait_for_load()
            heavy = ["bun", os.path.join(ROOT, "scripts/cli/heavy.ts"), "--label", f"w00054:{program['pkg']}:{name}", "--",
                     sys.executable, HERE, "one", json.dumps(spec)]
            subprocess.run(heavy, cwd=ROOT, check=True)
    print("MEASURE-DONE", flush=True)


if __name__ == "__main__":
    if sys.argv[1] == "one":
        run_one(json.loads(sys.argv[2]))
    elif sys.argv[1] == "list":
        for program in programs():
            print(program["pkg"], program["tool"], program["config"])
    else:
        parser = argparse.ArgumentParser()
        parser.add_argument("mode", choices=["run"])
        parser.add_argument("output")
        parser.add_argument("--only")
        parser.add_argument("--configs")
        parser.add_argument("--compilers", default="current")
        parser.add_argument("--reps", type=int, default=1)
        parser.add_argument("--label", default="")
        run(parser.parse_args())
