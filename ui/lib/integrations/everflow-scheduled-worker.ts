import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { TraceKitSessionContext } from "@/lib/identity/persistent-types";
import {
  SupabaseCommerceControlRepository,
  CommercePersistenceError,
  commercePersistenceRequest,
} from "@/lib/commerce/supabase-control-repository";
import {
  decodeCommerceCredentialKey,
  decryptCommerceCredential,
} from "@/lib/commerce/credential-crypto";
import { syncEverflowScheduledConversionPage } from "./everflow-scheduled-conversion-page";
import {
  captureEverflowConversionBaseline,
  finalizeEverflowConversionRunMetrics,
  mergeEverflowSyncRunMetadata,
} from "./everflow-conversion-run-metrics";
import {
  captureEverflowFinancialBaseline,
  persistEverflowEventReversalHistory,
} from "./everflow-event-reversals";
import { projectEverflowFinancialEffects } from "./everflow-financial-projection";
import {
  everflowIncrementalWindow,
  loadEverflowIncrementalState,
  markEverflowIncrementalAttempt,
  markEverflowIncrementalChunkSuccess,
  markEverflowIncrementalFailure,
} from "./everflow-incremental";
import { EverflowHealthError } from "./everflow-client";
import {
  EVERFLOW_CLICK_DATABASE_TIMEOUT_MS,
  EverflowClickDatabaseError,
  fetchEverflowClickStream,
  persistEverflowClicks,
} from "./everflow-clicks";
import {
  createEverflowSchedulerRuntime,
  ingestEverflowClickWindow,
  runWithinEverflowSchedulerDeadline,
  EverflowClickAdaptiveError,
  type EverflowClickRuntime,
  type EverflowClickSplitTelemetry,
} from "./everflow-click-window";
import {
  everflowClickIncrementalWindow,
  loadEverflowClickIncrementalState,
  markEverflowClickAdaptiveCheckpoint,
  markEverflowClickIncrementalAttempt,
  markEverflowClickIncrementalChunkSuccess,
  markEverflowClickIncrementalFailure,
  markEverflowClickSubwindowSuccess,
} from "./everflow-click-incremental";

type ScheduleRow = {
  id: string;
  account_id: string;
  organization_id: string;
  connection_id: string;
  provider_account_id: string;
  resource: string;
  enabled: boolean;
  activation_state: string;
  next_overlap_at: string | null;
  last_enqueued_at: string | null;
  updated_at: string;
  sync_frequency: string | null;
  lease_owner?: string | null;
  lease_expires_at?: string | null;
  lease_heartbeat_at?: string | null;
};

type SchedulerScope = {
  accountId: string;
  organizationId: string;
  connectionId: string;
  providerAccountId: string;
  now?: Date;
  runtime?: EverflowClickRuntime;
};

type EverflowNetworkMetadata = {
  timezoneId?: number | null;
};

type ClickFailureStage = "provider_read" | "persistence" | "state_commit";

type ClickFailureDiagnostic = {
  stage: ClickFailureStage;
  errorCode: string;
  httpStatus: number | null;
  retryable: boolean | null;
  summary: string;
  splitCount?: number;
  providerRequestCount?: number;
  smallestIntervalSeconds?: number;
  stoppingReason?: string;
  resumeFrom?: string;
  resumeTo?: string;
};

const schedulerSession = {} as TraceKitSessionContext;
const repo = new SupabaseCommerceControlRepository();
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function classifyClickFailure(
  error: unknown,
  stage: ClickFailureStage,
): ClickFailureDiagnostic {
  const split =
    error && typeof error === "object" && "telemetry" in error
      ? (error as { telemetry?: EverflowClickSplitTelemetry }).telemetry
      : undefined;
  const resume =
    error && typeof error === "object" && "resumeInterval" in error
      ? (error as { resumeInterval?: { from: string; to: string } })
          .resumeInterval
      : undefined;
  const extra = {
    ...(split
      ? {
          splitCount: split.splitCount,
          providerRequestCount: split.providerRequestCount,
          smallestIntervalSeconds: split.smallestIntervalSeconds,
          stoppingReason: split.stoppingReason,
        }
      : {}),
    ...(resume ? { resumeFrom: resume.from, resumeTo: resume.to } : {}),
  };
  if (error instanceof EverflowClickAdaptiveError) {
    return {
      stage,
      errorCode: error.code,
      httpStatus: error.httpStatus,
      retryable: error.retryable,
      summary: error.message,
      ...extra,
    };
  }
  if (error instanceof EverflowClickDatabaseError)
    return {
      stage,
      errorCode: error.code,
      httpStatus: error.httpStatus,
      retryable: error.retryable,
      summary: error.message,
      ...extra,
    };
  if (error instanceof EverflowHealthError) {
    return {
      stage,
      errorCode:
        error.code === "everflow_timeout"
          ? "everflow_click_provider_timeout"
          : error.code === "everflow_invalid_response"
            ? "everflow_click_invalid_response"
            : "everflow_click_provider_http_error",
      httpStatus: error.httpStatus,
      retryable: error.retryable,
      summary: error.message,
      ...extra,
    };
  }
  if (error instanceof Error && error.name === "AbortError") {
    return {
      stage,
      errorCode: "everflow_click_provider_timeout",
      httpStatus: 504,
      retryable: true,
      summary: "Everflow click ingestion exceeded the request timeout.",
      ...extra,
    };
  }
  return {
    stage,
    errorCode: `everflow_click_${stage}_failed`,
    httpStatus: null,
    retryable: null,
    summary: `Everflow click ingestion failed during ${stage}.`,
    ...extra,
  };
}

