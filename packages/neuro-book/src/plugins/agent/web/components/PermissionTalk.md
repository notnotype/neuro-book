---
标签: [state:inject]
别名: ["审批举例", "Permission Talk"]
---

# PermissionTalk

“动手前先问”页右边的一小段对话：举例说明左边选着的那类事在现在的设置下，Agent 是做完了说一声、停下来问，还是做不了。不是真实的会话，内容是固定的例子。

上面两条淡掉的话是陪衬，读屏不念。问的时候按类给看的东西不同：改稿子是删去与换上的两句，命令是等宽的一行，别的是一句话。下面的“以后都不用问”把这一类改成直接做。

## 数据

```ts
type Props = {
    deed: DeedId;
    action: RuleAction;
    /** 给不给“以后都不用问”：这类事改不了、写不了时没有。 */
    canAllow: boolean;
};
type Emits = {always: []};
```

根带 `data-permission-talk`，“以后都不用问”带 `data-permission-always`。

## 隐藏通道理由

- `state:inject`：经 `useAgentPageText()` 取宿主注入的翻译端口，文字在 `nbook.agent` 的 `permissions.deeds.*` 与 `permissions.talk.*`。
