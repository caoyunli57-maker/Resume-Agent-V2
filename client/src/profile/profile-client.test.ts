import { deepStrictEqual, rejects, strictEqual } from "node:assert";
import { ProfileClient } from "./profile-client.js";
import type { BasicProfile } from "./profile-types.js";

const calls: Array<{ url: string; init?: RequestInit }> = [];
let responseStatus = 200;
let responseBody: unknown = {};

const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
  calls.push({ url: String(input), init });
  return {
    ok: responseStatus >= 200 && responseStatus < 300,
    status: responseStatus,
    json: async () => responseBody,
  } as Response;
}) as typeof fetch;

const client = new ProfileClient("http://localhost:8001/", mockFetch, 1_000);
const basic: BasicProfile = {
  name: "Test User",
  phone: "",
  email: "",
  github: "",
  blog: "",
  location: "",
};

responseBody = basic;
deepStrictEqual(await client.getSection("basic"), basic);
strictEqual(calls.at(-1)?.url, "http://localhost:8001/profile/basic");

responseBody = { valid: true, errors: [] };
deepStrictEqual(await client.validate("basic", basic), { valid: true, errors: [] });
deepStrictEqual(JSON.parse(String(calls.at(-1)?.init?.body)), { section: "basic", data: basic });

responseBody = {
  saved: true,
  section: "basic",
  backupCreated: true,
  reloaded: true,
};
const saved = await client.updateSection("basic", basic);
strictEqual(calls.at(-1)?.init?.method, "PUT");
strictEqual(saved.reloaded, true);

responseBody = { sectionSchemas: { basic: { type: "object" } } };
const schema = await client.getSchema();
strictEqual(typeof schema.sectionSchemas?.basic, "object");

responseStatus = 422;
await rejects(() => client.updateSection("basic", basic), /HTTP 422/);

console.log("profile-client: 5 passed, 0 failed");
