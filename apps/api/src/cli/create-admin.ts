/**
 * Creates the first admin, or promotes an existing user to admin.
 * Reads ADMIN_EMAIL and ADMIN_PASSWORD from the environment, so the password
 * does not end up in shell history as a command-line argument.
 */
import { createPool, getDatabaseUrl } from '@orkivo/db';
import { registerSchema } from '@orkivo/shared';
import { PasswordHasher } from '../auth/password.service.js';
import { DEFAULT_PASSWORD_HASHING } from '../config/config.js';
import { upsertAdmin } from '../users/users.repository.js';

const input = registerSchema.safeParse({
  email: process.env.ADMIN_EMAIL,
  password: process.env.ADMIN_PASSWORD,
});
if (!input.success) {
  console.error('Set ADMIN_EMAIL and ADMIN_PASSWORD (12+ characters).');
  console.error(input.error.issues.map((issue) => `- ${issue.message}`).join('\n'));
  process.exit(1);
}

const pool = createPool({ connectionString: getDatabaseUrl(), applicationName: 'orkivo-cli' });
try {
  const hash = await new PasswordHasher(DEFAULT_PASSWORD_HASHING).hash(input.data.password);
  const { user, created } = await upsertAdmin(pool, input.data.email, hash);
  console.log(
    created
      ? `Created admin ${user.email}`
      : `${user.email} already existed: now admin, password unchanged`,
  );
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
