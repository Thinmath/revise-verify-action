"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PR_COMMENT_MARKER = void 0;
exports.computeCrc32 = computeCrc32;
exports.buildDeterministicPkZipBuffer = buildDeterministicPkZipBuffer;
exports.isEligibleTrackedProductionFile = isEligibleTrackedProductionFile;
exports.collectWorkspaceProductionZipEntries = collectWorkspaceProductionZipEntries;
exports.requestGitHubActionsOidcIdToken = requestGitHubActionsOidcIdToken;
exports.countBlockingFindings = countBlockingFindings;
exports.buildPullRequestSummaryCommentMarkdown = buildPullRequestSummaryCommentMarkdown;
exports.executeCiScanWithAsyncPolling = executeCiScanWithAsyncPolling;
exports.runGitHubActionMain = runGitHubActionMain;
const node_child_process_1 = require("node:child_process");
const node_fs_1 = __importDefault(require("node:fs"));
const node_os_1 = __importDefault(require("node:os"));
const node_path_1 = __importDefault(require("node:path"));
const node_zlib_1 = __importDefault(require("node:zlib"));
exports.PR_COMMENT_MARKER = '<!-- revise-verify-ci-summary -->';
const SEVERITY_WEIGHT = {
    INFO: 0,
    LOW: 1,
    MEDIUM: 2,
    HIGH: 3,
    CRITICAL: 4,
};
const PRUNED_WORKSPACE_DIRS = new Set([
    '.git',
    '.github',
    '.toolchain',
    '.next',
    '.venv',
    'venv',
    'node_modules',
    'target',
    'vendor',
    'third_party',
    'third-party',
    'submodules',
    'lib',
    'libs',
    'dependencies',
    'out',
    'cache',
    'artifacts',
    'dist',
    'build',
    'test',
    'tests',
    'testing',
    'test-utils',
    'testutils',
    'testdata',
    'fixture',
    'fixtures',
    'mock',
    'mocks',
    'bench',
    'benches',
    'benchmark',
    'benchmarks',
    'fuzz',
    'example',
    'examples',
    'sample',
    'samples',
    'script',
    'scripts',
    'abi-bindings',
    'abigen',
    'bindings',
    'generated',
    'gen',
    'proto',
]);
const PRUNED_DIR_AFFIXES = [
    '-byzantine',
    '_byzantine',
    '-test',
    '-tests',
    '_test',
    '_tests',
    '-mock',
    '-mocks',
    '-bench',
    '-benches',
    '-sim',
    '-simulator',
    '-harness',
];
function isPrunedWorkspaceSegment(seg) {
    const low = seg.trim().toLowerCase();
    if (!low)
        return false;
    if (PRUNED_WORKSPACE_DIRS.has(low))
        return true;
    if (low.includes('test_util') ||
        low.includes('test_helper') ||
        low.includes('-test-') ||
        low.includes('_test_')) {
        return true;
    }
    return PRUNED_DIR_AFFIXES.some((aff) => low.endsWith(aff) ||
        low.startsWith(`${aff.replace(/^[-_]/, '')}-`) ||
        low.startsWith(`${aff.replace(/^[-_]/, '')}_`));
}
const ALLOWED_CONFIG_FILENAMES = new Set([
    'foundry.toml',
    'remappings.txt',
    'soldeer.toml',
    'Cargo.toml',
    'go.mod',
    '.rgpolicy.json',
]);
const CRC32_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) {
            c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        }
        table[i] = c >>> 0;
    }
    return table;
})();
function computeCrc32(buf) {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
        const byte = buf[i] ?? 0;
        const tableVal = CRC32_TABLE[(crc ^ byte) & 0xff] ?? 0;
        crc = (crc >>> 8) ^ tableVal;
    }
    return (crc ^ 0xffffffff) >>> 0;
}
/**
 * Pure Node 20 PKZIP builder (DEFLATE method 8) with zero external npm dependencies.
 */
