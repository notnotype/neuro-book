/**
 * 原型夹具专用的翻译端口与草稿设置项声明（只留在 w00053-t11 目录内，不修改正式 feedback 插件合同）。
 */
import {Type} from "typebox";
import {defineComponent, h, type Component, type PropType} from "vue";

import {feedbackCatalogs} from "nbook/plugins/feedback/web/text";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import type {DisplayLocale} from "nbook/shared/localized-text";
import {defineSettings} from "nbook/shared/settings";
import {provideHostText} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import type {LabSceneInput} from "../../scene-kit";
import type {FeedbackLocale} from "./model";

export const DRAFT_FEEDBACK_PLUGIN = "nbook.feedback.draft.w00053";

export const draftFeedbackSettings = defineSettings(DRAFT_FEEDBACK_PLUGIN, {
    issueReports: {
        schema: Type.Union([Type.Literal("unasked"), Type.Literal("auto"), Type.Literal("never")]),
        default: "unasked",
        layers: ["user"],
        section: "nbook.feedback",
    },
    invites: {
        schema: Type.Boolean(),
        default: true,
        layers: ["user"],
        section: "nbook.feedback",
    },
});

const draftCatalogs = {
    "zh-CN": {
        settings: {
            issueReports: {title: "把 Agent 遇到的问题发给开发者"},
            invites: {title: "邀请我参加问卷"},
        },
    },
    "en-US": {
        settings: {
            issueReports: {title: "Send issues the agent runs into"},
            invites: {title: "Invite me to surveys"},
        },
    },
} as const;

export function localeFromScene(scene: string): FeedbackLocale {
    return /(?:^|-)english$/u.test(scene) ? "en-US" : "zh-CN";
}

export function withDraftFeedbackText(fixture: Component): Component {
    return defineComponent({
        name: "DraftFeedbackTextHost",
        props: {
            scene: {type: String, required: true},
            input: {type: Object as PropType<LabSceneInput>, default: undefined},
        },
        setup(props) {
            const locale: DisplayLocale = localeFromScene(props.scene);
            const engine = createHostTextEngine({locale});
            engine.register("nbook.settings", settingsCatalogs.catalogs, settingsCatalogs.source);
            engine.register("nbook.feedback", feedbackCatalogs.catalogs, feedbackCatalogs.source);
            engine.register(DRAFT_FEEDBACK_PLUGIN, draftCatalogs, "zh-CN");
            provideHostText(engine.port);
            return () => h(fixture, {scene: props.scene, input: props.input});
        },
    });
}
