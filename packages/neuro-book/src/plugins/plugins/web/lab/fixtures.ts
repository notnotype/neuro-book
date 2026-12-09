import {defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type PluginsPage from "nbook/plugins/plugins/web/components/PluginsPage.vue";


export const fixtures: LabFixture[] = [
    defineLabFixture<typeof PluginsPage>({
        component: "PluginsPage",
        scenes: [
            {id: "pending", label: "有待生效的变化（升级、降级、安装、禁用、卸载）", input: {props: {locale: "zh-CN"}}},
            {id: "problems", label: "显示名、说明，服务端与本窗口的问题（入口失败、受阻、贡献被拒）", input: {props: {locale: "zh-CN"}}},
            {id: "problems-english", label: "显示名、说明与问题，英文界面", input: {props: {locale: "en-US"}}},
            {id: "empty", label: "没有第三方插件", input: {props: {locale: "zh-CN"}}},
            {id: "not-loaded", label: "没有登记：清单无效、不兼容", input: {props: {locale: "zh-CN"}}},
            {id: "safe-mode", label: "安全模式", input: {props: {locale: "zh-CN"}}},
            {id: "long", label: "很长的 id 与版本", input: {props: {locale: "zh-CN"}}},
            {id: "downgrade", label: "安装预览为降级", input: {props: {locale: "zh-CN"}}},
            {id: "blocked", label: "升级预览列出重启后受阻的插件", input: {props: {locale: "zh-CN"}}},
            {id: "blocked-english", label: "升级预览列出重启后受阻的插件，英文界面", input: {props: {locale: "en-US"}}},
            {id: "loading", label: "读取中", input: {props: {locale: "zh-CN"}}},
            {id: "failed", label: "读取失败", input: {props: {locale: "zh-CN"}}},
            {id: "english", label: "英文界面", input: {props: {locale: "en-US"}}},
            {id: "write-failed", label: "写操作失败（点开关看失败说明）", input: {props: {locale: "zh-CN"}}},
            {id: "write-failed-english", label: "写操作失败，英文界面", input: {props: {locale: "en-US"}}},
            {id: "restartable", label: "立即重启：有待生效的变化、服务端可重启（点按钮看“正在重启”）", input: {props: {locale: "zh-CN"}}},
            {id: "restartable-english", label: "立即重启，英文界面", input: {props: {locale: "en-US"}}},
            {id: "restart-unsupervised", label: "立即重启：没有托管者，不给按钮", input: {props: {locale: "zh-CN"}}},
            {id: "restart-work", label: "立即重启：有在跑的工作（点按钮看确认框）", input: {props: {locale: "zh-CN"}}},
            {id: "restart-work-english", label: "立即重启：有在跑的工作，英文界面", input: {props: {locale: "en-US"}}},
            {id: "fetching", label: "取得中：点安装、写个来源、点获取，按钮变成“正在获取…”（点它或“取消获取”放弃）", input: {props: {locale: "zh-CN"}}},
            {id: "confirm-github", label: "确认框：GitHub 来源、首次安装（点安装、写个来源、点获取）", input: {props: {locale: "zh-CN"}}},
            {id: "confirm-modified", label: "确认框：已装目录被改过、新增了服务端代码与工具（点安装、写个来源）", input: {props: {locale: "zh-CN"}}},
            {id: "confirm-origin-changed", label: "确认框：来源与代码仓库地址变了（点安装、写个来源）", input: {props: {locale: "zh-CN"}}},
            {id: "confirm-origin-changed-english", label: "确认框：来源变了，英文界面", input: {props: {locale: "en-US"}}},
            {id: "has-update", label: "有可更新的版本、最新版不兼容、本地来源（点更新、检查更新）", input: {props: {locale: "zh-CN"}}},
            {id: "has-update-english", label: "有可更新的版本，英文界面", input: {props: {locale: "en-US"}}},
            {id: "pinned", label: "固定在当前版本（菜单里取消固定）", input: {props: {locale: "zh-CN"}}},
            {id: "check-failed", label: "检查更新失败（点重试）", input: {props: {locale: "zh-CN"}}},
            {id: "update-all-paused", label: "全部更新：在要确认的插件处暂停（点“全部更新”）", input: {props: {locale: "zh-CN"}}},
            {id: "update-all-paused-english", label: "全部更新暂停，英文界面", input: {props: {locale: "en-US"}}},
            {id: "busy", label: "写操作进行中（点开关或卸载后不结算）", input: {props: {locale: "zh-CN"}}},
        ],
        load: async () => (await import("./PluginsPageFixture.vue")).default,
    }),
];
