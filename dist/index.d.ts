export declare const PR_COMMENT_MARKER = "<!-- revise-verify-ci-summary -->";
export type ActionSeverityThreshold = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'NONE';
export interface ZipEntryInput {
    readonly relativePath: string;
    readonly data: Buffer;
}
export interface CiFindingSummaryItem {
    readonly severity?: string;
    readonly language?: string;
    readonly title?: string;
    readonly primary_file?: string;
    readonly primary_function?: string;
    readonly start_line?: number;
    readonly end_line?: number;
    readonly remediation_card?: {
        readonly headline_en?: string;
        readonly three_hop_trace?: {
            readonly entrypoint?: {
                readonly symbol?: string;
            };
            readonly patch_anchor?: {
                readonly symbol?: string;
            };
            readonly impact_sink?: {
                readonly symbol?: string;
            };
        };
        readonly unified_diff?: string;
        readonly has_verified_patch?: boolean;
        readonly business_logic_preserved?: {
            readonly status?: string;
            readonly residual_cluster_violations?: number | null;
        };
        readonly gas_scorecard?: {
            readonly is_evm_target?: boolean;
            readonly measurement_mode?: string;
            readonly deploy_gas_before?: number | null;
            readonly deploy_gas_after?: number | null;
            readonly deploy_gas_delta?: number;
            readonly deploy_gas_delta_pct?: number;
            readonly runtime_bytecode_bytes?: number | null;
            readonly eip170_limit_bytes?: number;
            readonly eip170_safe?: boolean;
            readonly native_badge_en?: string;
        };
    } | null;
}
export interface CiScanApiResponse {
    readonly jobId: string;
    readonly reportUrl?: string;
    readonly billingUrl?: string;
    readonly repository?: string;
    readonly commitSha?: string;
    readonly scan_layer?: string;
    readonly plan_tier?: string;
    readonly detected_stacks?: readonly string[];
    readonly production_loc?: number;
    readonly total_findings_count?: number;
    readonly attestation_sha256?: string;
    readonly findings?: readonly CiFindingSummaryItem[];
}
export declare function computeCrc32(buf: Buffer): number;
/**
 * Pure Node 20 PKZIP builder (DEFLATE method 8) with zero external npm dependencies.
 */
export declare function buildDeterministicPkZipBuffer(entries: readonly ZipEntryInput[]): Buffer;
export declare function isEligibleTrackedProductionFile(relPath: string): boolean;
export declare function collectWorkspaceProductionZipEntries(workspaceDir: string): ZipEntryInput[];
export declare function requestGitHubActionsOidcIdToken(audience?: string, env?: NodeJS.ProcessEnv, fetchImpl?: typeof fetch): Promise<string>;
export declare function countBlockingFindings(findings: readonly CiFindingSummaryItem[], threshold: ActionSeverityThreshold): number;
export declare function buildPullRequestSummaryCommentMarkdown(result: CiScanApiResponse, threshold: ActionSeverityThreshold, appBaseUrl: string): string;
export interface ExecuteCiScanWithPollingOptions {
    readonly apiUrl: string;
    readonly apiKey: string;
    readonly oidcJwt: string;
    readonly zipBuffer: Buffer;
    readonly deepVerify: boolean;
    readonly fetchImpl?: typeof fetch;
    readonly maxPollDurationMs?: number;
    readonly fastPollIntervalMs?: number;
    readonly steadyPollIntervalMs?: number;
    readonly maxTransientRetries?: number;
    readonly sleepFn?: (ms: number) => Promise<void>;
}
/**
 * Dual `HTTP 200` (direct) + `HTTP 202` (stateless HMAC ticket polling) CI client.
 * Enforces strict Fail-Closed error propagation on terminal failures, timeouts, or non-JSON responses,
 * while backing off up to `maxTransientRetries` (default 4) on transient `429`/`502`/`503`/`504`.
 */
export declare function executeCiScanWithAsyncPolling(options: ExecuteCiScanWithPollingOptions): Promise<CiScanApiResponse>;
export declare function runGitHubActionMain(deps?: {
    readonly fetchImpl?: typeof fetch;
    readonly oidcTokenRequester?: () => Promise<string>;
    readonly maxPollDurationMs?: number;
    readonly fastPollIntervalMs?: number;
    readonly steadyPollIntervalMs?: number;
    readonly sleepFn?: (ms: number) => Promise<void>;
}): Promise<void>;