function buildDeterministicPkZipBuffer(entries) {
    const localParts = [];
    const centralParts = [];
    let localOffset = 0;
    for (const entry of entries) {
        const normPath = entry.relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
        const nameBytes = Buffer.from(normPath, 'utf8');
        const uncompressed = entry.data;
        const compressed = node_zlib_1.default.deflateRawSync(uncompressed, { level: 6 });
        const crc = computeCrc32(uncompressed);
        const localHeader = Buffer.alloc(30 + nameBytes.length);
        localHeader.writeUInt32LE(0x04034b50, 0); // Local file header signature
        localHeader.writeUInt16LE(20, 4); // Version needed to extract (2.0)
        localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
        localHeader.writeUInt16LE(8, 8); // Compression method: DEFLATE
        localHeader.writeUInt16LE(0, 10); // Mod time
        localHeader.writeUInt16LE(0x5998, 12); // Mod date
        localHeader.writeUInt32LE(crc, 14);
        localHeader.writeUInt32LE(compressed.length, 18);
        localHeader.writeUInt32LE(uncompressed.length, 22);
        localHeader.writeUInt16LE(nameBytes.length, 26);
        localHeader.writeUInt16LE(0, 28); // Extra len
        nameBytes.copy(localHeader, 30);
        const centralHeader = Buffer.alloc(46 + nameBytes.length);
        centralHeader.writeUInt32LE(0x02014b50, 0); // Central directory signature
        centralHeader.writeUInt16LE(0x0314, 4); // Version made by Unix 2.0
        centralHeader.writeUInt16LE(20, 6); // Version needed
        centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
        centralHeader.writeUInt16LE(8, 10); // DEFLATE
        centralHeader.writeUInt16LE(0, 12);
        centralHeader.writeUInt16LE(0x5998, 14);
        centralHeader.writeUInt32LE(crc, 16);
        centralHeader.writeUInt32LE(compressed.length, 20);
        centralHeader.writeUInt32LE(uncompressed.length, 24);
        centralHeader.writeUInt16LE(nameBytes.length, 28);
        centralHeader.writeUInt16LE(0, 30); // Extra
        centralHeader.writeUInt16LE(0, 32); // Comment
        centralHeader.writeUInt16LE(0, 34); // Disk start
        centralHeader.writeUInt16LE(0, 36); // Internal attrs
        centralHeader.writeUInt32LE((0o100644 << 16) >>> 0, 38); // Regular file mode (not symlink)
        centralHeader.writeUInt32LE(localOffset, 42);
        nameBytes.copy(centralHeader, 46);
        localParts.push(localHeader, compressed);
        centralParts.push(centralHeader);
        localOffset += localHeader.length + compressed.length;
    }
    const centralDirBuf = Buffer.concat(centralParts);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(entries.length, 8);
    eocd.writeUInt16LE(entries.length, 10);
    eocd.writeUInt32LE(centralDirBuf.length, 12);
    eocd.writeUInt32LE(localOffset, 16);
    eocd.writeUInt16LE(0, 20);
    return Buffer.concat([...localParts, centralDirBuf, eocd]);
}
function isEligibleTrackedProductionFile(relPath) {
    const norm = relPath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!norm || norm.includes('..'))
        return false;
    const parts = norm.split('/').filter(Boolean);
    if (parts.length === 0)
        return false;
    const dirParts = parts.slice(0, -1);
    if (dirParts.some((seg) => isPrunedWorkspaceSegment(seg))) {
        return false;
    }
    const fileName = parts[parts.length - 1] ?? '';
    if (ALLOWED_CONFIG_FILENAMES.has(fileName)) {
        return true;
    }
    const lowName = fileName.toLowerCase();
    if (lowName === 'tests.rs' ||
        lowName === 'test.rs' ||
        lowName === 'mock.rs' ||
        lowName === 'mocks.rs' ||
        lowName === 'bench.rs' ||
        lowName === 'benches.rs' ||
        lowName.endsWith('.t.sol') ||
        lowName.endsWith('.s.sol') ||
        lowName.endsWith('_test.go') ||
        lowName.endsWith('.pb.go') ||
        lowName.endsWith('_test.rs') ||
        lowName.endsWith('_tests.rs') ||
        lowName.endsWith('_bench.rs') ||
        lowName.endsWith('_benches.rs') ||
        lowName.startsWith('test_') ||
        lowName.startsWith('mock_') ||
        lowName.includes('test_util') ||
        lowName.includes('test_helper') ||
        lowName.includes('_mock.') ||
        lowName.includes('_bench.')) {
        return false;
    }
    return lowName.endsWith('.sol') || lowName.endsWith('.rs') || lowName.endsWith('.go');
}
function collectWorkspaceProductionZipEntries(workspaceDir) {
    const resolvedRoot = node_path_1.default.resolve(workspaceDir);
    let candidateRelPaths = [];
    try {
        const rawOut = (0, node_child_process_1.execFileSync)('git', ['-C', resolvedRoot, 'ls-files', '-z'], {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
        });
        candidateRelPaths = rawOut.split('\u0000').filter(Boolean);
    }
    catch {
        // Directory walk fallback when git metadata is unavailable
        const walk = (currDir) => {
            for (const dent of node_fs_1.default.readdirSync(currDir, { withFileTypes: true })) {
                if (dent.isSymbolicLink())
                    continue;
                const full = node_path_1.default.join(currDir, dent.name);
                if (dent.isDirectory()) {
                    if (!isPrunedWorkspaceSegment(dent.name)) {
                        walk(full);
                    }
                }
                else if (dent.isFile()) {
                    candidateRelPaths.push(node_path_1.default.relative(resolvedRoot, full).replace(/\\/g, '/'));
                }
            }
        };
        walk(resolvedRoot);
    }
    const entries = [];
    for (const rel of candidateRelPaths.sort()) {
        if (!isEligibleTrackedProductionFile(rel))
            continue;
        const fullPath = node_path_1.default.resolve(resolvedRoot, rel);
        if (!fullPath.startsWith(resolvedRoot))
            continue;
        try {
            const st = node_fs_1.default.lstatSync(fullPath);
            if (!st.isFile() || st.isSymbolicLink() || st.size > 16 * 1024 * 1024) {
                continue;
            }
            entries.push({
                relativePath: rel.replace(/\\/g, '/'),
                data: node_fs_1.default.readFileSync(fullPath),
            });
        }
        catch {
            continue;
        }
    }
    return entries;
}
async function requestGitHubActionsOidcIdToken(audience = 'revise-verify', env = process.env, fetchImpl = fetch) {
    const reqUrl = (env['ACTIONS_ID_TOKEN_REQUEST_URL'] ?? '').trim();
    const reqTok = (env['ACTIONS_ID_TOKEN_REQUEST_TOKEN'] ?? '').trim();
    if (!reqUrl || !reqTok) {
        throw new Error('Missing ACTIONS_ID_TOKEN_REQUEST_URL. Add `permissions: { id-token: write, contents: read, pull-requests: write }` to your workflow.');
    }
    const sep = reqUrl.includes('?') ? '&' : '?';
    const res = await fetchImpl(`${reqUrl}${sep}audience=${encodeURIComponent(audience)}`, {
        headers: {
            Authorization: `bearer ${reqTok}`,
            Accept: 'application/json; api-version=2.0',
        },
    });
    if (!res.ok) {
        throw new Error(`Failed to request GitHub Actions OIDC token (HTTP ${res.status}).`);
    }
    const json = (await res.json());
    const jwt = String(json.value ?? '').trim();
    if (!jwt) {
        throw new Error('GitHub Actions OIDC endpoint returned an empty token.');
    }
    return jwt;
}
function countBlockingFindings(findings, threshold) {
    if (threshold === 'NONE')
        return 0;
    const minWeight = SEVERITY_WEIGHT[threshold] ?? 3;
    return findings.filter((f) => (SEVERITY_WEIGHT[String(f.severity ?? 'MEDIUM').toUpperCase()] ?? 2) >= minWeight).length;
}
function buildPullRequestSummaryCommentMarkdown(result, threshold, appBaseUrl) {
    const findings = result.findings ?? [];
    const blockingCount = countBlockingFindings(findings, threshold);
    const stacks = (result.detected_stacks ?? []).join(', ') || 'polyglot';
    const loc = Number(result.production_loc ?? 0).toLocaleString('en-US');
    const layerLabel = result.scan_layer === 'CARBON_DEEP_PROOF'
        ? 'Layer 2 — Verified Patch & EVM Deploy-Gas Proof'
        : 'Layer 1 — Static AST/CPG + RAM ONNX GNN ($0 Carbon)';
    const statusBadge = blockingCount === 0
        ? 'PASSED (0 blocking findings)'
        : `ACTION REQUIRED (${blockingCount} finding(s) >= ${threshold})`;
    const lines = [
        exports.PR_COMMENT_MARKER,
        `## ReVISE Verify — Polyglot AST/CPG & EVM Gas Guard`,
        '',
        `- **Gate Status:** **${statusBadge}**`,
        `- **Scan Layer:** \`${layerLabel}\` | **Stacks:** \`${stacks}\` | **Fair Production LOC:** \`${loc} LOC\``,
    ];
    if (result.attestation_sha256) {
        lines.push(`- **SHA-256 Report Attestation:** \`${result.attestation_sha256}\``);
    }
    if (result.reportUrl) {
        lines.push(`- **Full 4-Part Cockpit Report:** [Open Interactive Report](${result.reportUrl})`);
    }
    lines.push('');
    if (findings.length === 0) {
        lines.push('No static AST/CPG or cross-module state-validation findings were detected in tracked production files.');
    }
    else {
        lines.push('| # | Severity | Location | Plain-Language Issue & 3-Hop Trace | Business-Logic Proof | Execution / EVM Deploy-Gas Scorecard |', '|---|---|---|---|---|---|');
        findings.slice(0, 15).forEach((f, idx) => {
            const card = f.remediation_card ?? null;
            const sev = String(f.severity ?? 'MEDIUM').toUpperCase();
            const locSpan = `\`${f.primary_file ?? 'source'}:${f.start_line ?? 1}..${f.end_line ?? 1}\``;
            const headline = (card?.headline_en || f.title || 'Architecture Finding').replace(/\|/g, '\\|');
            const trace = card?.three_hop_trace;
            const traceSummary = trace
                ? ` (\`${trace.entrypoint?.symbol ?? ''} -> ${trace.patch_anchor?.symbol ?? ''} -> ${trace.impact_sink?.symbol ?? ''}\`)`
                : '';
            const blStatus = card?.business_logic_preserved?.status ?? 'STATIC_PREVIEW_ONLY';
            const blCell = blStatus === 'VERIFIED_PRESERVED'
                ? '`VERIFIED_PRESERVED` (0 residual CPG)'
                : `\`${blStatus}\``;
            const gs = card?.gas_scorecard;
            let gasCell = '`Static Preview`';
            if (gs) {
                if (gs.is_evm_target && gs.deploy_gas_before != null && gs.deploy_gas_after != null) {
                    const delta = Number(gs.deploy_gas_delta ?? 0);
                    const sign = delta > 0 ? '+' : '';
                    const bytes = Number(gs.runtime_bytecode_bytes ?? 0).toLocaleString('en-US');
                    gasCell = `\`${sign}${delta.toLocaleString('en-US')} gas\` (\`${bytes}/24,576 B\` EIP-170)`;
                }
                else if (!gs.is_evm_target) {
                    gasCell = '`Native Zero-Overhead (Rust/Go)`';
                }
            }
            lines.push(`| ${idx + 1} | **${sev}** | ${locSpan} | ${headline}${traceSummary} | ${blCell} | ${gasCell} |`);
        });
        lines.push('');
        for (const [idx, f] of findings.slice(0, 5).entries()) {
            const diff = f.remediation_card?.unified_diff?.trim();
            if (diff) {
                lines.push(`<details><summary>Verified Unified Diff Fix #${idx + 1} — <code>${f.primary_file}</code></summary>`, '', '```diff', diff, '```', '</details>', '');
            }
        }
    }
    const cleanBillingUrl = result.billingUrl || `${appBaseUrl.replace(/\/+$/, '')}/dashboard/billing`;
    lines.push('---', `*Manage team seats, \`.rgpolicy.json\` rule packs & USD recurring subscriptions at [${cleanBillingUrl}](${cleanBillingUrl}).*`);
    return lines.join('\n');
}
async function upsertPullRequestSummaryComment(input) {
    const fetchFn = input.fetchImpl ?? fetch;
    const headers = {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${input.githubToken}`,
        'Content-Type': 'application/json',
        'User-Agent': 'ReVISE-Verify-GitHub-Action/1.5',
        'X-GitHub-Api-Version': '2022-11-28',
    };
    const commentsUrl = `https://api.github.com/repos/${input.repository}/issues/${input.pullNumber}/comments`;
    const listRes = await fetchFn(`${commentsUrl}?per_page=50`, { headers });
    if (listRes.ok) {
        const existing = (await listRes.json());
        const matched = existing.find((c) => typeof c.body === 'string' && c.body.includes(exports.PR_COMMENT_MARKER));
        if (matched?.id) {
            await fetchFn(`https://api.github.com/repos/${input.repository}/issues/comments/${matched.id}`, {
                method: 'PATCH',
                headers,
                body: JSON.stringify({ body: input.bodyMarkdown }),
            });
            return;
        }
    }
    await fetchFn(commentsUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({ body: input.bodyMarkdown }),
    });
}
function readActionInput(name, defaultValue = '') {
    const envKey = `INPUT_${name.replace(/ /g, '_').toUpperCase()}`;
    const hyphenKey = `INPUT_${name.replace(/[- ]/g, '_').toUpperCase()}`;
    const val = (process.env[envKey] ?? process.env[hyphenKey] ?? '').trim();
    return val || defaultValue;
}
function writeActionOutput(name, value) {
    const outPath = process.env['GITHUB_OUTPUT'];
    if (outPath) {
        node_fs_1.default.appendFileSync(outPath, `${name}=${value.replace(/\r?\n/g, ' ')}${node_os_1.default.EOL}`, 'utf8');
    }
}
function defaultSleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
async function parseStrictJsonOrThrow(res, contextLabel) {
    const rawText = await res.text();
    if (!rawText.trim()) {
        throw new Error(`${contextLabel} returned an empty response body (HTTP ${res.status}).`);
    }
    try {
        const parsed = JSON.parse(rawText);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('Top-level JSON value is not an object.');
        }
        return parsed;
    }
    catch {
        throw new Error(`${contextLabel} returned invalid non-JSON content (HTTP ${res.status}): ${rawText.slice(0, 180)}`);
    }
}
/**
 * Dual `HTTP 200` (direct) + `HTTP 202` (stateless HMAC ticket polling) CI client.
 * Enforces strict Fail-Closed error propagation on terminal failures, timeouts, or non-JSON responses,
 * while backing off up to `maxTransientRetries` (default 4) on transient `429`/`502`/`503`/`504`.
 */
