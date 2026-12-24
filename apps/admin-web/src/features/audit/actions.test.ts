import { describe, expect, it } from "vitest";
import { actionLabel } from "./actions";

describe("audit action labels", () => {
  it("reads the platform actions in Hebrew, not as raw keys (board #481 sweep)", () => {
    const actions = [
      "organization.created",
      "account.created",
      "membership.joined_via_public_page",
      "people.imported",
      "person.tagged",
      "media.uploaded",
      "public_page.updated",
      "template.changed",
      "push_subscription.created",
      "marketing.link.created",
      "person.note.added",
    ];
    for (const action of actions) expect(actionLabel(action), action).not.toBe(action);
    expect(actionLabel("organization.created")).toBe("פתיחת העסק");
  });

  it("has no studio wording left: class, booking and pass actions show as sent (docs/57)", () => {
    for (const action of ["session.created", "booking.created", "pass.granted", "buddy.linked"])
      expect(actionLabel(action)).toBe(action);
  });

  it("shows an action it does not know as sent", () => {
    expect(actionLabel("something.new")).toBe("something.new");
  });
});
