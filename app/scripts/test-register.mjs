#!/usr/bin/env node

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

const BASE_URL = (process.env.BASE_URL ?? "http://localhost:3000").replace(
  /\/+$/,
  "",
);
const REGISTER_URL = `${BASE_URL}/api/register`;
const RUN_WRITE_TESTS = process.argv.slice(2).includes("--write");

let passed = 0;
let failed = 0;

function hasNoStoreCacheControl(response) {
  const header = response.headers.get("cache-control") ?? "";
  return header
    .toLowerCase()
    .split(",")
    .map((directive) => directive.trim())
    .includes("no-store");
}

async function postRegister({ headers = {}, body } = {}) {
  const response = await fetch(REGISTER_URL, {
    method: "POST",
    headers,
    body,
  });

  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  return { response, json, text };
}

async function runTest(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed += 1;
    const message = err instanceof Error ? err.message : String(err);
    console.error(`FAIL: ${name} - ${message}`);
  }
}

console.log(`Testing POST ${REGISTER_URL}`);
console.log(
  RUN_WRITE_TESTS
    ? "Mode: zero-write + --write tests enabled"
    : "Mode: zero-write tests only (pass --write to run tests that create records)",
);

// ---------------------------------------------------------------------------
// Default zero-write tests
// All requests below fail in verifySameOrigin, isJsonRequest, or
// validateRegistration before Firebase Admin is initialized or called.
// ---------------------------------------------------------------------------

await runTest(
  "Origin https://evil.example returns 403 and Cache-Control: no-store",
  async () => {
    const { response, json } = await postRegister({
      headers: {
        "Content-Type": "application/json",
        Origin: "https://evil.example",
      },
      body: JSON.stringify({}),
    });

    assert.equal(response.status, 403, `Expected 403, got ${response.status}`);
    assert.equal(
      hasNoStoreCacheControl(response),
      true,
      `Expected Cache-Control to include no-store, got "${response.headers.get("cache-control")}"`,
    );
    assert.equal(json?.error, "Forbidden origin.");
  },
);

await runTest(
  "Content-Type: text/plain returns 415 and Cache-Control: no-store",
  async () => {
    const { response, json } = await postRegister({
      headers: {
        "Content-Type": "text/plain",
      },
      body: "plain text payload",
    });

    assert.equal(response.status, 415, `Expected 415, got ${response.status}`);
    assert.equal(
      hasNoStoreCacheControl(response),
      true,
      `Expected Cache-Control to include no-store, got "${response.headers.get("cache-control")}"`,
    );
    assert.equal(json?.error, "Content-Type must be application/json.");
  },
);

await runTest(
  "Invalid team payload returns 400 with fieldErrors for teamName, college, difficulty, and members",
  async () => {
    const { response, json } = await postRegister({
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        teamName: "A",
        college: "X",
        difficulty: "expert",
        members: [],
      }),
    });

    assert.equal(response.status, 400, `Expected 400, got ${response.status}`);
    assert.equal(
      hasNoStoreCacheControl(response),
      true,
      `Expected Cache-Control to include no-store, got "${response.headers.get("cache-control")}"`,
    );
    assert.equal(json?.error, "Please fix the highlighted fields.");
    assert.equal(
      json?.fieldErrors?.teamName,
      "Team name must be between 2 and 80 characters.",
    );
    assert.equal(
      json?.fieldErrors?.college,
      "College name must be between 2 and 120 characters.",
    );
    assert.equal(
      json?.fieldErrors?.difficulty,
      "Select a valid difficulty option.",
    );
    assert.equal(
      json?.fieldErrors?.members,
      "Team must have between 1 and 4 member(s).",
    );
  },
);

await runTest(
  "Invalid member payload returns 400 with matching fieldErrors including members.0.name and members.2.email",
  async () => {
    const { response, json } = await postRegister({
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        teamName: "Byte Runners",
        college: "Test Institute of Technology",
        difficulty: "medium",
        members: [
          {
            name: "A",
            mobile: "12345",
            email: "not-an-email",
            password: "short",
          },
          {
            name: "Valid Member",
            mobile: "+91 98765-43210",
            email: "Dup@Example.com",
            password: "validPassword123",
          },
          {
            name: "Duplicate Email Member",
            mobile: "9876543210",
            email: "dup@example.com",
            password: "validPassword123",
          },
        ],
      }),
    });

    assert.equal(response.status, 400, `Expected 400, got ${response.status}`);
    assert.equal(
      hasNoStoreCacheControl(response),
      true,
      `Expected Cache-Control to include no-store, got "${response.headers.get("cache-control")}"`,
    );
    assert.equal(json?.error, "Please fix the highlighted fields.");
    assert.equal(
      json?.fieldErrors?.["members.0.name"],
      "Name must be between 2 and 80 characters.",
    );
    assert.equal(
      json?.fieldErrors?.["members.0.mobile"],
      "Enter a valid mobile number (10\u201315 digits).",
    );
    assert.equal(
      json?.fieldErrors?.["members.0.email"],
      "Enter a valid email address.",
    );
    assert.equal(
      json?.fieldErrors?.["members.0.password"],
      "Password must be between 8 and 128 characters.",
    );
    assert.equal(
      json?.fieldErrors?.["members.2.email"],
      "Duplicate email within this team.",
    );
    for (const key of Object.keys(json?.fieldErrors ?? {})) {
      assert.equal(
        key.startsWith("members.1"),
        false,
        `Unexpected field error for valid member 1: ${key}`,
      );
    }
  },
);

