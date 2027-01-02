/**
 * 交来的正文标记（docs/specs/workbench/prose-marks.md）：接收 `markdown.annotations`，核对开关那个设置项，按先后排好。
 *
 * 开关存不存在、是不是布尔，声明登记时查不到（贡献的接受与否不能随别处的登记变），所以在交付时查；对不上的不列出来，只记诊断。
 */

import {shallowRef} from "vue";
import type {InjectionKey, Ref, ShallowRef} from "vue";

import type {ContributionDeclarations, ContributionHandle, ContributionReceiver} from "@notnotype/nb-runtime/plugins";

import {SETTINGS_POINT} from "nbook/shared/settings";
import type {SettingDeclaration, SettingDefinition} from "nbook/shared/settings";

import type {AnnotationDeclaration} from "../../../shared/annotations";
import type {AnnotationProvider} from "../../contracts";
import type {CardPlace} from "./card-place";
import type {MarkLookPort} from "./look-port";

/** 一次交付得到一个新对象：插件停用再启用、重新加载之后，拿着旧对象的会话认得出这是另一份。 */
export interface ActiveAnnotation {
    readonly id: string;
    readonly declaration: AnnotationDeclaration;
    readonly setting: SettingDefinition<boolean>;
    /** 现取：撤回以后再取会抛。 */
    provider(): AnnotationProvider;
}

/** 控件要的几样：有哪些标记、设置里的开关与配色、怎么记诊断、怎么去设置窗口。由插件入口建好，没有注入时（Lab、组件测试）正文没有标记。 */
export interface AnnotationHost {
    readonly kinds: Readonly<Ref<ReadonlyArray<ActiveAnnotation>>>;
    /** 设置里的总开关；读响应式。 */
    readonly enabled: () => boolean;
    readonly kindEnabled: (kind: ActiveAnnotation) => boolean;
    /** 在设置里打开这一类（总开关关着时连总开关一起）。写不进时为 false。 */
    readonly enableKind: (kind: ActiveAnnotation | null) => Promise<boolean>;
    /** 在设置里关掉这一类。写不进时为 false；贡献方没有给关掉的办法时为 null。 */
    readonly disableKind: (kind: ActiveAnnotation) => Promise<boolean | null>;
    /** 正文上画不画批注（设置）；读响应式。 */
    readonly comments: () => boolean;
    readonly showComments: (shown: boolean) => Promise<boolean>;
    /** 画法、配色与浓淡。 */
    readonly look: MarkLookPort;
    readonly openSettings: () => void;
    /** 打开设置里的“正文配色”。 */
    readonly openPalette: () => void;
    readonly execute: (command: string, args?: Record<string, unknown>) => void;
    /** 小卡片出现的位置。 */
    readonly cardPlace: () => CardPlace;
    readonly report: AnnotationReport;
}

export type AnnotationReport = (kind: string, code: string, message: string, error?: unknown) => void;

export const annotationHostKey: InjectionKey<AnnotationHost> = Symbol("nbook.markdown/annotations");

type Handle = ContributionHandle<AnnotationDeclaration, AnnotationProvider>;

export class AnnotationCatalog {
    readonly #declarations: ContributionDeclarations;
    readonly #report: AnnotationReport;
    readonly #delivered = new Map<string, {readonly handle: Handle; readonly kind: ActiveAnnotation}>();
    readonly #kinds: ShallowRef<ReadonlyArray<ActiveAnnotation>> = shallowRef([]);

    constructor(declarations: ContributionDeclarations, report: AnnotationReport) {
        this.#declarations = declarations;
        this.#report = report;
    }

    /** 按 `order`、再按 id 的码元顺序。 */
    get kinds(): Readonly<ShallowRef<ReadonlyArray<ActiveAnnotation>>> {
        return this.#kinds;
    }

    receiver(): ContributionReceiver<AnnotationDeclaration, AnnotationProvider> {
        return {
            published: (handle) => {
                const setting = this.#settingOf(handle);
                if (setting === null) {
                    this.#report(handle.id, "setting-missing", `正文标记 ${handle.id} 的开关 ${handle.declaration.setting} 不是这个插件声明的布尔设置项，不生效`);
                    return;
                }
                this.#delivered.set(handle.id, {handle, kind: {id: handle.id, declaration: handle.declaration, setting, provider: () => handle.implementation()}});
                this.#refresh();
            },
            // 重新启用之后旧句柄迟到的撤回不算。
            revoke: (handle) => {
                if (this.#delivered.get(handle.id)?.handle !== handle) return;
                this.#delivered.delete(handle.id);
                this.#refresh();
            },
        };
    }

    #settingOf(handle: Handle): SettingDefinition<boolean> | null {
        const key = handle.declaration.setting;
        const found = this.#declarations.get<SettingDeclaration>(SETTINGS_POINT, key);
        if (found === null || found.plugin !== handle.plugin || (found.declaration.schema as {readonly type?: unknown}).type !== "boolean") return null;
        return {key, declaration: found.declaration, contribution: {capability: SETTINGS_POINT, id: key, declaration: found.declaration}};
    }

    #refresh(): void {
        this.#kinds.value = [...this.#delivered.values()].map(({kind}) => kind)
            .sort((a, b) => a.declaration.order - b.declaration.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    }
}
