"""读取目标按类别归并（Read 工具与 Bash 的 cat/sed/head/tail，取命令里第一个像路径的参数），主线程与子代理分开。"""
import json, sys, os, glob, datetime, collections, re
root, since = sys.argv[1], sys.argv[2]
since_ts = datetime.datetime.fromisoformat(since).timestamp()
def cat(p):
    p = re.sub(r'^.*?/neuro-book/(\.worktree/[^/]+/)?', '', p)
    if re.search(r'(^|/)plan\.md$', p): return '计划 plan.md'
    if re.search(r'\.agents/works/.*/(README\.md|followups\.md)$', p): return 'Work 与 Task 记录'
    if re.search(r'evidences/|reports?/|review|\.txt$', p): return '审查报告与证据'
    if re.search(r'^docs/specs/', p): return 'Spec'
    if re.search(r'^docs/proposals/|^docs/adr/', p): return '提案与 ADR'
    if re.search(r'(^|/)AGENTS\.md$|^docs/(standards|testing|README)|\.agents/skills/|/docs/(design-language|ui-development-spec)|\.claude/', p): return '规则、规范与 Skill'
    if re.search(r'\.(md)$', p): return '其它 Markdown（组件说明等）'
    if re.search(r'\.(test|e2e|dom\.test|spec)\.(ts|tsx)$|/e2e/', p): return '测试代码'
    if re.search(r'\.(ts|tsx|vue|js|mjs|css|json)$', p): return '源码与配置'
    return '其它'
agg = {'main': collections.Counter(), 'sub': collections.Counter()}
for p in glob.glob(os.path.join(root, '*.jsonl')):
    if os.path.getmtime(p) < since_ts: continue
    paths = [(p, 'main')] + [(q, 'sub') for q in glob.glob(os.path.join(root, os.path.basename(p)[:-6], 'subagents', '*.jsonl'))]
    for f, k in paths:
        tools = {}
        for line in open(f, errors='replace'):
            try: o = json.loads(line)
            except Exception: continue
            if o.get('type') == 'assistant':
                for b in o['message'].get('content', []):
                    if b.get('type') == 'tool_use':
                        inp = b.get('input', {}); target = None
                        if b['name'] == 'Read': target = inp.get('file_path', '')
                        elif b['name'] == 'Bash':
                            c = re.sub(r'^(cd \S+\s*(&&|;)\s*)+', '', inp.get('command', '').strip())
                            if re.match(r'(cat|sed -n|head|tail|nl)\b', c):
                                m = re.search(r'(\S+\.(md|ts|tsx|vue|js|mjs|json|css|txt|html|yml|yaml))\b', c)
                                if m: target = m.group(1)
                        if target: tools[b['id']] = target
            elif o.get('type') == 'user' and isinstance(o.get('message', {}).get('content'), list):
                for b in o['message']['content']:
                    if b.get('type') == 'tool_result' and b.get('tool_use_id') in tools:
                        cc = b.get('content'); n = len(cc) if isinstance(cc, str) else sum(len(x.get('text', '')) for x in cc or [] if isinstance(x, dict))
                        agg[k][cat(tools[b['tool_use_id']])] += n
for k, d in agg.items():
    tot = sum(d.values()); print(f'== {k} 读文件合计 {tot/1e6:.1f}M 字符')
    for c, v in d.most_common(): print(f'  {c:24s} {v/1e6:6.1f}M  {100*v/tot:4.1f}%')
