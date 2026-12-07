"""主线程上下文的“携带成本”归因：一段内容进入上下文后，到下一次压缩或会话结束前，每次模型调用都要再读一遍。
按 内容 token 数 x 之后的调用次数 归到来源（固定前缀、各类工具结果、模型自己的输出、用户消息），
再和会话记录里实际的 cache_read 总量对照校准。token 数按字符数 / 2.5 估算（中英混排与代码的粗略平均）。
另统计每条模型回复里带几个工具调用（并行度）。"""
import json, sys, os, glob, datetime, collections, re
root, since = sys.argv[1], sys.argv[2]
since_ts = datetime.datetime.fromisoformat(since).timestamp()
CH = 2.5
def kind(name, inp):
    if name != 'Bash': return {'Read': 'Read 工具', 'Agent': '子代理回报', 'Grep': 'Bash 搜索'}.get(name, '其它工具')
    c = re.sub(r'^(cd \S+\s*(&&|;)\s*)+', '', inp.get('command', '').strip())
    c = re.sub(r'^(prox|cat /proc/loadavg\s*(&&|;)?)\s*', '', c)
    w = c.split()[0] if c.split() else ''
    if re.search(r'playwright|test:e2e|e2e:', c): return 'e2e 输出'
    if re.search(r'test:affected|vitest|bun (run )?test|test:dom', c): return '测试输出'
    if re.search(r'typecheck|\btsc\b|build|check:', c): return '类型检查与构建输出'
    if w in ('cat', 'sed', 'head', 'tail', 'nl', 'wc', 'jq', 'diff'): return 'Bash 读文件'
    if w in ('grep', 'rg', 'find', 'ls', 'tree'): return 'Bash 搜索'
    if w in ('git', 'gh'): return 'git 输出'
    if w == 'nbdev': return 'nbdev 输出'
    return 'Bash 其它'
carry = collections.Counter(); actual = 0; added = collections.Counter()
ntool_hist = collections.Counter()
for p in glob.glob(os.path.join(root, '*.jsonl')):
    if os.path.getmtime(p) < since_ts: continue
    events = []  # ('call', ctx) | ('add', kind, tokens) | ('compact',)
    tools = {}; seen = set()
    for line in open(p, errors='replace'):
        try: o = json.loads(line)
        except Exception: continue
        t = o.get('type')
        if t == 'system' and o.get('subtype') == 'compact_boundary': events.append(('compact',))
        elif t == 'assistant':
            m = o['message']
            tu = [b for b in m.get('content', []) if b.get('type') == 'tool_use']
            for b in tu: tools[b['id']] = (b['name'], b.get('input', {}))
            if m.get('id') in seen: continue
            seen.add(m.get('id')); u = m.get('usage') or {}
            ntool_hist[min(len(tu), 4)] += 1
            events.append(('call', u.get('cache_read_input_tokens', 0) + u.get('cache_creation_input_tokens', 0)))
            events.append(('add', '模型输出与思考', u.get('output_tokens', 0)))
        elif t == 'user':
            c = o.get('message', {}).get('content')
            if isinstance(c, str): events.append(('add', '用户消息与提醒', len(c)/CH)); continue
            for b in c or []:
                if b.get('type') == 'tool_result':
                    name, inp = tools.get(b.get('tool_use_id'), ('?', {}))
                    cc = b.get('content'); n = len(cc) if isinstance(cc, str) else sum(len(x.get('text', '')) for x in cc or [] if isinstance(x, dict))
                    events.append(('add', kind(name, inp), n/CH))
                elif b.get('type') == 'text': events.append(('add', '用户消息与提醒', len(b.get('text', ''))/CH))
    # 倒序扫：记下每段内容之后、下次压缩之前的调用次数
    after = 0; first_ctx = None
    for e in reversed(events):
        if e[0] == 'compact': after = 0
        elif e[0] == 'call':
            after += 1; actual += e[1]
        else:
            carry[e[1]] += e[2] * after; added[e[1]] += e[2]
    # 固定前缀：每次调用都带
    calls = [e[1] for e in events if e[0] == 'call' and e[1]]
    if calls:
        pre = min(calls[:3]); carry['固定前缀（系统提示、规则、记忆索引）'] += pre * len(calls)
tot = sum(carry.values())
print('估算携带总量/实际 cache_read+write = %.2f' % (tot/actual))
for k, v in carry.most_common():
    print('%-28s 携带占比 %5.1f%%  进入上下文 %6.1fM token  平均被再读 %5.0f 次' % (k, 100*v/tot, added[k]/1e6, v/added[k] if added[k] else 0))
print('每条回复的工具调用数分布（4 表示 4 个及以上）:', dict(sorted(ntool_hist.items())))
