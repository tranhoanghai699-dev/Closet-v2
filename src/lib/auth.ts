import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt as nodeScrypt,
  timingSafeEqual,
} from "node:crypto";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2";
import { z } from "zod";
import { getDb } from "@/lib/db";
import type { AuthUser } from "@/lib/auth-types";
import { ensureTryOnSchema } from "@/lib/try-on-schema";

const sessionCookieName = "closet_session";
const sessionLifetimeMs = 7 * 24 * 60 * 60 * 1000;
const passwordCost = 16_384;
const legacyUserId = "00000000-0000-4000-8000-000000000001";

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email().max(254));
export const passwordSchema = z.string().min(12).max(128);
export const fullNameSchema = z.string().trim().min(1).max(120);
const dbEmailSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
});

interface UserRow extends RowDataPacket, AuthUser {
  passwordHash: string | null;
}

interface SessionRow extends RowDataPacket {
  id: string;
  email: string;
  fullName: string;
  role: "user" | "admin";
  status: "active" | "disabled";
  username: string | null;
  avatarUrl: string | null;
}

interface UserColumnRow extends RowDataPacket {
  Field: string;
}

interface DatabaseNameRow extends RowDataPacket {
  Database: string;
}

interface TableNameRow extends RowDataPacket {
  tableName: string;
}

interface IndexNameRow extends RowDataPacket {
  Key_name: string;
}

interface LoginLimitRow extends RowDataPacket {
  attemptCount: number;
  windowExpired: number;
  isLocked: number;
  retryAfter: number | null;
}

type AuthSchemaState = typeof globalThis & {
  closetAuthReady?: Promise<void>;
};

const globalForAuth = globalThis as AuthSchemaState;

const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

function isSecureCookie() {
  const override = process.env.COOKIE_SECURE?.trim().toLowerCase();
  if (override === undefined || override === "") return process.env.NODE_ENV === "production";
  if (override === "true") return true;
  if (override === "false") return false;
  throw new Error("COOKIE_SECURE must be true or false.");
}

async function derivePassword(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    nodeScrypt(
      password,
      salt,
      64,
      { N: passwordCost, r: 8, p: 1, maxmem: 64 * 1024 * 1024 },
      (error, derived) => {
        if (error) reject(error);
        else resolve(derived);
      },
    );
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const derived = await derivePassword(password, salt);
  return `scrypt$${passwordCost}$8$1$${salt.toString("hex")}$${derived.toString("hex")}`;
}

export async function verifyPassword(password: string, encoded: string | null) {
  if (!encoded) return false;
  const parts = encoded.split("$");
  if (
    parts.length !== 6 ||
    parts[0] !== "scrypt" ||
    parts[1] !== String(passwordCost) ||
    parts[2] !== "8" ||
    parts[3] !== "1" ||
    !/^[a-f0-9]{32}$/.test(parts[4]) ||
    !/^[a-f0-9]{128}$/.test(parts[5])
  ) {
    return false;
  }

  const expected = Buffer.from(parts[5], "hex");
  const actual = await derivePassword(password, Buffer.from(parts[4], "hex"));
  return timingSafeEqual(actual, expected);
}

