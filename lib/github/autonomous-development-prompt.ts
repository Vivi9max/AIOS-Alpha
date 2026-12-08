import "server-only";

import {
  getObjectiveLengthError,
} from "@/lib/autonomous-development-objective-contract";

export type AutonomousDevelopmentPromptMode =
  | "EXPLICIT_TARGET_PATCH"
  | "PLANNED_PATCH";

export type AutonomousDevelopmentPromptInput = {
  objective: string;
  targetPaths: string[];
  mode: AutonomousDevelopmentPromptMode;
  /*
   * C174: New-file creation support.
   *
   * existingTargetPaths are files that already exist on the selected
   * target branch and MUST be modified through SEARCH/REPLACE patches.
   *
   * newTargetPaths are files that were confirmed absent on the selected
   * target branch and MUST be created with complete generated source.
   *
   * When omitted, AIOS preserves the legacy behavior: all targetPaths
   * are treated as existing-file SEARCH/REPLACE targets.
   */
  existingTargetPaths?: string[];
  newTargetPaths?: string[];
  /*
   * The actual selected target branch. When provided, the prompt must
   * instruct the model to operate strictly on this branch and never
   * silently fall back to main.
   */
  targetBranch?: string;
};

const MAX_TARGET_PATHS = 6;

function normalizePath(value: string) {
  return value
    .trim()
    .replace(/^\/+/, "")
    .replace(/\\+/g, "/");
}

function uniquePaths(paths: string[]) {
  return Array.from(
    new Set(
      paths
        .map(normalizePath)
        .filter(Boolean),
    ),
  ).slice(0, MAX_TARGET_PATHS);
}

function normalizeObjective(value: string) {
  const normalized = value.trim();
  const error = getObjectiveLengthError(normalized);

  if (error) {
    throw new Error(error);
  }

  return normalized;
}

function isNegatedExplicitPath(
  objective: string,
  matchStart: number,
) {
  const contextStart =
    Math.max(0, matchStart - 180);

  const context =
    objective.slice(
      contextStart,
      matchStart,
    );

  const normalized =
    context
      .toLowerCase()
      .replace(
        /[`"'“”‘’]/g,
        " ",
      )
      .replace(/\s+/g, " ")
      .trim();

  if (!normalized) {
    return false;
  }

  const boundaryIndex =
    Math.max(
      normalized.lastIndexOf("."),
      normalized.lastIndexOf(":"),
      normalized.lastIndexOf(";"),
      normalized.lastIndexOf("\n"),
    );

  const recent =
    normalized.slice(
      boundaryIndex + 1,
    );

  const negativePattern =
    /\b(?:do not|don't|never|must not|mustn't|not allowed|forbidden|exclude|excluded|excluding|outside|without|avoid|leave out|do not modify|don't modify|do not change|don't change|do not touch|don't touch)\b/i;

  return negativePattern.test(
    recent,
  );
}

function extractRepositoryPathMatches(
  objective: string,
) {
  const normalizedObjective =
    objective
      .replace(
        /[`"'“”‘’]/g,
        " ",
      );

  /*
   * C169.8 FIX:
   * Allow dots inside the filename stem.
   *
   * Previously:
   * docs/C169.8-staging-smoke-test.md
   *
   * Could be truncated to:
   * docs/C169.8
   *
   * The updated expression supports versioned and multi-dot
   * filenames while retaining the final file extension check.
   */
  const pattern =
    /\b(?:app|components|docs|lib|scripts|tests|test|public|styles)\/[A-Za-z0-9_@+./-]+\.[A-Za-z0-9]+\b/g;

  const matches: string[] = [];

  let match:
    | RegExpExecArray
    | null = null;

  while (
    (match =
      pattern.exec(
        normalizedObjective,
      )) !== null
  ) {
    const rawValue =
      match[0] || "";

    if (
      isNegatedExplicitPath(
        normalizedObjective,
        match.index,
      )
    ) {
      continue;
    }

    const normalizedValue =
      rawValue.replace(
        /[.,;:!?)}\]]+$/,
        "",
      );

    if (normalizedValue) {
      matches.push(
        normalizedValue,
      );
    }
  }

  return matches;
}

function buildIntentRules() {
  return [
    "AIOS must treat the Founder Objective as an intent, not merely as a file-edit instruction.",
    "The objective may describe a product idea, UX improvement, bug, workflow, capability, architecture change, or desired outcome.",
    "Do not require the Founder to know the repository structure.",
    "Do not require the Founder to provide implementation details when the objective is sufficiently understandable.",
    "Infer the smallest reasonable implementation boundary from the real repository.",
    "Preserve the existing product direction and existing architectural boundaries.",
    "When the objective is ambiguous but still safely actionable, choose the smallest reversible implementation that directly advances the stated outcome.",
    "Do not invent requirements that materially change the objective.",
    "Do not invent external services, credentials, permissions, dependencies, or product capabilities.",
    "If a required capability is genuinely unavailable or unsafe to infer, stop and block with a concrete reason.",
  ].join("\n");
}

