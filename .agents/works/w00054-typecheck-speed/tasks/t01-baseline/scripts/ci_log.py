"""把 CI `test:affected --typecheck` 的 job 日志按 `==>` 标记拆成每步耗时，分出类型检查与测试。

用法：python3 ci_log.py <job 日志>...
日志取法：gh api --allow-escape-sequences repos/<仓库>/actions/jobs/<job id>/logs
一步的耗时 = 下一个 `==>` 的时间戳减它自己的；最后一步算到测试汇总行。`bun run typecheck` 里的几个程序分不开。
"""
import re, sys
from datetime import datetime

MARK = re.compile(r"^(\S+Z) .*==> ([^：]+)：(.+?)\s*$")
END = re.compile(r"^(\S+Z) .*(全部通过。|失败 \d+ 项)")


def stamp(text):
    return datetime.fromisoformat(text[:26].rstrip("Z") + "+00:00")


for path in sys.argv[1:]:
    steps, end = [], None
    for line in open(path, encoding="utf-8-sig", errors="replace"):
        mark = MARK.match(line)
        if mark:
            steps.append((stamp(mark[1]), mark[2], mark[3]))
        elif steps and END.match(line):
            end = stamp(END.match(line)[1])
    rows = []
    for index, (at, target, command) in enumerate(steps):
        until = steps[index + 1][0] if index + 1 < len(steps) else end
        if until is None:
            continue
        kind = "typecheck" if "typecheck" in command or "tsc" in command else "test"
        rows.append(((until - at).total_seconds(), kind, target, command))
    total = sum(row[0] for row in rows)
    checks = sum(row[0] for row in rows if row[1] == "typecheck")
    print(f"== {path.rsplit('/', 1)[-1]}：{len(rows)} 步，合计 {total:.0f}s；类型检查 {checks:.0f}s（{checks / total:.0%}），测试 {total - checks:.0f}s")
    for seconds, kind, target, command in sorted(rows, reverse=True):
        if seconds >= 30:
            print(f"  {seconds:6.0f}s  {kind:9} {target:28} {command[:60]}")
