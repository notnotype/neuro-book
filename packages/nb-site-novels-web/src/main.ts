import "./app.css";
import {createWebHistory} from "vue-router";

import {startNovelsSite} from "./site";

const target = document.getElementById("app");
if (target === null) throw new Error("index.html 里没有 #app");

startNovelsSite({
    target,
    window,
    fetch: globalThis.fetch.bind(globalThis),
    history: createWebHistory(),
    leave: (url) => window.location.assign(url),
});
