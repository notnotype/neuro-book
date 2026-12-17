"""对比 TS 6 与 TS 7 在故意写错的小工程上的诊断，以及三项配置缺省值。在仓库根运行。

用法：python3 compat_probe.py
临时工程建在系统临时目录，结束即删。
"""
import json, os, re, subprocess, tempfile

ROOT = os.getcwd()
TSC = {
    "ts6": [os.path.join(ROOT, "packages/nb-canon/node_modules/.bin/tsc")],
    "ts7": ["bun", os.path.join(ROOT, "scripts/typescript-native/tsc-native.ts")],
}
ERRORS = """\
export const a: number = "x";
export function b(value) { return value; }
export function c(value: string | null) { return value.length; }
export const d: {x: number} = {x: 1, y: 2};
export class E { field: string; }
import {nothing} from "./missing";
export function f(list: number[]) { const first: number = list.find((n) => n > 0); return first; }
export const g = (value: unknown) => value.toString();
export function h<T>(left: T, right: NoInfer<T>) { return [left, right]; }
h("a" as "a", "b");
enum I { J }
export const k: I = "J";
export const l = nothing;
"""
BASE = {"target": "ES2022", "module": "ESNext", "moduleResolution": "bundler", "noEmit": True}
CASES = {
    "显式 strict 的常见错误": ({"strict": True, "types": []}, ERRORS),
    "不写 strict": ({"types": []}, "export function b(value) { return value; }\nexport function c(v: string | null) { return v.length; }\n"),
    "写了 baseUrl": ({"strict": True, "types": [], "baseUrl": "."}, "export const a = 1;\n"),
    "不写 types 时的全局类型": ({"strict": True}, "export const v = Bun.version;\nexport const p = process.pid;\n"),
}

for title, (options, source) in CASES.items():
    print(f"== {title}")
    results = {}
    # 放在仓库的 node_modules/.cache 下，@types 能按正常的向上查找找到。
    parent = os.path.join(ROOT, "node_modules", ".cache")
    os.makedirs(parent, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=parent) as directory:
        open(os.path.join(directory, "index.ts"), "w").write(source)
        open(os.path.join(directory, "tsconfig.json"), "w").write(json.dumps({"compilerOptions": {**BASE, **options}, "files": ["index.ts"]}))
        for name, command in TSC.items():
            run = subprocess.run([*command, "-p", ".", "--pretty", "false"], cwd=directory, capture_output=True, text=True)
            found = sorted((int(m[1]) if m[1] else 0, m[2]) for m in re.finditer(r"(?:\((\d+),\d+\): )?error (TS\d+)", run.stdout + run.stderr))
            results[name] = found
            print(f"  {name} exit={run.returncode} " + (" ".join(f"{line}:{code}" for line, code in found) or "无报错"))
    print("  一致" if results["ts6"] == results["ts7"] else "  不一致")
