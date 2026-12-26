/**
 * 最近打开跟着文件走（docs/specs/workbench/editor.md 输出 31）：文件改名、移动后换成新地址，删掉的去掉，欢迎页不留打不开的条目。
 *
 * 只看作品与用户目录这两棵本地树：挂载方案（会话等）按挂载点订阅，为几条最近打开各开一条不值得，打不开时照旧报错。
 * 改名与移动有确切的事件，直接换地址。删除只当提示：别的编辑器原子保存也会先删后建，所以核对一次、确实不在才去掉。
 * 刚订上与补订时也核对：窗口关着的时候改掉、删掉的没有事件可等。核对失败（断线、作品打不开）时一条都不动，下次订上再来。
 */

import {watch} from "@vue/reactivity";

import type {FilesService, WatchMessage} from "nbook/plugins/files/shared/contracts";
import {parseFileAddress} from "nbook/plugins/files/shared/contracts";

import type {EditorRecentStore} from "./recent-record";

const SCHEMES = ["project", "user"] as const;

/** 返回停止函数（幂等）。 */
export function followRecent(store: EditorRecentStore, files: Pick<FilesService, "watch" | "identify">): () => void {
    const {recent} = store.state;
    let stopped = false;

    const ofScheme = (scheme: string): string[] => recent.display.addresses.filter((address) => {
        const parsed = parseFileAddress(address);
        return parsed.ok && parsed.address.kind === "local" && parsed.address.resource.scheme === scheme;
    });

    async function verify(scheme: string): Promise<void> {
        const addresses = ofScheme(scheme);
        if (addresses.length === 0) return;
        const result = await files.identify(addresses);
        if (stopped || !result.ok) return;
        const gone = addresses.filter((_, index) => {
            const item = result.value.items[index];
            return item !== undefined && "code" in item && item.code === "not-found";
        });
        if (gone.length > 0) store.actions.dropped(gone);
    }

    function onMessage(scheme: string, message: WatchMessage): void {
        if (message.kind === "ended") return;
        if (message.kind !== "batch") {
            void verify(scheme);
            return;
        }
        let deleted = false;
        for (const event of message.events) {
            if (event.type === "renamed") store.actions.moved(`${scheme}://${event.from}`, `${scheme}://${event.path}`);
            else if (event.type === "deleted") deleted = true;
        }
        if (deleted) void verify(scheme);
    }

    const releases = SCHEMES.map((scheme) => files.watch({kind: "local", scheme}, (message) => onMessage(scheme, message)));
    // 记录可能比订阅晚读完：读完时再核对一次。
    const stopReady = watch(() => recent.ready, (ready) => {
        if (ready) for (const scheme of SCHEMES) void verify(scheme);
    });

    return () => {
        if (stopped) return;
        stopped = true;
        stopReady();
        for (const release of releases) release();
    };
}
