import { picksOrderSchema } from "@/lib/picks-order";
import { writePicksOrder } from "@/lib/picks-order-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Keeps the order of the Picks page, for everyone. The last change wins. */
export async function PUT(request: Request) {
  const parsed = picksOrderSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "This isn't an order of picks." }, { status: 400 });
  try {
    await writePicksOrder([...new Set(parsed.data.order)]);
    return Response.json({ saved: true });
  } catch (error) {
    console.warn("The picks' order couldn't be saved", error);
    return Response.json({ error: "The order couldn't be saved." }, { status: 503 });
  }
}
