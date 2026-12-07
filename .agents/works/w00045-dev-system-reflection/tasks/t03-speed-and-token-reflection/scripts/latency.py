"""前台工具调用的耗时分位数：只看单条简单读取（不含 && ; | 以外的串接）与专用工具，判断读文件走 Bash 是否更慢。"""
import json, sys, os, glob, datetime, collections, re
root, since = sys.argv[1], sys.argv[2]
since_ts = datetime.datetime.fromisoformat(since).timestamp()
ts = lambda s: datetime.datetime.fromisoformat(s.replace('Z', '+00:00')).timestamp()
d = collections.defaultdict(list)
for p in glob.glob(os.path.join(root, '*.jsonl')):
    if os.path.getmtime(p) < since_ts: continue
    tools = {}
    for line in open(p, errors='replace'):
        try: o = json.loads(line)
        except Exception: continue
        if o.get('type') == 'assistant':
            for b in o['message'].get('content', []):
                if b.get('type') == 'tool_use': tools[b['id']] = (b['name'], b.get('input', {}), ts(o['timestamp']))
        elif o.get('type') == 'user' and isinstance(o.get('message', {}).get('content'), list):
            for b in o['message']['content']:
                if b.get('type') == 'tool_result' and b.get('tool_use_id') in tools:
                    n, inp, t0 = tools[b['tool_use_id']]; dt = ts(o['timestamp']) - t0
                    if n == 'Bash':
                        c = inp.get('command', '').strip()
                        if inp.get('run_in_background') or re.search(r'&&|;|\|\||\buntil\b|\bwhile\b|\bfor\b', c): continue
                        w = c.split()[0] if c.split() else ''
                        if w in ('cat', 'sed', 'head', 'tail', 'wc'): d['Bash 单条读取'].append(dt)
                        elif w in ('grep', 'rg', 'find', 'ls'): d['Bash 单条搜索'].append(dt)
                        elif w == 'git': d['Bash 单条 git'].append(dt)
                    elif n in ('Read', 'Grep', 'Glob', 'Edit', 'Write'): d[n].append(dt)
for k, v in d.items():
    v.sort(); q = lambda x: round(v[int(len(v)*x)], 1)
    print(k, 'n=', len(v), 'p50=', q(.5), 'p75=', q(.75), 'p90=', q(.9), 'p99=', q(.99))
