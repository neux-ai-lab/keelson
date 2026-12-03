// Git host contract (§20, §21, §40, §41). Internal term: ChangeRequest.
import type { Capabilities } from "@/core/capabilities.ts";
import type { Branch, ChangeRequest, CreateCRInput, UpdateCRInput } from "@/core/models.ts";

export interface ListCROptions {
  isIncludingMerged?: boolean;
}

/**
 * Implementations must send `input.body` unchanged. `input.ticketId` only
 * populates `ticketIds` on the returned ChangeRequest — appending a link line
 * here would duplicate the one core already composed.
 */
export interface GitProvider {
  readonly host: string;
  /** Display noun for this host — "Pull Request" or "Merge Request". */
  crNoun(): string;
  /** Display abbreviation — "PR" or "MR". */
  crShort(): string;
  capabilities(): Capabilities;
  listBranches(cwd: string): Promise<Branch[]>;
  /**
   * Open (and draft) CRs by default. `isIncludingMerged` is for stack planning only:
   * a merged parent must be visible to retarget its children.
   */
  listChangeRequests(cwd: string, options?: ListCROptions): Promise<ChangeRequest[]>;
  getChangeRequest(cwd: string, id: string): Promise<ChangeRequest | null>;
  createChangeRequest(cwd: string, input: CreateCRInput): Promise<ChangeRequest>;
  updateChangeRequest(cwd: string, id: string, input: UpdateCRInput): Promise<ChangeRequest>;
}
