---
标签: []
别名: ["枢纽岛头", "Hub Bar"]
---

# HubBar

因果景枢纽里各页的岛头（[`plot/causal-net.md`](../../../../../../../docs/specs/plot/causal-net.md) 的“因果景的六个页签”）：高 46 像素的一条工具条，工具靠右，放不下时换行。左边让出 `--hub-start-pad` 给六页签，右边让出 `--hub-end-pad` 给“双视图”按钮，均由 `CausalHubPage` 写入。

- `label`（必填）：工具条的可读名。
- 插槽 `toolbar`：这一页的工具，与 canon 页头的插槽同名，两种头换着用时模板只写一份。
- 没有事件与 expose；`attrs` 落在根上。