class EverflowScheduledClickFailure extends Error {
  constructor(readonly diagnostic: ClickFailureDiagnostic) {
    super("Everflow scheduled click sync failed.");
    this.name = "EverflowScheduledClickFailure";
  }
}

function credentialKey() {
  const id = process.env.COMMERCE_CREDENTIALS_KEY_ID;
  const version = Number(
    process.env.COMMERCE_CREDENTIALS_ENCRYPTION_VERSION || "1",
  );
  if (!id || !Number.isInteger(version) || version < 1)
    throw new Error("Commerce credential encryption is unavailable.");
  return {
    bytes: decodeCommerceCredentialKey(
      process.env.COMMERCE_CREDENTIALS_ENC_KEY,
    ),
    id,
    version,
  };
}

function servicePlane(scope: SchedulerScope) {
  const key = credentialKey();
  const connection = async (id: string) => {
    if (id !== scope.connectionId)
      throw new Error("Everflow scheduler scope mismatch.");
    const row = await repo.connectionById(id);
    if (
      !row ||
      row.organizationId !== scope.organizationId ||
      row.provider !== "everflow" ||
      row.status !== "connected"
    )
      throw new Error("Everflow connection is unavailable.");
    return row;
  };
  return {
    async getConnection(_s: TraceKitSessionContext, id: string) {
      return connection(id);
    },
    async listProviderAccounts(_s: TraceKitSessionContext, id: string) {
      await connection(id);
      return repo.listProviderAccounts(id, scope.organizationId);
    },
    async resolveCredentialForExecution(
      _s: TraceKitSessionContext,
      id: string,
    ) {
      await connection(id);
      const value = await repo.activeCredential(id, scope.organizationId);
      if (!value?.encrypted || value.revokedAt)
        throw new Error("The commerce credential is unavailable.");
      return decryptCommerceCredential(value.encrypted, key.bytes);
    },
    async createSyncRun(
      _s: TraceKitSessionContext,
      id: string,
      providerAccountId: string,
      mode: string,
      syncType: string,
    ) {
      await connection(id);
      if (providerAccountId !== scope.providerAccountId)
        throw new Error("Everflow scheduler provider account mismatch.");
      return repo.createSyncRun({
        organizationId: scope.organizationId,
        connectionId: id,
        providerAccountId,
        syncType,
        mode,
        leaseOwner: null,
        leaseExpiresAt: null,
      });
    },
    async claimSyncRun(
      _s: TraceKitSessionContext,
      id: string,
      runId: string,
      owner: string,
      leaseSeconds: number,
    ) {
      await connection(id);
      return repo.claimSyncRun({
        runId,
        organizationId: scope.organizationId,
        connectionId: id,
        owner,
        leaseSeconds,
      });
    },
    async heartbeatSyncRun(
      _s: TraceKitSessionContext,
      id: string,
      runId: string,
      owner: string,
      leaseSeconds: number,
    ) {
      return repo.heartbeatSyncRun({
        runId,
        organizationId: scope.organizationId,
        connectionId: id,
        owner,
        leaseSeconds,
      });
    },
    async completeSyncRun(
      _s: TraceKitSessionContext,
      id: string,
      runId: string,
      owner: string,
      withWarnings = false,
    ) {
      return repo.transitionSyncRun({
        runId,
        organizationId: scope.organizationId,
        connectionId: id,
        owner,
        transition: withWarnings ? "completed_with_warnings" : "completed",
      });
    },
    async failSyncRun(
      _s: TraceKitSessionContext,
      id: string,
      runId: string,
      owner: string,
      errorCode: string,
      safeSummary: string,
    ) {
      return repo.transitionSyncRun({
        runId,
        organizationId: scope.organizationId,
        connectionId: id,
        owner,
        transition: "failed",
        errorCode,
        errorSummary: safeSummary.slice(0, 500),
      });
    },
    async beginCheckpoint(
      _s: TraceKitSessionContext,
      id: string,
      input: Record<string, unknown>,
    ) {
      await connection(id);
      return repo.beginCheckpoint({
        ...input,
        organizationId: scope.organizationId,
        connectionId: id,
      } as never);
    },
    async completeCheckpoint(
      _s: TraceKitSessionContext,
      id: string,
      checkpointId: string,
      pageFingerprint: string,
    ) {
      return repo.updateCheckpoint(checkpointId, scope.organizationId, id, {
        state: "completed",
        pageFingerprint,
      });
    },
    async failCheckpoint(
      _s: TraceKitSessionContext,
      id: string,
      checkpointId: string,
      retryCount: number,
    ) {
      return repo.updateCheckpoint(checkpointId, scope.organizationId, id, {
        state: "failed",
        retryCount,
      });
    },
    async resolveSourceMapping(
      _s: TraceKitSessionContext,
      id: string,
      providerAccountId: string,
      sourceObjectType: string,
      sourceObjectId: string,
    ) {
      await connection(id);
      return repo.sourceMapping(
        id,
        providerAccountId,
        sourceObjectType,
        sourceObjectId,
      );
    },
    async createOrObserveSourceMapping(
      _s: TraceKitSessionContext,
      id: string,
      input: Record<string, unknown>,
    ) {
      await connection(id);
      const canonicalType = String(input.canonicalObjectType || ""),
        canonicalId = String(input.canonicalObjectId || "");
      if (
        !(await repo.canonicalTargetExists(
          scope.organizationId,
          canonicalType,
          canonicalId,
        ))
      )
        throw new Error("Canonical mapping target is unavailable.");
      return repo.upsertSourceMapping({
        ...input,
        organizationId: scope.organizationId,
        connectionId: id,
      } as never);
    },
  };
}