// ---------------------------------------------------------------------------
// Opt-in write tests (--write)
// Gated behind --write because successful registration creates persistent
// Firebase Auth users and Firestore records (teamNames, teams, uids, users)
// that must be cleaned up manually or run against an isolated test environment.
// ---------------------------------------------------------------------------

if (RUN_WRITE_TESTS) {
  const runId = `${Date.now()}-${randomBytes(3).toString("hex")}`;
  const uniqueTeamName = `Register Test ${runId}`;
  const uniqueEmail = `b2b-register-test-${runId}@example.com`;
  const altEmail = `b2b-register-dup-team-${runId}@example.com`;

  await runTest("Successful registration returns 201", async () => {
    const { response, json } = await postRegister({
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        teamName: uniqueTeamName,
        college: "Test Engineering College",
        difficulty: "easy",
        members: [
          {
            name: "Test Participant One",
            mobile: "+91 98765-43210",
            email: uniqueEmail,
            password: "TestPassword123!",
          },
        ],
      }),
    });

    assert.equal(response.status, 201, `Expected 201, got ${response.status}`);
    assert.equal(
      hasNoStoreCacheControl(response),
      true,
      `Expected Cache-Control to include no-store, got "${response.headers.get("cache-control")}"`,
    );
    assert.match(json?.team?.id ?? "", /^TEAM-[A-HJ-NP-Z2-9]{6}$/);
    assert.equal(json?.team?.name, uniqueTeamName);
    assert.equal(json?.team?.college, "Test Engineering College");
    assert.equal(json?.team?.difficulty, "easy");
    assert.equal(Array.isArray(json?.participants), true);
    assert.equal(json?.participants?.length, 1);
    assert.equal(json?.participants?.[0]?.name, "Test Participant One");
    assert.equal(json?.participants?.[0]?.email, uniqueEmail);
    assert.match(
      json?.participants?.[0]?.participantUid ?? "",
      /^B2B-[A-HJ-NP-Z2-9]{6}$/,
    );
  });

  await runTest("Duplicate team name returns 409", async () => {
    const { response, json } = await postRegister({
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        teamName: `  ${uniqueTeamName.toUpperCase()}  `,
        college: "Test Engineering College",
        difficulty: "easy",
        members: [
          {
            name: "Test Participant Two",
            mobile: "9876543210",
            email: altEmail,
            password: "TestPassword123!",
          },
        ],
      }),
    });

    assert.equal(response.status, 409, `Expected 409, got ${response.status}`);
    assert.equal(
      hasNoStoreCacheControl(response),
      true,
      `Expected Cache-Control to include no-store, got "${response.headers.get("cache-control")}"`,
    );
    assert.equal(json?.error, "Team name is already registered.");
    assert.equal(
      json?.fieldErrors?.teamName,
      "Team name is already registered.",
    );
  });

  await runTest("Duplicate email returns 409", async () => {
    const { response, json } = await postRegister({
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        teamName: `Register Test DupEmail ${runId}`,
        college: "Test Engineering College",
        difficulty: "hard",
        members: [
          {
            name: "Test Participant Three",
            mobile: "9876543211",
            email: uniqueEmail,
            password: "TestPassword123!",
          },
        ],
      }),
    });

    assert.equal(response.status, 409, `Expected 409, got ${response.status}`);
    assert.equal(
      hasNoStoreCacheControl(response),
      true,
      `Expected Cache-Control to include no-store, got "${response.headers.get("cache-control")}"`,
    );
    assert.equal(json?.error, "An account with this email already exists.");
    assert.equal(
      json?.fieldErrors?.["members.0.email"],
      "An account with this email already exists.",
    );
  });
} else {
  console.log(
    "SKIP: --write tests (201 registration, 409 duplicate team name, 409 duplicate email)",
  );
}

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
}
