/**
 * `nbook.plugins` 的消息目录（docs/specs/ui/i18n.md 的“目录与键”）。
 *
 * 第一条防止迁移改错文字：`LEGACY` 是迁移前（提交 8dfda688b）代码里的双语字面量，按迁移后的键原样抄下，占位符还是旧的
 * `{name}` 写法。目录里的每个键都要在表里、表里的每个键都要在目录里，值换成 `{{name}}` 后逐字相同；数量键的各复数形都与
 * 旧文字相同，英文的单数形另列在 `ENGLISH_ONE`（三个数量键的英文复数形同时从 `(s)` 改成了正确的复数）。以后有意改文字时，
 * 同一次改动里同步改这张表；新加的键（例如立即重启的 `restart.*`）也照此补进来。`builtin.*`（内置插件的名称与说明）不在这张表里，它们的逐字对照在 `shared/builtin-names.test.ts`。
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
    "groups.thirdParty": {"zh-CN": "第三方插件", "en-US": "Third-party plugins"},
    "groups.builtin": {"zh-CN": "内置插件", "en-US": "Built-in plugins"},
    "groups.noThirdParty": {"zh-CN": "还没有安装第三方插件。", "en-US": "No third-party plugins installed."},
    "row.builtin": {"zh-CN": "内置", "en-US": "Built-in"},
    "row.toggle": {"zh-CN": "启用 {id}", "en-US": "Enable {id}"},
    "row.uninstall": {"zh-CN": "卸载", "en-US": "Uninstall"},
    "row.entryProblems": {"zh-CN": "{count} 个入口没有运行", "en-US": "{count} entry points not running"},
    "row.rejectedProblems": {"zh-CN": "{count} 项贡献被拒", "en-US": "{count} contributions rejected"},
    "row.catalogProblems": {"zh-CN": "{count} 种语言的文字没有取到", "en-US": "Text missing for {count} languages"},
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
    "install.dialogTitle": {"zh-CN": "安装插件", "en-US": "Install plugin"},
    "install.sourceLabel": {"zh-CN": "插件来源", "en-US": "Plugin source"},
    "install.sourcePlaceholder": {"zh-CN": "acme/nbook-tts、/path/to/plugin 或 git+https://…#v1", "en-US": "acme/nbook-tts, /path/to/plugin or git+https://…#v1"},
    "install.hint": {"zh-CN": "支持文件夹、.nbook.zip、owner/repo、GitHub 地址、git+https://…#v1；也可以把文件夹或插件包拖进页面。", "en-US": "Folders, .nbook.zip, owner/repo, GitHub addresses and git+https://…#v1 are supported. You can also drop a folder or plugin package onto the page."},
    "install.staging": {"zh-CN": "正在获取…", "en-US": "Fetching…"},
    "install.stagingStatus": {"zh-CN": "正在获取 {source}…", "en-US": "Fetching {source}…"},
    "install.cancelStage": {"zh-CN": "取消获取", "en-US": "Cancel fetch"},
    "rail.label": {"zh-CN": "插件", "en-US": "Plugins"},
    "rail.attention": {"zh-CN": "需处理", "en-US": "Needs attention"},
    "rail.install": {"zh-CN": "安装插件…", "en-US": "Install plugin…"},
    "rail.installShort": {"zh-CN": "安装", "en-US": "Install"},
    "rail.check": {"zh-CN": "检查更新", "en-US": "Check for updates"},
    "rail.checking": {"zh-CN": "正在检查…", "en-US": "Checking…"},
    "rail.updateAll": {"zh-CN": "全部更新", "en-US": "Update all"},
    "rail.updatingAll": {"zh-CN": "正在更新…", "en-US": "Updating…"},
    "rail.checkedAt": {"zh-CN": "上次检查：{time}", "en-US": "Last checked: {time}"},
    "rail.neverChecked": {"zh-CN": "还没检查过", "en-US": "Not checked yet"},
    "rail.picker": {"zh-CN": "选择插件", "en-US": "Choose a plugin"},
    "status.problems": {"zh-CN": "{count} 个问题", "en-US": "{count} problems"},
    "status.updatable": {"zh-CN": "可更新到 {version}", "en-US": "Update to {version} available"},
    "status.pinned": {"zh-CN": "已固定", "en-US": "Pinned"},
    "status.checkFailed": {"zh-CN": "检查失败", "en-US": "Check failed"},
    "status.incompatible": {"zh-CN": "需新版 NeuroBook", "en-US": "Needs newer NeuroBook"},
    "status.incompatibleLine": {"zh-CN": "{version} 要求更新的 NeuroBook", "en-US": "{version} requires a newer NeuroBook"},
    "status.disabled": {"zh-CN": "已禁用", "en-US": "Disabled"},
    "detail.moreLabel": {"zh-CN": "更多操作：{id}", "en-US": "More actions: {id}"},
    "detail.pin": {"zh-CN": "固定在此版本", "en-US": "Pin to this version"},
    "detail.unpin": {"zh-CN": "取消固定", "en-US": "Unpin"},
    "detail.sectionPending": {"zh-CN": "待生效", "en-US": "Pending restart"},
    "detail.sectionProblems": {"zh-CN": "问题", "en-US": "Problems"},
    "detail.sectionUpdate": {"zh-CN": "更新", "en-US": "Update"},
    "detail.sectionSource": {"zh-CN": "来源", "en-US": "Source"},
    "detail.sectionContributes": {"zh-CN": "贡献", "en-US": "Contributions"},
    "detail.latest": {"zh-CN": "最新兼容版本", "en-US": "Latest compatible"},
    "detail.updateRun": {"zh-CN": "更新", "en-US": "Update"},
    "detail.updating": {"zh-CN": "正在更新…", "en-US": "Updating…"},
    "detail.checkFailedLabel": {"zh-CN": "检查失败", "en-US": "Check failed"},
    "detail.retry": {"zh-CN": "重试", "en-US": "Retry"},
    "detail.compatLabel": {"zh-CN": "兼容状态", "en-US": "Compatibility"},
    "detail.installedFrom": {"zh-CN": "安装来源", "en-US": "Installed from"},
    "detail.repository": {"zh-CN": "代码仓库", "en-US": "Repository"},
    "detail.publisher": {"zh-CN": "发布者", "en-US": "Publisher"},
    "detail.pinLabel": {"zh-CN": "版本固定", "en-US": "Version pinning"},
    "detail.pinnedState": {"zh-CN": "已固定在此版本，不检查更新", "en-US": "Pinned to this version; not checked for updates"},
    "detail.unpinnedState": {"zh-CN": "未固定，跟随兼容更新", "en-US": "Not pinned; follows compatible updates"},
    "detail.localState": {"zh-CN": "本地来源，不参与检查更新", "en-US": "Local source; not checked for updates"},
    "detail.contributesLabel": {"zh-CN": "贡献摘要", "en-US": "Summary"},
    "detail.uninstalling": {"zh-CN": "已标记卸载，将在重启后删除安装目录。", "en-US": "Marked for uninstall; the install folder is removed after restart."},
    "origin.github": {"zh-CN": "GitHub {repo}，Release {tag}", "en-US": "GitHub {repo}, Release {tag}"},
    "origin.gitTag": {"zh-CN": "git {url}，标签 {ref}", "en-US": "git {url}, tag {ref}"},
    "origin.gitCommit": {"zh-CN": "git {url}，提交 {commit}", "en-US": "git {url}, commit {commit}"},
    "origin.market": {"zh-CN": "市场 {market}", "en-US": "Market {market}"},
    "origin.folder": {"zh-CN": "文件夹 {path}", "en-US": "Folder {path}"},
    "origin.package": {"zh-CN": "插件包 {path}", "en-US": "Plugin package {path}"},
    "origin.droppedFolder": {"zh-CN": "拖入的文件夹", "en-US": "Dropped folder"},
    "origin.droppedPackage": {"zh-CN": "拖入的插件包", "en-US": "Dropped plugin package"},
    "contrib.serverCode": {"zh-CN": "服务端代码", "en-US": "server code"},
    "contrib.browserCode": {"zh-CN": "浏览器代码", "en-US": "browser code"},
    "contrib.agentTools": {"zh-CN": "{count} 个 Agent 工具", "en-US": "{count} Agent tools"},
    "contrib.views": {"zh-CN": "{count} 个视图", "en-US": "{count} views"},
    "contrib.skills": {"zh-CN": "{count} 个 Skill", "en-US": "{count} skills"},
    "contrib.profiles": {"zh-CN": "{count} 个 Profile", "en-US": "{count} profiles"},
    "contrib.none": {"zh-CN": "仅声明配置", "en-US": "Declarations only"},
    "confirm.publisher": {"zh-CN": "发布者 {publisher}", "en-US": "Publisher {publisher}"},
    "confirm.originLabel": {"zh-CN": "来源", "en-US": "Source"},
    "confirm.repositoryLabel": {"zh-CN": "代码仓库", "en-US": "Repository"},
    "confirm.contributesLabel": {"zh-CN": "贡献", "en-US": "Contributions"},
    "confirm.sameContent": {"zh-CN": "暂存内容与已安装目录完全相同，确认后只更新来源记录与固定状态，不复制文件。", "en-US": "The fetched content is identical to the installed folder. Confirming only updates the source record and pinning; no files are copied."},
    "confirm.warningsLabel": {"zh-CN": "需要注意的变化", "en-US": "Changes to be aware of"},
    "confirm.originChanged": {"zh-CN": "来源已变化：原为{from}，现为{to}。", "en-US": "The source changed: it was {from}, now {to}."},
    "confirm.modified": {"zh-CN": "安装目录里的文件与安装时不同，继续安装会覆盖本地改动。", "en-US": "Files in the install folder differ from when it was installed. Continuing overwrites the local changes."},
    "confirm.repositoryChanged": {"zh-CN": "代码仓库地址与已安装版本不同。", "en-US": "The repository address differs from the installed version."},
    "confirm.addedServer": {"zh-CN": "新版本新增了服务端代码。", "en-US": "The new version adds server code."},
    "confirm.addedTools": {"zh-CN": "新版本新增了 {count} 个 Agent 工具。", "en-US": "The new version adds {count} Agent tools."},
    "updateAll.pauseRest": {"zh-CN": "升级后继续更新其余 {rest} 个；取消则停止", "en-US": "After upgrading, the other {rest} continue; cancel stops here"},
    "updateAll.pauseDoneRest": {"zh-CN": "已自动更新 {done} 个；升级后继续更新其余 {rest} 个", "en-US": "{done} updated automatically; after upgrading, the other {rest} continue"},
    "updateAll.pauseDoneOnly": {"zh-CN": "已自动更新 {done} 个；此插件需确认后升级", "en-US": "{done} updated automatically; this plugin needs your confirmation"},
    "updateAll.pauseNone": {"zh-CN": "此插件有需要留意的变化，确认后升级", "en-US": "This plugin has changes to review before upgrading"},
    "note.checked": {"zh-CN": "检查完成，{count} 个可更新", "en-US": "Check finished: {count} can be updated"},
    "note.checkedNone": {"zh-CN": "检查完成，都是最新兼容版本", "en-US": "Check finished: everything is up to date"},
    "note.updateAllDone": {"zh-CN": "已完成全部更新（共 {count} 个）", "en-US": "Update all finished: {count} updated"},
    "note.updateAllStopped": {"zh-CN": "已停止全部更新，其余 {count} 个保持原版本", "en-US": "Update all stopped; the other {count} keep their versions"},
    "note.updateAllStoppedNone": {"zh-CN": "已停止全部更新", "en-US": "Update all stopped"},
    "note.pinned": {"zh-CN": "已将 {name} 固定在 {version}", "en-US": "{name} is pinned to {version}"},
    "note.unpinned": {"zh-CN": "已取消固定 {name}", "en-US": "{name} is unpinned"},
    "note.sameContent": {"zh-CN": "已更新 {name} 的来源记录", "en-US": "Updated the source record of {name}"},
    "note.upToDate": {"zh-CN": "{name} 已是最新兼容版本", "en-US": "{name} is already up to date"},
    "stageErrors.source-invalid": {"zh-CN": "来源写法认不出，或地址不被允许", "en-US": "This source is not recognized, or the address is not allowed"},
    "stageErrors.source-not-found": {"zh-CN": "找不到这个仓库、Release、标签或包说明", "en-US": "The repository, release, tag or package description was not found"},
    "stageErrors.source-unreachable": {"zh-CN": "连不上来源：检查网络与代理，或配置下载镜像", "en-US": "Cannot reach the source. Check the network and proxy, or configure a mirror"},
    "stageErrors.rate-limited": {"zh-CN": "来源限流了请求，稍后再试", "en-US": "The source is rate limiting requests. Try again later"},
    "stageErrors.no-compatible-version": {"zh-CN": "没有当前 NeuroBook 能用的版本", "en-US": "No version works with this NeuroBook"},
    "stageErrors.checksum-mismatch": {"zh-CN": "下载的包与校验值不符，重试一次", "en-US": "The downloaded package does not match its checksum. Try again"},
    "stageErrors.git-unavailable": {"zh-CN": "本机没有 git", "en-US": "git is not installed on this machine"},
    "stageErrors.git-failed": {"zh-CN": "git 没有取到内容", "en-US": "git could not fetch the content"},
    "stageErrors.source-not-built": {"zh-CN": "所选版本里没有构建好的插件", "en-US": "The selected version has no built plugin"},
    "stageErrors.rateLimitedUntil": {"zh-CN": "来源限流了请求，{time} 后可再试", "en-US": "The source is rate limiting requests. Try again after {time}"},
    "updateErrors.unknown": {"zh-CN": "检查更新没有成功（{code}）", "en-US": "Checking for updates failed ({code})"},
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
};

/**
 * 数量键英文的单数形（`_one`）：旧英文不分单复数（`{count} items`），迁移时两形抄成一样；w00028 t03 审查第 9 条改成正确的
 * 单数，这里逐字列出。单复数写法本来就相同的键英文只写不带后缀的键，不在这里。
 */
