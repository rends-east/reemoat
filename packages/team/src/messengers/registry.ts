import { dingtalk } from "./dingtalk.js";
import { lark } from "./lark.js";
import { slack } from "./slack.js";
import { telegram } from "./telegram.js";
import { wecom } from "./wecom.js";
import { weixin } from "./weixin.js";
import type { Adapter } from "./types.js";

export const ADAPTERS = new Map<string, Adapter>([telegram, slack, lark, wecom, weixin, dingtalk].map((one) => [one.kind, one]));
