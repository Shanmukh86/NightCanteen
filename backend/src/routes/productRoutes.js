const express = require("express");
const pool = require("../config/db");
const { authRequired, adminOnly } = require("../middleware/auth");

const router = express.Router();

router.get("/", async (_req, res) => {
  try {
    const [products] = await pool.query(
      `SELECT p.*, c.name AS canteen_name
       FROM products p
       JOIN canteens c ON c.id = p.canteen_id
       ORDER BY p.id DESC`
    );
    return res.json(products);
  } catch (error) {
    return res.status(500).json({ message: "Failed to fetch products", error: error.message });
  }
});

router.get("/mine", authRequired, adminOnly, async (req, res) => {
  if (!req.user.canteen_id) {
    return res.status(400).json({ message: "Admin is not mapped to any canteen" });
  }

  try {
    const [products] = await pool.query(
      `SELECT p.*, c.name AS canteen_name
       FROM products p
       JOIN canteens c ON c.id = p.canteen_id
       WHERE p.canteen_id = ?
       ORDER BY p.id DESC`,
      [req.user.canteen_id]
    );
    return res.json(products);
  } catch (error) {
    return res.status(500).json({ message: "Failed to fetch products", error: error.message });
  }
});

router.get("/mine/inventory-insights", authRequired, adminOnly, async (req, res) => {
  if (!req.user.canteen_id) {
    return res.status(400).json({ message: "Admin is not mapped to any canteen" });
  }

  try {
    const [lowStock] = await pool.query(
      `SELECT id, name, stock_quantity
       FROM products
       WHERE canteen_id = ? AND available = 1 AND stock_quantity <= 5
       ORDER BY stock_quantity ASC, name ASC`,
      [req.user.canteen_id]
    );

    const [recentRestocks] = await pool.query(
      `SELECT sh.id, sh.product_id, p.name AS product_name, sh.change_qty, sh.previous_stock, sh.new_stock, sh.action, sh.created_at
       FROM stock_history sh
       JOIN products p ON p.id = sh.product_id
       WHERE sh.canteen_id = ? AND sh.change_qty > 0
       ORDER BY sh.created_at DESC
       LIMIT 15`,
      [req.user.canteen_id]
    );

    return res.json({ lowStock, recentRestocks });
  } catch (error) {
    return res.status(500).json({ message: "Failed to fetch inventory insights", error: error.message });
  }
});

router.post("/", authRequired, adminOnly, async (req, res) => {
  const { name, price, available = true, start_time, end_time, stock_quantity } = req.body;

  if (!name || price == null || !start_time || !end_time || stock_quantity == null) {
    return res.status(400).json({ message: "name, price, stock_quantity, start_time and end_time are required" });
  }

  const parsedStock = Number(stock_quantity);
  if (!Number.isInteger(parsedStock) || parsedStock < 0) {
    return res.status(400).json({ message: "stock_quantity must be a non-negative integer" });
  }

  if (!req.user.canteen_id) {
    return res.status(400).json({ message: "Admin is not mapped to any canteen" });
  }

  try {
    const [result] = await pool.query(
      "INSERT INTO products (name, price, available, stock_quantity, start_time, end_time, canteen_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [name, price, available ? 1 : 0, parsedStock, start_time, end_time, req.user.canteen_id]
    );

    await pool.query(
      `INSERT INTO stock_history (product_id, canteen_id, change_qty, previous_stock, new_stock, action)
       VALUES (?, ?, ?, ?, ?, 'create')`,
      [result.insertId, req.user.canteen_id, parsedStock, 0, parsedStock]
    );

    return res.status(201).json({ id: result.insertId, message: "Product created" });
  } catch (error) {
    if (error?.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ message: "Product with this name already exists in your canteen" });
    }

    if (error?.code === "ER_BAD_FIELD_ERROR" && String(error?.message || "").includes("stock_quantity")) {
      return res.status(500).json({
        message: "Database not upgraded for stock support",
        error: "Run ALTER TABLE products ADD COLUMN stock_quantity INT NOT NULL DEFAULT 0;",
      });
    }

    return res.status(500).json({ message: "Failed to create product", error: error.message });
  }
});

router.put("/:id", authRequired, adminOnly, async (req, res) => {
  const { name, price, available, stock_quantity, start_time, end_time } = req.body;
  const { id } = req.params;

  const parsedStock = Number(stock_quantity);
  if (!Number.isInteger(parsedStock) || parsedStock < 0) {
    return res.status(400).json({ message: "stock_quantity must be a non-negative integer" });
  }

  if (!req.user.canteen_id) {
    return res.status(400).json({ message: "Admin is not mapped to any canteen" });
  }

  try {
    const [existingRows] = await pool.query(
      "SELECT stock_quantity FROM products WHERE id = ? AND canteen_id = ?",
      [id, req.user.canteen_id]
    );
    const existing = existingRows[0];
    if (!existing) {
      return res.status(404).json({ message: "Product not found for your canteen" });
    }

    const [result] = await pool.query(
      "UPDATE products SET name = ?, price = ?, available = ?, stock_quantity = ?, start_time = ?, end_time = ? WHERE id = ? AND canteen_id = ?",
      [name, price, available ? 1 : 0, parsedStock, start_time, end_time, id, req.user.canteen_id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ message: "Product not found for your canteen" });
    }

    const previousStock = Number(existing.stock_quantity);
    const delta = parsedStock - previousStock;
    if (delta !== 0) {
      await pool.query(
        `INSERT INTO stock_history (product_id, canteen_id, change_qty, previous_stock, new_stock, action)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          id,
          req.user.canteen_id,
          delta,
          previousStock,
          parsedStock,
          delta > 0 ? "restock" : "manual_adjust",
        ]
      );
    }

    return res.json({ message: "Product updated" });
  } catch (error) {
    return res.status(500).json({ message: "Failed to update product", error: error.message });
  }
});

router.delete("/:id", authRequired, adminOnly, async (req, res) => {
  const { id } = req.params;

  if (!req.user.canteen_id) {
    return res.status(400).json({ message: "Admin is not mapped to any canteen" });
  }

  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const [products] = await conn.query("SELECT id FROM products WHERE id = ? AND canteen_id = ? FOR UPDATE", [
      id,
      req.user.canteen_id,
    ]);

    if (products.length === 0) {
      await conn.rollback();
      return res.status(404).json({ message: "Product not found for your canteen" });
    }

    const [result] = await conn.query("DELETE FROM products WHERE id = ? AND canteen_id = ?", [id, req.user.canteen_id]);

    if (result.affectedRows === 0) {
      await conn.rollback();
      return res.status(404).json({ message: "Product not found for your canteen" });
    }

    await conn.commit();
    return res.json({ message: "Product deleted" });
  } catch (error) {
    await conn.rollback();
    if (["ER_ROW_IS_REFERENCED", "ER_ROW_IS_REFERENCED_2"].includes(error?.code)) {
      return res.status(409).json({
        message: "Product delete is blocked by old DB constraints",
        error: "Run backend/sql/multi_canteen_upgrade.sql to preserve order history and enable hard delete.",
      });
    }
    return res.status(500).json({ message: "Failed to delete product", error: error.message });
  } finally {
    conn.release();
  }
});

module.exports = router;
