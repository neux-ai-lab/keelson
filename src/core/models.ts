// Core domain models — provider-neutral terminology (§2).
// Internally: ChangeRequest. Display mapping: GitHub → Pull Request, GitLab → Merge Request.
import type { ProjectConfig } from "@/core/config/schema.ts";

/**
 * Open unions: the listed values are the known ones (and autocomplete), while
 * `AnyString` keeps user-configured ids (custom providers, unknown harnesses)
 * assignable. A plain `| string` would collapse the union and lose the hints.
 */
type AnyString = string & NonNullable<unknown>;

export type HarnessId = "codex" | "claude-code" | "opencode" | "cursor" | "gemini" | "generic" | AnyString;
export type ProviderId = "linear" | "jira" | "github-issues" | "generic" | AnyString;
export type TransportId = "mcp" | "cli" | "api" | AnyString;
export type GitHostId = "github" | "gitlab" | "generic" | AnyString;
export type CRState = "open" | "draft" | "merged" | "closed";
export type TicketStatus = "open" | "in_progress" | "done" | "closed" | AnyString;

export interface Harness {
  id: HarnessId;
  displayName: string;
}

export interface Provider {
  id: ProviderId;
  displayName: string;
}

export interface Transport {
  id: TransportId;
  displayName: string;
}

export interface Repository {
  host: GitHostId;
  remoteUrl?: string;
  rootDir?: string;
  defaultBase?: string;
}

export interface Ticket {
  /** Provider-native key, e.g. `AUTH-421`, `PROJ-123`, `#42`. */
  id: string;
  title: string;
  url?: string;
  provider: ProviderId;
  status?: TicketStatus;
  body?: string;
}

export interface Branch {
  name: string;
  ticketId?: string;
  isCurrent?: boolean;
  upstream?: string;
}

export interface ChangeRequest {
  /** Host-prefixed id — `#100` on GitHub, `!100` on GitLab. */
  id: string;
  number: number;
  title: string;
  head: string;
  base: string;
  state: CRState;
  ticketIds: string[];
  url?: string;
  host: GitHostId;
  isDraft?: boolean;
  body?: string;
}

export interface Dependency {
  /** CR id that depends on `to`. */
  from: string;
  to: string;
  kind: "depends_on" | "blocks";
}

export interface StackItem {
  order: number;
  branch: string;
  /** CR id, absent while the branch has no change request yet. */
  changeRequest?: string;
  status: CRState | "missing";
  base: string;
}

export interface Stack {
  /** Ticket id when the stack is ticket-rooted, otherwise the root branch. */
  id: string;
  ticketId?: string;
  ticketTitle?: string;
  /** Ultimate base of the whole stack, e.g. `main`. */
  base: string;
  items: StackItem[];
  dependencies: Dependency[];
}

export interface Detection {
  kind: "harness" | "provider" | "transport" | "git";
  name: string;
  /** 0..1 — detectors below the caller's threshold are discarded. */
  confidence: number;
  evidence: string[];
}

export interface CreateTicketInput {
  title: string;
  body?: string;
  provider?: ProviderId;
}

export interface UpdateTicketInput {
  title?: string;
  body?: string;
  status?: TicketStatus;
}

export interface CreateCRInput {
  title: string;
  body?: string;
  head: string;
  base: string;
  isDraft?: boolean;
  ticketId?: string;
}

export interface UpdateCRInput {
  title?: string;
  body?: string;
  base?: string;
}

export interface CreateStackInput {
  ticketId?: string;
  base?: string;
  branches: string[];
  shouldSkipTicket?: boolean;
}

export interface Ctx {
  cwd: string;
  config?: ProjectConfig;
}
