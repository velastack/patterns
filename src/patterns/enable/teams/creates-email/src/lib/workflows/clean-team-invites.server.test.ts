import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker, stopWorker } from "#lib/server/workflows.js";
import { cleanTeamInvites } from "./clean-team-invites";

describe("clean-team-invites", () => {
  // The test process runs a worker of its own, so the run completes here
  // without going through the dev server.
  beforeAll(() => startWorker());
  afterAll(() => stopWorker());

  it("deletes the invitations that expired a month ago, and no others", async (context) => {
    const team = await context.admin
      .collection("teams")
      .create({ name: "Test Team", owner: context.user.id });
    const days = (count: number) =>
      new Date(Date.now() + count * 86_400_000).toISOString();
    const invite = (email: string, expires: string) =>
      context.admin
        .collection("team_invites")
        .create({ team: team.id, email, expires });

    const old = await invite("old@example.com", days(-31));
    const expired = await invite("expired@example.com", days(-1));
    const open = await invite("open@example.com", days(7));

    const handle = await cleanTeamInvites.run();
    const result = await handle.result();
    expect(result.deleted).toBeGreaterThanOrEqual(1);

    const left = await context.admin
      .collection("team_invites")
      .getFullList({ filter: `team = "${team.id}"` });
    expect(left.map((record) => record.id).sort()).toEqual(
      [expired.id, open.id].sort(),
    );
    expect(left.map((record) => record.id)).not.toContain(old.id);

    await context.admin.collection("teams").delete(team.id);
  });
});