async function persistedCount(connectionId: string) {
  const size = 1000;
  let offset = 0,
    total = 0;
  while (true) {
    const rows = await commercePersistenceRequest(
      `everflow_conversion_events?connection_id=eq.${encodeURIComponent(connectionId)}&ingestion_method=eq.api&select=id&order=id.asc&limit=${size}&offset=${offset}`,
    );
    total += rows.length;
    if (rows.length < size) return total;
    offset += size;
  }
}

async function everflowClickExecutionContext(scope: SchedulerScope) {
  const connection = await repo.connectionById(scope.connectionId);
  if (
    !connection ||
    connection.organizationId !== scope.organizationId ||
    connection.provider !== "everflow" ||
    connection.status !== "connected"
  ) {
    throw new Error("Everflow connection is unavailable.");
  }
  const metadata = (connection.capabilities?.everflowNetwork ||
    {}) as EverflowNetworkMetadata;
  const timezoneId = Number(metadata.timezoneId);
  if (!Number.isInteger(timezoneId) || timezoneId <= 0)
    throw new Error("Everflow network timezone is unavailable.");
  const credential = await repo.activeCredential(
    scope.connectionId,
    scope.organizationId,
  );
  if (!credential?.encrypted || credential.revokedAt)
    throw new Error("The commerce credential is unavailable.");
  return {
    apiKey: await decryptCommerceCredential(
      credential.encrypted,
      credentialKey().bytes,
    ),
    timezoneId,
  };
}

export async function runEverflowScheduledClickChunk(scope: SchedulerScope) {
  if (
    ![
      scope.accountId,
      scope.organizationId,
      scope.connectionId,
      scope.providerAccountId,
    ].every((value) => uuid.test(value))
  )
    throw new Error("Everflow click scheduler scope is invalid.");
  const now = scope.now || new Date();
  const state = await loadEverflowClickIncrementalState(scope);
  const window = everflowClickIncrementalWindow({
    now,
    lastSuccessfulAt: state.lastSuccessfulAt,
    boundary: state.boundary,
  });
  await markEverflowClickIncrementalAttempt({
    ...scope,
    attemptedAt: now.toISOString(),
    window,
  });
  let stage: ClickFailureStage = "provider_read";
  try {
    const execution = await everflowClickExecutionContext(scope);
    stage = "provider_read";
    let persistedCount = 0,
      acceptedCount = 0;
    const runtime = scope.runtime || createEverflowSchedulerRuntime();
    const canFinishClickWork = () =>
      runtime.deadlineAtMs - runtime.nowMs() >
      EVERFLOW_CLICK_DATABASE_TIMEOUT_MS + 5_000;
    const ingestion = await ingestEverflowClickWindow({
      interval: { from: window.from, to: window.to },
      runtime,
      checkpointInterval: async (interval, splitTelemetry) => {
        stage = "state_commit";
        await markEverflowClickAdaptiveCheckpoint({
          ...scope,
          interval,
          targetTo: window.targetTo,
          overlapDays: window.overlapDays,
          bootstrap: window.bootstrap,
          telemetry: splitTelemetry,
          updatedAt: new Date().toISOString(),
        });
        stage = "provider_read";
      },
      fetchInterval: (interval) =>
        fetchEverflowClickStream({
          apiKey: execution.apiKey,
          ...interval,
          timezoneId: execution.timezoneId,
          canContinue: canFinishClickWork,
        }),
      persistCompleteInterval: async (interval, clicks, splitTelemetry) => {
        stage = "persistence";
        const persisted = await persistEverflowClicks({
          ...scope,
          clicks,
          observedAt: new Date().toISOString(),
          canContinue: canFinishClickWork,
        });
        persistedCount += persisted.persisted;
        if (!persisted.complete) return { runtimeExhausted: true as const };
        acceptedCount += clicks.length;
        stage = "state_commit";
        await markEverflowClickSubwindowSuccess({
          ...scope,
          completedAt: new Date().toISOString(),
          to: interval.to,
          parentTo: window.to,
          targetTo: window.targetTo,
          overlapDays: window.overlapDays,
          bootstrap: window.bootstrap,
          seen: acceptedCount,
          splitCount: splitTelemetry.splitCount,
          providerRequestCount: splitTelemetry.providerRequestCount,
          smallestIntervalSeconds: splitTelemetry.smallestIntervalSeconds,
        });
        stage = "provider_read";
      },
    });
    if (ingestion.status === "partial")
      return {
        ok: true,
        status: "partial" as const,
        stoppingReason: ingestion.telemetry.stoppingReason,
        window,
        progress: {
          windowComplete: false,
          nextFrom: ingestion.telemetry.currentSubwindowFrom,
        },
        seen: ingestion.seen,
        persisted: persistedCount,
        timezoneId: execution.timezoneId,
        adaptiveSplit: ingestion.telemetry,
      };
    const completedAt = new Date().toISOString();
    stage = "state_commit";
    const progress = await markEverflowClickIncrementalChunkSuccess({
      ...scope,
      completedAt,
      from: window.from,
      to: window.to,
      targetTo: window.targetTo,
      overlapDays: window.overlapDays,
      bootstrap: window.bootstrap,
      seen: ingestion.seen,
      splitCount: ingestion.telemetry.splitCount,
      providerRequestCount: ingestion.telemetry.providerRequestCount,
      smallestIntervalSeconds: ingestion.telemetry.smallestIntervalSeconds,
    });
    return {
      ok: true,
      status: "complete" as const,
      window,
      progress,
      seen: ingestion.seen,
      persisted: persistedCount,
      timezoneId: execution.timezoneId,
      adaptiveSplit: ingestion.telemetry,
    };
  } catch (error) {
    const diagnostic = classifyClickFailure(error, stage);
    await markEverflowClickIncrementalFailure({
      ...scope,
      failedAt: new Date().toISOString(),
      warningCode: "everflow_scheduled_click_sync_failed",
      targetTo: window.targetTo,
      overlapDays: window.overlapDays,
      bootstrap: window.bootstrap,
      ...diagnostic,
    }).catch(() => undefined);
    throw new EverflowScheduledClickFailure(diagnostic);
  }
}

