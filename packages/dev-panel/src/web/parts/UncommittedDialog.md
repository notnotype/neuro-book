---
标签: ["env:portal", "env:global"]
---

# UncommittedDialog

目标文件在主工作区有别人没提交的改动时的确认（t10，待决问题 8）：已暂存的改动与工作区里还没暂存的改动分两段显示（`git add` 会用工作区的内容替换暂存的那一份），未跟踪的文件写明整份会随提交入库。选“连同这些改动一起提交”才放行；这些改动会以面板的名义提交进 master，提交作者是主工作区的 Git 身份。

## 数据

```ts
interface UncommittedDialogProps {
    /** 是否打开；必填、受控 */
    open: boolean;
    /** 目标文件的仓库根相对路径；必填 */
    path: string;
    /** 服务端 409 `uncommitted_changes` 的 details 里的改动；必填，可为 null */
    changes: UncommittedChanges | null;
    /** 点确认后做的事；必填：进行中框里等着（按钮转圈、取消停用、Esc 不关），resolve null 关框，resolve 字符串留着并把它写在正文里，reject 写通用失败文字 */
    run: () => Promise<string | null>;
}
interface UncommittedDialogEmits {
    /** 取消按钮或按 Escape；点遮罩不关 */
    (event: "cancel"): void;
}
```

没有插槽与 expose。零件不自己翻转 `open`：`run` 结束后由宿主清掉状态关框。内容经 nb-ui 的 `AlertDialog` 渲染到 `body`（`env:portal`），Esc 的监听是 `env:global`。这些改动会以面板名义进 master、收不回，所以是挡页面的确认框；两段差异各自在框内滚动。
