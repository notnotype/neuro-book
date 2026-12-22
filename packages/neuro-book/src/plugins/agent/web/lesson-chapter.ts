/**
 * “学一遍”第一句带上的那一章（docs/specs/agent/conversation.md 输出 80 第 1 步）：活动标签是活页夹里的章节就用它，否则按活页夹列出的
 * 次序（服务端已按编排排好）取第一个有正文的。读不到也算没有；都没有交回 null，第一句改用自带样例。
 */
import type {FilesService} from "nbook/plugins/files/shared/contracts";

const BINDER = "project://manuscripts.binder";
/** 最多读这么多章找正文：开头几十章都是空的作品少见，不为它把整本读一遍。 */
const MAX_READS = 30;

export async function lessonChapter(input: {readonly active: string; readonly files: Pick<FilesService, "list" | "read">}): Promise<string | null> {
    if (input.active.startsWith(`${BINDER}/`) && input.active.endsWith(".md")) return input.active;
    const listed = await input.files.list(BINDER).catch(() => null);
    if (listed === null || !listed.ok) return null;
    const chapters = listed.value.entries.filter((entry) => entry.kind === "file" && entry.name.endsWith(".md")).slice(0, MAX_READS);
    for (const entry of chapters) {
        const address = `${BINDER}/${entry.name}`;
        const read = await input.files.read(address).catch(() => null);
        if (read?.ok === true && read.value.text.trim() !== "") return address;
    }
    return null;
}
