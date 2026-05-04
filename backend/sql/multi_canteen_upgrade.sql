USE night_canteen;

CREATE TABLE IF NOT EXISTS canteens (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE
);

INSERT INTO canteens (name)
VALUES
('H1 Canteen'),
('H3 Canteen'),
('H4 Canteen'),
('Panini Canteen'),
('Hexagon Canteen'),
('Amul'),
('Nescafe'),
('Zaiki Canteen')
ON DUPLICATE KEY UPDATE name = VALUES(name);

SET @users_col_exists := (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'users'
    AND COLUMN_NAME = 'canteen_id'
);
SET @users_col_sql := IF(@users_col_exists = 0,
  'ALTER TABLE users ADD COLUMN canteen_id INT NULL',
  'SELECT 1'
);
PREPARE stmt FROM @users_col_sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @products_col_exists := (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'products'
    AND COLUMN_NAME = 'canteen_id'
);
SET @products_col_sql := IF(@products_col_exists = 0,
  'ALTER TABLE products ADD COLUMN canteen_id INT NULL',
  'SELECT 1'
);
PREPARE stmt FROM @products_col_sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @products_stock_col_exists := (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'products'
    AND COLUMN_NAME = 'stock_quantity'
);
SET @products_stock_col_sql := IF(@products_stock_col_exists = 0,
  'ALTER TABLE products ADD COLUMN stock_quantity INT NOT NULL DEFAULT 0',
  'SELECT 1'
);
PREPARE stmt FROM @products_stock_col_sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @orders_col_exists := (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'orders'
    AND COLUMN_NAME = 'canteen_id'
);
SET @orders_col_sql := IF(@orders_col_exists = 0,
  'ALTER TABLE orders ADD COLUMN canteen_id INT NULL',
  'SELECT 1'
);
PREPARE stmt FROM @orders_col_sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @orders_request_token_col_exists := (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'orders'
    AND COLUMN_NAME = 'request_token'
);
SET @orders_request_token_sql := IF(@orders_request_token_col_exists = 0,
  'ALTER TABLE orders ADD COLUMN request_token VARCHAR(100) NULL',
  'SELECT 1'
);
PREPARE stmt FROM @orders_request_token_sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @orders_rejection_reason_col_exists := (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'orders'
    AND COLUMN_NAME = 'rejection_reason'
);
SET @orders_rejection_reason_sql := IF(@orders_rejection_reason_col_exists = 0,
  'ALTER TABLE orders ADD COLUMN rejection_reason VARCHAR(255) NULL',
  'SELECT 1'
);
PREPARE stmt FROM @orders_rejection_reason_sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @orders_updated_at_col_exists := (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'orders'
    AND COLUMN_NAME = 'updated_at'
);
SET @orders_updated_at_sql := IF(@orders_updated_at_col_exists = 0,
  'ALTER TABLE orders ADD COLUMN updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP',
  'SELECT 1'
);
PREPARE stmt FROM @orders_updated_at_sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @orders_payment_method_col_exists := (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'orders'
    AND COLUMN_NAME = 'payment_method'
);
SET @orders_payment_method_sql := IF(@orders_payment_method_col_exists = 0,
  'ALTER TABLE orders ADD COLUMN payment_method ENUM(''upi_qr'', ''cod'') NOT NULL DEFAULT ''upi_qr''',
  'SELECT 1'
);
PREPARE stmt FROM @orders_payment_method_sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @orders_payment_status_col_exists := (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'orders'
    AND COLUMN_NAME = 'payment_status'
);
SET @orders_payment_status_sql := IF(@orders_payment_status_col_exists = 0,
  'ALTER TABLE orders ADD COLUMN payment_status ENUM(''pending'', ''verification_pending'', ''paid'', ''failed'') NOT NULL DEFAULT ''pending''',
  'SELECT 1'
);
PREPARE stmt FROM @orders_payment_status_sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @orders_payment_utr_col_exists := (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'orders'
    AND COLUMN_NAME = 'payment_utr'
);
SET @orders_payment_utr_sql := IF(@orders_payment_utr_col_exists = 0,
  'ALTER TABLE orders ADD COLUMN payment_utr VARCHAR(100) NULL',
  'SELECT 1'
);
PREPARE stmt FROM @orders_payment_utr_sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @orders_qr_expires_col_exists := (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'orders'
    AND COLUMN_NAME = 'qr_expires_at'
);
SET @orders_qr_expires_sql := IF(@orders_qr_expires_col_exists = 0,
  'ALTER TABLE orders ADD COLUMN qr_expires_at TIMESTAMP NULL',
  'SELECT 1'
);
PREPARE stmt FROM @orders_qr_expires_sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

UPDATE orders
SET payment_status = 'paid'
WHERE COALESCE(payment_status, 'pending') = 'pending'
  AND status IN ('preparing', 'ready', 'collected');

