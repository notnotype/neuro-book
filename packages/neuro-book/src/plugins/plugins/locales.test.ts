/**
 * `nbook.plugins` 的消息目录（docs/specs/ui/i18n.md 的“目录与键”）。
 *
 * 两条检查：
 * - 迁移守卫：`LEGACY` 是迁移前（提交 8dfda688b）代码里的双语字面量，按迁移后的键原样抄下，占位符还是旧的 `{name}` 写法。表里的
 *   每个键都要在目录里，值换成 `{{name}}` 后逐字相同；英文的单数形另列在 `ENGLISH_ONE`。表只管迁移时就有的文字，不再往里抄新键：
 *   迁移之后新加或改写的文字（两栏版的 `rail.*`、`detail.*`、`confirm.*` 等）由页面的 dom 测试按可见文字断言，不在这里把目录抄一遍；
 * - 结构：中英两份目录的键一一对应、同一个键两种语言的占位符名相同、数量键的复数形齐全。
 *
 * `builtin.*`（内置插件的名称与说明）不在 `LEGACY` 里，它们的逐字对照在 `shared/builtin-names.test.ts`。
 */

import {describe, expect, it} from "bun:test";

import {flattenCatalog} from "@notnotype/nb-ui/text";

import {installFailureDetails, manageFailureDetails} from "nbook/plugin-platform/shared/types";

import enUS from "./locales/en-US.json";
import zhCN from "./locales/zh-CN.json";

