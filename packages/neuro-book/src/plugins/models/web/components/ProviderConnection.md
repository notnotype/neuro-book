---
标签: [state:local, state:inject, env:portal]
---

# ProviderConnection

服务商详情顶部的连接区（[`models/settings-pages.md`](../../../../../../../docs/specs/models/settings-pages.md) 输出 4、5、20、21、23）：健康时收起不打扰模型列表；缺密钥、环境变量未设、登录异常/额度用完、拉取失败或从别处定位到密钥框时自动展开，报错旁直给“换一把 / 重新登录”和“重新拉取”。评审期通过 `variant`（读取 `?variant=a|b`，缺省 `"a"`）提供两套真机画法：

## 布局与交互

- **健康收起态**：
  - **方案 A（缺省，`hideSummary: true`）**：服务商名下零副行，触发入口“连接设置”（`data-conn-summary`）与收起按钮（`data-conn-collapse`）放进 [`ProviderHeader`](ProviderHeader.md) 右端，头部状态旁标明接入方式（API 密钥 / 环境变量 / ChatGPT 账号 / 免密钥）。
  - **方案 B（`?variant=b`）**：1 张 40px 安静暖白人话状态条（`data-conn-summary`），左侧接法小图标加一句人话（“API 密钥存在本机 · 连接正常”/“ChatGPT 订阅已登录 · 账号”/“本机模型 · 免密钥直连”，不裸排地址、协议或打码密钥），右端“更改配置”。
- **展开态**（标准 `SettingsGroup` 同款暖白分组卡，`data-conn-expanded`）：
  - 抬头行标明接入方式；方案 B 或独立预览健康态右侧给“完成 / 收起”（`data-conn-collapse`），收起后焦点回到触发按钮。
  - 故障警示条（需要处理时出现）：显示拉取失败或密钥/环境变量故障原因；密钥型右边给“换一把”（聚焦密钥框）与“重新拉取”；登录型仅在拉取报错时给警示条与 `data-conn-relogin`。
  - **严格 2 列对齐表单**：密钥、接口地址、地区（有地区模板时独立满宽行）、接口格式左右两端严格对齐。
    - **密钥行**：标签旁配 `InfoTip`；眼睛、保存、取消与已存密钥时的“清除”全部放进 `Input` 的 `#trailing` 框尾槽，不顶短输入框；焦点留在密钥框内不提前提交，离开才提交，**按 Esc 仅取消本次输入并阻止冒泡，绝不关闭设置窗口**。
    - **接口地址行**：标签旁配 `InfoTip` 展示最终请求地址；改过模板地址时“还原地址”放进 `#trailing` 框尾槽。
    - **接口格式 + 检测协议**：统一收进一枚 `.nb-ui-control` 复合外框（`data-form-control-frame`），左 `Select`、细竖线、右“检测协议 / 不测了”按钮，检测结果由 [`ApiDetectResults`](ApiDetectResults.md) 承接。
    - **ChatGPT 登录块**（`key.kind === "login"`）：完整呈现所有登录状态、手动授权链接、失败原因、额度用完与“管理用量”、未确认注销说明，无密钥/地址/地区/格式/认证/请求头。
  - **实时可见的认证、代理、请求头与模型名单（`data-conn-attrs`）**：无需展开隐藏折叠区即可直接看见各项当前值，点哪项改哪项；模型名单状态与“重新拉取”常驻可见：
    - **方案 A**：底栏横向实时属性条，点击 `data-conn-attr="auth" | "proxy" | "headers"` 在条下方原地展开对应对齐控件。
    - **方案 B**：`ide-settings` 同款纵向键值行，点击任意一行原地切为该行对齐控件。

## 数据

```ts
defineProps<{
    provider: SnapshotProvider;
    template?: Template | null;
    checks?: ReadonlyMap<string, CheckState>;
    disabled?: boolean;
    resetToken?: number;
    sourceError?: string;
    detect?: ApiDetectState;
    loginLink?: string;
    loginNotice?: string;
    loginBusy?: "login" | "logout" | null;
    variant?: "a" | "b";
    hideSummary?: boolean;
}>();
defineEmits<{
    (e: "set-key", value: string): void;
    (e: "clear-key"): void;
    (e: "update", patch: ProviderPatch): void;
    (e: "refresh-source"): void;
    (e: "detect", model?: string): void;
    (e: "cancel-detect"): void;
    (e: "adopt", api: Api, connection: string): void;
    (e: "login"): void;
    (e: "cancel-login"): void;
    (e: "logout"): void;
    (e: "state-change", state: {open: boolean; canCollapse: boolean}): void;
    (e: "focus-summary"): void;
}>();
defineExpose<{focusKey(): Promise<void>; openAdvanced(): Promise<void>; toggleFromHeader(): Promise<void>}>();
```

## 隐藏通道理由

- `state:local`：连接区展开态、当前正在编辑的属性项、密钥/地址/代理草稿与校验错误、密钥草稿明文切换。
- `state:inject`：文字经宿主注入的翻译端口取。
- `env:portal`：下拉与提示传送到 `body`。