UPDATE products
SET canteen_id = (SELECT id FROM canteens WHERE name = 'H1 Canteen' LIMIT 1)
WHERE canteen_id IS NULL
  AND id IS NOT NULL;

UPDATE orders
SET canteen_id = (SELECT id FROM canteens WHERE name = 'H1 Canteen' LIMIT 1)
WHERE canteen_id IS NULL
  AND id IS NOT NULL;

ALTER TABLE products MODIFY COLUMN canteen_id INT NOT NULL;
ALTER TABLE orders MODIFY COLUMN canteen_id INT NOT NULL;
ALTER TABLE orders MODIFY COLUMN status ENUM('placed', 'preparing', 'ready', 'collected', 'cancelled', 'rejected') NOT NULL DEFAULT 'placed';
ALTER TABLE orders MODIFY COLUMN payment_method ENUM('upi_qr', 'cod') NOT NULL DEFAULT 'upi_qr';
ALTER TABLE orders MODIFY COLUMN payment_status ENUM('pending', 'verification_pending', 'paid', 'failed') NOT NULL DEFAULT 'pending';

SET @orders_req_idx_exists := (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'orders'
    AND INDEX_NAME = 'uniq_user_request_canteen'
);
SET @orders_req_idx_sql := IF(@orders_req_idx_exists = 0,
  'ALTER TABLE orders ADD UNIQUE KEY uniq_user_request_canteen (user_id, request_token, canteen_id)',
  'SELECT 1'
);
PREPARE stmt FROM @orders_req_idx_sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

CREATE TABLE IF NOT EXISTS stock_history (
  id INT AUTO_INCREMENT PRIMARY KEY,
  product_id INT NOT NULL,
  canteen_id INT NOT NULL,
  change_qty INT NOT NULL,
  previous_stock INT NOT NULL,
  new_stock INT NOT NULL,
  action ENUM('create', 'restock', 'order_deduction', 'manual_adjust') NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_stock_history_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  CONSTRAINT fk_stock_history_canteen FOREIGN KEY (canteen_id) REFERENCES canteens(id)
);

UPDATE users
SET canteen_id = (SELECT id FROM canteens WHERE name = 'H1 Canteen' LIMIT 1)
WHERE role = 'admin'
  AND canteen_id IS NULL
  AND id IS NOT NULL;

SET @order_items_name_col_exists := (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'order_items'
    AND COLUMN_NAME = 'item_name'
);
SET @order_items_name_col_sql := IF(@order_items_name_col_exists = 0,
  'ALTER TABLE order_items ADD COLUMN item_name VARCHAR(150) NULL',
  'SELECT 1'
);
PREPARE stmt FROM @order_items_name_col_sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @order_items_price_col_exists := (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'order_items'
    AND COLUMN_NAME = 'unit_price'
);
SET @order_items_price_col_sql := IF(@order_items_price_col_exists = 0,
  'ALTER TABLE order_items ADD COLUMN unit_price DECIMAL(10,2) NULL',
  'SELECT 1'
);
PREPARE stmt FROM @order_items_price_col_sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

UPDATE order_items oi
LEFT JOIN products p ON p.id = oi.product_id
SET
  oi.item_name = COALESCE(oi.item_name, p.name, 'Deleted item'),
  oi.unit_price = COALESCE(oi.unit_price, p.price, 0)
WHERE oi.item_name IS NULL OR oi.unit_price IS NULL;

ALTER TABLE order_items MODIFY COLUMN item_name VARCHAR(150) NOT NULL;
ALTER TABLE order_items MODIFY COLUMN unit_price DECIMAL(10,2) NOT NULL;

SET @order_items_fk_name := (
  SELECT CONSTRAINT_NAME
  FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'order_items'
    AND COLUMN_NAME = 'product_id'
    AND REFERENCED_TABLE_NAME = 'products'
  LIMIT 1
);
SET @order_items_drop_fk_sql := IF(@order_items_fk_name IS NULL,
  'SELECT 1',
  CONCAT('ALTER TABLE order_items DROP FOREIGN KEY ', @order_items_fk_name)
);
PREPARE stmt FROM @order_items_drop_fk_sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

ALTER TABLE order_items MODIFY COLUMN product_id INT NULL;

SET @order_items_set_null_fk_exists := (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.REFERENTIAL_CONSTRAINTS
  WHERE CONSTRAINT_SCHEMA = DATABASE()
    AND TABLE_NAME = 'order_items'
    AND REFERENCED_TABLE_NAME = 'products'
    AND DELETE_RULE = 'SET NULL'
);
SET @order_items_set_null_fk_sql := IF(@order_items_set_null_fk_exists = 0,
  'ALTER TABLE order_items ADD CONSTRAINT fk_items_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL',
  'SELECT 1'
);
PREPARE stmt FROM @order_items_set_null_fk_sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
