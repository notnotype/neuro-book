import {bootCosmosWindow} from "./boot";

bootCosmosWindow().catch((error: unknown) => {
    // 缺 #app 时没有地方画错误页，只能进控制台。
    console.error(error);
});
