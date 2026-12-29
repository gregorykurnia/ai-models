import models from "../../workflows/models.json";
import { validateModelList } from "./workflows";

/** The models the owner uses. `scripts/pick-models.ts` ranks only these unless told otherwise. */
export const workflowModelList = validateModelList("workflows/models.json", models);
