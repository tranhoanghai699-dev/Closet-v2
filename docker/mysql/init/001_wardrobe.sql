CREATE DATABASE IF NOT EXISTS closet_v2
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_0900_ai_ci;

USE closet_v2;

CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  full_name VARCHAR(120) NOT NULL,
  password_hash VARCHAR(255) NULL,
  username VARCHAR(30) NULL,
  bio VARCHAR(280) NULL,
  avatar_url VARCHAR(1000) NULL,
  avatar_public_id VARCHAR(255) NULL,
  role ENUM('user', 'admin') NOT NULL DEFAULT 'user',
  status ENUM('active', 'disabled') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_users_username (username)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS catalog_items (
  id CHAR(36) PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  brand VARCHAR(120) NULL,
  category ENUM('top', 'bottom', 'outerwear', 'full_body', 'hat', 'bag', 'shoes', 'acc') NOT NULL,
  image_url VARCHAR(1000) NOT NULL,
  model_3d_url VARCHAR(1000) NULL,
  style_tag VARCHAR(80) NULL,
  background_removed BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_catalog_created (created_at),
  INDEX idx_catalog_name (name),
  CONSTRAINT chk_catalog_background_removed CHECK (background_removed = TRUE)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS wardrobe_items (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  catalog_id CHAR(36) NULL,
  name VARCHAR(120) NOT NULL,
  category ENUM('top', 'bottom', 'outerwear', 'full_body', 'hat', 'bag', 'shoes', 'acc') NOT NULL,
  style_tag VARCHAR(80) NULL,
  image_url VARCHAR(1000) NOT NULL,
  model_3d_url VARCHAR(1000) NULL,
  background_removed BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at TIMESTAMP NULL,
  INDEX idx_wardrobe_user_created (user_id, created_at),
  INDEX idx_wardrobe_user_category (user_id, category, deleted_at),
  INDEX idx_wardrobe_catalog (catalog_id),
  UNIQUE KEY uq_wardrobe_user_catalog (user_id, catalog_id),
  CONSTRAINT fk_wardrobe_user
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_wardrobe_catalog
    FOREIGN KEY (catalog_id) REFERENCES catalog_items(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash CHAR(64) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  expires_at DATETIME NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_auth_sessions_user (user_id),
  INDEX idx_auth_sessions_expires (expires_at),
  CONSTRAINT fk_auth_sessions_user
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS auth_login_attempts (
  email_hash CHAR(64) PRIMARY KEY,
  attempt_count TINYINT UNSIGNED NOT NULL DEFAULT 0,
  window_started_at DATETIME NOT NULL,
  locked_until DATETIME NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS saved_outfits (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  name VARCHAR(120) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_saved_outfits_user_created (user_id, created_at),
  CONSTRAINT fk_saved_outfits_user
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS saved_outfit_items (
  outfit_id CHAR(36) NOT NULL,
  item_id CHAR(36) NOT NULL,
  slot ENUM('top', 'bottom', 'outerwear', 'full_body', 'hat', 'bag', 'shoes', 'acc1', 'acc2') NOT NULL,
  PRIMARY KEY (outfit_id, slot),
  INDEX idx_saved_outfit_items_item (item_id),
  CONSTRAINT fk_saved_outfit_items_outfit
    FOREIGN KEY (outfit_id) REFERENCES saved_outfits(id) ON DELETE CASCADE,
  CONSTRAINT fk_saved_outfit_items_item
    FOREIGN KEY (item_id) REFERENCES wardrobe_items(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS person_images (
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
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS tryon_history (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  person_image_id CHAR(36) NULL,
  person_image_url_snapshot VARCHAR(1000) NOT NULL,
  person_image_width INT NOT NULL,
  person_image_height INT NOT NULL,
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
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS tryon_history_garments (
  history_id CHAR(36) NOT NULL,
  garment_id CHAR(36) NULL,
  name_snapshot VARCHAR(120) NOT NULL,
  image_url_snapshot VARCHAR(1000) NOT NULL,
  slot ENUM('bottom', 'top', 'full_body', 'outerwear', 'hat', 'bag', 'shoes') NOT NULL,
  layer_order TINYINT UNSIGNED NOT NULL,
  model_3d_url VARCHAR(1000) NULL,
  PRIMARY KEY (history_id, slot),
  INDEX idx_tryon_history_garment (garment_id),
  CONSTRAINT fk_tryon_garments_history
    FOREIGN KEY (history_id) REFERENCES tryon_history(id) ON DELETE CASCADE,
  CONSTRAINT fk_tryon_garments_wardrobe
    FOREIGN KEY (garment_id) REFERENCES wardrobe_items(id) ON DELETE SET NULL
) ENGINE=InnoDB;

INSERT INTO users (id, email, full_name)
VALUES ('00000000-0000-4000-8000-000000000001', 'local@closet-v2.test', 'Local wardrobe')
ON DUPLICATE KEY UPDATE full_name = VALUES(full_name);
