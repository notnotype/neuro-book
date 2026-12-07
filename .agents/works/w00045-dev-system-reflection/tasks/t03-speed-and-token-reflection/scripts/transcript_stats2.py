"""第二轮统计：主线程每次调用的上下文大小分布、Bash 按命令分类的次数与耗时、并行度、同一会话内重复读取。

用法：python3 transcript_stats2.py <项目会话目录> <起始日期> > 输出.json
"""
import json, sys, os, re, glob, collections, datetime

root, since = sys.argv[1], sys.argv[2]
since_ts = datetime.datetime.fromisoformat(since).timestamp()
ts = lambda s: datetime.datetime.fromisoformat(s.replace('Z', '+00:00')).timestamp()

def files():
    for p in glob.glob(os.path.join(root, '*.jsonl')):
        if os.path.getmtime(p) >= since_ts:
            yield p, 'main'
            for q in glob.glob(os.path.join(root, os.path.basename(p)[:-6], 'subagents', '*.jsonl')):
                yield q, 'sub'

def first_cmd(cmd):
    c = cmd.strip()
    c = re.sub(r'^(cd \S+\s*(&&|;)\s*)+', '', c)
    c = re.sub(r'^(prox|timeout \S+|NB_\w+=\S+|\w+=\S+)\s+', '', c)
    return c

def kind(cmd):
    c = first_cmd(cmd); w = c.split()[0] if c.split() else ''
    if w in ('cat', 'sed', 'head', 'tail', 'nl', 'wc', 'jq', 'diff'): return 'read'
    if w in ('grep', 'rg', 'find', 'ls', 'tree', 'fd', 'stat', 'du'): return 'search'
    if w in ('git', '/usr/bin/git', 'gh'): return 'git'
    if w == 'nbdev': return 'nbdev'
    if w == 'omp' or re.search(r'\bomp -p', c): return 'omp'
    if re.search(r'playwright|test:e2e|e2e:', c): return 'e2e'
    if re.search(r'test:affected|vitest|bun (run )?test|test:dom|test:unit', c): return 'test'
    if re.search(r'typecheck|tsc|build|vue-tsc|check:', c): return 'typecheck/build'
    if re.search(r'governance:', c): return 'governance'
    if w in ('python3', 'python', 'node', 'bun', 'bunx', 'npx'): return 'script'
    if w in ('ps', 'kill', 'pkill', 'pgrep', 'systemctl', 'journalctl', 'curl', 'uptime', 'free', 'sleep'): return 'process'
    return 'other'

buckets = [(100e3, '<100k'), (200e3, '100-200k'), (400e3, '200-400k'), (700e3, '400-700k'), (1e12, '>700k')]
ctx_read = collections.Counter(); ctx_calls = collections.Counter()
ctx_all = []
dur = {'main': collections.Counter(), 'sub': collections.Counter()}
cnt = {'main': collections.Counter(), 'sub': collections.Counter()}
long_cmds = []
msgs_with_tools = 0; msgs_multi = 0
reread_chars = 0; first_chars = 0; reread_by_path = collections.Counter()
wait_tools = collections.Counter()

for path, k in files():
    tools = {}; seen = set(); readset = set()
    for line in open(path, errors='replace'):
        try: o = json.loads(line)
        except Exception: continue
        t = o.get('type')
        if t == 'system' and o.get('subtype') == 'compact_boundary':
            readset = set()  # 压缩后重读不算浪费
        if t == 'assistant':
            m = o['message']; mid = m.get('id')
            tu = [b for b in m.get('content', []) if b.get('type') == 'tool_use']
            for b in tu: tools[b['id']] = (b['name'], b.get('input', {}), ts(o['timestamp']))
            if mid in seen: continue
            seen.add(mid)
            if k == 'main':
                u = m.get('usage') or {}
                c = u.get('cache_read_input_tokens', 0) + u.get('cache_creation_input_tokens', 0) + u.get('input_tokens', 0)
                if c:
                    ctx_all.append(c)
                    for lim, name in buckets:
                        if c < lim: ctx_read[name] += c; ctx_calls[name] += 1; break
        elif t == 'user' and k == 'main' and isinstance(o.get('message', {}).get('content'), list):
            pass
        if t == 'user' and isinstance(o.get('message', {}).get('content'), list):
            for b in o['message']['content']:
                if b.get('type') != 'tool_result' or b.get('tool_use_id') not in tools: continue
                name, inp, t0 = tools[b['tool_use_id']]
                d = max(0, ts(o['timestamp']) - t0)
                if name == 'Bash':
                    kk = kind(inp.get('command', ''))
                    if inp.get('run_in_background'): kk += '(bg)'
                    cnt[k][kk] += 1; dur[k][kk] += d
                    if d > 600 and not inp.get('run_in_background'): long_cmds.append((round(d), k, first_cmd(inp.get('command', ''))[:110]))
                else:
                    cnt[k][name] += 1; dur[k][name] += d
                if k == 'main' and name in ('Monitor', 'ScheduleWakeup', 'CronCreate', 'TaskStop'): wait_tools[name] += 1
                # 重复读取：Read 的 file_path，或 cat/sed -n 的第一个路径参数
                key = None
                if name == 'Read': key = (inp.get('file_path'), inp.get('offset'), inp.get('limit'))
                elif name == 'Bash' and kind(inp.get('command', '')) == 'read': key = first_cmd(inp.get('command', ''))
                if key:
                    c = b.get('content'); n = len(c) if isinstance(c, str) else sum(len(x.get('text', '')) for x in c or [] if isinstance(x, dict))
                    if key in readset: reread_chars += n; reread_by_path[str(key[0] if isinstance(key, tuple) else key)[:100]] += n
                    else: first_chars += n; readset.add(key)

pct = lambda a, p: sorted(a)[int(len(a)*p)] if a else None
out = {
  'mainCallContextTokens': {'p25': pct(ctx_all, .25), 'p50': pct(ctx_all, .5), 'p75': pct(ctx_all, .75), 'p90': pct(ctx_all, .9), 'mean': sum(ctx_all)//max(1, len(ctx_all))},
  'mainContextReadShareByBucket': {n: round(ctx_read[n]/sum(ctx_read.values()), 3) for _, n in buckets},
  'mainCallsByBucket': {n: ctx_calls[n] for _, n in buckets},
  'toolCount': cnt, 'toolHours': {kk: {n: round(v/3600, 1) for n, v in d.most_common()} for kk, d in dur.items()},
  'longForegroundCmds(>10min)': sorted(long_cmds, reverse=True)[:30], 'longForegroundCount': len(long_cmds),
  'exactRereadKChars': reread_chars//1000, 'firstReadKChars': first_chars//1000,
  'topReread': [(p, v//1000) for p, v in reread_by_path.most_common(25)],
}
json.dump(out, sys.stdout, ensure_ascii=False, indent=1, default=dict)