export async function runEverflowScheduledChunk(scope: SchedulerScope) {
  if (
    ![
      scope.accountId,
      scope.organizationId,
      scope.connectionId,
      scope.providerAccountId,
    ].every((value) => uuid.test(value))
  )
    throw new Error("Everflow scheduler scope is invalid.");
  const now = scope.now || new Date();
  const state = await loadEverflowIncrementalState(scope);
  const window = everflowIncrementalWindow({
    now,
    lastSuccessfulAt: state.lastSuccessfulAt,
    boundary: state.boundary,
  });
  await markEverflowIncrementalAttempt({
    ...scope,
    attemptedAt: now.toISOString(),
    window,
  });
  let stage = "baseline";
  try {
    const beforeCount = await persistedCount(scope.connectionId);
    const baseline = await captureEverflowConversionBaseline(
      scope.connectionId,
    );
    const financialBaseline = await captureEverflowFinancialBaseline(
      scope.connectionId,
    );
    stage = "provider_sync";
    const result = await syncEverflowScheduledConversionPage({
      plane: servicePlane(scope) as never,
      session: schedulerSession,
      organizationId: scope.organizationId,
      connectionId: scope.connectionId,
      from: window.from,
      to: window.to,
      page: window.page,
    });
    stage = "run_metrics";
    const afterCount = await persistedCount(scope.connectionId);
    await commercePersistenceRequest(
      `commerce_sync_runs?id=eq.${encodeURIComponent(result.syncRunId)}&organization_id=eq.${encodeURIComponent(scope.organizationId)}&connection_id=eq.${encodeURIComponent(scope.connectionId)}`,
      {
        method: "PATCH",
        body: JSON.stringify({
          pages_completed: 1,
          records_seen: result.seen,
          provider_request_count: 1,
          stopping_reason: result.sourceComplete
            ? "source_window_complete"
            : "page_chunk_complete",
        }),
      },
    );
    const changeMetrics = await finalizeEverflowConversionRunMetrics({
      connectionId: scope.connectionId,
      syncRunId: result.syncRunId,
      baseline,
    });
    if (changeMetrics.created !== Math.max(0, afterCount - beforeCount))
      throw new Error("Everflow conversion change metrics were inconsistent.");
    stage = "state_history";
    const eventEffects = await persistEverflowEventReversalHistory({
      organizationId: scope.organizationId,
      connectionId: scope.connectionId,
      syncRunId: result.syncRunId,
      providerAccountId: result.providerAccountId,
      baseline: financialBaseline,
    });
    stage = "financial_projection";
    const financialProjection = await projectEverflowFinancialEffects({
      organizationId: scope.organizationId,
      connectionId: scope.connectionId,
      syncRunId: result.syncRunId,
    });

    let clickSync: Awaited<
      ReturnType<typeof runEverflowScheduledClickChunk>
    > | null = null;
    let clickSyncFailed = false;
    let clickFailure: ClickFailureDiagnostic | null = null;
    try {
      clickSync = await runEverflowScheduledClickChunk(scope);
    } catch (error) {
      clickSyncFailed = true;
      clickFailure =
        error instanceof EverflowScheduledClickFailure
          ? error.diagnostic
          : classifyClickFailure(error, "provider_read");
    }

    stage = "classification_metadata";
    await mergeEverflowSyncRunMetadata({
      connectionId: scope.connectionId,
      syncRunId: result.syncRunId,
      values: {
        linkage: result.linkage,
        financialProjection,
        boundedScheduler: {
          page: result.page,
          nextPage: result.nextPage,
          sourceComplete: result.sourceComplete,
        },
        clickSync: clickSync
          ? {
              status: clickSync.status === "partial" ? "partial" : "completed",
              stoppingReason:
                clickSync.status === "partial"
                  ? clickSync.stoppingReason
                  : undefined,
              seen: clickSync.seen,
              persisted: clickSync.persisted,
              window: clickSync.window,
              windowComplete: clickSync.progress.windowComplete,
              timezoneId: clickSync.timezoneId,
              adaptiveSplit: clickSync.adaptiveSplit,
            }
          : {
              status: "failed",
              warningCode: "everflow_scheduled_click_sync_failed",
              clickFailureCode: clickFailure?.errorCode,
              clickFailureStage: clickFailure?.stage,
              clickFailureRetryable: clickFailure?.retryable,
              clickFailureHttpStatus: clickFailure?.httpStatus,
            },
      },
    });
    stage = "cursor_commit";
    const completedAt = new Date().toISOString();
    const progress = await markEverflowIncrementalChunkSuccess({
      ...scope,
      completedAt,
      syncRunId: result.syncRunId,
      from: window.from,
      to: window.to,
      targetTo: window.targetTo,
      overlapDays: window.overlapDays,
      bootstrap: window.bootstrap,
      seen: result.seen,
      sourceComplete: result.sourceComplete,
      nextPage: result.nextPage,
    });
    return {
      ok: true,
      window,
      progress,
      result,
      changeMetrics,
      eventEffects,
      financialProjection,
      clickSync,
      clickSyncFailed,
    };
  } catch (error) {
    await markEverflowIncrementalFailure({
      ...scope,
      failedAt: new Date().toISOString(),
      warningCode: `everflow_scheduled_${stage}_failed`,
    }).catch(() => undefined);
    throw error;
  }
}