async function migrateAuthSchema() {
  const db = getDb();
  const [databaseRows] = await db.query<DatabaseNameRow[]>("SELECT DATABASE() AS `Database`");
  const database = databaseRows[0]?.Database;
  if (!database) throw new Error("Unable to determine the active database.");

  const [columns] = await db.query<UserColumnRow[]>("SHOW COLUMNS FROM users");
  const existingColumns = new Set(columns.map((column) => column.Field));

  if (!existingColumns.has("password_hash")) {
    await db.query("ALTER TABLE users ADD COLUMN password_hash VARCHAR(255) NULL");
  }
  if (!existingColumns.has("role")) {
    await db.query(
      "ALTER TABLE users ADD COLUMN role ENUM('user', 'admin') NOT NULL DEFAULT 'user'",
    );
  }
  if (!existingColumns.has("status")) {
    await db.query(
      "ALTER TABLE users ADD COLUMN status ENUM('active', 'disabled') NOT NULL DEFAULT 'active'",
    );
  }
  if (!existingColumns.has("username")) {
    await db.query("ALTER TABLE users ADD COLUMN username VARCHAR(30) NULL");
  }
  if (!existingColumns.has("bio")) {
    await db.query("ALTER TABLE users ADD COLUMN bio VARCHAR(280) NULL");
  }
  if (!existingColumns.has("avatar_url")) {
    await db.query("ALTER TABLE users ADD COLUMN avatar_url VARCHAR(1000) NULL");
  }
  if (!existingColumns.has("avatar_public_id")) {
    await db.query("ALTER TABLE users ADD COLUMN avatar_public_id VARCHAR(255) NULL");
  }

  const [indexes] = await db.query<IndexNameRow[]>("SHOW INDEX FROM users");
  if (!indexes.some((index) => index.Key_name === "uq_users_username")) {
    await db.query("CREATE UNIQUE INDEX uq_users_username ON users (username)");
  }

  await db.query(
    `CREATE TABLE IF NOT EXISTS auth_sessions (
      token_hash CHAR(64) PRIMARY KEY,
      user_id CHAR(36) NOT NULL,
      expires_at DATETIME NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_auth_sessions_user (user_id),
      INDEX idx_auth_sessions_expires (expires_at),
      CONSTRAINT fk_auth_sessions_user
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB`,
  );
  await db.query(
    `CREATE TABLE IF NOT EXISTS catalog_items (
      id CHAR(36) PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      brand VARCHAR(120) NULL,
      category ENUM('top', 'bottom', 'outerwear', 'full_body', 'hat', 'bag', 'shoes', 'acc') NOT NULL,
      image_url VARCHAR(1000) NOT NULL,
      style_tag VARCHAR(80) NULL,
      background_removed BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_catalog_created (created_at),
      INDEX idx_catalog_name (name),
      CONSTRAINT chk_catalog_background_removed CHECK (background_removed = TRUE)
    ) ENGINE=InnoDB`,
  );
  const [wardrobeColumns] = await db.query<UserColumnRow[]>(
    "SHOW COLUMNS FROM wardrobe_items",
  );
  if (!wardrobeColumns.some((column) => column.Field === "catalog_id")) {
    await db.query("ALTER TABLE wardrobe_items ADD COLUMN catalog_id CHAR(36) NULL");
  }
  const [wardrobeIndexes] = await db.query<IndexNameRow[]>(
    "SHOW INDEX FROM wardrobe_items",
  );
  if (!wardrobeIndexes.some((index) => index.Key_name === "idx_wardrobe_catalog")) {
    await db.query("CREATE INDEX idx_wardrobe_catalog ON wardrobe_items (catalog_id)");
  }
  if (!wardrobeIndexes.some((index) => index.Key_name === "uq_wardrobe_user_catalog")) {
    await db.query(
      "CREATE UNIQUE INDEX uq_wardrobe_user_catalog ON wardrobe_items (user_id, catalog_id)",
    );
  }
  const [wardrobeConstraints] = await db.execute<TableNameRow[]>(
    `SELECT CONSTRAINT_NAME AS tableName FROM information_schema.REFERENTIAL_CONSTRAINTS
     WHERE CONSTRAINT_SCHEMA = ? AND TABLE_NAME = 'wardrobe_items'
       AND CONSTRAINT_NAME = 'fk_wardrobe_catalog'`,
    [database],
  );
  if (wardrobeConstraints.length === 0) {
    await db.query(
      `ALTER TABLE wardrobe_items
       ADD CONSTRAINT fk_wardrobe_catalog FOREIGN KEY (catalog_id)
       REFERENCES catalog_items(id) ON DELETE SET NULL`,
    );
  }

  await db.query(
    `CREATE TABLE IF NOT EXISTS saved_outfits (
      id CHAR(36) PRIMARY KEY,
      user_id CHAR(36) NOT NULL,
      name VARCHAR(120) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_saved_outfits_user_created (user_id, created_at),
      CONSTRAINT fk_saved_outfits_user
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB`,
  );
  await db.query(
    `CREATE TABLE IF NOT EXISTS saved_outfit_items (
      outfit_id CHAR(36) NOT NULL,
      item_id CHAR(36) NOT NULL,
      slot ENUM('top', 'bottom', 'hat', 'bag', 'shoes', 'acc1', 'acc2') NOT NULL,
      PRIMARY KEY (outfit_id, slot),
      INDEX idx_saved_outfit_items_item (item_id),
      CONSTRAINT fk_saved_outfit_items_outfit
        FOREIGN KEY (outfit_id) REFERENCES saved_outfits(id) ON DELETE CASCADE,
      CONSTRAINT fk_saved_outfit_items_item
        FOREIGN KEY (item_id) REFERENCES wardrobe_items(id) ON DELETE CASCADE
    ) ENGINE=InnoDB`,
  );
  await db.query(
    `CREATE TABLE IF NOT EXISTS auth_login_attempts (
      email_hash CHAR(64) PRIMARY KEY,
      attempt_count TINYINT UNSIGNED NOT NULL DEFAULT 0,
      window_started_at DATETIME NOT NULL,
      locked_until DATETIME NULL
    ) ENGINE=InnoDB`,
  );
}