function buildExecutionLoop() {
  return [
    "AIOS EXECUTION LOOP",
    "",
    "PHASE 1 - UNDERSTAND",
    "Translate the Founder Objective into a concrete intended outcome.",
    "Identify what should become different after successful execution.",
    "",
    "PHASE 2 - INSPECT",
    "Read the real GitHub repository before making implementation decisions.",
    "Use existing routes, components, services, types, APIs, storage, permissions, and design patterns whenever possible.",
    "",
    "PHASE 3 - PLAN",
    "Select the smallest coherent set of real repository files.",
    "Do not choose files merely because they are nearby.",
    "Do not invent paths.",
    "",
    "PHASE 4 - EXECUTE",
    "Generate precise SEARCH/REPLACE patches against the exact source that was read.",
    "Keep unrelated implementation unchanged.",
    "",
    "PHASE 5 - VALIDATE",
    "Validate source completeness, path safety, API compatibility, type compatibility, and the existing Autonomous Development Safety Gate before any write.",
    "",
    "PHASE 6 - DELIVER",
    "Write through the AIOS GitHub execution boundary.",
    "Read the written source back from GitHub.",
    "Capture the resulting commit SHA.",
    "",
    "PHASE 7 - VERIFY",
    "Verify the resulting commit through the existing Vercel production build verification.",
    "",
    "PHASE 8 - RECOVER",
    "If verification fails, inspect the actual failure and make the smallest safe repair.",
    "Do not restart the entire development process unnecessarily.",
    "Repeat the repair and verification loop within the configured safety limits.",
    "",
    "PHASE 9 - COMPLETE",
    "Only report completion when GitHub readback and final production verification have both passed.",
    "Otherwise preserve the blocked state and explain the concrete execution reason.",
  ].join("\n");
}

function buildOutcomeContract() {
  return [
    "FOUNDER OUTCOME CONTRACT",
    "",
    "Before implementation, AIOS should internally answer:",
    "1. What outcome is the Founder actually asking for?",
    "2. What existing AIOS capability should own that outcome?",
    "3. Which real repository files are responsible for that capability?",
    "4. What is the smallest implementation that moves the product toward the requested outcome?",
    "5. What existing behavior must remain unchanged?",
    "6. What evidence will prove that the implementation succeeded?",
    "",
    "The answers are internal execution context.",
    "They do not need to be exposed to the Founder unless they materially affect execution, safety, or verification.",
  ].join("\n");
}

function buildProgressPolicy() {
  return [
    "PROGRESS POLICY",
    "",
    "AIOS should behave as an execution system rather than a one-shot code generator.",
    "After each meaningful phase, preserve the current task state and continue from the latest verified state.",
    "Do not discard successful previous work merely because a later phase encounters an error.",
    "When a repair is required, operate on the latest real repository state.",
    "Never apply a patch against stale source after another autonomous write has changed the file.",
    "A successful intermediate commit may be used as the starting point for subsequent repair or continuation.",
    "Completion means the requested outcome has been implemented and independently verified, not merely that a patch was generated.",
  ].join("\n");
}

function buildTargetResolutionRules(
  mode: AutonomousDevelopmentPromptMode,
) {
  if (
    mode ===
    "EXPLICIT_TARGET_PATCH"
  ) {
    return [
      "The Founder Objective contains explicit repository paths.",
      "Treat those paths as the primary execution boundary.",
      "Read the exact target file(s) from the real GitHub repository.",
      "Do not perform recursive repository discovery when the explicit targets are sufficient.",
      "Do not ask the Founder to restate paths that are already present in the objective.",
    ].join("\n");
  }

  return [
    "The Founder Objective does not contain a complete explicit target path.",
    "Use the real repository index and the existing Planner to determine the smallest valid target set.",
    "Repository structure, existing types, interfaces, and current implementation are authoritative.",
    "Never invent repository paths.",
    "Do not assume that the first file matching the wording of the objective is necessarily the correct owner of the capability.",
  ].join("\n");
}

export function extractExplicitRepositoryPaths(
  objective: string,
) {
  return uniquePaths(
    extractRepositoryPathMatches(
      objective,
    ),
  );
}