export async function ensureEverflowConversionSchedules(connectionId?: string) {
  if (connectionId && !uuid.test(connectionId))
    throw new Error("Everflow scheduler connection scope is invalid.");
  await commercePersistenceRequest("rpc/ensure_everflow_conversion_schedules", {
    method: "POST",
    body: JSON.stringify({ p_connection_id: connectionId || null }),
  });
}

export async function dueEverflowSchedules(
  now = new Date(),
  connectionId?: string,
): Promise<ScheduleRow[]> {
  const filter = connectionId
    ? `&connection_id=eq.${encodeURIComponent(connectionId)}`
    : "";
  return (await commercePersistenceRequest(
    `commerce_sync_schedules?resource=eq.everflow_conversions&enabled=eq.true&activation_state=eq.enabled&sync_frequency=neq.manual&next_overlap_at=not.is.null&next_overlap_at=lte.${encodeURIComponent(now.toISOString())}${filter}&select=id,account_id,organization_id,connection_id,provider_account_id,resource,enabled,activation_state,next_overlap_at,last_enqueued_at,updated_at,sync_frequency,lease_owner,lease_expires_at,lease_heartbeat_at&order=next_overlap_at.asc&limit=10`,
  )) as unknown as ScheduleRow[];
}

async function claimSchedule(schedule: ScheduleRow, now: Date) {
  const leaseOwner = `everflow-scheduler:${randomUUID()}`;
  const rows = await commercePersistenceRequest(
    "rpc/claim_everflow_conversion_schedule",
    {
      method: "POST",
      body: JSON.stringify({
        p_schedule_id: schedule.id,
        p_now: now.toISOString(),
        p_lease_owner: leaseOwner,
        p_lease_seconds: 1200,
      }),
    },
  );
  if (!rows[0]) return null;
  return { schedule: rows[0] as unknown as ScheduleRow, leaseOwner };
}

async function finishSchedule(
  scheduleId: string,
  leaseOwner: string,
  outcome: "completed" | "incomplete" | "failed",
  now = new Date(),
) {
  const rows = await commercePersistenceRequest(
    "rpc/finish_everflow_conversion_schedule",
    {
      method: "POST",
      body: JSON.stringify({
        p_schedule_id: scheduleId,
        p_lease_owner: leaseOwner,
        p_now: now.toISOString(),
        p_outcome: outcome,
      }),
    },
  );
  return Boolean(rows[0]);
}

