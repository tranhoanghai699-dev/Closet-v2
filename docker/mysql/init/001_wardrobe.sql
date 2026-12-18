CREATE DATABASE IF NOT EXISTS closet_v2
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_0900_ai_ci;

USE closet_v2;

CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  full_name VARCHAR(120) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS wardrobe_items (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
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
  CONSTRAINT fk_wardrobe_user
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

INSERT INTO users (id, email, full_name)
VALUES ('00000000-0000-4000-8000-000000000001', 'local@closet-v2.test', 'Local wardrobe')
ON DUPLICATE KEY UPDATE full_name = VALUES(full_name);