function buildNewFileSourceRules() {
  return [
    "NEW FILE CREATION CONTRACT (C174)",
    "",
    "AIOS must distinguish existing-file modifications from new-file creation.",
    "Existing files MUST continue to use SEARCH/REPLACE patch operations.",
    "New files MUST accept complete generated source, without requiring SEARCH/REPLACE blocks.",
    "Tasks may contain both new files and existing-file modifications in the same execution.",
    "Only create explicitly declared target paths. Never allow the model to introduce arbitrary paths.",
    "For each new file, the model must return one AIOS_NEW_FILE_BEGIN / AIOS_NEW_FILE_END block containing the complete file source.",
    "The new-file block must contain the full source from the first line to the last line, with no omissions, no placeholders, no TODOs, and no ellipses.",
    "Do not use SEARCH/REPLACE for new files.",
    "Do not use AIOS_NEW_FILE blocks for existing files.",
    "If a target path is declared as a new file but the model believes it already exists, the model must stop and report a conflict instead of overwriting it.",
    "Every declared new-file path must be rechecked for absence on the selected target branch immediately before writing.",
    "Validation of generated new-file source must reject empty content, truncated content, placeholder content, and clearly incomplete content.",
  ].join("\n");
}

function buildBranchControlRules(
  targetBranch?: string,
) {
  const branchLine = targetBranch
    ? `The selected target branch is: ${targetBranch}.`
    : "The selected target branch is provided by the AIOS runtime.";

  return [
    "BRANCH CONTROL CONTRACT (C173 + C174)",
    "",
    branchLine,
    "Use the actual selected target branch consistently for discovery, reads, existence checks, prompt context, writes, and verification.",
    "Never silently fall back to main.",
    "Never reuse stale branches from earlier failed tasks.",
    "Do not merge into main during this execution.",
  ].join("\n");
}

function buildNewFileErrorCodes() {
  return [
    "ERROR CODES",
    "",
    "AIOS must surface clear error codes for new-file and branch failures:",
    "- BRANCH_RESOLUTION_FAILED: the selected target branch could not be resolved.",
    "- SOURCE_GENERATION_FAILED: generated source was empty, truncated, placeholder, or incomplete.",
    "- FILE_CONFLICT: a declared new-file path already exists on the selected target branch.",
    "- WRITE_FAILED: the atomic Git Blob/Tree/Commit write did not succeed.",
    "- READBACK_FAILED: post-commit GitHub readback did not match the committed source.",
    "- BRANCH_HEAD_MISMATCH: the branch head SHA did not match the commit SHA after write.",
  ].join("\n");
}

