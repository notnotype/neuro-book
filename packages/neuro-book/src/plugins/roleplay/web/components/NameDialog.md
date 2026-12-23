---
标签: ["state:local", "state:inject", "env:portal"]
---

# NameDialog

给一局或一个存档改名的小对话框：打开时带着现在的名字并选中，回车保存。名字空着时不能保存；改了没存就关会先问。由 `FloatingWindow` 传送到 `body`，提交与失败由父组件处理。
