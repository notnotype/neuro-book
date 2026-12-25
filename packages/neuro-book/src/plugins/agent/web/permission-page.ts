/**
 * “动手前先问”页的包装（permissions.md 输出 22）：规则与“以后都允许”共用一个写入队列，作品的规则文件要向服务端读，这两样在这里做；
 * 别的设置项由页面里的行自己写。
 */

import {defineComponent, h, onMounted, shallowRef} from "vue";
import type {Component, PropType} from "vue";

import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {RemoteClient} from "@notnotype/nb-runtime/remote";
import {settingsFailureText} from "nbook/ui/settings/setting-text";
import type {TextResolver} from "nbook/shared/localized-text";
import type {SettingsService, SettingWriteResult} from "nbook/shared/settings";

import type {Rule} from "../shared/permissions";
import type {agentSessionsContract} from "../shared/remote";
import {agentSettings} from "../shared/settings";
import {agentText} from "../shared/text";
import type {RulesWriter} from "./permission-writes";

export function permissionsPage(component: Component, deps: {
    readonly settings: SettingsService;
    readonly remote: Pick<RemoteClient<typeof agentSessionsContract>, "projectPermissionRules">;
    /** 窗口绑定的作品；没有绑定时没有“这本书的规则”。 */
    readonly project: string | null;
    readonly text: TextResolver;
    readonly writer: RulesWriter;
    readonly report: (code: string, message: string) => void;
    /** 装着 Bot 插件时才有“每个 Bot 的档位”一行；渲染时现读，插件晚激活或停用都跟着变。 */
    readonly hasBots: () => boolean;
    readonly openBots: () => void;
    /** 在编辑区打开这本书的规则文件；交回打没打开。 */
    readonly openFile: (address: string) => Promise<boolean>;
}): Component {
    return defineComponent({
        name: "PermissionsSettingsPage",
        props: {context: {type: Object as PropType<SettingsPageContext>, required: true}},
        setup: (props) => {
            const projectRules = shallowRef<readonly Rule[] | "invalid" | "unavailable" | null>(null);
            // 写到一半时页面照着刚改的显示：配置服务写成功才更新快照，连点第二下要在第一下的结果上算。
            const editing = shallowRef<readonly Rule[] | null>(null);
            let writing = 0;
            onMounted(async () => {
                if (deps.project === null) return;
                const result = await deps.remote.projectPermissionRules({project: deps.project});
                if (result.ok) projectRules.value = result.value;
                else {
                    projectRules.value = "unavailable";
                    deps.report("project-rules-unavailable", result.code);
                }
            });
            const reportIfFailed = (result: SettingWriteResult): void => {
                if (result.ok) return;
                props.context.reportWriteFailure(deps.text.t(agentText("permissions.notSaved")), {reason: settingsFailureText(result.code, deps.text), detail: result.detail, uncertain: result.code === "unknown-outcome"});
            };
            const writeRules = (rules: Rule[]): void => {
                editing.value = rules;
                writing += 1;
                void deps.writer.replace(rules).then((result) => {
                    writing -= 1;
                    if (writing === 0) editing.value = null;
                    reportIfFailed(result);
                });
            };
            return () => h(component, {
                context: props.context,
                settings: deps.settings,
                rules: editing.value ?? deps.settings.get(agentSettings.settings.permissionRules),
                projectRules: projectRules.value,
                hasBots: deps.hasBots(),
                onChange: writeRules,
                onOpenBots: deps.openBots,
                // 文件在编辑区里，设置窗口盖着它：打开了就让开。
                onOpenProjectRules: () => {
                    if (deps.project !== null) void deps.openFile(`projects://${deps.project}/.nbook/permissions.json`).then((opened) => {
                        if (opened) props.context.leave();
                    });
                },
            });
        },
    });
}