const LEGACY: Readonly<Record<string, {readonly "zh-CN": string; readonly "en-US": string}>> = {
    "settingsPages.installed.title": {"zh-CN": "插件", "en-US": "Plugins"},
    "settingsPages.installed.description": {"zh-CN": "安装与管理第三方插件", "en-US": "Install and manage third-party plugins"},
    "settings.mirrors.title": {"zh-CN": "插件下载镜像", "en-US": "Plugin download mirrors"},
    "settings.mirrors.description": {"zh-CN": "插件的一切下载与查询地址按前缀替换：地址以“前缀”开头时，把这一段换成“镜像地址”，写得最长的优先，重定向的每一跳也会换。镜像取得的校验值只防传输损坏，不防镜像作恶。镜像地址用 https，内网镜像可以用 http。", "en-US": "Rewrites the address prefix of every plugin download and lookup: an address that starts with the prefix gets that part replaced by the mirror address; the longest prefix wins, and every redirect hop is rewritten too. A checksum obtained through a mirror only guards against transfer corruption, not against a malicious mirror. Use https for the mirror address; a mirror on your own network may use http."},
    "settings.mirrors.fields.from": {"zh-CN": "地址前缀", "en-US": "Address prefix"},
    "settings.mirrors.fields.to": {"zh-CN": "镜像地址", "en-US": "Mirror address"},
    "settings.autoCheck.title": {"zh-CN": "自动检查插件更新", "en-US": "Check for plugin updates automatically"},
    "settings.autoCheck.description": {"zh-CN": "应用开着时每天检查一次已装插件有没有新版本。关闭后只在点“检查更新”时联网。", "en-US": "While the app is open, check once a day whether the installed plugins have new versions. When off, it only goes online when you click Check for updates."},
    "page.restartNote": {"zh-CN": "安装、卸载、升级、启用与禁用在下一次启动后生效。", "en-US": "Installing, uninstalling, upgrading, enabling and disabling take effect the next time NeuroBook starts."},
    "page.pendingNote": {"zh-CN": "有待生效的变化，重启 NeuroBook 后生效。", "en-US": "Some changes are pending. Restart NeuroBook to apply them."},
    "page.safeMode": {"zh-CN": "安全模式：第三方插件没有加载，可以在这里禁用或卸载它们。", "en-US": "Safe mode: third-party plugins are not loaded. You can disable or uninstall them here."},
    "page.problemsSnapshot": {"zh-CN": "服务端的状态是打开这一页时的；本窗口的随时更新。", "en-US": "Server status is as of opening this page; this window's status updates live."},
    "page.loading": {"zh-CN": "正在读取插件…", "en-US": "Loading plugins…"},
    "page.retry": {"zh-CN": "重试", "en-US": "Retry"},
    "install.start": {"zh-CN": "安装…", "en-US": "Install…"},
    "upload.choose": {"zh-CN": "选择文件夹…", "en-US": "Choose folder…"},
    "upload.overlay": {"zh-CN": "松开以安装插件", "en-US": "Drop to install the plugin"},
    "upload.progress": {"zh-CN": "正在上传 {percent}%", "en-US": "Uploading {percent}%"},
    "upload.source": {"zh-CN": "拖入的文件夹 {name}（{files} 个文件，{size}）", "en-US": "Dropped folder {name} ({files} files, {size})"},
    "upload.sourcePackage": {"zh-CN": "拖入的插件包 {name}（{files} 个文件）", "en-US": "Dropped plugin package {name} ({files} files)"},
    "upload.expired": {"zh-CN": "上传的文件夹已经失效，重新选择或拖入", "en-US": "The uploaded folder is no longer available. Choose or drop it again"},
    "upload.notFolder": {"zh-CN": "拖入一个插件文件夹", "en-US": "Drop one plugin folder"},
    "upload.archive": {"zh-CN": "先解压，再拖入解出的文件夹", "en-US": "Extract it first, then drop the extracted folder"},
    "upload.noManifest": {"zh-CN": "这个文件夹的根目录没有 package.json，不像是构建好的插件", "en-US": "This folder has no package.json at its root, so it does not look like a built plugin"},
    "upload.nested": {"zh-CN": "插件好像在 {name} 里，选它或把它拖进来", "en-US": "The plugin seems to be inside {name}. Choose or drop that folder instead"},
    "upload.busyNow": {"zh-CN": "正在处理上一个文件夹", "en-US": "Still working on the previous folder"},
    "upload.outside": {"zh-CN": "拖到插件页的内容区", "en-US": "Drop onto the plugins page content"},
    "upload.problem.too-many-files": {"zh-CN": "文件夹里的文件太多，至多 {max} 个", "en-US": "The folder has too many files (at most {max})"},
    "upload.problem.file-too-large": {"zh-CN": "{path} 太大，单个文件至多 {max}", "en-US": "{path} is too large (a single file can be at most {max})"},
    "upload.problem.too-large": {"zh-CN": "文件夹太大，总共至多 {max}", "en-US": "The folder is too large (at most {max} in total)"},
    "upload.problem.path-invalid": {"zh-CN": "文件夹里有不能上传的文件名", "en-US": "The folder has a file name that cannot be uploaded"},
    "upload.problem.too-deep": {"zh-CN": "文件夹嵌套太深", "en-US": "The folder is nested too deeply"},
    "upload.problem.read-failed": {"zh-CN": "读取或上传没有完成：{path}", "en-US": "Reading or uploading did not finish: {path}"},
    "upload.errors.upload-too-large": {"zh-CN": "文件夹太大，没有上传", "en-US": "The folder is too large and was not uploaded"},
    "upload.errors.upload-busy": {"zh-CN": "同时在上传的文件夹太多，稍后再试", "en-US": "Too many folders are being uploaded. Try again shortly"},
    "upload.errors.upload-path-invalid": {"zh-CN": "文件夹里有不能上传的文件名", "en-US": "The folder has a file name that cannot be uploaded"},
    "upload.errors.upload-malformed": {"zh-CN": "上传的内容不完整，重试一次", "en-US": "The upload was incomplete. Try again"},
    "upload.errors.upload-failed": {"zh-CN": "服务端没有收下这个文件夹", "en-US": "The server did not accept this folder"},
    "upload.errors.unreachable": {"zh-CN": "读取或上传没有完成", "en-US": "Reading or uploading did not finish"},
    "upload.errors.package-invalid": {"zh-CN": "这个插件包不合格，没有安装", "en-US": "This plugin package is not valid and was not installed"},
    "groups.thirdParty": {"zh-CN": "第三方", "en-US": "Third-party"},
    "groups.otherThirdParty": {"zh-CN": "其余第三方", "en-US": "Other third-party"},
    "groups.builtin": {"zh-CN": "内置", "en-US": "Built-in"},
    "groups.noThirdParty": {"zh-CN": "还没有安装第三方插件。", "en-US": "No third-party plugins installed."},
    "row.builtin": {"zh-CN": "内置", "en-US": "Built-in"},
    "row.toggle": {"zh-CN": "启用 {id}", "en-US": "Enable {id}"},
    "row.uninstall": {"zh-CN": "卸载", "en-US": "Uninstall"},
    "row.pending.install": {"zh-CN": "重启后安装", "en-US": "Installs on restart"},
    "row.pending.uninstall": {"zh-CN": "重启后卸载", "en-US": "Uninstalls on restart"},
    "row.pending.enable": {"zh-CN": "重启后启用", "en-US": "Enabled on restart"},
    "row.pending.disable": {"zh-CN": "重启后禁用", "en-US": "Disabled on restart"},
    "row.pending.upgrade": {"zh-CN": "重启后升级到 {version}", "en-US": "Upgrade to {version} on restart"},
    "row.pending.downgrade": {"zh-CN": "重启后降级到 {version}", "en-US": "Downgrade to {version} on restart"},
    "row.notLoaded.manifest-invalid": {"zh-CN": "清单无效", "en-US": "Invalid manifest"},
    "row.notLoaded.entry-missing": {"zh-CN": "入口文件缺失", "en-US": "Entry file missing"},
    "row.notLoaded.unreadable": {"zh-CN": "安装目录读不了", "en-US": "Install directory unreadable"},
    "row.notLoaded.incompatible-engine": {"zh-CN": "不兼容", "en-US": "Incompatible"},
    "row.notLoaded.safe-mode": {"zh-CN": "安全模式未加载", "en-US": "Not loaded in safe mode"},
    "row.notLoaded.banned": {"zh-CN": "已被市场封禁", "en-US": "Banned by a market"},
    "problems.entryFailed": {"zh-CN": "入口 {entry}（{location}）激活失败：{reason}", "en-US": "Entry {entry} ({location}) failed to activate: {reason}"},
    "problems.entryBlocked": {"zh-CN": "入口 {entry}（{location}）受阻：{reason}", "en-US": "Entry {entry} ({location}) is blocked: {reason}"},
    "problems.contributionRejected": {"zh-CN": "{capability} 的 {id} 被拒：{reason}", "en-US": "{id} for {capability} was rejected: {reason}"},
    "problems.catalogUnavailable": {"zh-CN": "{locale} 的文字没有取到：{reason}", "en-US": "Text for {locale} could not be loaded: {reason}"},
    "problems.withDetail": {"zh-CN": "{reason}（{detail}）", "en-US": "{reason} ({detail})"},
    "problems.blockedReasons.missing-service": {"zh-CN": "需要的服务 {key} 没有提供", "en-US": "the service {key} it needs is not provided"},
    "problems.blockedReasons.location-mismatch": {"zh-CN": "需要的服务 {key} 不在这个位置提供", "en-US": "the service {key} it needs is not provided at this location"},
    "problems.blockedReasons.provider-blocked": {"zh-CN": "提供 {key} 的插件受阻", "en-US": "the plugin providing {key} is blocked"},
    "problems.blockedReasons.provider-failed": {"zh-CN": "提供 {key} 的插件激活失败", "en-US": "the plugin providing {key} failed to activate"},
    "problems.blockedReasons.dependency-cycle": {"zh-CN": "依赖成环（{key}）", "en-US": "its dependencies form a cycle ({key})"},
    "problems.blockedReasons.version-mismatch": {"zh-CN": "{key} 的版本不在要求的范围里", "en-US": "the version of {key} is outside the required range"},
    "problems.catalogReasons.not-found": {"zh-CN": "服务端没有这份目录", "en-US": "the server does not have this catalog"},
    "problems.catalogReasons.invalid": {"zh-CN": "目录内容不合规则", "en-US": "the catalog content is invalid"},
    "problems.catalogReasons.fetch-failed": {"zh-CN": "读取失败", "en-US": "loading failed"},
    "problems.rejectedReasons.invalid-declaration": {"zh-CN": "声明不合规则", "en-US": "the declaration is invalid"},
    "problems.rejectedReasons.implementation-required": {"zh-CN": "这个贡献点要实现，要写在入口里", "en-US": "this contribution point needs an implementation; declare it in an entry"},
    "problems.rejectedReasons.implementation-not-accepted": {"zh-CN": "这个贡献点只收声明，不收实现", "en-US": "this contribution point takes declarations only"},
    "problems.rejectedReasons.duplicate-contribution": {"zh-CN": "别的插件用了同一个 id", "en-US": "another plugin uses the same id"},
    "preview.install.title": {"zh-CN": "安装插件", "en-US": "Install plugin"},
    "preview.sameContent.title": {"zh-CN": "更新插件的来源", "en-US": "Update the plugin's source"},
    "preview.sameContent.confirm": {"zh-CN": "更新来源", "en-US": "Update source"},
    "preview.install.confirm": {"zh-CN": "安装", "en-US": "Install"},
    "preview.upgrade.title": {"zh-CN": "升级插件", "en-US": "Upgrade plugin"},
    "preview.upgrade.confirm": {"zh-CN": "升级", "en-US": "Upgrade"},
    "preview.downgrade.title": {"zh-CN": "降级插件", "en-US": "Downgrade plugin"},
    "preview.downgrade.confirm": {"zh-CN": "降级", "en-US": "Downgrade"},
    "preview.downgradeWarning": {"zh-CN": "降级后插件可能读到新版本已迁移过的数据。", "en-US": "After a downgrade the plugin may read data already migrated by the newer version."},
    "preview.blockedTitle": {"zh-CN": "重启后这些插件的部分功能将不可用：", "en-US": "After the restart, parts of these plugins will be unavailable:"},
    "preview.blockedReasons.version-mismatch": {"zh-CN": "{plugin}（{entries}）：要求版本 {range}", "en-US": "{plugin} ({entries}): requires version {range}"},
    "preview.blockedReasons.missing-service": {"zh-CN": "{plugin}（{entries}）：需要的服务 {service} 不再提供", "en-US": "{plugin} ({entries}): the service {service} it needs will no longer be provided"},
    "preview.blockedReasons.dependency-cycle": {"zh-CN": "{plugin}（{entries}）：依赖成环", "en-US": "{plugin} ({entries}): its dependencies form a cycle"},
    "preview.blockedReasons.provider-blocked": {"zh-CN": "{plugin}（{entries}）：依赖的插件不可用", "en-US": "{plugin} ({entries}): a plugin it depends on will be unavailable"},
    "preview.unchecked": {"zh-CN": "这些已安装插件的清单读不了，没有核对：{plugins}", "en-US": "These installed plugins could not be checked: {plugins}"},
    "preview.trust": {"zh-CN": "插件能访问你的全部作品和这台电脑。只安装你信任的来源。", "en-US": "A plugin can access all your books and this computer. Only install plugins from sources you trust."},
    "uninstall.title": {"zh-CN": "卸载插件", "en-US": "Uninstall plugin"},
    "uninstall.body": {"zh-CN": "卸载 {id}？重启后删除插件的安装目录，配置与私有数据保留。确认后到重启之前不能撤回。", "en-US": "Uninstall {id}? Its install folder is removed after restart; its settings and private data are kept. This cannot be undone before the restart."},
    "dialog.cancel": {"zh-CN": "取消", "en-US": "Cancel"},
    "restart.now": {"zh-CN": "立即重启", "en-US": "Restart now"},
    "restart.restarting": {"zh-CN": "正在重启", "en-US": "Restarting"},
    "restart.unavailable": {"zh-CN": "现在不能重启，请手动重新启动 NeuroBook。", "en-US": "NeuroBook cannot restart right now. Restart it manually."},
    "restart.title": {"zh-CN": "立即重启", "en-US": "Restart now"},
    "restart.body": {"zh-CN": "这些工作正在进行，重启会中断它们。", "en-US": "These tasks are running and a restart will interrupt them."},
    "restart.confirm": {"zh-CN": "仍然重启", "en-US": "Restart anyway"},
    "restart.workChanged": {"zh-CN": "又有新的工作开始了，上面是最新的清单。", "en-US": "More work started in the meantime. The list above is up to date."},
    "restart.work.inProject": {"zh-CN": "{project}：{work}", "en-US": "{project}: {work}"},
    "restart.work.pluginUnknown": {"zh-CN": "{plugin} 的工作没有取到", "en-US": "Tasks of {plugin} could not be read"},
    "restart.work.projectUnknown": {"zh-CN": "项目“{project}”的工作没有取到", "en-US": "Tasks of project {project} could not be read"},
    "restart.work.unknown": {"zh-CN": "有些工作没有取到", "en-US": "Some tasks could not be read"},
    "errors.manifest-invalid": {"zh-CN": "插件的清单无效", "en-US": "The plugin manifest is invalid"},
    "errors.catalog-invalid": {"zh-CN": "插件的消息目录无效", "en-US": "The plugin's message catalogs are invalid"},
    "errors.incompatible-engine": {"zh-CN": "插件与当前版本的 NeuroBook 不兼容", "en-US": "The plugin is not compatible with this version of NeuroBook"},
    "errors.already-installed": {"zh-CN": "这个版本已经安装，或已在等待重启后切换", "en-US": "This version is already installed or waiting for the restart"},
    "errors.uninstall-pending": {"zh-CN": "插件正在卸载，重启后再操作", "en-US": "The plugin is being uninstalled; restart first"},
    "errors.path-rejected": {"zh-CN": "这个路径不能用", "en-US": "This path cannot be used"},
    "errors.entry-missing": {"zh-CN": "插件缺少入口文件", "en-US": "The plugin is missing entry files"},
    "errors.copy-failed": {"zh-CN": "复制插件文件失败", "en-US": "Copying the plugin files failed"},
    "errors.not-installed": {"zh-CN": "这个插件已经不在了", "en-US": "This plugin is no longer installed"},
    "errors.builtin-fixed": {"zh-CN": "内置插件不能这样操作", "en-US": "Built-in plugins cannot be changed"},
    "errors.registry-failed": {"zh-CN": "读写插件登记表失败", "en-US": "Reading or writing the plugin registry failed"},
    "errors.package-invalid": {"zh-CN": "插件包不合格", "en-US": "The plugin package is not valid"},
    "errors.plugin-banned": {"zh-CN": "这个版本已被市场封禁，不能安装", "en-US": "This version is banned by a market and cannot be installed"},
    "market.warning": {"zh-CN": "第三方市场里的插件没有经过 NeuroBook 审核，插件能访问你的全部作品和这台电脑。只添加你信任的市场。", "en-US": "Plugins from third-party marketplaces have not been reviewed by NeuroBook. A plugin can access all your books and this computer. Only add marketplaces you trust."},
    "banNotice.message": {"zh-CN": "{plugin} 已被 {market} 封禁：{reason}。下次启动起不再加载。", "en-US": "{plugin} was banned by {market}: {reason}. It will not load from the next start."},
    "banNotice.restart": {"zh-CN": "立即重启", "en-US": "Restart now"},
    "banNotice.openPage": {"zh-CN": "去插件页", "en-US": "Open the plugins page"},
};