async function seedInitialAdmin() {
  const emailValue = process.env.INITIAL_ADMIN_EMAIL;
  const passwordValue = process.env.INITIAL_ADMIN_PASSWORD;
  if (!emailValue && !passwordValue) return;
  if (!emailValue || !passwordValue) {
    throw new Error("INITIAL_ADMIN_EMAIL and INITIAL_ADMIN_PASSWORD must both be set.");
  }

  const credentials = dbEmailSchema.safeParse({
    email: emailValue,
    password: passwordValue,
  });
  if (!credentials.success) {
    throw new Error("INITIAL_ADMIN_EMAIL or INITIAL_ADMIN_PASSWORD is invalid.");
  }

  const id = randomUUID();
  const passwordHash = await hashPassword(credentials.data.password);
  const db = getDb();
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [admins] = await connection.execute<SessionRow[]>(
      "SELECT id, email, full_name AS fullName, role, status FROM users WHERE role = 'admin' AND status = 'active' FOR UPDATE",
    );
    if (admins.length > 0) {
      await connection.commit();
      return;
    }

    const [existing] = await connection.execute<UserRow[]>(
      `SELECT id, email, full_name AS fullName, role, status, password_hash AS passwordHash
       FROM users WHERE email = ? LIMIT 1 FOR UPDATE`,
      [credentials.data.email],
    );
    if (existing[0]?.status === "disabled") {
      throw new Error("INITIAL_ADMIN_EMAIL belongs to a disabled account.");
    }

    if (existing[0]) {
      await connection.execute(
        "UPDATE users SET password_hash = ?, role = 'admin', status = 'active' WHERE id = ?",
        [passwordHash, existing[0].id],
      );
      await connection.execute(
        "UPDATE wardrobe_items SET user_id = ? WHERE user_id = ?",
        [existing[0].id, legacyUserId],
      );
      if (existing[0].id !== legacyUserId) {
        await connection.execute("DELETE FROM users WHERE id = ?", [legacyUserId]);
      }
    } else {
      await connection.execute(
        `INSERT INTO users (id, email, full_name, password_hash, role, status)
         VALUES (?, ?, ?, ?, 'admin', 'active')`,
        [id, credentials.data.email, "Closet Admin", passwordHash],
      );
      await connection.execute(
        "UPDATE wardrobe_items SET user_id = ? WHERE user_id = ?",
        [id, legacyUserId],
      );
      await connection.execute("DELETE FROM users WHERE id = ?", [legacyUserId]);
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function ensureAuthReady() {
  if (!globalForAuth.closetAuthReady) {
    globalForAuth.closetAuthReady = (async () => {
      await migrateAuthSchema();
      await ensureTryOnSchema();
      await seedInitialAdmin();
    })();
  }

  try {
    await globalForAuth.closetAuthReady;
  } catch (error) {
    globalForAuth.closetAuthReady = undefined;
    throw error;
  }
}

export async function createSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + sessionLifetimeMs);
  await getDb().execute(
    "INSERT INTO auth_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
    [hashToken(token), userId, expiresAt],
  );
  return { token, expiresAt };
}

export function attachSessionCookie(
  response: NextResponse,
  session: { token: string; expiresAt: Date },
) {
  response.cookies.set(sessionCookieName, session.token, {
    httpOnly: true,
    secure: isSecureCookie(),
    sameSite: "lax",
    path: "/",
    expires: session.expiresAt,
  });
  response.headers.set("Cache-Control", "no-store");
}

export function clearSessionCookie(response: NextResponse) {
  response.cookies.set(sessionCookieName, "", {
    httpOnly: true,
    secure: isSecureCookie(),
    sameSite: "lax",
    path: "/",
    expires: new Date(0),
  });
  response.headers.set("Cache-Control", "no-store");
}

export async function getAuthenticatedUser(request: NextRequest) {
  await ensureAuthReady();
  const token = request.cookies.get(sessionCookieName)?.value;
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;

  const [rows] = await getDb().execute<SessionRow[]>(
    `SELECT u.id, u.email, u.full_name AS fullName, u.role, u.status,
            u.username, u.avatar_url AS avatarUrl
     FROM auth_sessions s
     INNER JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP() AND u.status = 'active'
     LIMIT 1`,
    [hashToken(token)],
  );
  return rows[0] ?? null;
}

