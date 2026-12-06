export type Point = {x:number; y:number};
type Particle = Point & {origin:Point; vx:number; vy:number; parent?:Particle; nx:number; ny:number; depth:number};

/** 每个点由上一层的实际位移牵引，大图也只积分手边这部分。环路通过首次到达的边传力。 */
export function createNodePull(id:string, layout:ReadonlyMap<string,Point>, adjacent:ReadonlyMap<string,ReadonlySet<string>>) {
    const particles = new Map<string,Particle>();
    const origin = layout.get(id)!;
    particles.set(id,{...origin,origin,vx:0,vy:0,nx:0,ny:0,depth:0});
    const queue = [id];
    for (let i=0; i<queue.length && particles.size<96; i++) {
        const parent = particles.get(queue[i])!;
        if (parent.depth >= 3) continue;
        const neighbours = [...adjacent.get(queue[i]) ?? []].filter(key => !particles.has(key) && layout.has(key));
        const distance = (key:string) => Math.hypot(layout.get(key)!.x-parent.x,layout.get(key)!.y-parent.y);
        neighbours.sort((a,b) => distance(a)-distance(b));
        for (const key of neighbours) {
            const origin = layout.get(key)!, length = distance(key) || 1;
            particles.set(key,{...origin,origin,parent,depth:parent.depth+1,vx:0,vy:0,nx:(origin.x-parent.x)/length,ny:(origin.y-parent.y)/length});
            queue.push(key);
            if (particles.size===96) break;
        }
    }
    let delta:Point = {x:0,y:0}, held = true;
    function move(to:Point) {
        const node = particles.get(id)!;
        delta = {x:to.x-node.origin.x,y:to.y-node.origin.y};
        node.x = to.x;
        node.y = to.y;
    }
    function release() {
        held = false;
        // 松手后本点留在落点附近；只回收一小段位移，长距离拖动也不会弹回起点。
        const length = Math.hypot(delta.x,delta.y);
        const keep = 1-Math.min(.12,10/Math.max(1,length));
        delta = {x:delta.x*keep,y:delta.y*keep};
    }
    function step(elapsed:number, instant:boolean) {
        // 用小时间步推进阻尼弹簧，触控板高刷新率和后台恢复时均能收敛。
        const seconds = Math.min(elapsed,40)/1000;
        const steps = Math.max(1,Math.ceil(seconds*120)), dt = seconds/steps;
        let moving = false;
        for (const [key,p] of particles) {
            if (held && key === id) continue;
            // 沿连线方向的牵引略强于侧向。下一跳读取上一跳的弹簧位置，自然滞后。
            const dx = p.parent ? p.parent.x-p.parent.origin.x : delta.x;
            const dy = p.parent ? p.parent.y-p.parent.origin.y : delta.y;
            const along = dx*p.nx+dy*p.ny;
            const x = p.origin.x+(p.parent ? dx*.43+along*p.nx*.19 : dx);
            const y = p.origin.y+(p.parent ? dy*.43+along*p.ny*.19 : dy);
            for (let i=0;i<steps && !instant;i++) {
                p.vx += ((x-p.x)*230-p.vx*22)*dt;
                p.vy += ((y-p.y)*230-p.vy*22)*dt;
                p.x += p.vx*dt; p.y += p.vy*dt;
            }
            if (!instant && (Math.hypot(p.x-x,p.y-y)>.05 || Math.hypot(p.vx,p.vy)>.5)) moving = true;
            else { p.x=x; p.y=y; p.vx=0; p.vy=0; }
        }
        return moving;
    }
    return {particles,move,release,step};
}
