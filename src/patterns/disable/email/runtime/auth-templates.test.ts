import { describe, expect, it, vi } from "vitest";
import {
  isAppTemplate,
  POCKETBASE_AUTH_TEMPLATES,
  restoreAuthTemplates,
} from "./auth-templates";

const APP_BODY =
  '<table role="presentation" width="100%"><tbody><tr><td><a href="{APP_URL}/confirm-reset/{TOKEN}">Choose a new password</a></td></tr></tbody></table>';

function fakePocketBase(users: Record<string, unknown>) {
  const update = vi.fn(async () => ({}));
  return {
    update,
    pb: {
      collections: { getOne: vi.fn(async () => users), update },
    } as never,
  };
}

describe("PocketBase's own templates", () => {
  it("are what a new users collection holds, with the app's links", () => {
    // Read from PocketBase 0.42.4 with `/_/#/auth/confirm-password-reset/`
    // swapped for the app's page, as enable-auth leaves it.
    expect(POCKETBASE_AUTH_TEMPLATES.passwordReset.body).toBe(
      '<p>Hello,</p>\n<p>Click on the button below to reset your password.</p>\n<p>\n  <a class="btn" href="{APP_URL}/confirm-reset/{TOKEN}" target="_blank" rel="noopener">Reset password</a>\n</p>\n<p><i>If you didn\'t ask to reset your password, please ignore this email.</i></p>\n<p>\n  Thanks,<br/>\n  {APP_NAME} team\n</p>',
    );
    expect(POCKETBASE_AUTH_TEMPLATES.verification.body).toBe(
      '<p>Hello,</p>\n<p>Thank you for joining us at {APP_NAME}.</p>\n<p>Click on the button below to verify your email address.</p>\n<p>\n  <a class="btn" href="{APP_URL}/confirm-verification/{TOKEN}" target="_blank" rel="noopener">Verify</a>\n</p>\n<p><i>If you didn\'t recently register, please ignore this email.</i></p>\n<p>\n  Thanks,<br/>\n  {APP_NAME} team\n</p>',
    );
    expect(POCKETBASE_AUTH_TEMPLATES.emailChange.body).toContain(
      'href="{APP_URL}/confirm-email-change/{TOKEN}"',
    );
    expect(POCKETBASE_AUTH_TEMPLATES.otp.body).toContain("{OTP}");
    expect(POCKETBASE_AUTH_TEMPLATES.loginAlert.body).toContain("{ALERT_INFO}");
  });

  it("are not mistaken for the app's", () => {
    for (const template of Object.values(POCKETBASE_AUTH_TEMPLATES)) {
      expect(isAppTemplate(template)).toBe(false);
    }
    expect(isAppTemplate({ subject: "x", body: APP_BODY })).toBe(true);
    expect(isAppTemplate(undefined)).toBe(false);
  });
});

describe("restoreAuthTemplates", () => {
  it("puts back every template the app saved, keeping the settings beside them", async () => {
    const { pb, update } = fakePocketBase({
      verificationTemplate: { subject: "Confirm", body: APP_BODY },
      resetPasswordTemplate: { subject: "Reset", body: APP_BODY },
      confirmEmailChangeTemplate: { subject: "Confirm", body: APP_BODY },
      otp: {
        enabled: true,
        duration: 300,
        length: 6,
        emailTemplate: { subject: "Code", body: APP_BODY },
      },
      authAlert: {
        enabled: false,
        emailTemplate: { subject: "Alert", body: APP_BODY },
      },
    });

    await expect(restoreAuthTemplates(pb)).resolves.toEqual([
      "verification",
      "passwordReset",
      "emailChange",
      "otp",
      "loginAlert",
    ]);
    expect(update).toHaveBeenCalledWith("users", {
      verificationTemplate: POCKETBASE_AUTH_TEMPLATES.verification,
      resetPasswordTemplate: POCKETBASE_AUTH_TEMPLATES.passwordReset,
      confirmEmailChangeTemplate: POCKETBASE_AUTH_TEMPLATES.emailChange,
      otp: {
        enabled: true,
        duration: 300,
        length: 6,
        emailTemplate: POCKETBASE_AUTH_TEMPLATES.otp,
      },
      authAlert: {
        enabled: false,
        emailTemplate: POCKETBASE_AUTH_TEMPLATES.loginAlert,
      },
    });
  });

  it("leaves a template that is not the app's, and writes nothing when none is", async () => {
    const own = { subject: "Ours", body: "<p>Written in the dashboard</p>" };
    const { pb, update } = fakePocketBase({
      verificationTemplate: own,
      resetPasswordTemplate: own,
      confirmEmailChangeTemplate: own,
      otp: { enabled: false, emailTemplate: own },
      authAlert: { enabled: true, emailTemplate: own },
    });
    await expect(restoreAuthTemplates(pb)).resolves.toEqual([]);
    expect(update).not.toHaveBeenCalled();
  });
});
