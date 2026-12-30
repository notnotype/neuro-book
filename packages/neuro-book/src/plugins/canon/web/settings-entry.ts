/**
 * `nbook.canon` 的设置页入口（docs/specs/canon/time.md 输入表）：设置窗口“作品”页里的“故事时间”。单独一个入口，第一次看到这一页时
 * 才激活，和读取层、侧栏视图没有关系。书籍信息窗口里也有“故事时间”一页，随页面激活：目录里要写着现在用哪份历法。
 */

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import {defineComponent, h} from "vue";
import type {PropType} from "vue";

import {PROJECTS_BOOK_PAGES_POINT} from "nbook/plugins/projects/shared/contracts";
import type {BookPageDeclaration, BookPageHost, BookPageImplementation} from "nbook/plugins/projects/shared/contracts";
import {displayLocale, SETTINGS_PAGES_POINT, settingsKey, settingsPageEvent} from "nbook/plugins/settings/shared/contracts";
import {windowTextKey, windowTextPort} from "nbook/shared/window-text";
import {settingsPage} from "nbook/ui/settings/settings-page";

import {canonClientKey} from "../shared/contracts";
import {canonSettings, STORY_TIME_SECTION, STORY_TIME_SECTION_DECLARATION} from "../shared/settings";
import {canonText} from "../shared/text";
import {createCalendarWorld} from "./calendar-world";
import {dayOneText, storyCalendar} from "./story-time";

export const canonSettingsEntry = defineEntry({
    id: "settings",
    location: "browser",
    dependencies: [{key: settingsKey}, {key: canonClientKey, required: false}],
    activationEvents: [settingsPageEvent(STORY_TIME_SECTION)],
    contributions: [{capability: SETTINGS_PAGES_POINT, id: STORY_TIME_SECTION, declaration: STORY_TIME_SECTION_DECLARATION}],
    activate: async (context) => {
        const settings = context.services.require(settingsKey);
        // 改历法时要看会影响哪几句话；世界连不上也能改，只是不算影响。
        const client = await context.services.resolve(canonClientKey);
        const world = client.status === "resolved" ? createCalendarWorld(client.instance.call) : null;
        return {contributions: {[SETTINGS_PAGES_POINT]: {
            [STORY_TIME_SECTION]: settingsPage(() => import("./components/settings/StoryTimePage.vue"), () => ({settings, world})),
        }}};
    },
});

export const STORY_TIME_BOOK_PAGE = "nbook.canon.book-time";
const BOOK_PAGE_DECLARATION: BookPageDeclaration = {title: canonText("bookTime.title"), icon: "i-lucide-calendar-days", group: "book", order: 10, listed: true};

export const canonBookPageEntry = defineEntry({
    id: "book-page",
    location: "browser",
    dependencies: [{key: settingsKey}, {key: canonClientKey, required: false}, {key: windowTextKey, required: false}],
    activationEvents: ["onStartup"],
    contributions: [{capability: PROJECTS_BOOK_PAGES_POINT, id: STORY_TIME_BOOK_PAGE, declaration: BOOK_PAGE_DECLARATION}],
    activate: async (context) => {
        const settings = context.services.require(settingsKey);
        const client = await context.services.resolve(canonClientKey);
        const world = client.status === "resolved" ? createCalendarWorld(client.instance.call) : null;
        const text = await windowTextPort(context.services, () => displayLocale(settings));
        const {calendar: calendarSetting, dayOne: dayOneSetting} = canonSettings.settings;
        const calendarName = (): string => {
            const calendar = storyCalendar(settings.get(calendarSetting));
            if (calendar.kind === "broken") return text.t(canonText("storyTime.calendarBroken"));
            return text.t(calendar.kind === "gregorian" ? canonText("storyTime.gregorian") : canonText("storyTime.ownCalendar", {months: calendar.calendar.months.length}));
        };
        const page: BookPageImplementation = {
            load: async () => {
                const BookTimePage = (await import("./components/settings/BookTimePage.vue")).default;
                return defineComponent({
                    name: "BookTimeHost",
                    props: {host: {type: Object as PropType<BookPageHost>, required: true}},
                    setup: (props) => () => h(BookTimePage, {host: props.host, settings, world}),
                });
            },
            summary: () => {
                const day = dayOneText(settings.get(dayOneSetting), storyCalendar(settings.get(calendarSetting)).calendar);
                const calendar = calendarName();
                return {badge: calendar, line: text.t(canonText("bookTime.line", {calendar, day: text.t(day === "" ? canonText("bookTime.lineNoDay") : canonText("bookTime.lineDay", {day}))}))};
            },
        };
        return {contributions: {[PROJECTS_BOOK_PAGES_POINT]: {[STORY_TIME_BOOK_PAGE]: page}}};
    },
});
