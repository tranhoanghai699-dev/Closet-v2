import type { RowDataPacket } from "mysql2";
import { getDb } from "@/lib/db";

interface ColumnRow extends RowDataPacket {
  Field: string;
  Type: string;
}

type TryOnSchemaGlobal = typeof globalThis & {
  closetTryOnSchemaReady?: Promise<void>;
};

const globalForTryOn = globalThis as TryOnSchemaGlobal;
const garmentCategories = ["top", "bottom", "outerwear", "full_body", "hat", "bag", "shoes", "acc"];
const outfitSlots = ["top", "bottom", "outerwear", "full_body", "hat", "bag", "shoes", "acc1", "acc2"];
const tryOnSlots = ["bottom", "top", "full_body", "outerwear", "hat", "bag", "shoes"];

async function extendEnum(table: string, field: string, values: string[]) {
  const [columns] = await getDb().query<ColumnRow[]>(`SHOW COLUMNS FROM ${table}`);
  const column = columns.find((entry) => entry.Field === field);
  if (!column || values.every((value) => column.Type.includes(`'${value}'`))) return;
  const enumValues = values.map((value) => `'${value}'`).join(", ");
  await getDb().query(`ALTER TABLE ${table} MODIFY ${field} ENUM(${enumValues}) NOT NULL`);
}

async function addNullableColumn(
  table: string,
  field: string,
  definition = "VARCHAR(1000) NULL",
) {
  const [columns] = await getDb().query<ColumnRow[]>(`SHOW COLUMNS FROM ${table}`);
  if (!columns.some((entry) => entry.Field === field)) {
    await getDb().query(`ALTER TABLE ${table} ADD COLUMN ${field} ${definition}`);
  }
}

async function migrateTryOnSchema() {
  await extendEnum("wardrobe_items", "category", garmentCategories);
  await extendEnum("catalog_items", "category", garmentCategories);
  await extendEnum("saved_outfit_items", "slot", outfitSlots);
  await addNullableColumn("wardrobe_items", "model_3d_url");
  await addNullableColumn("catalog_items", "model_3d_url");

  await getDb().query(
    `CREATE TABLE IF NOT EXISTS person_images (
      id CHAR(36) PRIMARY KEY,
      user_id CHAR(36) NOT NULL,
      name VARCHAR(120) NOT NULL,
      image_url VARCHAR(1000) NOT NULL,
      image_public_id VARCHAR(255) NOT NULL,
      width INT UNSIGNED NOT NULL,
      height INT UNSIGNED NOT NULL,
      aspect_ratio DECIMAL(6, 4) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      deleted_at TIMESTAMP NULL,
      INDEX idx_person_images_user_created (user_id, created_at),
      CONSTRAINT fk_person_images_user
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB`,
  );
  await getDb().query(
    `CREATE TABLE IF NOT EXISTS tryon_history (
      id CHAR(36) PRIMARY KEY,
      user_id CHAR(36) NOT NULL,
      person_image_id CHAR(36) NULL,
      person_image_url_snapshot VARCHAR(1000) NOT NULL,
      status ENUM('queued', 'processing', 'completed', 'failed') NOT NULL DEFAULT 'queued',
      provider VARCHAR(80) NOT NULL,
      strategy ENUM('SEQUENTIAL_CHAIN', 'SINGLE_PASS_MULTI') NOT NULL,
      model_version VARCHAR(120) NOT NULL,
      prompt_version VARCHAR(40) NOT NULL,
      schema_version VARCHAR(40) NOT NULL,
      current_step_label VARCHAR(180) NULL,
      progress_percent TINYINT UNSIGNED NOT NULL DEFAULT 0,
      result_image_url VARCHAR(1000) NULL,
      render_mode ENUM('2d', '3d') NOT NULL DEFAULT '2d',
      model_3d_url VARCHAR(1000) NULL,
      error_message VARCHAR(500) NULL,
      saved_at TIMESTAMP NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      completed_at TIMESTAMP NULL,
      INDEX idx_tryon_history_user_created (user_id, created_at),
      INDEX idx_tryon_history_status_created (status, created_at),
      CONSTRAINT fk_tryon_history_user
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_tryon_history_person
        FOREIGN KEY (person_image_id) REFERENCES person_images(id) ON DELETE SET NULL
    ) ENGINE=InnoDB`,
  );
  await addNullableColumn("tryon_history", "person_image_width", "INT NOT NULL DEFAULT 1");
  await addNullableColumn("tryon_history", "person_image_height", "INT NOT NULL DEFAULT 1");
  await getDb().query(
    `CREATE TABLE IF NOT EXISTS tryon_history_garments (
      history_id CHAR(36) NOT NULL,
      garment_id CHAR(36) NULL,
      name_snapshot VARCHAR(120) NOT NULL,
      image_url_snapshot VARCHAR(1000) NOT NULL,
      slot ENUM('bottom', 'top', 'full_body', 'outerwear') NOT NULL,
      layer_order TINYINT UNSIGNED NOT NULL,
      model_3d_url VARCHAR(1000) NULL,
      PRIMARY KEY (history_id, slot),
      INDEX idx_tryon_history_garment (garment_id),
      CONSTRAINT fk_tryon_garments_history
        FOREIGN KEY (history_id) REFERENCES tryon_history(id) ON DELETE CASCADE,
      CONSTRAINT fk_tryon_garments_wardrobe
        FOREIGN KEY (garment_id) REFERENCES wardrobe_items(id) ON DELETE SET NULL
    ) ENGINE=InnoDB`,
  );
  await extendEnum("tryon_history_garments", "slot", tryOnSlots);
  await getDb().execute(`
    UPDATE tryon_history h
    INNER JOIN person_images p ON p.id = h.person_image_id
    SET h.person_image_width = p.width,
        h.person_image_height = p.height
    WHERE h.person_image_width = 1 OR h.person_image_height = 1
  `);
}

export async function ensureTryOnSchema() {
  if (!globalForTryOn.closetTryOnSchemaReady) {
    globalForTryOn.closetTryOnSchemaReady = migrateTryOnSchema();
  }
  try {
    await globalForTryOn.closetTryOnSchemaReady;
  } catch (error) {
    globalForTryOn.closetTryOnSchemaReady = undefined;
    throw error;
  }
}