export async function runQueuedHistoricalImport(runtime:EverflowClickRuntime){
  const rows=await commercePersistenceRequest("accufy_historical_import_candidates_v1?sync_type=eq.everflow_conversions_historical&status=in.(queued,running)&select=id,organization_id,connection_id,provider_account_id,status,lease_expires_at,metadata,execution_account:commerce_provider_accounts!commerce_sync_runs_provider_account_fk!inner(execution_connection:commerce_provider_connections!commerce_provider_accounts_connection_fk!inner(status))&execution_account.execution_connection.status=in.(draft,connected,degraded)&order=heartbeat_at.asc.nullsfirst,created_at.asc&limit=5") as Record<string,any>[];
  const candidate=rows.find(row=>row.status==="queued"||(row.status==="running"&&row.lease_expires_at&&Date.parse(String(row.lease_expires_at))<Date.now())); if(!candidate)return null; if(candidate.status==="running"){const metadata=candidate.metadata||{};if(!metadata.from||!metadata.to){await commercePersistenceRequest(`commerce_sync_runs?id=eq.${encodeURIComponent(String(candidate.id))}`,{method:"PATCH",body:JSON.stringify({status:"failed",lease_owner:null,lease_expires_at:null,last_error_code:"everflow_historical_import_interrupted",last_error_summary:"Historical import worker stopped before completion and the expired run has no resumable date-range metadata.",updated_at:new Date().toISOString()})});return{runId:candidate.id,status:"failed",error:"Expired historical run could not be resumed safely."};}}
  const owner=`everflow-historical:${randomUUID()}`,repo=new SupabaseCommerceControlRepository();
  const claimed=await repo.claimSyncRun({runId:String(candidate.id),organizationId:String(candidate.organization_id),connectionId:String(candidate.connection_id),owner,leaseSeconds:240}); if(!claimed)return{runId:candidate.id,status:"claim_lost"};
  const metadata=candidate.metadata||{},from=String(metadata.from||""),to=String(metadata.to||"");
  try{
    const connections=await commercePersistenceRequest(`commerce_provider_connections?id=eq.${encodeURIComponent(String(candidate.connection_id))}&organization_id=eq.${encodeURIComponent(String(candidate.organization_id))}&provider=eq.everflow&select=status,capabilities&limit=1`) as Record<string,any>[];
    if(!connections[0]||connections[0].status==="disabled"||connections[0].status==="revoked")throw new Error("Provider connection execution is disabled.");
    const credentials=await commercePersistenceRequest(`commerce_provider_credentials?connection_id=eq.${encodeURIComponent(String(candidate.connection_id))}&organization_id=eq.${encodeURIComponent(String(candidate.organization_id))}&credential_type=eq.api_key&revoked_at=is.null&select=secret_iv,secret_ciphertext,encryption_key_id,encryption_version&limit=1`) as Record<string,any>[];
    const credential=credentials[0]; if(!credential)throw new Error("The Everflow credential is unavailable.");
    const keyId=String(process.env.COMMERCE_CREDENTIALS_KEY_ID||""),version=Number(process.env.COMMERCE_CREDENTIALS_ENCRYPTION_VERSION||"1"); if(!keyId)throw new Error("Commerce credential encryption is unavailable.");
    const encrypted={keyId:String(credential.encryption_key_id),encryptionVersion:Number(credential.encryption_version),iv:Uint8Array.from(Buffer.from(String(credential.secret_iv).replace(/^\\x/,""),"hex")),ciphertext:Uint8Array.from(Buffer.from(String(credential.secret_ciphertext).replace(/^\\x/,""),"hex"))};
    const apiKey=await decryptCommerceCredential(encrypted,decodeCommerceCredentialKey(process.env.COMMERCE_CREDENTIALS_ENC_KEY));
    const network=(connections[0].capabilities?.everflowNetwork||{}) as Record<string,any>;
    const timezoneId=Number(network.timezoneId),currencyId=String(network.currencyId||""); if(!Number.isInteger(timezoneId)||!currencyId)throw new Error("Everflow reporting metadata is unavailable. Re-verify the connection.");
    const { listEverflowConversionsPage,persistEverflowConversions }=await import("./everflow-conversions");
    let page=Math.max(1,Number(metadata.next_page||1)),seen=Math.max(0,Number(metadata.records_seen||0)),persisted=Math.max(0,Number(metadata.records_persisted||0)),total=Math.max(0,Number(metadata.total_count||0)),pagesThisPass=0; const pageSize=200;
    if(page>1 && seen !== (page-1)*pageSize){
      throw new Error("Historical import page coverage is inconsistent with its persisted record count. Existing pages are preserved; reconcile missing page evidence before resuming this same request.");
    }
    while(pagesThisPass<10){
      const checkpoint=await repo.beginCheckpoint({syncRunId:String(candidate.id),organizationId:String(candidate.organization_id),connectionId:String(candidate.connection_id),providerAccountId:String(candidate.provider_account_id),resource:"everflow_conversions_historical",page,perPage:pageSize,pageFingerprint:null});
      let result;try{result=await runWithinEverflowSchedulerDeadline(runtime,()=>listEverflowConversionsPage({apiKey,from,to,timezoneId,currencyId,page,pageSize,timeoutMs:30000}));}catch(error){const message=error instanceof Error?error.message:"Everflow historical page read failed.",retryable=/timeout|did not respond|rate limit|temporar|unavailable/i.test(message),previousPage=Number(metadata.retry_page||0),previousAttempts=Number(metadata.retry_attempts||0),attempts=previousPage===page?previousAttempts+1:1;if(retryable&&attempts<=3){await commercePersistenceRequest(`commerce_sync_runs?id=eq.${encodeURIComponent(String(candidate.id))}`,{method:"PATCH",body:JSON.stringify({status:"queued",lease_owner:null,lease_expires_at:null,heartbeat_at:new Date().toISOString(),records_seen:seen,records_created:persisted,pages_completed:Math.max(0,page-1),last_error_code:"everflow_historical_page_retry",last_error_summary:`Page ${page} will retry after provider read failure: ${message}`,metadata:{...metadata,total_count:total,next_page:page,records_seen:seen,records_persisted:persisted,resume_pending:true,retry_page:page,retry_attempts:attempts,last_retry_error:message}})});return{runId:candidate.id,status:"queued",seen,persisted,nextPage:page,total,resumePending:true,retryPage:page,retryAttempts:attempts};}throw error;}total=result.totalCount;
      persisted+=await persistEverflowConversions({accountId:String((await commercePersistenceRequest(`commerce_provider_connections?id=eq.${encodeURIComponent(String(candidate.connection_id))}&organization_id=eq.${encodeURIComponent(String(candidate.organization_id))}&provider=eq.everflow&select=account_id&limit=1`) as Record<string,any>[])[0]?.account_id||""),organizationId:String(candidate.organization_id),connectionId:String(candidate.connection_id),providerAccountId:String(candidate.provider_account_id),syncRunId:String(candidate.id),conversions:result.conversions}); seen+=result.conversions.length;
      await repo.updateCheckpoint(checkpoint.id,String(candidate.organization_id),String(candidate.connection_id),{state:"completed",pageFingerprint:createHash("sha256").update(JSON.stringify(result.conversions.map(conversion=>[conversion.sourceIdentity,conversion.payloadHash]))).digest("hex")});
      await repo.heartbeatSyncRun({runId:String(candidate.id),organizationId:String(candidate.organization_id),connectionId:String(candidate.connection_id),owner,leaseSeconds:240});
      await commercePersistenceRequest(`commerce_sync_runs?id=eq.${encodeURIComponent(String(candidate.id))}`,{method:"PATCH",body:JSON.stringify({records_seen:seen,records_created:persisted,pages_completed:page,heartbeat_at:new Date().toISOString(),metadata:{...metadata,total_count:total,next_page:page+1,records_seen:seen,records_persisted:persisted,retry_page:null,retry_attempts:0,last_retry_error:null}})});
      if(!result.conversions.length||seen>=total||result.conversions.length<result.pageSize)break; page++;pagesThisPass++;
    }
    if(seen<total){await commercePersistenceRequest(`commerce_sync_runs?id=eq.${encodeURIComponent(String(candidate.id))}`,{method:"PATCH",body:JSON.stringify({status:"queued",lease_owner:null,lease_expires_at:null,heartbeat_at:new Date().toISOString(),records_seen:seen,records_created:persisted,pages_completed:page-1,metadata:{...metadata,total_count:total,next_page:page,records_seen:seen,records_persisted:persisted,resume_pending:true}})});return{runId:candidate.id,status:"queued",seen,persisted,nextPage:page,total,resumePending:true};}
    let linkageProcessed=0,linkageMatched=0,linkageRemaining=1,linkagePasses=0,linkageError:string|null=null; try{while(linkageRemaining>0&&linkagePasses<4){const linked=await commercePersistenceRequest("rpc/run_everflow_order_reconciliation_batch_v1",{method:"POST",body:JSON.stringify({p_connection_id:String(candidate.connection_id),p_limit:25})}) as Record<string,any>[];const row=linked[0]||{};linkageProcessed+=Number(row.processed||0);linkageMatched+=Number(row.matched||0);linkageRemaining=Number(row.remaining||0);linkagePasses++;if(Number(row.processed||0)===0)break;}}catch(error){linkageError=error instanceof CommercePersistenceError?`Commerce persistence failed (${error.status}/${error.databaseCode}).`:error instanceof Error?error.message:"Everflow attribution reconciliation failed.";}
    if(!linkageError&&linkageRemaining>0)linkageError=`Attribution reconciliation has ${linkageRemaining} records remaining and will continue separately.`;const finalStatus=linkageError?"completed_with_warnings":"completed";await commercePersistenceRequest(`commerce_sync_runs?id=eq.${encodeURIComponent(String(candidate.id))}`,{method:"PATCH",body:JSON.stringify({status:finalStatus,completed_at:new Date().toISOString(),lease_owner:null,lease_expires_at:null,heartbeat_at:new Date().toISOString(),records_seen:seen,records_created:persisted,pages_completed:page,warnings_count:linkageError?1:0,last_error_code:linkageError?"everflow_historical_reconciliation_warning":null,last_error_summary:linkageError,metadata:{...metadata,total_count:total,result:{seen,persisted,pages:page,linkageProcessed,linkageMatched,linkageRemaining,linkageError}}})});
    return{runId:candidate.id,status:finalStatus,seen,persisted,pages:page,linkageProcessed,linkageMatched,linkageRemaining,linkageError};
  }catch(error){const message=error instanceof CommercePersistenceError?`Commerce persistence failed (${error.status}/${error.databaseCode}).`:error instanceof Error?error.message:"Historical Everflow import failed.";await commercePersistenceRequest(`commerce_sync_runs?id=eq.${encodeURIComponent(String(candidate.id))}`,{method:"PATCH",body:JSON.stringify({status:"failed",lease_owner:null,lease_expires_at:null,last_error_code:"everflow_historical_import_failed",last_error_summary:message,updated_at:new Date().toISOString()})}).catch(()=>undefined);return{runId:candidate.id,status:"failed",error:message};}
}

