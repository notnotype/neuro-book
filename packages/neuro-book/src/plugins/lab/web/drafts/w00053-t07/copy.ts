/**
 * w00053 t07 静态稿共用的文案（第 1 轮）。定稿后进 `nbook.telemetry` 的文字目录；完整说明的正文在 t08 起草。
 */
export const NOTICE = {
    wizard: {
        heading: "发送哪些数据",
        lead: "从下次启动起，NeuroBook 每天发一次版本、系统、语言等基础信息，用着的时候每 15 分钟报一次在线。不带任何账号、设备或随机标识，作品内容从不发送。",
        more: "会发送什么",
    },
    anonymous: {
        title: "基础统计",
        detail: "每天一次：版本、系统、语言、大致地区、距上次几天、安装在哪一周",
    },
    heartbeat: {
        title: "在线心跳",
        detail: "用着的时候每 15 分钟报一次在线，不记具体操作",
    },
    usage: {
        title: "使用统计",
        detail: "只计数错误码、崩溃次数与升级结果，不含作品内容与日志",
    },
    toast: {
        title: "下次启动起将发送基础统计",
        message: "只含版本、系统、大致地区等基础信息与在线心跳，不带任何标识。",
        open: "打开设置",
        dismiss: "知道了",
    },
    full: {
        title: "会发送什么",
        summary: [
            "基础统计：应用版本、发行渠道、系统与架构、界面语言、大致地区（由时区换算成八个大区之一）、距上次发送过了几天、安装在哪一周。每天至多一次。",
            "在线心跳：用着的时候每 15 分钟发一次版本号，我们只数一共收到多少次。",
            "使用统计：错误码出现的次数、崩溃次数、升级是否成功。要你自己打开。",
            "都不带账号、设备或随机标识。从不发送：作品正文、设定、提示词、对话、文件名、项目名、密钥、模型服务的地址。",
            "服务器在境外。单份上报保存 7 天后删除，只留下汇总的计数。",
        ],
    },
} as const;

/** 设置页“将要发送的内容”的样本：与协议的字段表一致（docs/specs/telemetry/protocol.md）。 */
export const sampleReport = (usage: boolean): string => JSON.stringify({
    manifest: usage ? {anonymous: 1, usage: 1} : {anonymous: 1},
    reportId: "Vq3x9kTn2LbW8cRz5mYp1A",
    appVersion: "0.19.0",
    channel: "stable",
    form: "desktop",
    osVersion: "windows-11",
    arch: "x64",
    locale: "zh-CN",
    region: "east-asia",
    daysSinceLast: 1,
    installWeek: "2026-W47",
    usageEnabled: usage,
    noticeSeen: "wizard",
    ...(usage ? {usage: {errors: [{owner: "nbook.models", code: "request_failed", count: "2-4"}], crashes: "0", upgrade: "none"}} : {}),
}, null, 2);
