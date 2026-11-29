import {describe, expect, it} from "bun:test";

import {smokeTelemetryProblem} from "./telemetry";

describe("桌面冒烟启动时查遥测关没关", () => {
    it("NBOOK_TELEMETRY 按应用的读法是 off（不分大小写、去掉首尾空白）：放行", () => {
        for (const value of ["off", " Off ", "OFF"]) expect(smokeTelemetryProblem({NBOOK_TELEMETRY: value})).toBeNull();
    });

    it("没设或设成别的值：报出要在作业级设、本机怎么设", () => {
        for (const env of [{}, {NBOOK_TELEMETRY: "on"}, {NBOOK_TELEMETRY: ""}, {NBOOK_TELEMETRY: "0"}]) {
            const problem = smokeTelemetryProblem(env);
            expect(problem).toContain('作业级 env 里写 NBOOK_TELEMETRY: "off"');
            expect(problem).toContain('$env:NBOOK_TELEMETRY = "off"');
            expect(problem).toContain("命令前加 NBOOK_TELEMETRY=off");
        }
    });
});