async function finalizeStaleEverflowConversionRuns(now = new Date()) {
  const cutoff = new Date(now.getTime() - 30 * 60_000).toISOString();
  const rows = await commercePersistenceRequest(
    `commerce_sync_runs?sync_type=eq.everflow_conversions&status=in.(queued,running)&select=id,organization_id,connection_id,status,created_at,lease_expires_at&order=created_at.asc&limit=500`,
  ) as Record<string, any>[];
  let interrupted = 0;
  let abandoned = 0;
  for (const row of rows) {
    const expiredRunning = row.status === "running" && row.lease_expires_at && Date.parse(String(row.lease_expires_at)) < now.getTime();
    const staleQueued = row.status === "queued" && Date.parse(String(row.created_at)) < Date.parse(cutoff);
    if (!expiredRunning && !staleQueued) continue;
    const code = expiredRunning ? "everflow_sync_lease_expired" : "everflow_sync_queue_abandoned";
    const summary = expiredRunning
      ? "Everflow conversion sync stopped before completion and its execution lease expired."
      : "Everflow conversion sync remained queued beyond the bounded dispatch window and was superseded.";
    await commercePersistenceRequest(
      `commerce_sync_runs?id=eq.${encodeURIComponent(String(row.id))}&organization_id=eq.${encodeURIComponent(String(row.organization_id))}&connection_id=eq.${encodeURIComponent(String(row.connection_id))}`,
      {
        method: "PATCH",
        body: JSON.stringify({
          status: "failed",
          completed_at: now.toISOString(),
          lease_owner: null,
          lease_expires_at: null,
          last_error_code: code,
          last_error_summary: summary,
          updated_at: now.toISOString(),
        }),
      },
    );
    if (expiredRunning) interrupted += 1;
    else abandoned += 1;
  }
  return { inspected: rows.length, interrupted, abandoned };
}

