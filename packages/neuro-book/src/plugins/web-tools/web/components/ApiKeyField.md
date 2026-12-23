---
标签: [state:local, state:inject]
别名: ["密钥输入", "API Key Field"]
---

# ApiKeyField

“上网查资料”卡片里密钥那一行（[`web/settings-page.md`](../../../../../../../docs/specs/web/settings-page.md) 输出 2 到 5、10）。只进不出：已存的密钥从不回到浏览器，框里永远是用户正在输入的新值；写入发出时清空。写入、清除都只发事件，由页面经数据模块去写。

## 布局

一行 [`SettingsActionRow`](../../../../ui/settings/SettingsActionRow.md)：左边“密钥”与一句说明，右边是 220px 的密码框，框左边在填好时有“清除”，框的位置不随它变。行下的状态行写 `notice` 或写法不对的原因。窄处控件换到标题下面。

## 交互

- 失焦或回车时交出：去掉首尾空白后为空不交；交出后清空框，所以回车之后紧接着失焦不会再交一次。已存的值不在浏览器里，没法比较“与写前相同”。
- 以 `env:` 开头的输入不交，状态行写“这里不支持环境变量引用”，框标为无效，直到输入改掉。
- “清除”直接发 `clear`，不确认；它的可访问名称带服务名（“清除 DeepSeek 的密钥”）。
- 框里有失焦就会交出的输入（非空、不是 `env:` 写法、没停用）时发 `pending(true)`，没有了发 `pending(false)`。页面据此让检测在第一次填写时就能点。
- 停用时（`disabled`，或 `state` 为读取中）框与“清除”都不可用。

## 数据

```ts
defineProps<{
    state: "loading" | "set" | "unset";  // 读取中、已填好、还没填；决定占位文字与“清除”是否出现
    service: string;                     // 服务名，进输入框与“清除”的可访问名称
    disabled?: boolean;                  // 缺省 false
    tip?: string;                        // 标题下面的一句说明；缺省没有
    notice?: string;                     // 没有密钥时状态行写的话；缺省不写
}>();
defineEmits<{
    (e: "set", value: string): void;     // 交出一个新值（已去掉首尾空白，不是 env: 写法）
    (e: "clear"): void;
    (e: "pending", value: boolean): void; // 框里有没有失焦就会交出的输入；只在变化时发
}>();
defineExpose({focus});                   // 把焦点放进密码框（页面在“等着启用”时用）
```

没有 slots；expose 只有 `focus`；attrs 落在根元素上。可观察的属性：根 `data-key-row`，密码框 `data-key-input`，清除 `data-key-clear`，状态字在 `data-settings-action-status` 里。

## 不支持

- 显示或复制已存的密钥。
- 环境变量引用（模型设置页的 `env:` 写法）。

## 隐藏通道理由

- `state:local`：框里的草稿。
- `state:inject`：文字经宿主注入的翻译端口取。
