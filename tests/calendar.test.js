// Run with: node --test
const test = require("node:test");
const assert = require("node:assert");
const { cleanSubject, nextHalfHour, meetingUrl } = require("../src/calendar.js");

test("subject loses Re: and Fwd: prefixes", () => {
  assert.strictEqual(cleanSubject("Re: Fwd: RE: Lunch next week"), "Lunch next week");
  assert.strictEqual(cleanSubject("Fw: Q4 plan"), "Q4 plan");
  assert.strictEqual(cleanSubject("Review: draft"), "Review: draft", "only real prefixes");
  assert.strictEqual(cleanSubject(""), "");
});

test("time is the next half hour, for 30 minutes", () => {
  assert.strictEqual(nextHalfHour(new Date(2026, 11, 4, 14, 10)), "20261204T143000/20261204T150000");
  assert.strictEqual(nextHalfHour(new Date(2026, 11, 4, 14, 40)), "20261204T150000/20261204T153000");
  assert.strictEqual(nextHalfHour(new Date(2026, 11, 31, 23, 45)), "20270101T000000/20270101T003000");
});

test("calendar link carries title, guests and a link back", () => {
  const url = new URL(
    meetingUrl({
      subject: "Re: Pricing review",
      emails: ["a@x.com", "b@y.com"],
      link: "https://mail.google.com/mail/u/0/#inbox/FMfcg123",
      now: new Date(2026, 11, 4, 9, 5),
    })
  );
  assert.strictEqual(url.origin + url.pathname, "https://calendar.google.com/calendar/render");
  assert.strictEqual(url.searchParams.get("action"), "TEMPLATE");
  assert.strictEqual(url.searchParams.get("text"), "Pricing review");
  assert.strictEqual(url.searchParams.get("add"), "a@x.com,b@y.com");
  assert.strictEqual(url.searchParams.get("dates"), "20261204T093000/20261204T100000");
  assert.strictEqual(url.searchParams.get("details"), "Email thread: https://mail.google.com/mail/u/0/#inbox/FMfcg123");
});

test("no subject and no guests still makes a usable link", () => {
  const url = new URL(meetingUrl({ subject: "", emails: [], now: new Date(2026, 11, 4, 9, 5) }));
  assert.strictEqual(url.searchParams.get("text"), "Meeting");
  assert.strictEqual(url.searchParams.get("add"), null);
});
