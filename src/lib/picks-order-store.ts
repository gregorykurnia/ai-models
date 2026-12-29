import { adminDb } from "./admin";
import { picksOrderSchema } from "./picks-order";

const saved = () => adminDb().collection("sharedSuitabilityLayouts").doc("picks");
/** Without its database Firestore answers only after minutes. The page doesn't wait for that. */
const LIMIT_MS = 4000;

/** The saved order, empty when nothing was moved yet, or null when it can't be read now. */
export async function readPicksOrder(): Promise<string[] | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("The picks' order took too long to read.")), LIMIT_MS); });
    const snapshot = await Promise.race([saved().get(), late]);
    return snapshot.exists ? picksOrderSchema.parse(snapshot.data()).order : [];
  } catch (error) {
    console.warn("The picks' order couldn't be read", error);
    return null;
  } finally { clearTimeout(timer); }
}

export async function writePicksOrder(order: string[]) {
  await saved().set({ order, updated_at: new Date().toISOString() });
}
