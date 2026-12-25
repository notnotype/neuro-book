/** 历法编辑向世界要的两样：写着的日期，与换上这份历法以后会怎样（docs/specs/canon/time.md 输出 24）。没有世界时编辑器照样能用，只是不算影响。 */

import type {PreviewTime, StoryChange} from "@notnotype/nb-canon/schema";
import type {Statement} from "@notnotype/nb-time";

import type {CanonClient, CanonResult} from "../shared/contracts";
import type {StoredTime, UsedDate} from "./calendar-draft";

export interface CalendarWorld {
    preview(stored: StoredTime): Promise<CanonResult<PreviewTime>>;
    dates(): Promise<readonly UsedDate[]>;
}

export function createCalendarWorld(call: CanonClient["call"]): CalendarWorld {
    return {
        preview: (stored) => call("previewTime", {calendar: stored.calendar, dayOne: stored.dayOne, fuzzy: stored.fuzzy, mode: "planned"}),
        dates: async () => {
            const found: UsedDate[] = [];
            let cursor: string | undefined;
            do {
                const page = await call("changes", {limit: 500, ...(cursor === undefined ? {} : {cursor})});
                if (!page.ok) return found;
                for (const {change} of page.value.items as readonly {readonly change: StoryChange}[]) {
                    if (change.status === "undone") continue;
                    for (const statement of (change.when ?? []) as readonly Statement[]) if (statement.kind === "date") found.push({change: change.id, text: change.text, statement});
                }
                cursor = page.value.cursor;
            } while (cursor !== undefined);
            return found;
        },
    };
}
