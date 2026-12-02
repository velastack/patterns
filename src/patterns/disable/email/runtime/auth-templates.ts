import type PocketBase from "pocketbase";

interface Template {
  subject: string;
  body: string;
}

const SIGN_OFF = "<p>\n  Thanks,<br/>\n  {APP_NAME} team\n</p>";

const linkEmail = (line: string, path: string, label: string, ignore: string) =>
  [
    "<p>Hello,</p>",
    ...(line.includes("\n") ? line.split("\n") : [line]),
    "<p>",
    `  <a class="btn" href="{APP_URL}/${path}/{TOKEN}" target="_blank" rel="noopener">${label}</a>`,
    "</p>",
    `<p><i>${ignore}</i></p>`,
    SIGN_OFF,
  ].join("\n");

/**
 * The templates PocketBase gives a new users collection (0.42), with the three
 * links pointing at the app's pages, as enable-auth leaves them. What the
 * project sent before enable-email replaced them with its own.
 */
export const POCKETBASE_AUTH_TEMPLATES = {
  verification: {
    subject: "Verify your {APP_NAME} email",
    body: linkEmail(
      "<p>Thank you for joining us at {APP_NAME}.</p>\n<p>Click on the button below to verify your email address.</p>",
      "confirm-verification",
      "Verify",
      "If you didn't recently register, please ignore this email.",
    ),
  },
  passwordReset: {
    subject: "Reset your {APP_NAME} password",
    body: linkEmail(
      "<p>Click on the button below to reset your password.</p>",
      "confirm-reset",
      "Reset password",
      "If you didn't ask to reset your password, please ignore this email.",
    ),
  },
  emailChange: {
    subject: "Confirm your {APP_NAME} new email address",
    body: linkEmail(
      "<p>Click on the button below to confirm your new email address.</p>",
      "confirm-email-change",
      "Confirm new email",
      "If you didn't ask to change your email address, please ignore this email.",
    ),
  },
  otp: {
    subject: "OTP for {APP_NAME}",
    body: [
      "<p>Hello,</p>",
      "<p>Your one-time password is: <strong>{OTP}</strong></p>",
      "<p><i>If you didn't ask for the one-time password, you can ignore this email.</i></p>",
      SIGN_OFF,
    ].join("\n"),
  },
  loginAlert: {
    subject: "Login from a new location",
    body: [
      "<p>Hello,</p>",
      "<p>We noticed a login to your {APP_NAME} account from a new location:</p>",
      "<p><em>{ALERT_INFO}</em></p>",
      "<p><strong>If this wasn't you, you should immediately change your {APP_NAME} account password to revoke access from all other locations.</strong></p>",
      "<p>If this was you, you may disregard this email.</p>",
      SIGN_OFF,
    ].join("\n"),
  },
} satisfies Record<string, Template>;

export type AuthTemplateName = keyof typeof POCKETBASE_AUTH_TEMPLATES;

/**
 * A body the app's `syncAuthEmails` saved: every email it renders is the
 * layout's presentation table, which PocketBase's own templates never use.
 * A template someone wrote by hand in the dashboard is not touched.
 */
export function isAppTemplate(template: Partial<Template> | undefined) {
  return (template?.body ?? "").includes('role="presentation"');
}

/**
 * Puts PocketBase's own templates back on the users collection, for each one
 * the app had saved over. Returns the names that changed.
 */
export async function restoreAuthTemplates(
  pb: Pick<PocketBase, "collections">,
): Promise<AuthTemplateName[]> {
  const users = await pb.collections.getOne("users");
  const patch: Record<string, unknown> = {};
  const restored: AuthTemplateName[] = [];
  const back = POCKETBASE_AUTH_TEMPLATES;

  if (isAppTemplate(users.verificationTemplate)) {
    patch.verificationTemplate = back.verification;
    restored.push("verification");
  }
  if (isAppTemplate(users.resetPasswordTemplate)) {
    patch.resetPasswordTemplate = back.passwordReset;
    restored.push("passwordReset");
  }
  if (isAppTemplate(users.confirmEmailChangeTemplate)) {
    patch.confirmEmailChangeTemplate = back.emailChange;
    restored.push("emailChange");
  }
  // These two sit inside a group of other settings, which is sent back whole.
  if (isAppTemplate(users.otp?.emailTemplate)) {
    patch.otp = { ...users.otp, emailTemplate: back.otp };
    restored.push("otp");
  }
  if (isAppTemplate(users.authAlert?.emailTemplate)) {
    patch.authAlert = { ...users.authAlert, emailTemplate: back.loginAlert };
    restored.push("loginAlert");
  }

  if (restored.length > 0) await pb.collections.update("users", patch);
  return restored;
}
