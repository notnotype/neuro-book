/**
 * B2“插件目录与运行位置”的数据：一个最小插件的七个文件，各自在哪里跑、负责什么、能导入哪些 SDK 子路径。
 * 依据插件 SDK 的入口划分（见 R 参考手册的插件 SDK 页）。等价块逐行核对（widget-equivalence.test.ts）。
 */

export interface PluginFile {
  path: string;
  /** 目录树里的缩进层级 */
  depth: number;
  runs: string;
  /** 运行位置的大类，决定右侧示意图里亮哪一块 */
  zone: "build" | "both" | "browser" | "backend";
  duty: string;
}

export const FILES: readonly PluginFile[] = [
  { path: "package.json", depth: 0, runs: "构建与安装时读取", zone: "build", duty: "身份（publisher、name、version）、依赖与 l10n.source；不写代码" },
  { path: "plugin.ts", depth: 0, runs: "构建期读取", zone: "build", duty: "导出 descriptor = plugin.descriptor([...])，顶层禁止副作用" },
  { path: "shared/contracts.ts", depth: 1, runs: "两端共用", zone: "both", duty: "调用 definePlugin，声明设置项、RPC 合同；只写纯数据与 TypeBox schema" },
  {
    path: "web/plugin.ts",
    depth: 1,
    runs: "browser（每个窗口）",
    zone: "browser",
    duty: "浏览器入口：注册视图、命令、状态栏；可导入 /workbench、/settings/browser、/components、/text/browser 与 Vue 组件",
  },
  { path: "web/HelloView.vue", depth: 1, runs: "browser（每个窗口）", zone: "browser", duty: "侧栏 Vue 视图组件，由 web/plugin.ts 注册" },
  { path: "locales/zh-CN.json", depth: 1, runs: "窗口按需取用（服务端提供目录端点）", zone: "browser", duty: "界面文字的源语言消息目录（package.json 的 l10n.source 指向它）；只有服务端入口的插件也照样登记" },
  {
    path: "backend/plugin.ts（可选）",
    depth: 1,
    runs: "server（单进程）或 project（每项目子进程）",
    zone: "backend",
    duty: "仅可导入根入口、/text、/state、/storage、/files、/settings、/agent、/commands；严禁导入 .vue 或浏览器子路径",
  },
];

export const ZONES = [
  { id: "build", label: "构建期" },
  { id: "both", label: "两端共用" },
  { id: "browser", label: "browser" },
  { id: "backend", label: "server / project" },
] as const;

export function pluginFacts(): string[] {
  return FILES.map((f) => `| ${f.path} | ${f.runs} | ${f.duty} |`);
}
