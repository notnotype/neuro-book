---
标签: [state:inject]
别名: ["文件查找结果", "File Matches"]
---

# FileMatches

资源管理器文件视图里按名称找到的文件（[`workbench/files-explorer.md`](../../../../../../../docs/specs/workbench/files-explorer.md) 的“按名称找文件”）：查找框里有字时替换树，清空或关掉就回到原来的树。一行一个文件：图标、名字（命中的几个字标亮）、右边是所在的文件夹。

- 点一行先看看（preview 标签），双击留下；查找框里按回车打开第一个，由宿主处理。
- 命中的比列出来的多时末尾写“只列前 N 个”；一个都没有时写“没有叫‘…’的文件”，读不出来时写“文件没有读出来”。
- 边打字边留着上一次的结果，新的到了再换，不闪空。

```ts
type Props = {
    /** 查找的状态（`file-find.ts`）。 */
    state: FileFindState;
};
type Emits = {
    /** `keep` 为真是留下（常驻标签），否则先看看。 */
    (event: "open", address: string, keep: boolean): void;
};
```

`state:inject`：界面文字经 nb-ui 的文字端口取。
