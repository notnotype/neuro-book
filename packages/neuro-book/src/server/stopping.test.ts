/**
 * 停止的通知（docs/specs/runtime/server-host.md“停止的通知”）：每个监听者调一次，停止开始之后才登记的当场调用；监听者抛错记诊断，不影响
 * 别的监听者；入口停止时它的登记随之撤下。
 */

import {describe, expect, test} from "bun:test";

import type {DiagnosticInput} from "@notnotype/nb-runtime/diagnostics";
import type {ConsumerIdentity} from "@notnotype/nb-runtime/services";

import {createStoppingNotices} from "./stopping";

const consumer = (plugin: string): ConsumerIdentity => ({instanceId: "server", location: "server", client: null, plugin, entry: "server", generation: 1, via: null});

describe("停止的通知", () => {
    test("一个监听者抛错：记一条诊断，别的监听者照样收到；重复通知没有作用", () => {
        const reports: DiagnosticInput[] = [];
        const notices = createStoppingNotices((record) => void reports.push(record));
        const heard: string[] = [];
        notices.provision.facade(consumer("x.first")).onStopping(() => void heard.push("first"));
        notices.provision.facade(consumer("x.broken")).onStopping(() => {
            throw new Error("坏了");
        });
        notices.provision.facade(consumer("x.last")).onStopping(() => void heard.push("last"));

        notices.notify();
        notices.notify();
        expect(heard).toEqual(["first", "last"]);
        expect(reports).toEqual([expect.objectContaining({level: "warn", event: "runtime.stopping.listener-failed", source: {plugin: "x.broken"}})]);
    });

    test("停止开始之后才登记的当场调用；撤下的与入口已停止的不再收到", async () => {
        const notices = createStoppingNotices(() => undefined);
        const heard: string[] = [];
        const released = notices.provision.facade(consumer("x.released"));
        released.onStopping(() => void heard.push("released"))();
        const stoppedEntry = notices.provision.facade(consumer("x.stopped"));
        stoppedEntry.onStopping(() => void heard.push("stopped"));
        await notices.provision.release?.(stoppedEntry, consumer("x.stopped"));

        notices.notify();
        expect(heard).toEqual([]);
        notices.provision.facade(consumer("x.late")).onStopping(() => void heard.push("late"));
        expect(heard).toEqual(["late"]);
    });
});