async function runEverflowReconciliationMaintenance(connectionId?:string){
  const connections=connectionId?[{id:connectionId}]:await commercePersistenceRequest("commerce_provider_connections?provider=eq.everflow&status=eq.connected&select=id&order=created_at.asc&limit=20") as Record<string,any>[];
  const results:Array<Record<string,unknown>>=[];
  for(const connection of connections){try{const rows=await commercePersistenceRequest("rpc/run_everflow_order_reconciliation_batch_v1",{method:"POST",body:JSON.stringify({p_connection_id:String(connection.id),p_limit:25})}) as Record<string,any>[];const row=rows[0]||{};results.push({connectionId:String(connection.id),processed:Number(row.processed||0),matched:Number(row.matched||0),remaining:Number(row.remaining||0)});}catch(error){results.push({connectionId:String(connection.id),status:"warning",error:error instanceof CommercePersistenceError?`Commerce persistence failed (${error.status}/${error.databaseCode}).`:error instanceof Error?error.message:"Everflow reconciliation maintenance failed."});}}
  return results;
}

export async function runDueEverflowSchedules(
  input: {
    now?: Date;
    limit?: number;
    connectionId?: string;
    runtime?: EverflowClickRuntime;
  } = {},
) {
  const now = input.now || new Date();
  const staleRunRecovery = await finalizeStaleEverflowConversionRuns(now);
  const runtime = input.runtime || createEverflowSchedulerRuntime();
  const limit = Math.max(1, Math.min(5, input.limit || 1));
  await ensureEverflowConversionSchedules(input.connectionId);
  const due = await dueEverflowSchedules(now, input.connectionId);
  const results: Array<Record<string, unknown>> = [];
  const historicalImport = await runQueuedHistoricalImport(runtime).catch(error=>({status:"failed",error:error instanceof Error?error.message:"historical_import_worker_failed"}));
  const reconciliationMaintenance = historicalImport ? [] : await runEverflowReconciliationMaintenance(input.connectionId).catch(error=>[{status:"warning",error:error instanceof Error?error.message:"reconciliation_maintenance_failed"}]);

  for (const candidate of due.slice(0, limit)) {
    const claim = await claimSchedule(candidate, now);
    if (!claim) {
      results.push({ scheduleId: candidate.id, status: "claim_lost" });
      continue;
    }

    const schedule = claim.schedule;
    try {
      const result = await runWithinEverflowSchedulerDeadline(runtime, () =>
        runEverflowScheduledChunk({
          accountId: schedule.account_id,
          organizationId: schedule.organization_id,
          connectionId: schedule.connection_id,
          providerAccountId: schedule.provider_account_id,
          now,
          runtime,
        }),
      );
      const outcome = result.progress.windowComplete
        ? "completed"
        : "incomplete";
      if (!(await finishSchedule(schedule.id, claim.leaseOwner, outcome)))
        throw new Error("Everflow schedule lease could not be released.");
      results.push({
        scheduleId: schedule.id,
        status: "completed",
        windowComplete: result.progress.windowComplete,
        sourceComplete: result.result.sourceComplete,
        page: result.result.page,
        nextPage: result.result.nextPage,
        clickStatus: result.clickSyncFailed
          ? "failed"
          : result.clickSync?.status === "partial"
            ? "partial"
            : "completed",
        clickWindowComplete: result.clickSync?.progress.windowComplete ?? false,
        syncRunId: result.result.syncRunId,
        seen: result.result.seen,
        clicksSeen: result.clickSync?.seen ?? 0,
        clicksPersisted: result.clickSync?.persisted ?? 0,
        linkage: result.result.linkage,
        financialProjection: result.financialProjection,
      });
    } catch (error) {
      await finishSchedule(schedule.id, claim.leaseOwner, "failed").catch(
        () => undefined,
      );
      results.push({
        scheduleId: schedule.id,
        status: "failed",
        error:
          error instanceof Error ? error.message : "everflow_scheduled_failed",
      });
    }
  }

  return {
    due: due.length,
    processed: results.length,
    results,
    historicalImport,
    reconciliationMaintenance,
    staleRunRecovery,
    requestId: randomUUID(),
  };
}
