---
标签: [state:local]
---

# SiteAccountShell

`w00062 t01` 第 2 轮可交互原型：账号站 `account.neurobook.net` 的两种外壳对比原型，通过 `layout` 在 **全高侧栏（`sidebar`）** 与 **顶栏 + 左侧分节导航（`header`）** 之间切换，并与 `NovelsShell` 复用同一批零业务耦合布局件：

- `NovelsShellHeader`（`header` 模式下不放搜索与一级导航，只留品牌标识加“账号”与右侧头像菜单）
- `NovelsShellUserMenu`（`sidebar` 桌面左下角满宽向上弹出；`header` 与手机端右上角向下弹出）
- `NovelsShellAccountLayout`（216px 左栏分组导航 + 右侧剩余空间居中单节内容；窄屏折叠为顶部横滑圆角分节标签，多组以细竖线分隔）
- `NovelsShellSectionCard`（暖白面板底、无外框、定高标题行、容器查询响应式）
- `NovelsShellTransition`（支持 `slide-short` / `slide-full` / `fade` / `slide` 方向性过渡与慢网骨架就地淡入）
- `NovelsShellBrandMark`（本地副本 `neurobook-mark.svg` CSS mask 品牌徽记）

## Props

```ts
type Props = {
    /** 外壳形态：sidebar（全高侧栏）或 header（顶栏 + 左分节导航）；默认 "sidebar"。 */
    layout?: "sidebar" | "header";
    /** 初始身份：user（普通用户）或 admin（管理员，多一组“管理”）；默认 "user"。 */
    initialRole?: "user" | "admin";
    /** 初始分节 id；默认 "profile"。 */
    initialSection?:
        | "profile"
        | "security"
        | "sessions"
        | "invites"
        | "apps"
        | "admin-dashboard"
        | "admin-surveys"
        | "admin-users"
        | "admin-codes"
        | "admin-clients"
        | "admin-audit";
    /** 分节切换动效模式；默认 "slide-short"。 */
    transition?: "fade" | "slide" | "slide-short" | "slide-full";
    /** 初始模拟网络延迟（ms）；默认 0。 */
    initialLatencyMs?: 0 | 400 | 1500;
    /** 动效时长倍率；默认 1。 */
    motionScale?: number;
    /** 是否展示邮箱待补提醒点与徽标；默认 false。 */
    emailPending?: boolean;
};
```

## Expose

`SiteAccountShell` 暴露 `activeLayout`、`activeTransition`、`latencyMs`、`role`、`activeSection`、`selectSection`、`setAppearance`，供 `SiteAccountShellFixture` 控制条切换。

## 状态与动效

- **分节切换**：左栏与手机横滑标签栏保持静止，只过渡右侧内容区；方向按扁平分节先后决定（往后向左推入，往前向右推入）。
  - `slide-short`：交叠短横移，新层 40px 淡入（`--motion-enter` / `--ease-layout`），旧层反方向 24px 淡出（`--motion-base` / `--ease-layout`）。
  - `slide-full`：整页推入，新层 100% 实底推入，旧层反方向推出 33.333% 并降 `opacity` 至 `0.42`（`--motion-layout` / `--ease-layout`）。
  - 减弱动效（`prefers-reduced-motion: reduce`）下两档均退化为仅 `opacity` 交叠淡入淡出（`--motion-base` / `--motion-fast`）。
- **慢网加载**：延迟大于 0 时，先按方向横移进单节骨架，数据到达后骨架原地淡入换成真实内容（不再横移）。
- **表单与列表交互**：资料页修改后启用“保存”主按钮，点击保存后在固定状态槽显示“已保存”；已登录的设备支持退出单台或退出其它所有设备；看板支持切换 7 / 30 / 90 天范围。
