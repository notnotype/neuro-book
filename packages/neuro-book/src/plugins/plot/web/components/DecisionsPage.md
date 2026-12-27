---
标签: [state:inject, env:clipboard, env:timer, io:read, io:mutate]
---

# DecisionsPage

「待定与约束」编辑器页。行为见 `docs/specs/plot/author-ui.md` 输出 14–15。宿主页面，读写都经注入的端口，不进组件实验室。

## Data

- `reads: CanonReads`、`client: PlotAuthorClient`：读世界与写入。
- `state: DecisionsPageState`：读取位置、分段、搜索词；随编辑器页保存。
- `open(id)`：打开关联的条目。

## States

- 列表一次读完全部分段的所有页；切换分段与搜索都在已读到的项里筛，不重读。
- 每项左侧是编号列（定宽、等宽数字），点击把编号写进剪贴板，成功后短暂显示对勾。
- 搜索匹配编号、标题、结论、理由、风险、约束、候选、几组候选的名字、建议、原文摘录、关联的条目名与章、到期章；空格分开的词都要命中。有搜索词时页头显示“命中数 / 本分段总数”。
- 本分段没有命中时显示筛选空态与「清除筛选」；别的分段有命中时多一个改看全部的按钮。在搜索框里按 Esc 清空。

`state:inject`：经 `usePlotText()` 取翻译端口。`env:clipboard`：复制编号。`env:timer`：对勾 1.5 秒后撤掉。`io:read`、`io:mutate`：经注入端口读列表与发布写入。
