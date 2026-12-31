/**
 * 正文配色的读写口（docs/specs/workbench/prose-marks.md 输出 44）：编辑组标签条上的弹层与设置窗口的“正文配色”拿同一种口子、写同一组
 * 设置项。拖滑块、在取色框里拖动时先只在眼前变（`preview`），松手才写设置。
 */

import {computed, shallowRef} from "vue";

import type {SettingChange, SettingsService, SettingWriteResult} from "nbook/shared/settings";

import {DEFAULT_LOOK} from "../../../shared/mark-look";
import type {MarkLook} from "../../../shared/mark-look";
import {lookSettings, strengthOf} from "../../../shared/settings";

export type LookChange = Partial<MarkLook>;

export interface MarkLookPort {
    /** 此刻的外观，含还没写进设置的预览；读响应式。 */
    readonly current: () => MarkLook;
    /** 先给看，不写；`null` 是不看了。 */
    readonly preview: (change: LookChange | null) => void;
    /** 一次改动一起写：存成一套要同时改三项，写成一半会指着一套不存在的配色。 */
    readonly write: (change: LookChange) => Promise<SettingWriteResult>;
}

const {settings: items} = lookSettings;
const SETTING_OF = {
    method: items["marks.method"],
    scheme: items["marks.scheme"],
    tweaks: items["marks.colors"],
    own: items["marks.schemes"],
    speech: items["marks.ink"],
    name: items["marks.wash"],
    byKind: items["marks.byKind"],
    rest: items["marks.rest"],
} as const satisfies Record<keyof MarkLook, unknown>;

function sameChange(a: LookChange | null, b: LookChange): boolean {
    if (a === b) return true;
    if (a === null) return false;
    const keys = Object.keys(b) as Array<keyof MarkLook>;
    return Object.keys(a).length === keys.length && keys.every((key) => key in a && JSON.stringify(a[key]) === JSON.stringify(b[key]));
}

function matchesStored(change: LookChange, stored: MarkLook): boolean {
    const keys = Object.keys(change) as Array<keyof MarkLook>;
    return keys.length > 0 && keys.every((key) => JSON.stringify(change[key]) === JSON.stringify(stored[key]));
}

/** `settings` 为 null 是没有设置服务：按缺省画，改不了。 */
export function createMarkLookPort(settings: Pick<SettingsService, "get" | "updateAll"> | null): MarkLookPort {
    const draft = shallowRef<LookChange | null>(null);
    let writing = 0;
    const stored = computed((): MarkLook => {
        const read = <K extends keyof MarkLook>(key: K): unknown => (settings === null ? SETTING_OF[key].declaration.default : settings.get(SETTING_OF[key] as never));
        return {
            method: read("method") as MarkLook["method"],
            scheme: read("scheme") as string,
            tweaks: read("tweaks") as MarkLook["tweaks"],
            own: read("own") as MarkLook["own"],
            speech: strengthOf(read("speech") as number),
            name: strengthOf(read("name") as number),
            byKind: read("byKind") as boolean,
            rest: read("rest") as MarkLook["rest"],
        };
    });
    const current = computed((): MarkLook => ({...stored.value, ...draft.value}));
    return {
        current: () => current.value,
        preview: (change) => {
            if (change === null) {
                draft.value = null;
                return;
            }
            // 没有在途写入且预览值与已存设置一致时直接收掉草稿，避免拖回原位未发 valueCommit 时留下滞留预览。
            draft.value = writing === 0 && matchesStored(change, stored.value) ? null : change;
        },
        write: async (change) => {
            // 写完之前先按新的画，免得松手后闪回旧的；这期间又有新的预览时不收。
            draft.value = change;
            writing += 1;
            // 回到缺省的就从设置文件里拿掉，不把缺省值钉在作者的文件里。
            const changes = (Object.keys(change) as Array<keyof MarkLook>).map((key): SettingChange => ({setting: SETTING_OF[key] as SettingChange["setting"], value: JSON.stringify(change[key]) === JSON.stringify(DEFAULT_LOOK[key]) ? undefined : change[key]}));
            try {
                return settings === null ? {ok: false, code: "unavailable", detail: ""} : await settings.updateAll(changes, {layer: "user"});
            } finally {
                writing -= 1;
                // Reka 滑块用键盘调值时会先发 valueCommit（write）再同步发 update:modelValue（preview），
                // draft 会被换成同值的新对象；按值比较才能收掉，同时不误清拖动中途更新过的新预览。
                if (sameChange(draft.value, change)) draft.value = null;
            }
        },
    };
}
