import {expect,test} from "bun:test";
import {comparisonLayers,comparisonPaths} from "./comparison-layers";

test("相距四跳的起点经过唯一共用事件，无关联起点保留为独立节点", () => {
    const near = new Map(Object.entries({
        a:["p"], p:["a","event"], event:["p","q","note"], q:["event","b"], b:["q"], note:["event"], solo:[],
    }).map(([id,ids]) => [id,new Set(ids)]));
    const roots = ["a","b","solo"], paths = comparisonPaths(roots,near);
    expect(comparisonLayers(roots,paths,near,new Set())).toEqual([["a","solo"],["p"],["event"],["q"],["b"]]);
    expect(comparisonLayers(roots,paths,near,new Set(["event"])).flat().sort()).toEqual(["a","b","event","note","p","q","solo"]);
});
