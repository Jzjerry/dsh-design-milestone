/**
 * Stable error codes surfaced to the Agent and to the panel.
 *
 * Every failure that a caller can act on carries one of these codes so that
 * tool output and UI text stay consistent instead of parsing prose.
 */
export const ErrorCode = {
  NOT_GIT_REPO: 'NOT_GIT_REPO',
  NOT_INITIALIZED: 'NOT_INITIALIZED',
  ALREADY_INITIALIZED: 'ALREADY_INITIALIZED',
  INVALID_SCHEMA: 'INVALID_SCHEMA',
  INVALID_ARGUMENT: 'INVALID_ARGUMENT',
  UNKNOWN_PRESET: 'UNKNOWN_PRESET',
  DIRTY_WORKTREE: 'DIRTY_WORKTREE',
  PROTECTED_FILE_MODIFIED: 'PROTECTED_FILE_MODIFIED',
  PROTECTED_FILE_DENIED: 'PROTECTED_FILE_DENIED',
  APPROVAL_REQUIRED: 'APPROVAL_REQUIRED',
  PIPELINE_NOT_TRACKED: 'PIPELINE_NOT_TRACKED',
  EXECUTABLE_NOT_FOUND: 'EXECUTABLE_NOT_FOUND',
  RUN_TIMEOUT: 'RUN_TIMEOUT',
  RUN_FAILED: 'RUN_FAILED',
  RUN_NOT_FOUND: 'RUN_NOT_FOUND',
  EXTRACT_FAILED: 'EXTRACT_FAILED',
  EXTRACTOR_UNSUPPORTED: 'EXTRACTOR_UNSUPPORTED',
  FORMULA_INVALID: 'FORMULA_INVALID',
  EVIDENCE_ESCAPE: 'EVIDENCE_ESCAPE',
  WORKDIR_UNAVAILABLE: 'WORKDIR_UNAVAILABLE',
  GIT_FAILED: 'GIT_FAILED',
  STORE_CORRUPT: 'STORE_CORRUPT',
  BRANCH_FAILED: 'BRANCH_FAILED',
};

export class MilestoneError extends Error {
  /**
   * @param {string} code one of {@link ErrorCode}
   * @param {string} message short human-readable sentence
   * @param {Record<string, unknown>} [details] structured context for the caller
   */
  constructor(code, message, details) {
    super(message);
    this.name = 'MilestoneError';
    this.code = code;
    this.details = details ?? {};
  }
}

export function fail(code, message, details) {
  throw new MilestoneError(code, message, details);
}

/** Convert any thrown value into a stable tool/UI failure payload. */
export function describeFailure(error) {
  if (error instanceof MilestoneError) {
    return {
      code: error.code,
      message: error.message,
      ...(Object.keys(error.details).length > 0 ? { details: error.details } : {}),
    };
  }
  const message = error instanceof Error ? error.message : String(error);
  return { code: 'INTERNAL', message };
}
