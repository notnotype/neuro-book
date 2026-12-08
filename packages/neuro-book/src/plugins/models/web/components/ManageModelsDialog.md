---
标签: [state:local, state:inject, env:portal]
---

# ManageModelsDialog

“管理模型”对话框（[`models/settings-pages.md`](../../../../../../../docs/specs/models/settings-pages.md) 输出 10），参照 Cherry Studio 的“管理”。列这家来源里的全部模型（服务商的列表，没有列表时是内置目录）：在列表里的，与不在的（移出过的、关着自动加入时没加过的、类型不明不自动加入的）。按系列分组，类型不明的单独一组放在最后、组头下写“确认是对话模型再加入”（`data-manage-group="unknown"`）；可搜索名称与 id，一次至多画 200 行（类型不明的一组另有 200 行，不被前面的组挤掉），多出的写“还有 N 条，缩小搜索词”（`data-manage-more`）。每行右边“+”加入、“−”移出，改动留在对话框里，“完成”时把加入的候选与移出的 id 一次经 `done` 交出，没有改动时直接关掉。缺字段的候选标“要补字段”（加入后停用，在编辑对话框里补）。移出被角色用着的模型时行下先确认，列出会变成未绑定的角色。读候选失败时原位写原因。重新拉取列表在模型区（[`ProviderDetail`](ProviderDetail.md)），不在这里。

## 数据

```ts
interface ModelCandidate {id: string; name: string; vision: boolean; reasoning: boolean; incomplete: boolean; unknown: boolean}
defineProps<{
    open: boolean;                                         // 受控；每次打开从 current 重来
    providerName: string;
    candidates: readonly ModelCandidate[] | null;          // null 是还在读
    current: readonly string[];                            // 列表里已有的 id
    roleUsage?: ReadonlyMap<string, readonly string[]>;    // 缺省空
    error?: string;                                        // 读候选或写入失败的原因，缺省空
    busy?: boolean;                                        // 缺省 false
}>();
defineEmits<{
    (e: "update:open", value: boolean): void;
    (e: "done", change: {add: ModelCandidate[]; remove: string[]}): void;   // 父组件写入成功后关掉
}>();
```

没有 slots 与 expose；attrs 落在 `ModalDialog` 的面板上。

## 隐藏通道理由

- `state:local`：搜索词、加入与移出的草稿、哪一行在确认。
- `state:inject`：文字经宿主注入的翻译端口取。
- `env:portal`：nb-ui `ModalDialog` 传送到 `body`。