const ENGLISH_ONE: Readonly<Record<string, string>> = {
    "row.entryProblems_one": "{count} entry point not running",
    "row.rejectedProblems_one": "{count} contribution rejected",
    "row.catalogProblems_one": "Text missing for {count} language",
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

describe("nbook.plugins 的目录", () => {
    it("每个键的文字与迁移前的字面量逐字相同（占位符从 {name} 换成 {{name}}），两边的键一一对应", () => {
        for (const [locale, catalog] of Object.entries(CATALOGS)) {
            const flat = Object.fromEntries(Object.entries(flattenCatalog(catalog)).filter(([key]) => !key.startsWith("builtin.")));
            expect({locale, keys: [...new Set(Object.keys(flat).map(baseKey))].sort()}).toEqual({locale, keys: Object.keys(LEGACY).sort()});
            for (const [key, value] of Object.entries(flat)) {
                const written = (locale === "en-US" ? ENGLISH_ONE[key] : undefined) ?? LEGACY[baseKey(key)]![locale as keyof typeof CATALOGS];
                const legacy = written.replace(/\{(\w+)\}/gu, "{{$1}}");
                expect({locale, key, value}).toEqual({locale, key, value: legacy});
            }
        }
    });

    it("数量键：中文有 _other，英文有 _one 与 _other", () => {
        const flatZh = Object.keys(flattenCatalog(zhCN));
        const flatEn = Object.keys(flattenCatalog(enUS));
        for (const key of ["row.entryProblems", "row.rejectedProblems", "row.catalogProblems"]) {
            expect(flatZh.filter((candidate) => baseKey(candidate) === key)).toEqual([`${key}_other`]);
            expect(flatEn.filter((candidate) => baseKey(candidate) === key)).toEqual([`${key}_one`, `${key}_other`]);
        }
    });

    it("errors 下恰好是 nbook.plugins/registry 的全部业务失败码", () => {
        const codes = [...new Set([...Object.keys(installFailureDetails), ...Object.keys(manageFailureDetails)])].sort();
        expect(Object.keys(zhCN.errors).sort()).toEqual(codes);
    });
});
