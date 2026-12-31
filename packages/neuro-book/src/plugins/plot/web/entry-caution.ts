/**
 * 一个人此刻最容易写错的一条知情（canon 的 `entryCautionsKey`，名字小卡片里的那一行）：信错了的排最前，写明他以为的；其次是明写了
 * 不知道的，再是有保密档、他没有知情记录的（作者界面同样写“不知道”，`degreeLabel`）。同一档取读取结果里的第一条。
 */

import type {EntryCaution, EntryCautionSource} from "nbook/plugins/canon/shared/contracts";

import type {AuthorKnowing} from "../core/author/knowing";
import {knowingTopic} from "../shared/note-marks";
import {plotText} from "../shared/text";
import type {PlotAuthorClient} from "./author";

export function cautionOf(person: string, knowing: {readonly secrets: readonly AuthorKnowing[]; readonly others: readonly AuthorKnowing[]}, nameOf: (point: string) => string | null): EntryCaution | null {
    const rows = [...knowing.secrets, ...knowing.others];
    const wrong = rows.find((row) => row.degree === "misbelieves" && (row.belief?.trim() ?? "") !== "");
    if (wrong !== undefined) return {label: plotText("caution.misbelieves"), text: wrong.belief!.trim(), topic: knowingTopic(person, wrong.point)};
    const unaware = rows.find((row) => row.degree === "unaware" && nameOf(row.point) !== null) ?? knowing.secrets.find((row) => row.degree === "none" && nameOf(row.point) !== null);
    return unaware === undefined ? null : {label: plotText("caution.unaware"), text: nameOf(unaware.point)!, topic: knowingTopic(person, unaware.point)};
}

export function entryCautionSource(client: Pick<PlotAuthorClient, "call">): EntryCautionSource {
    return {
        caution: async (person, position) => {
            const read = await client.call("person", {person, position, mode: "actual"});
            if (!read.ok) return null;
            const {names} = read.value;
            return cautionOf(person, read.value, (point) => (names[point] === undefined || names[point].deleted === true ? null : names[point].name));
        },
    };
}
