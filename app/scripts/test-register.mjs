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
  "Invalid team payload (including old difficulty 'easy') returns 400 with fieldErrors for teamName, college, difficulty, and members",
  async () => {
    const { response, json } = await postRegister({
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        teamName: "A",
        college: "X",
        difficulty: "easy",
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
      "Select a valid difficulty (EAS, MED, or HRD).",
    );
    assert.equal(
      json?.fieldErrors?.members,
      "Team must have between 2 and 4 member(s).",
    );
  },
);

await runTest(
  "Single-member team payload returns 400 with fieldErrors.members",
  async () => {
    const { response, json } = await postRegister({
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        teamName: "Solo Squad",
        college: "Test Institute of Technology",
        difficulty: "EAS",
        members: [
          {
            name: "Only Member",
            mobile: "+91 98765-43210",
            email: "solo.member@example.com",
            password: "validPassword123",
            gender: "male",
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
      json?.fieldErrors?.members,
      "Team must have between 2 and 4 member(s).",
    );
  },
);

await runTest(
  "Team name '@@' returns 400 with alphanumeric fieldErrors.teamName",
  async () => {
    const { response, json } = await postRegister({
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        teamName: "@@",
        college: "Test Institute of Technology",
        difficulty: "MED",
        members: [
          {
            name: "First Member",
            mobile: "+91 98765-43210",
            email: "first.symbol@example.com",
            password: "validPassword123",
            gender: "male",
          },
          {
            name: "Second Member",
            mobile: "9876543210",
            email: "second.symbol@example.com",
            password: "validPassword123",
            gender: "male",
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
      json?.fieldErrors?.teamName,
      "Team name must contain at least 2 letters or numbers.",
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
        difficulty: "MED",
        members: [
          {
            name: "A",
            mobile: "12345",
            email: "not-an-email",
            password: "short",
            gender: "male",
          },
          {
            name: "Valid Member",
            mobile: "+91 98765-43210",
            email: "Dup@Example.com",
            password: "validPassword123",
            gender: "male",
          },
          {
            name: "Duplicate Email Member",
            mobile: "9876543210",
            email: "dup@example.com",
            password: "validPassword123",
            gender: "male",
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
// Gated behind --write because they create Firebase Auth users, a Firestore
// payments record and Razorpay orders. Use Razorpay test keys and an isolated
// Firebase project.
// ---------------------------------------------------------------------------

if (RUN_WRITE_TESTS) {
  const runId = `${Date.now()}-${randomBytes(3).toString("hex")}`;
  const body = JSON.stringify({
    teamName: `Register Test ${runId}`,
    college: "Test Engineering College",
    difficulty: "EAS",
    members: [1, 2].map((n) => ({
      name: `Test Participant ${n}`,
      mobile: "+91 98765-43210",
      email: `b2b-register-test-${n}-${runId}@example.com`,
      password: "TestPassword123!",
      gender: "male",
    })),
  });
  const headers = { "Content-Type": "application/json" };
  let firstOrderId;

  await runTest("Registration returns 201 with a checkout", async () => {
    const { response, json } = await postRegister({ headers, body });
    assert.equal(response.status, 201, `Expected 201, got ${response.status}`);
    assert.equal(hasNoStoreCacheControl(response), true);
    assert.ok(json?.checkout?.orderId);
    assert.equal(json.checkout.amount, json.checkout.quote.amount * 100);
    firstOrderId = json.checkout.orderId;
  });

  await runTest("Retrying an unpaid registration is allowed", async () => {
    const { response, json } = await postRegister({ headers, body });
    assert.equal(response.status, 201, `Expected 201, got ${response.status}`);
    assert.notEqual(json?.checkout?.orderId, firstOrderId);
  });
} else {
  console.log(
    "SKIP: --write tests (checkout created, unpaid registration retried)",
  );
}

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
}
