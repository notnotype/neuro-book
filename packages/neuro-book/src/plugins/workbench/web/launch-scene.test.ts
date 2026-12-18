import {describe, expect, it} from "bun:test";

import {AGENT_SCENE_ID, CANON_SCENE_ID, WRITING_SCENE_ID} from "../shared/scenes";
import {launchSceneOf, withoutLaunchScene} from "./launch-scene";

describe("启动场景的地址参数", () => {
    it("三个名字对应三个内置场景，没有参数或名字不认识时为 null", () => {
        expect(launchSceneOf("http://x/?project=a&scene=writing")).toBe(WRITING_SCENE_ID);
        expect(launchSceneOf("http://x/?project=a&scene=world")).toBe(CANON_SCENE_ID);
        expect(launchSceneOf("http://x/?project=a&scene=agent")).toBe(AGENT_SCENE_ID);
        expect(launchSceneOf("http://x/?project=a")).toBeNull();
        expect(launchSceneOf("http://x/?project=a&scene=nbook.scene.writing")).toBeNull();
        expect(launchSceneOf("http://x/?project=a&scene=toString")).toBeNull();
    });

    it("去掉参数后项目与其余参数原样保留", () => {
        expect(withoutLaunchScene("http://x/?project=a&scene=world&open=p")).toBe("http://x/?project=a&open=p");
        expect(withoutLaunchScene("http://x/?project=a&scene=bogus")).toBe("http://x/?project=a");
    });
});
