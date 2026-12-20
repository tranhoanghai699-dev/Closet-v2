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
  category ENUM('top', 'bottom', 'shoes', 'acc') NOT NULL,
  image_url VARCHAR(1000) NOT NULL,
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
  category ENUM('top', 'bottom', 'shoes', 'acc') NOT NULL,
  style_tag VARCHAR(80) NULL,
  image_url VARCHAR(1000) NOT NULL,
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
  slot ENUM('top', 'bottom', 'shoes', 'acc1', 'acc2') NOT NULL,
  PRIMARY KEY (outfit_id, slot),
  INDEX idx_saved_outfit_items_item (item_id),
  CONSTRAINT fk_saved_outfit_items_outfit
    FOREIGN KEY (outfit_id) REFERENCES saved_outfits(id) ON DELETE CASCADE,
  CONSTRAINT fk_saved_outfit_items_item
    FOREIGN KEY (item_id) REFERENCES wardrobe_items(id) ON DELETE CASCADE
) ENGINE=InnoDB;

INSERT INTO users (id, email, full_name)
VALUES ('00000000-0000-4000-8000-000000000001', 'local@closet-v2.test', 'Local wardrobe')
ON DUPLICATE KEY UPDATE full_name = VALUES(full_name);
