const test = require("node:test");
const assert = require("node:assert/strict");
const {
  emailDomain,
  isApprovedDomain,
  reservationExpiry,
} = require("../lib/domain");

test("accepts exact approved domains and subdomains", () => {
  assert.equal(emailDomain("student@uni.example.edu"), "uni.example.edu");
  assert.equal(
    isApprovedDomain("student@uni.example.edu".split("@")[1], [
      "uni.example.edu",
    ]),
    true,
  );
  assert.equal(
    isApprovedDomain("mail.uni.example.edu", ["uni.example.edu"]),
    true,
  );
});

test("rejects lookalike domains and malformed emails", () => {
  assert.equal(emailDomain("student@@uni.example.edu"), null);
  assert.equal(emailDomain("student@"), null);
  assert.equal(
    isApprovedDomain("notuni.example.edu", ["uni.example.edu"]),
    false,
  );
  assert.equal(isApprovedDomain("uni.example.edu", []), false);
});

test("reservation expiry respects expiresAt and legacy 48-hour fallback", () => {
  const explicit = new Date("2026-01-02T00:00:00Z");
  assert.equal(reservationExpiry(new Date("2025-01-01T00:00:00Z"), explicit), explicit);

  const created = new Date("2026-01-01T00:00:00Z");
  assert.equal(
    reservationExpiry(created, null)?.toISOString(),
    "2026-01-03T00:00:00.000Z",
  );
});
