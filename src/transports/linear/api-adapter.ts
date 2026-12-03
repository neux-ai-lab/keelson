// Linear over the GraphQL API.
import type { CreateTicketInput, Ticket, UpdateTicketInput } from "@/core/models.ts";
import { BaseTransportProvider } from "@/transports/base-provider.ts";
import {
  linearCreateResponseSchema,
  linearGetResponseSchema,
  linearSearchResponseSchema,
  parseValue,
} from "@/transports/schemas.ts";

const LINEAR_GRAPHQL_URL = "https://api.linear.app/graphql";
/** `fetch` has no default timeout — without this a hung host hangs the CLI. */
const REQUEST_TIMEOUT_MS = 10_000;

const SEARCH_QUERY = `query($q:String!){ issues(filter:{title:{contains:$q}}) { nodes { id identifier title url } } }`;
const GET_QUERY = `query($id:String!){ issue(id:$id){ id identifier title url } }`;
const CREATE_MUTATION = `mutation($t:String!,$ti:String!){ issueCreate(input:{teamId:$t,title:$ti}){ issue{ id identifier title url } } }`;
const UPDATE_MUTATION = `mutation($id:String!,$ti:String){ issueUpdate(id:$id,input:{title:$ti}){ success } }`;

export class LinearAPIAdapter extends BaseTransportProvider {
  readonly id = "linear:api";
  readonly transport = "api" as const;
  readonly provider = "linear";

  private token(): string {
    const token = process.env["LINEAR_API_KEY"] ?? process.env["LINEAR_TOKEN"] ?? "";
    if (!token) throw new Error("LINEAR_API_KEY not set");
    return token;
  }

  private async gql(query: string, variables: Record<string, unknown> = {}): Promise<unknown> {
    const res = await fetch(LINEAR_GRAPHQL_URL, {
      method: "POST",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: { "Content-Type": "application/json", Authorization: this.token() },
      body: JSON.stringify({ query, variables }),
    });
    if (!res.ok) throw new Error(`Linear API ${res.status}`);
    return res.json();
  }

  async search(query: string): Promise<Ticket[]> {
    const parsed = parseValue(linearSearchResponseSchema, await this.gql(SEARCH_QUERY, { q: query }));
    if (!parsed) return [];
    return parsed.data.issues.nodes.map((node) => ({
      id: node.identifier ?? node.id,
      title: node.title ?? node.id,
      url: node.url,
      provider: "linear",
    }));
  }

  async get(id: string): Promise<Ticket | null> {
    try {
      const parsed = parseValue(linearGetResponseSchema, await this.gql(GET_QUERY, { id }));
      const issue = parsed?.data.issue;
      return issue ? { id: issue.identifier ?? issue.id, title: issue.title ?? issue.identifier ?? issue.id, url: issue.url, provider: "linear" } : null;
    } catch {
      return null;
    }
  }

  async create(input: CreateTicketInput): Promise<Ticket> {
    const parsed = parseValue(
      linearCreateResponseSchema,
      await this.gql(CREATE_MUTATION, { t: process.env["LINEAR_TEAM"] ?? "", ti: input.title }),
    );
    if (!parsed) throw new Error("Linear issueCreate returned an unrecognised payload");
    const issue = parsed.data.issueCreate.issue;
    return { id: issue.identifier ?? issue.id, title: issue.title ?? input.title, url: issue.url, provider: "linear" };
  }

  async update(id: string, input: UpdateTicketInput): Promise<Ticket> {
    // Only send what changed: an empty string would blank the issue title.
    if (input.title !== undefined) await this.gql(UPDATE_MUTATION, { id, ti: input.title });
    return (await this.get(id)) ?? { id, title: input.title ?? id, provider: "linear" };
  }
}
