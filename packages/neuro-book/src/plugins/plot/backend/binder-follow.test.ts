/** 哪些文件变化算作者在资源管理器里动了章节文件，以及攒多久再送（`binder-follow.ts`）。 */

import {expect, test} from "bun:test";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";

import type {ChangesMessage} from "nbook/plugins/files/shared/contracts";

import type {BinderFileChange} from "./binder";
import {FOLLOW_DELAY_MS, followBinderFiles} from "./binder-follow";

type FileEvent = Extract<ChangesMessage, {kind: "batch"}>["events"][number];

function follow() {
    const clock = new ManualClock();
    const sent: Array<readonly BinderFileChange[]> = [];
    const stop = new AbortController();
    let push: (message: ChangesMessage) => void = () => undefined;
    followBinderFiles({
        changes: {subscribe: (_filter, listener) => {
            push = listener;
            return Promise.resolve({ok: true, value: {dispose: () => undefined}} as never);
        }},
        clock,
        manager: {followFiles: (changes) => {
            sent.push(changes);
            return Promise.resolve({ok: true, value: {changed: true}});
        }},
        signal: stop.signal,
        warn: () => undefined,
    });
    return {clock, sent, stop, events: (...events: FileEvent[]) => push({kind: "batch", events} as unknown as ChangesMessage)};
}

const created = (path: string, source: "user" | "agent" | "external"): FileEvent => ({type: "created", path, source: {kind: source}}) as unknown as FileEvent;
const renamed = (from: string, path: string): FileEvent => ({type: "renamed", from, path, source: {kind: "user"}}) as unknown as FileEvent;

test("只送作者自己在活页夹里做的新建、改名与移动，攒到安静下来一起送", () => {
    const fx = follow();
    fx.events(created("manuscripts.binder/a.md", "user"), created("manuscripts.binder/b.md", "agent"), created("manuscripts.binder/c.md", "external"), created("大纲.md", "user"));
    fx.clock.advance(FOLLOW_DELAY_MS - 1);
    expect(fx.sent).toEqual([]);
    fx.events(renamed("manuscripts.binder/a.md", "manuscripts.binder/卷/a.md"));
    fx.clock.advance(FOLLOW_DELAY_MS);
    expect(fx.sent).toEqual([[{path: "manuscripts.binder/a.md", from: null}, {path: "manuscripts.binder/卷/a.md", from: "manuscripts.binder/a.md"}]]);
});

test("项目关掉以后不再送", () => {
    const fx = follow();
    fx.events(created("manuscripts.binder/a.md", "user"));
    fx.stop.abort();
    fx.clock.advance(FOLLOW_DELAY_MS);
    expect(fx.sent).toEqual([]);
});
