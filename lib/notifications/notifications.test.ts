import { test } from "node:test";
import assert from "node:assert/strict";
import { dayBucket, groupOf, NOTIFICATION_SETTINGS, notificationText, safeLink } from "./notifications";

test("textes : j'aime regroupés, commentaires, rôles", () => {
  assert.equal(notificationText({ kind: "publication.like", count: 1, data: { title: "Enquête SMART", actor: "Awa" } }).title, "Awa aime « Enquête SMART »");
  assert.equal(
    notificationText({ kind: "publication.like", count: 2, data: { title: "Enquête SMART", actor: "Awa", likes: 3 } }).title,
    "Awa et 2 autre(s) aiment « Enquête SMART »",
  );
  const comment = notificationText({ kind: "publication.comment", count: 1, data: { title: "T", actor: "Jo", excerpt: "Bravo" } });
  assert.equal(comment.title, "Jo a commenté « T »");
  assert.equal(comment.detail, "Bravo");
  const role = notificationText({ kind: "org.role_changed", count: 1, data: { org: "INRB", role: "analyst", previous: "viewer" } });
  assert.match(role.title, /^Votre rôle dans INRB : /);
  assert.ok(role.detail?.startsWith("Avant : "));
  assert.equal(notificationText({ kind: "support.status", count: 1, data: { title: "Export", status: "resolved" } }).title, "Votre demande « Export » est résolue");
  assert.equal(notificationText({ kind: "inconnu.type", count: 1, data: {} }).title, "Nouvelle activité");
});

test("liens : chemins internes seulement", () => {
  assert.equal(safeLink("/publications/abc#comments"), "/publications/abc#comments");
  assert.equal(safeLink("//evil.example"), null);
  assert.equal(safeLink("https://evil.example"), null);
  assert.equal(safeLink("javascript:alert(1)"), null);
  assert.equal(safeLink(null), null);
});

test("familles et tranches de dates", () => {
  assert.equal(groupOf("support.reply"), "support");
  assert.equal(groupOf("collect.query_answered"), "collect");
  assert.equal(new Set(NOTIFICATION_SETTINGS.map((item) => item.kind)).size, NOTIFICATION_SETTINGS.length);
  const now = new Date("2026-12-20T15:00:00").getTime();
  assert.equal(dayBucket("2026-12-20T08:00:00", now), "today");
  assert.equal(dayBucket("2026-12-17T08:00:00", now), "week");
  assert.equal(dayBucket("2026-11-01T08:00:00", now), "older");
});