/**
 * 数量键英文的单数形（`_one`）：旧英文不分单复数（`{count} items`），迁移时两形抄成一样；w00028 t03 审查第 9 条改成正确的
 * 单数，这里逐字列出。单复数写法本来就相同的键英文只写不带后缀的键，不在这里。
 */
const ENGLISH_ONE: Readonly<Record<string, string>> = {
    "status.problems_one": "{count} problem",
    "contrib.agentTools_one": "{count} Agent tool",
    "contrib.views_one": "{count} view",
    "contrib.skills_one": "{count} skill",
    "contrib.profiles_one": "{count} profile",
    "confirm.addedTools_one": "The new version adds {count} Agent tool.",
};

const CATALOGS = {"zh-CN": zhCN, "en-US": enUS} as const;

/** 复数形 `<键>_<类别>` 归到 `<键>`。 */
const baseKey = (key: string): string => key.replace(/_(?:zero|one|two|few|many|other)$/u, "");

const flatOf = (catalog: unknown): Record<string, string> => flattenCatalog(catalog as Parameters<typeof flattenCatalog>[0]) as Record<string, string>;

/** 一个基础键在目录里的全部复数形文字里出现过的占位符名。 */
function placeholdersOf(flat: Readonly<Record<string, string>>): Map<string, ReadonlySet<string>> {
    const found = new Map<string, Set<string>>();
    for (const [key, value] of Object.entries(flat)) {
        const names = found.get(baseKey(key)) ?? new Set<string>();
        for (const match of value.matchAll(/\{\{(\w+)/gu)) names.add(match[1]!);
        found.set(baseKey(key), names);
    }
    return found;
}

describe("nbook.plugins 的目录", () => {
    it("迁移时就有的键，文字与迁移前的字面量逐字相同（占位符从 {name} 换成 {{name}}）", () => {
        for (const [locale, catalog] of Object.entries(CATALOGS)) {
            const flat = flatOf(catalog);
            const bases = new Set(Object.keys(flat).map(baseKey));
            expect({locale, missing: Object.keys(LEGACY).filter((key) => !bases.has(key))}).toEqual({locale, missing: []});
            for (const [key, value] of Object.entries(flat)) {
                if (!Object.hasOwn(LEGACY, baseKey(key))) continue;
                const written = (locale === "en-US" ? ENGLISH_ONE[key] : undefined) ?? LEGACY[baseKey(key)]![locale as keyof typeof CATALOGS];
                const legacy = written.replace(/\{(\w+)\}/gu, "{{$1}}");
                expect({locale, key, value}).toEqual({locale, key, value: legacy});
            }
        }
    });

    it("中英两份目录的键一一对应，同一个键两种语言用同一组占位符", () => {
        const zh = flatOf(zhCN);
        const en = flatOf(enUS);
        expect([...new Set(Object.keys(en).map(baseKey))].sort()).toEqual([...new Set(Object.keys(zh).map(baseKey))].sort());
        const zhNames = placeholdersOf(zh);
        for (const [key, names] of placeholdersOf(en)) expect({key, names: [...names].sort()}).toEqual({key, names: [...zhNames.get(key)!].sort()});
    });

    it("数量键：英文成对写 _one 与 _other，中文写 _other 或不带后缀的键", () => {
        const zh = Object.keys(flatOf(zhCN));
        const en = Object.keys(flatOf(enUS));
        const plural = [...new Set(en.filter((key) => key !== baseKey(key)).map(baseKey))];
        expect(plural.length).toBeGreaterThan(0);
        for (const key of plural) {
            expect({key, forms: en.filter((candidate) => baseKey(candidate) === key).sort()}).toEqual({key, forms: [`${key}_one`, `${key}_other`]});
            expect({key, zh: zh.filter((candidate) => baseKey(candidate) === key).length}).toEqual({key, zh: 1});
        }
    });

    it("errors 下恰好是 nbook.plugins/registry 的全部业务失败码", () => {
        const codes = [...new Set([...Object.keys(installFailureDetails), ...Object.keys(manageFailureDetails)])].sort();
        expect(Object.keys(zhCN.errors).sort()).toEqual(codes);
    });
});
