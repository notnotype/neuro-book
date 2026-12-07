"""统计 Claude Code 会话记录里 token 与时间花在哪。

用法：python3 transcript_stats.py <项目会话目录> <起始日期 YYYY-MM-DD> > 输出.json
只读会话记录，不读工具结果文件正文以外的东西。工具结果按模型看到的字符数计（tool_result 的 content）。
"""
import json, sys, os, re, glob, collections, datetime

root, since = sys.argv[1], sys.argv[2]
since_ts = datetime.datetime.fromisoformat(since).timestamp()

def files():
    for p in glob.glob(os.path.join(root, '*.jsonl')):
        if os.path.getmtime(p) >= since_ts:
            yield p, 'main', os.path.basename(p)[:-6]
            sd = os.path.join(root, os.path.basename(p)[:-6], 'subagents')
            for q in glob.glob(os.path.join(sd, '*.jsonl')):
                yield q, 'sub', os.path.basename(p)[:-6]

def content_len(c):
    if isinstance(c, str): return len(c)
    n = 0
    for b in c or []:
        if b.get('type') == 'text': n += len(b.get('text', ''))
        elif b.get('type') == 'image': n += 6000  # 图片约按 1.5k token 折算
    return n

def bash_kind(cmd):
    c = cmd.strip()
    c = re.sub(r'^(cd [^&;]+(&&|;)\s*)+', '', c)
    rules = [
        ('e2e', r'playwright|test:e2e|\be2e\b'),
        ('test', r'bun (run )?test|vitest|test:affected|bun test'),
        ('typecheck/build', r'tsc|typecheck|vue-tsc|bun run build|build:'),
        ('governance', r'governance:'),
        ('nbdev', r'^nbdev|\bnbdev\b'),
        ('omp', r'\bomp\b'),
        ('git', r'^git\b|^/usr/bin/git'),
        ('read(cat/sed/head)', r'^(cat|sed -n|head|tail|nl|wc)\b'),
        ('search(grep/rg/find/ls)', r'^(grep|rg|find|ls|tree|fd)\b'),
        ('python/node script', r'^(python3?|node|bun -e|bun run scripts|bunx)'),
        ('process/load', r'^(ps|kill|pkill|cat /proc|systemctl|journalctl|curl)'),
    ]
    for k, r in rules:
        if re.search(r, c): return k
    return 'other'

usage = {'main': collections.Counter(), 'sub': collections.Counter()}
by_model = collections.defaultdict(collections.Counter)
tool_calls = {'main': collections.Counter(), 'sub': collections.Counter()}
tool_chars = {'main': collections.Counter(), 'sub': collections.Counter()}
bash_calls = collections.Counter(); bash_chars = collections.Counter()
read_paths = collections.Counter(); read_chars = collections.Counter()
big_results = []
sessions = {}
compactions = collections.Counter()
prefix = []
sub_meta = collections.Counter(); sub_tokens = collections.defaultdict(collections.Counter)
turn_ms = 0; turns = 0

for path, kind, sid in files():
    tools = {}
    seen_msg = set()
    first_usage = None
    meta = {}
    if kind == 'sub':
        mp = path[:-6] + '.meta.json'
        if os.path.exists(mp):
            meta = json.load(open(mp))
            sub_meta[(meta.get('agentType'), meta.get('model'))] += 1
    for line in open(path, errors='replace'):
        try: o = json.loads(line)
        except Exception: continue
        t = o.get('type')
        if t == 'cost-state' and kind == 'main':
            sessions[sid] = o
        elif t == 'system':
            if o.get('subtype') == 'compact_boundary': compactions[kind] += 1
            if o.get('subtype') == 'turn_duration' and kind == 'main':
                turn_ms += o.get('durationMs', 0); turns += 1
        elif t == 'assistant':
            m = o['message']; mid = m.get('id')
            for b in m.get('content', []):
                if b.get('type') == 'tool_use':
                    tools[b['id']] = (b['name'], b.get('input', {}))
            if mid in seen_msg: continue
            seen_msg.add(mid)
            u = m.get('usage') or {}
            row = collections.Counter(input=u.get('input_tokens', 0), cache_write=u.get('cache_creation_input_tokens', 0),
                       cache_read=u.get('cache_read_input_tokens', 0), output=u.get('output_tokens', 0), calls=1)
            usage[kind].update(row); by_model[m.get('model')].update(row)
            if kind == 'sub': sub_tokens[meta.get('agentType')].update(row)
            if first_usage is None and kind == 'main' and not o.get('isSidechain'):
                first_usage = row['input'] + row['cache_write'] + row['cache_read']
        elif t == 'user':
            c = o.get('message', {}).get('content')
            if not isinstance(c, list): continue
            for b in c:
                if b.get('type') != 'tool_result': continue
                name, inp = tools.get(b.get('tool_use_id'), ('?', {}))
                n = content_len(b.get('content'))
                tool_calls[kind][name] += 1; tool_chars[kind][name] += n
                if name == 'Bash':
                    k = bash_kind(inp.get('command', ''))
                    bash_calls[k] += 1; bash_chars[k] += n
                if name == 'Read':
                    fp = inp.get('file_path', '')
                    fp = re.sub(r'^/home/[^/]+/CodeRepository/neuro-book/(\.worktree/[^/]+/)?', '', fp)
                    read_paths[fp] += 1; read_chars[fp] += n
                if n > 20000:
                    desc = inp.get('command') or inp.get('file_path') or inp.get('description') or ''
                    big_results.append((n, kind, name, str(desc)[:120]))
    if first_usage: prefix.append(first_usage)

cost = sum(s.get('totalCostUSD', 0) for s in sessions.values())
model_cost = collections.Counter()
for s in sessions.values():
    for m, mu in (s.get('modelUsage') or {}).items(): model_cost[m] += mu.get('costUSD', 0)
api_ms = sum(s.get('totalAPIDuration', 0) for s in sessions.values())
tool_ms = sum(s.get('totalToolDuration', 0) for s in sessions.values())

out = {
  'since': since, 'sessions': len(sessions), 'costUSD': round(cost, 1),
  'costByModel': {k: round(v, 1) for k, v in model_cost.most_common()},
  'apiHours': round(api_ms/3.6e6, 1), 'toolHours': round(tool_ms/3.6e6, 1),
  'mainTurns': turns, 'mainTurnHours': round(turn_ms/3.6e6, 1),
  'compactions': compactions, 'usage': usage, 'byModel': by_model,
  'prefixTokensMedian': sorted(prefix)[len(prefix)//2] if prefix else None,
  'toolCalls': tool_calls, 'toolKChars': {k: {n: v//1000 for n, v in d.most_common()} for k, d in tool_chars.items()},
  'bashCalls': bash_calls, 'bashKChars': {k: v//1000 for k, v in bash_chars.most_common()},
  'topReadsByCount': read_paths.most_common(40),
  'topReadsByKChars': [(p, v//1000, read_paths[p]) for p, v in read_chars.most_common(40)],
  'subagents': {f'{a}/{m}': n for (a, m), n in sub_meta.most_common()},
  'subagentTokens': sub_tokens,
  'bigResults': sorted(big_results, reverse=True)[:40], 'bigResultCount': len(big_results),
}
json.dump(out, sys.stdout, ensure_ascii=False, indent=1, default=lambda x: dict(x))