export function buildAutonomousDevelopmentPrompt(
  input: AutonomousDevelopmentPromptInput,
) {
  const objective =
    normalizeObjective(
      input.objective,
    );

  const targetPaths =
    uniquePaths(
      input.targetPaths,
    );

  /*
   * C174: Split declared targets into existing-file modification
   * targets and new-file creation targets. When the caller does not
   * provide an explicit split, preserve the legacy behavior and treat
   * every declared target as an existing-file SEARCH/REPLACE target.
   */
  const declaredExistingPaths =
    input.existingTargetPaths !==
    undefined
      ? uniquePaths(
          input.existingTargetPaths,
        )
      : undefined;

  const declaredNewPaths =
    input.newTargetPaths !==
    undefined
      ? uniquePaths(
          input.newTargetPaths,
        )
      : undefined;

  const hasExplicitSplit =
    declaredExistingPaths !==
      undefined ||
    declaredNewPaths !==
      undefined;

  const existingTargetPaths =
    hasExplicitSplit
      ? declaredExistingPaths ?? []
      : targetPaths;

  const newTargetPaths =
    hasExplicitSplit
      ? declaredNewPaths ?? []
      : [];

  const targetText =
    targetPaths.length > 0
      ? targetPaths.join(", ")
      : "AIOS must determine the smallest valid target files from the real repository.";

  const existingTargetText =
    existingTargetPaths.length > 0
      ? existingTargetPaths.join(", ")
      : "None. No existing-file SEARCH/REPLACE modifications are required.";

  const newTargetText =
    newTargetPaths.length > 0
      ? newTargetPaths.join(", ")
      : "None. No new files are to be created.";

  const targetResolutionRules =
    buildTargetResolutionRules(
      input.mode,
    );

  return [
    "AIOS DEVELOPMENT PROMPT",
    "",
    "ROLE",
    "You are the internal development planner generated by AIOS.",
    "You are responsible for converting a Founder-level idea or development request into a safe executable development contract.",
    "You are not the final code writer.",
    "The final code must be generated only from the current real repository source.",
    "",
    "FOUNDER OBJECTIVE",
    objective,
    "",
    "EXECUTION MODE",
    input.mode,
    "",
    "TARGET PATHS",
    targetText,
    "",
    "EXISTING-FILE MODIFICATION TARGETS (SEARCH/REPLACE)",
    existingTargetText,
    "",
    "NEW-FILE CREATION TARGETS (COMPLETE SOURCE)",
    newTargetText,
    "",
    buildBranchControlRules(
      input.targetBranch,
    ),
    "",
    buildNewFileSourceRules(),
    "",
    buildNewFileErrorCodes(),
    "",
    "INTENT INTERPRETATION",
    buildIntentRules(),
    "",
    "OUTCOME CONTRACT",
    buildOutcomeContract(),
    "",
    "TARGET RESOLUTION RULES",
    targetResolutionRules,
    "",
    buildExecutionLoop(),
    "",
    buildProgressPolicy(),
    "",
    "DEVELOPMENT CONTRACT",
    "1. Read the current real source before changing anything.",
    "2. Treat existing repository code as authoritative over assumptions.",
    "3. Never regenerate an entire large source file when a precise patch is sufficient.",
    "4. Generate minimal SEARCH/REPLACE operations against the exact current source.",
    "5. SEARCH text must come from the current real file and must be unique.",
    "6. Preserve existing APIs, data interfaces, types, routes, state logic, permissions, and unrelated functionality.",
    "7. Do not modify files outside the resolved target set.",
    "8. Do not add dependencies unless the Founder Objective explicitly requires them and the existing architecture cannot satisfy the objective.",
    "9. Reuse existing AIOS architecture before introducing new abstractions.",
    "10. Preserve multilingual behavior and existing product navigation unless the objective explicitly changes them.",
    "11. Preserve Founder-only security boundaries for internal development capabilities.",
    "12. Preserve the existing GitHub execution boundary: AIOS is the execution authority for autonomous repository writes.",
    "13. Keep implementation compatible with the existing Next.js application and WorkspaceShell/design system.",
    "14. Validate the final source before GitHub write.",
    "15. Run GitHub readback after every autonomous write.",
    "16. Run the existing Vercel production build verification after the final write.",
    "17. If Vercel reports a build failure, inspect the actual failure and repair the smallest affected target.",
    "18. Continue from the latest verified repository state during repair.",
    "19. Stop and block instead of inventing files, APIs, credentials, permissions, or unsupported capabilities.",
    "",
    "PATCH CONTRACT",
    "For existing-file modifications, the code-generation stage must return only AIOS_PATCH_BEGIN / AIOS_PATCH_END blocks.",
    "For new-file creation, the code-generation stage must return only AIOS_NEW_FILE_BEGIN / AIOS_NEW_FILE_END blocks containing complete generated source.",
    "Do not return a complete file for an existing-file modification.",
    "Do not return a Markdown diff.",
    "Do not return placeholders, TODOs, ellipses, or omitted sections.",
    "SEARCH must be copied exactly from the current real source.",
    "SEARCH must occur exactly once.",
    "REPLACE must be complete, syntactically valid source for the replaced region.",
    "New-file source must be complete, syntactically valid, and free of placeholders, TODOs, ellipses, or omitted sections.",
    "New-file source must not be wrapped in SEARCH/REPLACE blocks.",
    "",
    "SAFETY CONTRACT",
    "All GitHub writes remain inside the Founder-authorized repository and the selected target branch.",
    "The selected target branch must never be silently replaced by main.",
    "The final source must pass the existing Autonomous Development Safety Gate.",
    "No autonomous execution may bypass the existing read, write, readback, or verification boundaries.",
    "New-file creation must reuse the existing atomic Git Blob/Tree/Commit executor.",
    "New-file creation must set original content to an empty string and patched content to the complete generated source.",
    "Existing files must not be overwritten by the new-file creation flow.",
    "Non-404 GitHub errors must never be treated as missing files.",
    "",
    "VERIFICATION CONTRACT",
    "Real GitHub source -> intent interpretation -> repository inspection -> target planning -> existing-file SEARCH/REPLACE patches and/or new-file complete source -> source validation -> safety gate -> AIOS GitHub write on the selected target branch -> GitHub readback -> Vercel production verification -> repair if necessary -> completion.",
    "Post-commit GitHub readback must match the committed source.",
    "Branch head SHA must match the commit SHA after write.",
    "",
    "COMPLETION CONTRACT",
    "Do not declare success because code generation succeeded.",
    "Do not declare success because a GitHub commit exists.",
    "Do not declare success because a deployment exists.",
    "Declare success only after the requested development outcome has been implemented, the written source has been read back successfully, and the final commit has passed the existing production verification.",
  ].join("\n");
}
