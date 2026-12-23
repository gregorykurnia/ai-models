import { randomUUID } from "node:crypto";
import { getEntries, getEvaluations } from "@/lib/data";
import { buildPlannerData } from "@/lib/suitability-data";
import { addRankedCounts } from "@/lib/saved-sharing";
import { adminDb } from "@/lib/admin";
import { calculateSuitability, suitabilityTaskSchema, type SuitabilityEntry } from "@/lib/suitability";
import { savedComparisonSchema, savedTaskSummarySchema, type SavedComparison, type SavedTaskSummary } from "@/lib/suitability-storage";
import { FieldValue, type DocumentSnapshot } from "firebase-admin/firestore";
import { masterIdentityKey } from "@/lib/master";
import { getIntelligenceIndexTaskCost, getIntelligenceIndexTaskCostCapturedAt } from "@/lib/intelligence-index-costs";
import { assertSharedTaskAcceptsWrites, isLiveSharedTask, isSharedTaskVersion, SHARED_TASK_DELETED_CODE, SharedTaskDeletedError } from "@/lib/suitability-task-deletion";
import { removeVersion } from "@/lib/suitability-shared-versions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const taskCollection = () => adminDb().collection("sharedSuitabilityTasks");

/** Null when stored rows are missing, which would otherwise change the ranking without a word. */
async function readComparison(snapshot: DocumentSnapshot): Promise<SavedComparison | null> {
  const data = snapshot.data()!;
  const activeVersion = data.active_version;
  if (typeof activeVersion !== "string") throw new Error("The saved task has no active data version.");
  const versionRef = snapshot.ref.collection("versions").doc(activeVersion);
  const [version, chunks] = await Promise.all([versionRef.get(), versionRef.collection("entryChunks").get()]);
  if (chunks.size !== version.get("chunk_count")) return null;
  const entries = chunks.docs.sort((a, b) => a.id.localeCompare(b.id))
    .flatMap(chunk => chunk.get("entries") as SuitabilityEntry[]);
  const comparison = savedComparisonSchema.parse({
    task: data.task,
    category_id: data.category_id ?? null,
    category_name: data.category_name ?? null,
    category_revision: data.category_revision ?? 0,
    evaluations: data.evaluations,
    entries,
    candidates: data.candidates,
    availableSnapshotIds: data.availableSnapshotIds,
  });
  let migrated = false;
  comparison.candidates = comparison.candidates.map(candidate => {
    const identity_key = candidate.identity_key ?? masterIdentityKey(candidate.provider, candidate.model);
    let intelligence_index_cost = candidate.intelligence_index_cost;
    if (intelligence_index_cost === undefined) {
      const cost = getIntelligenceIndexTaskCost(candidate.provider, candidate.model);
      intelligence_index_cost = cost ? { slug: cost.slug, cost_usd: cost.cost_usd, url: cost.url, captured_at: getIntelligenceIndexTaskCostCapturedAt() } : null;
      migrated = true;
    }
    if (!candidate.identity_key) migrated = true;
    return { ...candidate, identity_key, intelligence_index_cost };
  });
  if (migrated) {
    // Only on the version just read: a save that landed since has models of its own.
    try { await snapshot.ref.update({ candidates: comparison.candidates }, { lastUpdateTime: snapshot.updateTime! }); }
    catch { /* The next read fills them in. */ }
  }
  return comparison as SavedComparison;
}

