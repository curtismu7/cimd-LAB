import { test, expect } from "vitest";
import { UC1_RUN, UC1_DENY_RUN } from "./fixtures.js";

// Pin the mock token-endpoint calls to the PingOne documentation so the evidence screens show
// the real wire shape, even in Mock mode.
// Source: developer.pingidentity.com/pingone-api/auth/openid-connect-oauth-2/token/token-token_exchange
// (CLIENT_SECRET_BASIC sample: Content-Type form-urlencoded + Authorization: Basic; RFC 8693 token-type fields).

const exchange = UC1_RUN.find((hop) => hop.kind === "token-exchange");
const agentToken = UC1_RUN.find((hop) => hop.kind === "actor-token");

test("token-exchange request uses the Ping-documented headers", () => {
  expect(exchange.request.method).toBe("POST");
  expect(exchange.request.url).toMatch(/\/as\/token$/);
  expect(exchange.request.headers["content-type"]).toBe("application/x-www-form-urlencoded");
  expect(exchange.request.headers.authorization).toMatch(/^Basic /);
});

test("token-exchange body carries the RFC 8693 / Ping-documented form fields", () => {
  const b = exchange.request.body;
  expect(b.grant_type).toBe("urn:ietf:params:oauth:grant-type:token-exchange");
  expect(b.subject_token_type).toBe("urn:ietf:params:oauth:token-type:access_token");
  expect(b.actor_token_type).toBe("urn:ietf:params:oauth:token-type:access_token");
  expect(b.requested_token_type).toBe("urn:ietf:params:oauth:token-type:access_token");
  expect(b.scope).toBe("accounts:read");
  // Auth0-style `audience` is not in the Ping-documented request model; scope narrows the resource.
  expect(b).not.toHaveProperty("audience");
});

test("agent client-credentials call uses Basic auth, not body credentials", () => {
  expect(agentToken.request.headers["content-type"]).toBe("application/x-www-form-urlencoded");
  expect(agentToken.request.headers.authorization).toMatch(/^Basic /);
  expect(agentToken.request.body.grant_type).toBe("client_credentials");
  expect(agentToken.request.body).not.toHaveProperty("client_secret");
});

test("token-exchange response matches the Ping-documented shape", () => {
  const b = exchange.response.body;
  expect(b.issued_token_type).toBe("urn:ietf:params:oauth:token-type:access_token");
  expect(b.token_type).toBe("Bearer");
  expect(b.scope).toBe("accounts:read");
});

test("the refused run requests and receives only openid before its insufficient_scope refusal", () => {
  const deniedExchange = UC1_DENY_RUN.find((hop) => hop.kind === "token-exchange");
  expect(deniedExchange.request.body.scope).toBe("openid");
  expect(deniedExchange.response.body.scope).toBe("openid");
  expect(deniedExchange.claimDiff.after.scope).toBe("openid");
  expect(deniedExchange.request.body.requested_token_type).toBe("urn:ietf:params:oauth:token-type:access_token");
  expect(UC1_DENY_RUN.find((hop) => hop.kind === "gateway-check").response.body.error).toBe("insufficient_scope");
});
