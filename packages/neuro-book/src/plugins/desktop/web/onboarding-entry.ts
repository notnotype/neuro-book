/**
 * `nbook.desktop` 里给首次引导收尾步交桌面几行的入口（docs/specs/onboarding/first-run.md“收尾”）：提供窗口服务
 * `desktopOnboardingKey`；浏览器里提供的是 `available: false` 的占位（服务键要求恒提供），引导的收尾步就没有这几行。引导本身（流程、记录、界面）在 `nbook.onboarding`。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";

import {projectsRemoteContract} from "nbook/plugins/projects/shared/contracts";
import {settingsKey} from "nbook/plugins/settings/shared/contracts";
import {windowDesktopKey} from "nbook/shared/host";

import {descriptor} from "../plugin";
import {desktopOnboardingKey} from "../shared/contracts";
import type {RevealOutcome} from "../shared/contracts";
import {createDesktopOnboarding, inertDesktopOnboarding} from "./onboarding-service";

export const onboardingEntry = defineEntry({
    id: "onboarding",
    location: "browser",
    activationEvents: ["onStartup"],
    dependencies: [{key: diagnosticsKey}, {key: settingsKey}, {key: windowDesktopKey, required: false}],
    provides: [desktopOnboardingKey],
    activate: async (context) => {
        const resolved = await context.services.resolve(windowDesktopKey);
        const desktop = resolved.status === "resolved" && resolved.instance.available ? resolved.instance : null;
        if (desktop === null) return {services: [provideService(desktopOnboardingKey, inertDesktopOnboarding())]};
        const diagnostics = context.services.require(diagnosticsKey);
        const projects = context.remote.use(projectsRemoteContract);
        const report = (event: string, message: string, data?: Readonly<Record<string, unknown>>): void => {
            diagnostics.record({level: "warn", event, message, ...(data === undefined ? {} : {data}), source: {plugin: descriptor.id}});
        };
        const service = createDesktopOnboarding({
            settings: context.services.require(settingsKey),
            desktop,
            library: async () => {
                const result = await projects.library({});
                if (result.ok) return result.value.path;
                report("desktop.onboarding.library-failed", `Reading the works folder failed: ${result.code}`);
                return null;
            },
            revealLibrary: async (): Promise<RevealOutcome> => {
                const result = await projects.revealLibrary({});
                if (result.ok) return "ok";
                const known: ReadonlyArray<RevealOutcome> = ["missing", "not-directory", "not-accessible", "no-desktop", "open-failed"];
                if (known.includes(result.code as RevealOutcome)) return result.code as RevealOutcome;
                report("desktop.onboarding.reveal-failed", `Opening the works folder failed: ${result.code}`);
                return "unavailable";
            },
            report,
        });
        context.scope.register({kind: "desktop-onboarding", label: `${descriptor.id} onboarding`, value: service, release: (value) => value.dispose()});
        return {services: [provideService(desktopOnboardingKey, service)]};
    },
});
