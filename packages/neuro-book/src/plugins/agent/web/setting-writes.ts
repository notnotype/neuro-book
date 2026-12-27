/**
 * 一个设置项的写入队列。配置服务写成功才更新快照，同一拍里写两次读到的是同一份旧值，后写的会盖掉先写的：所以排成一个队，每次写都带上
 * 读到的值比较（`expect`）。
 */

export {createSettingWriter} from "../shared/permission-rules";
export type {SettingWriter} from "../shared/permission-rules";