export async function requireUser(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    const response = NextResponse.json({ error: "Authentication required." }, { status: 401 });
    response.headers.set("Cache-Control", "no-store");
    return { response } as const;
  }
  return { user } as const;
}

export async function requireAdmin(request: NextRequest) {
  const auth = await requireUser(request);
  if ("response" in auth) return auth;
  if (auth.user.role !== "admin") {
    const response = NextResponse.json({ error: "Administrator access required." }, { status: 403 });
    response.headers.set("Cache-Control", "no-store");
    return { response } as const;
  }
  return auth;
}

export function sameOriginFailure(request: NextRequest) {
  const origin = request.headers.get("origin");
  const configuredOrigin = process.env.APP_ORIGIN?.trim();
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0].trim();
  const forwardedProtocol = request.headers.get("x-forwarded-proto")?.split(",")[0].trim();
  const originUrl = origin && URL.canParse(origin) ? new URL(origin) : undefined;
  let isSameOrigin = false;
  if (configuredOrigin) {
    const expectedOrigin = URL.canParse(configuredOrigin) ? new URL(configuredOrigin) : undefined;
    if (!expectedOrigin || !["http:", "https:"].includes(expectedOrigin.protocol)) {
      throw new Error("APP_ORIGIN must be a valid HTTP or HTTPS origin.");
    }
    isSameOrigin = Boolean(originUrl && originUrl.origin === expectedOrigin.origin);
  } else {
    const expectedHost = forwardedHost || request.headers.get("host");
    const expectedProtocol = forwardedProtocol || request.nextUrl.protocol.replace(/:$/, "");
    isSameOrigin = Boolean(
      originUrl &&
        expectedHost &&
        originUrl.host === expectedHost &&
        originUrl.protocol === `${expectedProtocol}:`,
    );
  }
  if (!isSameOrigin) {
    return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
  }
  return null;
}

export async function checkLoginRateLimit(
  email: string,
  successful?: boolean,
) {
  const emailHash = hashToken(email);
  const connection = await getDb().getConnection();

  try {
    await connection.beginTransaction();
    await connection.execute(
      `INSERT IGNORE INTO auth_login_attempts (email_hash, attempt_count, window_started_at)
       VALUES (?, 0, UTC_TIMESTAMP())`,
      [emailHash],
    );
    const [rows] = await connection.execute<LoginLimitRow[]>(
      `SELECT attempt_count AS attemptCount,
              window_started_at <= UTC_TIMESTAMP() - INTERVAL 15 MINUTE AS windowExpired,
              locked_until > UTC_TIMESTAMP() AS isLocked,
              GREATEST(1, CEIL(TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), locked_until))) AS retryAfter
       FROM auth_login_attempts WHERE email_hash = ? FOR UPDATE`,
      [emailHash],
    );
    const state = rows[0];
    if (Number(state.isLocked)) {
      await connection.commit();
      return { limited: true, retryAfter: Number(state.retryAfter ?? 900) };
    }

    if (successful === undefined) {
      await connection.commit();
      return { limited: false, retryAfter: 0 };
    }

    if (successful) {
      await connection.execute(
        "DELETE FROM auth_login_attempts WHERE email_hash = ?",
        [emailHash],
      );
      await connection.commit();
      return { limited: false, retryAfter: 0 };
    }

    const expired = Number(state.windowExpired) === 1;
    const attempts = (expired ? 0 : Number(state.attemptCount)) + 1;
    const locked = attempts >= 5;
    await connection.execute(
      `UPDATE auth_login_attempts
       SET attempt_count = ?,
           window_started_at = IF(?, UTC_TIMESTAMP(), window_started_at),
           locked_until = IF(?, UTC_TIMESTAMP() + INTERVAL 15 MINUTE, NULL)
       WHERE email_hash = ?`,
      [attempts, expired, locked, emailHash],
    );
    await connection.commit();
    return { limited: locked, retryAfter: locked ? 900 : 0 };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function removeSession(request: NextRequest) {
  const token = request.cookies.get(sessionCookieName)?.value;
  if (token && /^[A-Za-z0-9_-]{43}$/.test(token)) {
    await getDb().execute("DELETE FROM auth_sessions WHERE token_hash = ?", [hashToken(token)]);
  }
}

export async function changePassword(userId: string, password: string) {
  const passwordHash = await hashPassword(password);
  await getDb().execute("UPDATE users SET password_hash = ? WHERE id = ?", [passwordHash, userId]);
  await getDb().execute("DELETE FROM auth_sessions WHERE user_id = ?", [userId]);
  return createSession(userId);
}