async function executeCiScanWithAsyncPolling(options) {
    const fetchFn = options.fetchImpl ?? fetch;
    const sleepFn = options.sleepFn ?? defaultSleep;
    const cleanApiUrl = options.apiUrl.replace(/\/+$/, '');
    const maxPollDurationMs = options.maxPollDurationMs ?? 1_080_000; // 1,080s (18 minutes)
    const fastIntervalMs = options.fastPollIntervalMs ?? 2_000;
    const steadyIntervalMs = options.steadyPollIntervalMs ?? 3_000;
    const maxTransientRetries = options.maxTransientRetries ?? 4;
    const scanRes = await fetchFn(`${cleanApiUrl}/api/ci/github-action/scan`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/zip',
            'X-Revise-Api-Key': options.apiKey,
            Authorization: `Bearer ${options.oidcJwt}`,
            'X-Revise-Scan-Layer': options.deepVerify ? 'CARBON_DEEP_PROOF' : 'STATIC_CPG_GNN',
        },
        body: new Uint8Array(options.zipBuffer),
    });
    const initialBody = await parseStrictJsonOrThrow(scanRes, 'ReVISE Verify CI enqueue endpoint');
    const initialStatus = String(initialBody['status'] ?? '').toUpperCase();
    // Direct synchronous `HTTP 200` completion (or rolling-deploy sync fallback)
    if (scanRes.status === 200 &&
        initialStatus !== 'QUEUED' &&
        initialStatus !== 'RUNNING') {
        const jobId = String(initialBody['jobId'] ?? '').trim();
        if (!jobId) {
            throw new Error('ReVISE Verify CI API returned HTTP 200 without a jobId.');
        }
        return initialBody;
    }
    if (scanRes.status !== 202 &&
        !(scanRes.status === 200 && (initialStatus === 'QUEUED' || initialStatus === 'RUNNING'))) {
        throw new Error(`ReVISE Verify CI API returned HTTP ${scanRes.status}: ${String(initialBody['message'] ?? JSON.stringify(initialBody))}`);
    }
    const jobId = String(initialBody['jobId'] ?? '').trim();
    const ticketToken = String(initialBody['ticketToken'] ?? '').trim();
    if (!jobId || !ticketToken) {
        throw new Error('ReVISE Verify CI API returned HTTP 202 without required jobId or ticketToken.');
    }
    const pollPath = typeof initialBody['pollUrl'] === 'string' && initialBody['pollUrl'].startsWith('/')
        ? initialBody['pollUrl']
        : `/api/ci/github-action/ticket/${encodeURIComponent(jobId)}`;
    const pollFullUrl = `${cleanApiUrl}${pollPath}`;
    const startedAtMs = Date.now();
    let transientFailures = 0;
    while (true) {
        const elapsedMs = Date.now() - startedAtMs;
        if (elapsedMs > maxPollDurationMs) {
            throw new Error(`ReVISE Verify CI poll timed out after ${Math.round(maxPollDurationMs / 1000)}s waiting for job ${jobId}.`);
        }
        const intervalMs = elapsedMs < 30_000 ? fastIntervalMs : steadyIntervalMs;
        await sleepFn(intervalMs);
        let pollRes;
        try {
            pollRes = await fetchFn(pollFullUrl, {
                method: 'GET',
                headers: {
                    'X-Revise-Api-Key': options.apiKey,
                    'X-Revise-Ticket-Token': ticketToken,
                    Accept: 'application/json',
                },
            });
        }
        catch (netErr) {
            transientFailures += 1;
            if (transientFailures > maxTransientRetries) {
                throw new Error(`ReVISE Verify CI polling failed after ${transientFailures} network errors: ${netErr instanceof Error ? netErr.message : String(netErr)}`);
            }
            await sleepFn(Math.min(10_000, intervalMs * transientFailures));
            continue;
        }
        // Transient rate-limit or upstream proxy blip (`429`, `502`, `503`, `504`)
        if (pollRes.status === 429) {
            transientFailures += 1;
            if (transientFailures > maxTransientRetries) {
                throw new Error(`ReVISE Verify CI polling exceeded retry ceiling on HTTP 429 for job ${jobId}.`);
            }
            const retryHdr = Number(pollRes.headers.get('retry-after') ?? '3');
            const waitMs = Math.min(15_000, Math.max(intervalMs, (Number.isFinite(retryHdr) ? retryHdr : 3) * 1_000));
            await sleepFn(waitMs);
            continue;
        }
        let pollJson;
        try {
            pollJson = await parseStrictJsonOrThrow(pollRes, 'ReVISE Verify CI ticket poll');
        }
        catch (parseErr) {
            if (pollRes.status === 502 || pollRes.status === 503 || pollRes.status === 504) {
                transientFailures += 1;
                if (transientFailures <= maxTransientRetries) {
                    await sleepFn(Math.min(10_000, intervalMs * transientFailures));
                    continue;
                }
            }
            throw parseErr;
        }
        const pollStatus = String(pollJson['status'] ?? '').toUpperCase();
        // Terminal failure explicitly reported by worker or crash-recovery supervisor (`status === 'FAILED'`)
        if (pollStatus === 'FAILED') {
            throw new Error(`ReVISE Verify CI job ${jobId} failed (HTTP ${pollRes.status}, ${String(pollJson['error_code'] ?? 'FAILED')}): ${String(pollJson['message'] ?? JSON.stringify(pollJson))}`);
        }
        if (pollRes.status === 502 || pollRes.status === 503 || pollRes.status === 504) {
            transientFailures += 1;
            if (transientFailures > maxTransientRetries) {
                throw new Error(`ReVISE Verify CI ticket poll failed after ${transientFailures} transient HTTP ${pollRes.status} responses.`);
            }
            await sleepFn(Math.min(10_000, intervalMs * transientFailures));
            continue;
        }
        if (!pollRes.ok) {
            throw new Error(`ReVISE Verify CI ticket poll returned HTTP ${pollRes.status}: ${String(pollJson['message'] ?? JSON.stringify(pollJson))}`);
        }
        transientFailures = 0;
        if (pollStatus === 'COMPLETED') {
            return pollJson;
        }
        const phaseNum = Number(pollJson['phase'] ?? 0);
        const phaseLbl = String(pollJson['phase_label'] ?? pollStatus);
        console.log(`[ReVISE Verify] Job ${jobId} [${pollStatus}] Phase ${phaseNum}/3 — ${phaseLbl}`);
    }
}
async function runGitHubActionMain(deps) {
    const apiKey = readActionInput('api-key');
    const deepVerify = readActionInput('deep-verify', 'false').toLowerCase() === 'true';
    const rawThreshold = readActionInput('fail-on-severity', 'HIGH').toUpperCase();
    const threshold = rawThreshold === 'CRITICAL' ||
        rawThreshold === 'HIGH' ||
        rawThreshold === 'MEDIUM' ||
        rawThreshold === 'LOW' ||
        rawThreshold === 'NONE'
        ? rawThreshold
        : 'HIGH';
    const apiUrl = readActionInput('api-url', process.env['NEXT_PUBLIC_APP_URL'] || 'https://reviseverify.com').replace(/\/+$/, '');
    const githubToken = readActionInput('github-token', process.env['GITHUB_TOKEN'] || '');
    const workspaceDir = process.env['GITHUB_WORKSPACE'] || process.cwd();
    if (!apiKey) {
        process.exitCode = 1;
        throw new Error('Input `api-key` (rv_live_...) is required.');
    }
    const entries = collectWorkspaceProductionZipEntries(workspaceDir);
    if (entries.length === 0) {
        console.log('[ReVISE Verify] No tracked Solidity, Rust, or Go production files found; skipping.');
        writeActionOutput('total-findings', '0');
        writeActionOutput('blocking-findings', '0');
        return;
    }
    const zipBuffer = buildDeterministicPkZipBuffer(entries);
    try {
        const oidcJwt = deps?.oidcTokenRequester
            ? await deps.oidcTokenRequester()
            : await requestGitHubActionsOidcIdToken('revise-verify', process.env, deps?.fetchImpl ?? fetch);
        const payload = await executeCiScanWithAsyncPolling({
            apiUrl,
            apiKey,
            oidcJwt,
            zipBuffer,
            deepVerify,
            fetchImpl: deps?.fetchImpl,
            maxPollDurationMs: deps?.maxPollDurationMs,
            fastPollIntervalMs: deps?.fastPollIntervalMs,
            steadyPollIntervalMs: deps?.steadyPollIntervalMs,
            sleepFn: deps?.sleepFn,
        });
        const findings = payload.findings ?? [];
        const blocking = countBlockingFindings(findings, threshold);
        const summaryMd = buildPullRequestSummaryCommentMarkdown(payload, threshold, apiUrl);
        writeActionOutput('job-id', String(payload.jobId ?? ''));
        writeActionOutput('total-findings', String(payload.total_findings_count ?? findings.length));
        writeActionOutput('blocking-findings', String(blocking));
        writeActionOutput('report-url', String(payload.reportUrl ?? ''));
        writeActionOutput('attestation-sha256', String(payload.attestation_sha256 ?? ''));
        const stepSummaryPath = process.env['GITHUB_STEP_SUMMARY'];
        if (stepSummaryPath) {
            node_fs_1.default.appendFileSync(stepSummaryPath, `${summaryMd}${node_os_1.default.EOL}`, 'utf8');
        }
        // Post or update PR comment when running on a pull_request event
        const eventPath = process.env['GITHUB_EVENT_PATH'];
        const repoSlug = process.env['GITHUB_REPOSITORY'] || '';
        if (githubToken && eventPath && repoSlug && node_fs_1.default.existsSync(eventPath)) {
            try {
                const evt = JSON.parse(node_fs_1.default.readFileSync(eventPath, 'utf8'));
                const prNum = evt.pull_request?.number;
                if (typeof prNum === 'number' && prNum > 0) {
                    await upsertPullRequestSummaryComment({
                        githubToken,
                        repository: repoSlug,
                        pullNumber: prNum,
                        bodyMarkdown: summaryMd,
                        fetchImpl: deps?.fetchImpl,
                    });
                }
            }
            catch (err) {
                console.warn(`[ReVISE Verify] Unable to post PR summary comment: ${err instanceof Error ? err.message : String(err)}`);
            }
        }
        if (blocking > 0) {
            process.exitCode = 1;
            console.error(`[ReVISE Verify] Gate failed: ${blocking} finding(s) met or exceeded severity threshold ${threshold}.`);
        }
        else {
            console.log(`[ReVISE Verify] Gate passed (${findings.length} total findings, 0 >= ${threshold}).`);
        }
    }
    catch (err) {
        // Strict Fail-Closed (`process.exitCode = 1`) on any terminal failure, timeout, or invalid JSON!
        process.exitCode = 1;
        throw err;
    }
}
if (typeof require !== 'undefined' && require.main === module) {
    runGitHubActionMain().catch((err) => {
        console.error(`[ReVISE Verify Error] ${err instanceof Error ? err.message : String(err)}`);
        process.exitCode = 1;
    });
}
