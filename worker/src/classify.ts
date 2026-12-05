// `POST /classify`, one labelling pass (M4). M4-1a's stub: M4-3 fills the body; the shapes are in shared/src/api.ts
// (`ClassifyResponse`) and worker/src/labeller.ts.
import type { ClassifyResponse } from "shared";
import type { AccountContext } from "./deps";
import { jsonResponse } from "./errors";

/** `POST /classify`. The stub labels nothing and answers that nothing is left to do. */
export async function handleClassify(_ctx: AccountContext): Promise<Response> {
  const body: ClassifyResponse = { handled: 0, remaining: 0, videos: [], next: { action: "finished" } };
  return jsonResponse(body);
}
