import type { EnvVarSpec } from "../../../runtime/env-vars-file";

/**
 * What `src/lib/server/mail.ts` reads through `$app/env/private`. The
 * `PB_SMTP_*` and `PB_SENDER_*` names are the ones PocketBase itself reads
 * and `vela enable email` writes, so the app and PocketBase send through one
 * mail account. No new secret.
 */
export const EMAIL_ENV_VARS: EnvVarSpec[] = [
  {
    name: "PB_SMTP_HOST",
    description:
      "The mail server. `vela enable email` sets it; while it is empty, development keeps email as files in data/mail instead of sending it.",
  },
  {
    name: "PB_SMTP_PORT",
    description: "The mail server's port. Defaults to 587.",
  },
  {
    name: "PB_SMTP_TLS",
    description:
      "`true` to connect with TLS from the start (port 465); otherwise STARTTLS.",
  },
  {
    name: "PB_SMTP_USERNAME",
    description: "The mail server's username.",
  },
  {
    name: "PB_SMTP_PASSWORD",
    description:
      "The mail server's password. With a provider, its API key or token.",
  },
  {
    name: "PB_SENDER_ADDRESS",
    description: "The address email is sent from.",
  },
  {
    name: "PB_SENDER_NAME",
    description: "The name email is sent as. Defaults to the site's name.",
  },
  {
    name: "VELA_DATA_DIR",
    description:
      "The data directory. `vela` sets it wherever it runs the app; email that is not sent is kept in its mail folder.",
  },
];

/**
 * The names `disable email` takes out again. `TEST` stays: the workflow
 * runtime declares and reads it too.
 */
export const EMAIL_ENV_NAMES = EMAIL_ENV_VARS.map((spec) => spec.name);