export async function GET(request: Request) {
  try {
    const taskId = new URL(request.url).searchParams.get("taskId");
    if (taskId !== null) {
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(taskId)) return Response.json({ error: "The task ID is invalid." }, { status: 400 });
      let tried: unknown;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const snapshot = await taskCollection().doc(taskId).get();
        if (!snapshot.exists || !isLiveSharedTask(snapshot.data()))
          return Response.json({ error: "This shared task could not be found." }, { status: 404 });
        const comparison = await readComparison(snapshot);
        if (comparison) return Response.json(comparison, { headers: { "Cache-Control": "private, no-store" } });
        // A save that lands in between removes the version just read, so look again at the new one.
        if (snapshot.get("active_version") === tried) break;
        tried = snapshot.get("active_version");
      }
      return Response.json({ error: "Part of this saved comparison is missing from the database." }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
    }

    const snapshots = await taskCollection().get();
    const rows: { summary: SavedTaskSummary; candidates: unknown }[] = [];
    for (const snapshot of snapshots.docs) {
      const data = snapshot.data();
      if (!isLiveSharedTask(data)) continue;
      const task = suitabilityTaskSchema.parse(data.task);
      const summary = savedTaskSummarySchema.parse({
        task: {
          id: task.id,
          title: task.title,
          request: task.request,
          evaluation_weights: task.evaluation_weights,
          created_at: task.created_at,
          updated_at: task.updated_at,
          implementor_model_id: task.implementor_model_id ?? null,
          category_id: data.category_id ?? null,
          category_name: data.category_name ?? null,
          category_revision: data.category_revision ?? 0,
        },
        candidate_count: task.candidate_model_ids.length,
        evaluations: data.evaluations,
        preview: data.preview ?? null,
      });
      rows.push({ summary, candidates: data.candidates });
    }
    await addRankedCounts(rows, async () => {
      const evaluations = await getEvaluations({ allowFallback: false });
      return buildPlannerData(evaluations, (await Promise.all(evaluations.map(getEntries))).flat());
    });
    const tasks = rows.map(row => row.summary);
    tasks.sort((a, b) => b.task.updated_at.localeCompare(a.task.updated_at));
    return Response.json(tasks, { headers: { "Cache-Control": "private, no-store" } });
  } catch (cause) {
    const quotaExceeded=(cause as {code?:number}).code===8;
    return Response.json({ error: quotaExceeded
      ? "Firestore's read quota is exhausted. Shared saved tasks are temporarily unavailable until the quota resets or is increased."
      : "Saved tasks could not be loaded from the database." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  try {
    const input: unknown = await request.json();
    const parsed = savedComparisonSchema.safeParse(input);
    if (!parsed.success) return Response.json({ error: "The saved task data is invalid." }, { status: 400 });

    const comparison = parsed.data;
    const taskId = comparison.task.id;
    // The version this save replaces: null when there should be none, left out by callers that don't check.
    const expected = (input as { expected_updated_at?: unknown }).expected_updated_at;
    if (expected !== undefined && expected !== null && typeof expected !== "string")
      return Response.json({ error: "The saved task data is invalid." }, { status: 400 });
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(taskId))
      return Response.json({ error: "The task ID is invalid." }, { status: 400 });
    if (comparison.category_id && !/^[A-Za-z0-9_-]{1,128}$/.test(comparison.category_id))
      return Response.json({ error: "The category ID is invalid." }, { status: 400 });
    if (comparison.entries.length > 25_000 || comparison.candidates.length > 5_000
      || JSON.stringify(comparison).length > 4_000_000)
      return Response.json({ error: "This task is too large to sync." }, { status: 413 });

    const ref = taskCollection().doc(taskId);
    const version = randomUUID();
    const versionRef = ref.collection("versions").doc(version);
    const chunks: SuitabilityEntry[][] = [];
    for (let start = 0; start < comparison.entries.length; start += 200)
      chunks.push(comparison.entries.slice(start, start + 200));

    const calculated = calculateSuitability({
      evaluations: comparison.evaluations,
      entries: comparison.entries,
      weights: comparison.task.evaluation_weights,
      candidates: comparison.candidates.filter(candidate => comparison.task.candidate_model_ids.includes(candidate.model_id)),
      availableSnapshotIds: comparison.availableSnapshotIds,
    });
    const previewCandidate = (comparison.task.implementor_model_id
      ? calculated.find(candidate => candidate.model_id === comparison.task.implementor_model_id)
      : null) ?? calculated[0];
    const preview = previewCandidate ? {
      model_id: previewCandidate.model_id,
      model: previewCandidate.model,
      provider: previewCandidate.provider,
      score: previewCandidate.score,
      intelligence_index_cost: previewCandidate.intelligence_index_cost ?? null,
    } : null;

    await versionRef.set({ created_at: FieldValue.serverTimestamp(), chunk_count: chunks.length });
    for (let start = 0; start < chunks.length; start += 450) {
      const batch = adminDb().batch();
      chunks.slice(start, start + 450).forEach((entries, index) => {
        const chunkId = String(start + index).padStart(6, "0");
        batch.set(versionRef.collection("entryChunks").doc(chunkId), { entries });
      });
      await batch.commit();
    }

    let previousVersion: unknown;
    let savedCategoryRevision = 0;
    let savedCategoryName: string | null = null;
    try {
      await adminDb().runTransaction(async transaction => {
        const existing = await transaction.get(ref);
        const previousData = existing.data();
        assertSharedTaskAcceptsWrites(previousData);
        if (expected === null ? existing.exists : expected !== undefined && !isSharedTaskVersion(previousData, expected))
          throw new Error("This task changed while you were editing. Reload the comparison and try again.");
        const currentRevision = Number(previousData?.category_revision ?? 0);
        if (existing.exists && currentRevision !== Number(comparison.category_revision ?? 0))
          throw new Error("This task changed while you were editing. Reload the comparison and try again.");
        const categoryId = comparison.category_id ?? null;
        const categoryRef = categoryId ? adminDb().collection("sharedSuitabilityCategories").doc(categoryId) : null;
        let categoryName: string | null = null;
        if (categoryRef) {
          const category = await transaction.get(categoryRef);
          if (!category.exists || category.get("deleted") === true)
            throw new Error("This category is no longer available. Reload categories and choose again.");
          categoryName = String(category.get("name"));
        }
        previousVersion = previousData?.active_version;
        const nextRevision = currentRevision + (existing.exists && categoryId === (previousData?.category_id ?? null) ? 0 : 1);
        savedCategoryRevision = nextRevision;
        savedCategoryName = categoryName;
        transaction.set(ref, {
          task: comparison.task,
          category_id: categoryId,
          category_name: categoryName,
          category_revision: nextRevision,
          evaluations: comparison.evaluations,
          candidates: comparison.candidates,
          availableSnapshotIds: comparison.availableSnapshotIds,
          preview,
          active_version: version,
          saved_at: FieldValue.serverTimestamp(),
        });
      });
    } catch (cause) {
      try { await removeVersion(ref, version); } catch { /* An orphaned inactive version is safe and can be cleaned later. */ }
      throw cause;
    }

    if (typeof previousVersion === "string" && previousVersion !== version) {
      try { await removeVersion(ref, previousVersion); }
      catch (cleanupError) { console.error("Could not remove the replaced suitability task version", cleanupError); }
    }

    return Response.json({ taskId, category_revision: savedCategoryRevision, category_name: savedCategoryName }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (cause) {
    const quotaExceeded=(cause as {code?:number}).code===8;
    if (cause instanceof SharedTaskDeletedError)
      return Response.json({ error: cause.message, code: SHARED_TASK_DELETED_CODE }, { status: 409 });
    if (cause instanceof Error && /task changed while you were editing|category is no longer available/.test(cause.message))
      return Response.json({ error: cause.message }, { status: 409 });
    return Response.json({ error: quotaExceeded
      ? "Firestore's quota is exhausted. Your selections are still visible; shared saves can resume when the quota resets or is increased."
      : "Task could not be saved to the database. Check the server's Firebase configuration." }, { status: 503 });
  }
}
