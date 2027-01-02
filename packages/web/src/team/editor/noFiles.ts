import { toast } from "../../ui/Toast.js";
import type { Pictures } from "./types";

const REFUSAL = "A project keeps no files. Add the picture to a task or a document.";

export const NO_FILES: Pictures = {
  keep: () => Promise.reject(new Error(REFUSAL)),
  rest: () => toast("error", REFUSAL),
};
