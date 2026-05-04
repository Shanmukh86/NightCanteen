CREATE DATABASE IF NOT EXISTS night_canteen;
USE night_canteen;

CREATE TABLE IF NOT EXISTS canteens (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(150) NOT NULL UNIQUE,
  password VARCHAR(255) NOT NULL,
  role ENUM('user', 'admin') NOT NULL DEFAULT 'user',
  canteen_id INT NULL,
  CONSTRAINT fk_users_canteen FOREIGN KEY (canteen_id) REFERENCES canteens(id)
);

CREATE TABLE IF NOT EXISTS products (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  price DECIMAL(10,2) NOT NULL,
  available BOOLEAN NOT NULL DEFAULT TRUE,
  stock_quantity INT NOT NULL DEFAULT 0,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  canteen_id INT NOT NULL,
  CONSTRAINT fk_products_canteen FOREIGN KEY (canteen_id) REFERENCES canteens(id),
  UNIQUE KEY uniq_product_per_canteen (name, canteen_id)
);

CREATE TABLE IF NOT EXISTS orders (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  total_price DECIMAL(10,2) NOT NULL,
  status ENUM('placed', 'preparing', 'ready', 'collected', 'cancelled', 'rejected') NOT NULL DEFAULT 'placed',
  request_token VARCHAR(100) NULL,
  rejection_reason VARCHAR(255) NULL,
  payment_method ENUM('upi_qr', 'cod') NOT NULL DEFAULT 'upi_qr',
  payment_status ENUM('pending', 'verification_pending', 'paid', 'failed') NOT NULL DEFAULT 'pending',
  payment_utr VARCHAR(100) NULL,
  qr_expires_at TIMESTAMP NULL,
  canteen_id INT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_orders_users FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_orders_canteen FOREIGN KEY (canteen_id) REFERENCES canteens(id),
  UNIQUE KEY uniq_user_request_canteen (user_id, request_token, canteen_id)
);

CREATE TABLE IF NOT EXISTS order_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_id INT NOT NULL,
  product_id INT NULL,
  item_name VARCHAR(150) NOT NULL,
  unit_price DECIMAL(10,2) NOT NULL,
  quantity INT NOT NULL,
  CONSTRAINT fk_items_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_items_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL
);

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

INSERT INTO users (name, email, password, role, canteen_id)
VALUES (
  'Admin',
  'admin@canteen.com',
  '$2b$10$Y4rjP6S3p8ghnA3v31A3EeD8H8xQfQWdNwS/SQ6W.4P4m71EAVRz2',
  'admin',
  (SELECT id FROM canteens WHERE name = 'H1 Canteen' LIMIT 1)
)
ON DUPLICATE KEY UPDATE name = VALUES(name);

INSERT INTO products (name, price, available, stock_quantity, start_time, end_time, canteen_id)
SELECT 'Maggi', 40, TRUE, 100, '19:00:00', '23:59:00', id FROM canteens WHERE name = 'H1 Canteen'
ON DUPLICATE KEY UPDATE price = VALUES(price), available = VALUES(available), start_time = VALUES(start_time), end_time = VALUES(end_time);

INSERT INTO products (name, price, available, stock_quantity, start_time, end_time, canteen_id)
SELECT 'Paneer Roll', 70, TRUE, 100, '19:00:00', '23:59:00', id FROM canteens WHERE name = 'H3 Canteen'
ON DUPLICATE KEY UPDATE price = VALUES(price), available = VALUES(available), start_time = VALUES(start_time), end_time = VALUES(end_time);

INSERT INTO products (name, price, available, stock_quantity, start_time, end_time, canteen_id)
SELECT 'Cold Coffee', 60, TRUE, 100, '19:00:00', '23:30:00', id FROM canteens WHERE name = 'Nescafe'
ON DUPLICATE KEY UPDATE price = VALUES(price), available = VALUES(available), start_time = VALUES(start_time), end_time = VALUES(end_time);

INSERT INTO products (name, price, available, stock_quantity, start_time, end_time, canteen_id)
SELECT 'Veg Puff', 35, TRUE, 100, '18:30:00', '23:30:00', id FROM canteens WHERE name = 'Hexagon Canteen'
ON DUPLICATE KEY UPDATE price = VALUES(price), available = VALUES(available), start_time = VALUES(start_time), end_time = VALUES(end_time);
