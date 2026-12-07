"""主线程输出 token 的去向：思考、给开发者的文字、各工具调用的参数（Write 正文、Edit 字符串、Agent 说明、Bash 命令）。
并修正并行度统计：同一条回复的内容块分散在多行记录里，按 message id 合并后再数工具调用。"""
import json, sys, os, glob, datetime, collections
root, since = sys.argv[1], sys.argv[2]
since_ts = datetime.datetime.fromisoformat(since).timestamp()
think = 0; out = 0; text_chars = 0; tool_chars = collections.Counter(); per_msg = collections.Counter()
for p in glob.glob(os.path.join(root, '*.jsonl')):
    if os.path.getmtime(p) < since_ts: continue
    seen = set(); ntools = collections.Counter()
    for line in open(p, errors='replace'):
        try: o = json.loads(line)
        except Exception: continue
        if o.get('type') != 'assistant': continue
        m = o['message']; mid = m.get('id')
        for b in m.get('content', []):
            if b.get('type') == 'text': text_chars += len(b.get('text', ''))
            elif b.get('type') == 'tool_use':
                ntools[mid] += 1
                tool_chars[b['name']] += len(json.dumps(b.get('input', {}), ensure_ascii=False))
        if mid in seen: continue
        seen.add(mid); u = m.get('usage') or {}
        out += u.get('output_tokens', 0); think += (u.get('output_tokens_details') or {}).get('thinking_tokens', 0)
        if mid not in ntools: ntools[mid] += 0
    for mid in seen: per_msg[min(ntools[mid], 4)] += 1
print('输出 token 合计 %.1fM，其中思考 %.1fM（%.0f%%）' % (out/1e6, think/1e6, 100*think/max(out, 1)))
print('给开发者的文字 %.1fM 字符' % (text_chars/1e6))
for k, v in tool_chars.most_common(10): print('工具参数 %-12s %.1fM 字符' % (k, v/1e6))
print('每条回复的工具调用数（4 表示 4 个及以上）:', dict(sorted(per_msg.items())))
