import {forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY} from "d3-force";
import type {SimulationNodeDatum} from "d3-force";

type Particle = SimulationNodeDatum & {id: string};
self.onmessage = ({data}: MessageEvent<{ids: string[]; pairs: [string, string][]}>) => {
    const nodes: Particle[] = data.ids.map(id => ({id}));
    const links = data.pairs.map(([source, target]) => ({source, target}));
    // 离线求稳态；拖动画布和查看关系不触发重新求解。间距给中文标签留出呼吸空间。
    const dense = nodes.length >= 200;
    const sim = forceSimulation(nodes)
        .force("link", forceLink<Particle, typeof links[number]>(links).id(n => n.id).distance(dense ? 64 : 84))
        .force("charge", forceManyBody().strength(dense ? -140 : -210))
        .force("space", forceCollide(dense ? 14 : 20))
        .force("x", forceX().strength(0.032))
        .force("y", forceY().strength(0.032))
        .stop();
    const send = (done: boolean) => self.postMessage({done, nodes: nodes.map(n => ({id: n.id, x: n.x!, y: n.y!}))});
    const early = dense ? 16 : 0;
    if (early) { sim.tick(early); send(false); }
    sim.tick(160 - early);
    send(true);
};
