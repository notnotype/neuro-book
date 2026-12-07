"""主线程 Bash 命令本身的长度按写法分类：heredoc 写文件、内嵌脚本、sed 改文件、普通命令。"""
import json, sys, os, glob, datetime, collections, re
root, since = sys.argv[1], sys.argv[2]
since_ts = datetime.datetime.fromisoformat(since).timestamp()
c = collections.Counter(); n = collections.Counter(); seen = set()
for p in glob.glob(os.path.join(root, '*.jsonl')):
    if os.path.getmtime(p) < since_ts: continue
    for line in open(p, errors='replace'):
        try: o = json.loads(line)
        except Exception: continue
        if o.get('type') != 'assistant': continue
        for b in o['message'].get('content', []):
            if b.get('type') != 'tool_use' or b['name'] != 'Bash' or b['id'] in seen: continue
            seen.add(b['id']); cmd = b['input'].get('command', '')
            if re.search(r"cat\s*>+\s*\S+\s*<<", cmd): k = 'heredoc 写文件'
            elif re.search(r"(python3?|node|bun)\s+(-\s*)?(-e|-c)?\s*<<|python3? -c|bun -e|node -e", cmd): k = '内嵌脚本'
            elif re.search(r"\bsed -i|perl -pi", cmd): k = 'sed/perl 改文件'
            elif re.search(r"git commit", cmd): k = 'git commit（含提交说明）'
            else: k = '普通命令'
            c[k] += len(cmd); n[k] += 1
tot = sum(c.values())
for k, v in c.most_common(): print('%-24s %6d 次  %6.1fM 字符  %4.1f%%  平均 %5d 字符' % (k, n[k], v/1e6, 100*v/tot, v//n[k]))
