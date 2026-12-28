---
标签: [state:local, state:inject, env:portal]
---

# ProviderConnection

服务商详情顶部的连接区（[`models/settings-pages.md`](../../../../../../../docs/specs/models/settings-pages.md) 输出 4、5、20、21、23）：凭据可用且无拉取或鉴权故障时收成 1 行可点击摘要条，把高度让给模型列表；缺密钥、环境变量未设、登录异常/额度用完、拉取失败或从别处定位到密钥框时自动展开，报错旁直给“换一把”和“重新拉取”。

## 布局与交互

- **收起态（融入身份层的 1 行副标题摘要）**：无边框无卡片底的单行可点击条（`data-conn-summary`，`aria-expanded="false"`），紧贴在服务商名下方，显示凭据状态（密钥已存 / 环境变量名 / 本机免密钥 / 已登录邮箱）、接口地址与接口格式（登录型无地址与格式）、地区或自定义代理标记，右端“展开连接”；悬停显轻圆角底，点开后焦点落到展开区首项，点“收起”焦点回到摘要条，不掉到 `body`。
- **展开态**（标准 `SettingsGroup` 同款暖白分组卡）：
  - 故障警示条（需要处理时出现）：显示拉取失败或密钥/环境变量故障原因；密钥型右边给“换一把”（聚焦密钥框）与“重新拉取”；登录型服务商仅在拉取名单鉴权失败等拉取报错时出现警示条（改写“登录已失效”、不写“密钥被拒绝”，旁给 `data-conn-relogin`），单纯的登录失效/未登录/额度用完直接由下方账号行承接，避免重复文案与重复按钮。
  - **密钥行**（非登录、非免密钥）：标签旁配 `InfoTip` 说明“只存在这台电脑上，不进设置文件，也不会再显示出来。写 env:变量名 时从启动时的环境变量读。”展开即可直接粘贴替换（支持 `env:变量名`）；有未提交草稿时出现明确的“保存”“取消”与草稿明文切换按钮，焦点留在密钥控件行内（Tab 经过保存、取消、眼睛、清除）不提前提交，离开整条密钥行才提交；切换服务商或组件卸载时不自动保存也不带走草稿；**按 Esc 仅取消本次输入并阻止冒泡，绝不关闭设置窗口**；已存密钥或 `env:` 引用时“清除”按钮始终常驻。
  - **ChatGPT 登录块**（`key.kind === "login"`）：标签旁配 `InfoTip` 说明用套餐额度；完整呈现登录状态（`aria-live="polite"`）、同一按钮切换“用 ChatGPT 登录 / 取消登录 / 重新登录”或“退出登录”、浏览器被拦手动打开链接、失败原因、额度用完与“管理用量”链接、退出未确认注销说明，无接口地址、地区、格式、认证与请求头。
  - **接口地址、地区与格式**（非登录型）：接口地址标签旁配 `InfoTip` 说明最终请求地址（Esc 恢复原值不关窗；改过模板地址时显示“还原地址”）、地区下拉（有地区模板时）、接口格式下拉与“检测协议”按钮（[`ApiDetectResults`](ApiDetectResults.md)）。
  - **底部栏**：左“认证、代理与请求头”折叠区（`Collapsible`：密钥怎么带与请求头各配 `InfoTip` 说明、代理模式与自定义代理地址、[`HeadersEditor`](HeadersEditor.md)、模型名单来源状态与重新拉取）；右在连接健康时给“收起”。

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
}>();
defineExpose<{focusKey(): Promise<void>; openAdvanced(): Promise<void>}>();
```

## 隐藏通道理由

- `state:local`：连接区与高级项的展开状态、密钥/地址/代理草稿与校验错误、密钥草稿明文切换。
- `state:inject`：文字经宿主注入的翻译端口取。
- `env:portal`：下拉与提示传送到 `body`。
