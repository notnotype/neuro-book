"""主线程前台验证命令的耗时：按命令里出现的关键脚本归类，给次数、分位数与合计小时。只看前台调用。"""
import json, sys, os, glob, datetime, collections, re
root, since = sys.argv[1], sys.argv[2]
since_ts = datetime.datetime.fromisoformat(since).timestamp()
ts = lambda s: datetime.datetime.fromisoformat(s.replace('Z', '+00:00')).timestamp()
pats = [('test:affected --typecheck', r'test:affected[^|;&]*--typecheck'), ('test:affected', r'test:affected'),
        ('playwright / test:e2e', r'playwright test|test:e2e'), ('build:e2e', r'build:e2e'), ('governance:check', r'governance:check'),
        ('typecheck（包级）', r'run typecheck|vue-tsc|tsc --noEmit'), ('vitest（直接）', r'vitest'), ('bun test（直接）', r'bun test'),
        ('release', r'release '), ('nbdev shot', r'nbdev shot')]
d = collections.defaultdict(list)
for p in glob.glob(os.path.join(root, '*.jsonl')):
    if os.path.getmtime(p) < since_ts: continue
    tools = {}
    for line in open(p, errors='replace'):
        try: o = json.loads(line)
        except Exception: continue
        if o.get('type') == 'assistant':
            for b in o['message'].get('content', []):
                if b.get('type') == 'tool_use' and b['name'] == 'Bash' and not b['input'].get('run_in_background'):
                    tools[b['id']] = (b['input'].get('command', ''), ts(o['timestamp']))
        elif o.get('type') == 'user' and isinstance(o.get('message', {}).get('content'), list):
            for b in o['message']['content']:
                if b.get('type') == 'tool_result' and b.get('tool_use_id') in tools:
                    c, t0 = tools.pop(b['tool_use_id'])
                    for k, r in pats:
                        if re.search(r, c): d[k].append(ts(o['timestamp']) - t0); break
for k, v in sorted(d.items(), key=lambda x: -sum(x[1])):
    v.sort(); q = lambda x: round(v[int(len(v)*x)])
    print(f'{k:28s} n={len(v):5d} p50={q(.5):5d}s p90={q(.9):5d}s 合计 {sum(v)/3600:5.1f}h')
