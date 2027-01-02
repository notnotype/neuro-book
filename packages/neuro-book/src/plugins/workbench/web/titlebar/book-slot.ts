/**
 * 标题栏的书（`workbench.titlebar-book`）的接收端：只采用恰好一条贡献，没有或多于一条时都不采用（多于一条记诊断），与无项目首页的裁决相同。
 */

import {shallowRef} from "@vue/reactivity";

import type {ContributionDeclarations, ContributionHandle, ContributionReceiver} from "@notnotype/nb-runtime/plugins";

import {WORKBENCH_TITLEBAR_BOOK_POINT} from "../../shared/titlebar-book";
import type {TitlebarBookDeclaration} from "../../shared/titlebar-book";
import type {TitlebarBook, TitlebarBookImplementation} from "../contracts";

export class TitlebarBookSlot {
    readonly #current = shallowRef<{readonly command: string; readonly handle: ContributionHandle<unknown, TitlebarBookImplementation>} | null>(null);
    readonly #declarations: ContributionDeclarations;
    readonly #report: (message: string) => void;

    constructor(declarations: ContributionDeclarations, report: (message: string) => void) {
        this.#declarations = declarations;
        this.#report = report;
    }

    /** 响应式读取；没有采用的贡献、或贡献方此刻没有书可说时为 null。 */
    read(): (TitlebarBook & {readonly command: string}) | null {
        const current = this.#current.value;
        if (current === null) return null;
        const book = current.handle.implementation().book();
        return book === null ? null : {...book, command: current.command};
    }

    receiver(): ContributionReceiver<unknown, TitlebarBookImplementation> {
        return {
            published: (handle) => {
                const declared = this.#declarations.list<TitlebarBookDeclaration>(WORKBENCH_TITLEBAR_BOOK_POINT);
                if (declared.length !== 1) {
                    this.#report(`标题栏的书有 ${String(declared.length)} 个声明，都不采用：${declared.map((entry) => entry.id).join("、")}`);
                    this.#current.value = null;
                    return;
                }
                this.#current.value = {command: declared[0]!.declaration.command, handle};
            },
            revoke: (handle) => {
                if (this.#current.value?.handle === handle) this.#current.value = null;
            },
        };
    }
}
