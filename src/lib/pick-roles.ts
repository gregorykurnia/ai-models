import type { PickModel, PickTask } from "./picks";

/** A task's models in the order the page shows them, each with its role. */
export function pickRoles({ pick, alternative, partner, checker }: Pick<PickTask, "pick" | "alternative" | "partner" | "checker">): { role: string; model: PickModel }[] {
  return [{ role: partner ? "Main" : "Pick", model: pick }, { role: "Alternative", model: alternative }, { role: "Partner", model: partner }, { role: "Checker", model: checker }]
    .flatMap(({ role, model }) => model ? [{ role, model }] : []);
}
