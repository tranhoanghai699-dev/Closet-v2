import { readFileSync } from "node:fs";
import mysql, { type Pool } from "mysql2/promise";

const globalForMysql = globalThis as typeof globalThis & {
  wardrobePool?: Pool;
};

export const getDb = () => {
  const password = process.env.DB_PASSWORD;
  if (!password) throw new Error("DB_PASSWORD is required.");

  if (!globalForMysql.wardrobePool) {
    const sslCaPath = process.env.DB_SSL_CA;
    globalForMysql.wardrobePool = mysql.createPool({
      host: process.env.DB_HOST ?? "127.0.0.1",
      port: Number(process.env.DB_PORT ?? 3307),
      user: process.env.DB_USER ?? "closet",
      password,
      database: process.env.DB_NAME ?? "closet_v2",
      timezone: "Z",
      ...(sslCaPath
        ? {
            ssl: {
              ca: readFileSync(sslCaPath),
              rejectUnauthorized: true,
              // The trusted CA is unique to this MySQL volume; its generated CN is not the Compose hostname.
              verifyIdentity: false,
            },
          }
        : {}),
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      charset: "utf8mb4",
    });
  }

  return globalForMysql.wardrobePool;
};
