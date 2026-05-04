const express = require("express");
const pool = require("../config/db");
const { authRequired, adminOnly } = require("../middleware/auth");
const { emitToUser, emitToCanteen } = require("../utils/socket");

const router = express.Router();

function nowInMinutes() {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
}

function timeStringToMinutes(value) {
  const [h, m] = String(value).split(":").map(Number);
  return h * 60 + m;
}



router.post("/", authRequired, async (req, res) => {
  const { items } = req.body;
  const requestToken = String(req.get("x-idempotency-key") || "").trim() || null;
  let supportsRequestToken = true;


  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ message: "Cart is empty" });
  }

  if (requestToken && requestToken.length > 100) {
    return res.status(400).json({ message: "x-idempotency-key is too long" });
  }

  if (requestToken) {
    try {
      const [existingOrders] = await pool.query(
        `SELECT o.id, o.total_price, o.status, o.created_at, o.canteen_id, c.name AS canteen_name
         FROM orders o
         JOIN canteens c ON c.id = o.canteen_id
         WHERE o.user_id = ? AND o.request_token = ?
         ORDER BY o.created_at DESC`,
        [req.user.id, requestToken]
      );

      if (existingOrders.length > 0) {
        return res.json({
          message: "Duplicate request detected. Returning existing order(s)",
          idempotent: true,
          orders: existingOrders.map((order) => ({ ...order, total: order.total_price })),
        });
      }
    } catch (error) {
      if (error?.code === "ER_BAD_FIELD_ERROR") {
        supportsRequestToken = false;
      } else {
        throw error;
      }
    }
  }

  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const aggregatedItems = new Map();
    for (const item of items) {
      const productId = Number(item.product_id);
      const quantity = Number(item.quantity || 0);

      if (!Number.isInteger(productId) || quantity <= 0) {
        throw new Error("Invalid order item payload");
      }

      aggregatedItems.set(productId, (aggregatedItems.get(productId) || 0) + quantity);
    }

    const groupedItems = new Map();

    for (const [productId, quantity] of aggregatedItems.entries()) {
      const [products] = await conn.query(
        `SELECT p.*, c.name AS canteen_name
         FROM products p
         JOIN canteens c ON c.id = p.canteen_id
         WHERE p.id = ?
         FOR UPDATE`,
        [productId]
      );
      const product = products[0];

      if (!product || !product.available) {
        throw new Error(`Item unavailable: ${productId}`);
      }

      const current = nowInMinutes();
      const start = timeStringToMinutes(product.start_time);
      const end = timeStringToMinutes(product.end_time);

      if (current < start || current > end) {
        throw new Error(`Ordering outside allowed time for ${product.name}`);
      }

      if (Number(product.stock_quantity) < quantity) {
        throw new Error(`Insufficient stock for ${product.name}. Left: ${product.stock_quantity}`);
      }

      if (!groupedItems.has(product.canteen_id)) {
        groupedItems.set(product.canteen_id, {
          canteen_id: product.canteen_id,
          canteen_name: product.canteen_name,
          total: 0,
          items: [],
        });
      }

      const bucket = groupedItems.get(product.canteen_id);
      bucket.total += Number(product.price) * quantity;
      bucket.items.push({
        product_id: product.id,
        item_name: product.name,
        unit_price: Number(product.price),
        quantity,
        previous_stock: Number(product.stock_quantity),
      });
    }

    const createdOrders = [];

    for (const bucket of groupedItems.values()) {
      const [orderResult] = supportsRequestToken
        ? await conn.query(
            `INSERT INTO orders
             (user_id, total_price, status, canteen_id, request_token)
             VALUES (?, ?, 'placed', ?, ?)`,
            [req.user.id, bucket.total, bucket.canteen_id, requestToken]
          )
        : await conn.query(
            `INSERT INTO orders
             (user_id, total_price, status, canteen_id)
             VALUES (?, ?, 'placed', ?)`,
            [req.user.id, bucket.total, bucket.canteen_id]
          );

      for (const orderItem of bucket.items) {
        try {
          await conn.query(
            "INSERT INTO order_items (order_id, product_id, item_name, unit_price, quantity) VALUES (?, ?, ?, ?, ?)",
            [orderResult.insertId, orderItem.product_id, orderItem.item_name, orderItem.unit_price, orderItem.quantity]
          );
        } catch (orderItemInsertError) {
          const missingSnapshotColumns =
            orderItemInsertError?.code === "ER_BAD_FIELD_ERROR" &&
            (String(orderItemInsertError?.message || "").includes("item_name") ||
              String(orderItemInsertError?.message || "").includes("unit_price"));

          if (!missingSnapshotColumns) {
            throw orderItemInsertError;
          }

          await conn.query(
            "INSERT INTO order_items (order_id, product_id, quantity) VALUES (?, ?, ?)",
            [orderResult.insertId, orderItem.product_id, orderItem.quantity]
          );
        }

        const [stockUpdate] = await conn.query(
          "UPDATE products SET stock_quantity = stock_quantity - ? WHERE id = ? AND stock_quantity >= ?",
          [orderItem.quantity, orderItem.product_id, orderItem.quantity]
        );

        if (stockUpdate.affectedRows === 0) {
          throw new Error("Stock changed while placing order. Please try again.");
        }

        const newStock = orderItem.previous_stock - orderItem.quantity;
        try {
          await conn.query(
            `INSERT INTO stock_history (product_id, canteen_id, change_qty, previous_stock, new_stock, action)
             VALUES (?, ?, ?, ?, ?, 'order_deduction')`,
            [
              orderItem.product_id,
              bucket.canteen_id,
              -orderItem.quantity,
              orderItem.previous_stock,
              newStock,
            ]
          );
        } catch (historyError) {
          if (historyError?.code !== "ER_NO_SUCH_TABLE") {
            throw historyError;
          }
        }
      }

      const itemSummary = bucket.items
        .map((item) => `${item.item_name} x${item.quantity}`)
        .join(", ");

      createdOrders.push({
        id: orderResult.insertId,
        canteen_id: bucket.canteen_id,
        canteen_name: bucket.canteen_name,
        total: bucket.total,
        status: "placed",
        item_summary: itemSummary,
      });
    }

    await conn.commit();

    const ordersWithQr = createdOrders;

    for (const order of ordersWithQr) {
      const payload = {
        orderId: order.id,
        userId: req.user.id,
        canteen_id: order.canteen_id,
        status: "placed",
        payment_status: null,
        kind: "order_placed",
        total: order.total,
        item_summary: order.item_summary,
      };
      emitToCanteen(order.canteen_id, "orderPlaced", payload);
      emitToUser(req.user.id, "orderPlaced", payload);
    }

    return res.status(201).json({
      message: `Created ${createdOrders.length} order(s) across canteens`,
      orders: ordersWithQr,
    });
  } catch (error) {
    await conn.rollback();
    if (error?.code === "ER_DUP_ENTRY" && requestToken && supportsRequestToken) {
      const [existingOrders] = await pool.query(
        `SELECT o.id, o.total_price, o.status, o.created_at, o.canteen_id, c.name AS canteen_name
         FROM orders o
         JOIN canteens c ON c.id = o.canteen_id
         WHERE o.user_id = ? AND o.request_token = ?
         ORDER BY o.created_at DESC`,
        [req.user.id, requestToken]
      );

      if (existingOrders.length > 0) {
        return res.json({
          message: "Duplicate request detected. Returning existing order(s)",
          idempotent: true,
          orders: existingOrders.map((order) => ({ ...order, total: order.total_price })),
        });
      }
    }
    return res.status(400).json({ message: error.message || "Order failed" });
  } finally {
    conn.release();
  }
});

router.get("/user", authRequired, async (req, res) => {
  const statusFilter = String(req.query.status || "").trim();
  const searchFilter = String(req.query.search || "").trim();

  const buildWhere = (includeItemSearch) => {
    const params = [req.user.id];
    const where = ["o.user_id = ?"];

    if (statusFilter) {
      where.push("o.status = ?");
      params.push(statusFilter);
    }

    if (searchFilter) {
      const like = `%${searchFilter}%`;
      if (includeItemSearch) {
        where.push("(c.name LIKE ? OR items.item_summary LIKE ? OR CONCAT('ORD-', LPAD(o.id, 6, '0')) LIKE ?)");
        params.push(like, like, like);
      } else {
        where.push("(c.name LIKE ? OR CONCAT('ORD-', LPAD(o.id, 6, '0')) LIKE ?)");
        params.push(like, like);
      }
    }

    return { where, params };
  };

  try {
    const { where, params } = buildWhere(true);

    const [orders] = await pool.query(
      `SELECT o.id, o.user_id, o.total_price, o.status, o.created_at, o.canteen_id, c.name AS canteen_name,
              o.rejection_reason,
              CONCAT('ORD-', LPAD(o.id, 6, '0')) AS order_code,
              COALESCE(items.item_summary, 'No items') AS item_summary
       FROM orders o
       JOIN canteens c ON c.id = o.canteen_id
       LEFT JOIN (
         SELECT oi.order_id,
                GROUP_CONCAT(
                  CONCAT(COALESCE(oi.item_name, p.name, 'Deleted item'), ' x', oi.quantity)
                  ORDER BY COALESCE(oi.item_name, p.name, 'Deleted item')
                  SEPARATOR ', '
                ) AS item_summary
         FROM order_items oi
         LEFT JOIN products p ON p.id = oi.product_id
         GROUP BY oi.order_id
       ) items ON items.order_id = o.id
       WHERE ${where.join(" AND ")}
       ORDER BY o.created_at DESC`,
      params
    );
    return res.json(orders);
  } catch (error) {
    try {
      const { where, params } = buildWhere(true);
      const [orders] = await pool.query(
        `SELECT o.id, o.user_id, o.total_price, o.status, o.created_at, o.canteen_id, c.name AS canteen_name,
                CONCAT('ORD-', LPAD(o.id, 6, '0')) AS order_code,
                COALESCE(items.item_summary, 'No items') AS item_summary
         FROM orders o
         JOIN canteens c ON c.id = o.canteen_id
         LEFT JOIN (
           SELECT oi.order_id,
                  GROUP_CONCAT(
                    CONCAT(COALESCE(oi.item_name, p.name, 'Deleted item'), ' x', oi.quantity)
                    ORDER BY COALESCE(oi.item_name, p.name, 'Deleted item')
                    SEPARATOR ', '
                  ) AS item_summary
           FROM order_items oi
           LEFT JOIN products p ON p.id = oi.product_id
           GROUP BY oi.order_id
         ) items ON items.order_id = o.id
         WHERE ${where.join(" AND ")}
         ORDER BY o.created_at DESC`,
        params
      );
      return res.json(orders);
    } catch (fallbackError1) {
      try {
        const { where, params } = buildWhere(false);
        const [orders] = await pool.query(
            `SELECT o.id, o.user_id, o.total_price, o.status, o.created_at, o.canteen_id, c.name AS canteen_name,
              'pending' AS payment_status,
              'upi_qr' AS payment_method,
              NULL AS payment_utr,
                  CONCAT('ORD-', LPAD(o.id, 6, '0')) AS order_code,
                  'No items' AS item_summary
           FROM orders o
           JOIN canteens c ON c.id = o.canteen_id
           WHERE ${where.join(" AND ")}
           ORDER BY o.created_at DESC`,
          params
        );
        return res.json(orders);
      } catch (fallbackError2) {
        return res.status(500).json({ message: "Failed to fetch user orders", error: fallbackError2.message });
      }
    }
  }
});

router.patch("/:id/cancel", authRequired, async (req, res) => {
  const { id } = req.params;

  try {
    const [result] = await pool.query(
      "UPDATE orders SET status = 'cancelled', rejection_reason = NULL WHERE id = ? AND user_id = ? AND status = 'placed'",
      [id, req.user.id]
    );

    if (result.affectedRows === 0) {
      return res.status(400).json({ message: "Only placed orders can be cancelled" });
    }

    const [rows] = await pool.query("SELECT canteen_id FROM orders WHERE id = ? AND user_id = ?", [id, req.user.id]);
    if (!rows[0]) {
      return res.status(404).json({ message: "Order not found" });
    }

    emitToUser(req.user.id, "orderUpdated", {
      orderId: Number(id),
      canteen_id: rows[0].canteen_id,
      userId: req.user.id,
      status: "cancelled",
      payment_status: null,
      kind: "status_update",
    });
    emitToCanteen(rows[0].canteen_id, "orderUpdated", {
      orderId: Number(id),
      canteen_id: rows[0].canteen_id,
      userId: req.user.id,
      status: "cancelled",
      payment_status: null,
      kind: "status_update",
    });

    return res.json({ message: "Order cancelled" });
  } catch (error) {
    return res.status(500).json({ message: "Failed to cancel order", error: error.message });
  }
});

// Payment endpoints removed — payment feature disabled

router.get("/admin", authRequired, adminOnly, async (req, res) => {
  if (!req.user.canteen_id) {
    return res.status(400).json({ message: "Admin is not mapped to any canteen" });
  }

  const statusFilter = String(req.query.status || "").trim();
  const searchFilter = String(req.query.search || "").trim();

  const buildWhere = (includeItemSearch) => {
    const params = [req.user.canteen_id];
    const where = ["o.canteen_id = ?"];

    if (statusFilter) {
      where.push("o.status = ?");
      params.push(statusFilter);
    }

    if (searchFilter) {
      const like = `%${searchFilter}%`;
      if (includeItemSearch) {
        where.push("(u.name LIKE ? OR items.item_summary LIKE ? OR CONCAT('ORD-', LPAD(o.id, 6, '0')) LIKE ?)");
        params.push(like, like, like);
      } else {
        where.push("(u.name LIKE ? OR CONCAT('ORD-', LPAD(o.id, 6, '0')) LIKE ?)");
        params.push(like, like);
      }
    }

    return { where, params };
  };

  try {
    const { where, params } = buildWhere(true);

    const [orders] = await pool.query(
            `SELECT o.id, o.user_id, u.name AS user_name, o.total_price, o.status, o.created_at, o.canteen_id, c.name AS canteen_name,
              COALESCE(o.payment_status, 'pending') AS payment_status,
              COALESCE(o.payment_method, 'upi_qr') AS payment_method,
              o.payment_utr,
              o.rejection_reason,
              CONCAT('ORD-', LPAD(o.id, 6, '0')) AS order_code,
              COALESCE(items.item_summary, 'No items') AS item_summary
       FROM orders o
       JOIN users u ON u.id = o.user_id
       JOIN canteens c ON c.id = o.canteen_id
       LEFT JOIN (
         SELECT oi.order_id,
                GROUP_CONCAT(
                  CONCAT(COALESCE(oi.item_name, p.name, 'Deleted item'), ' x', oi.quantity)
                  ORDER BY COALESCE(oi.item_name, p.name, 'Deleted item')
                  SEPARATOR ', '
                ) AS item_summary
         FROM order_items oi
         LEFT JOIN products p ON p.id = oi.product_id
         GROUP BY oi.order_id
       ) items ON items.order_id = o.id
       WHERE ${where.join(" AND ")}
       ORDER BY o.created_at DESC`,
      params
    );
    return res.json(orders);
  } catch (error) {
    try {
      const { where, params } = buildWhere(true);
      const [orders] = await pool.query(
        `SELECT o.id, o.user_id, u.name AS user_name, o.total_price, o.status, o.created_at, o.canteen_id, c.name AS canteen_name,
          COALESCE(o.payment_status, 'pending') AS payment_status,
          COALESCE(o.payment_method, 'upi_qr') AS payment_method,
          o.payment_utr,
                CONCAT('ORD-', LPAD(o.id, 6, '0')) AS order_code,
                COALESCE(items.item_summary, 'No items') AS item_summary
         FROM orders o
         JOIN users u ON u.id = o.user_id
         JOIN canteens c ON c.id = o.canteen_id
         LEFT JOIN (
           SELECT oi.order_id,
                  GROUP_CONCAT(
                    CONCAT(COALESCE(oi.item_name, p.name, 'Deleted item'), ' x', oi.quantity)
                    ORDER BY COALESCE(oi.item_name, p.name, 'Deleted item')
                    SEPARATOR ', '
                  ) AS item_summary
           FROM order_items oi
           LEFT JOIN products p ON p.id = oi.product_id
           GROUP BY oi.order_id
         ) items ON items.order_id = o.id
         WHERE ${where.join(" AND ")}
         ORDER BY o.created_at DESC`,
        params
      );
      return res.json(orders);
    } catch (fallbackError1) {
      try {
        const { where, params } = buildWhere(false);
        const [orders] = await pool.query(
            `SELECT o.id, o.user_id, u.name AS user_name, o.total_price, o.status, o.created_at, o.canteen_id, c.name AS canteen_name,
              'pending' AS payment_status,
              'upi_qr' AS payment_method,
              NULL AS payment_utr,
                  CONCAT('ORD-', LPAD(o.id, 6, '0')) AS order_code,
                  'No items' AS item_summary
           FROM orders o
           JOIN users u ON u.id = o.user_id
           JOIN canteens c ON c.id = o.canteen_id
           WHERE ${where.join(" AND ")}
           ORDER BY o.created_at DESC`,
          params
        );
        return res.json(orders);
      } catch (fallbackError2) {
        return res.status(500).json({ message: "Failed to fetch admin orders", error: fallbackError2.message });
      }
    }
  }
});

router.get("/admin/analytics", authRequired, adminOnly, async (req, res) => {
  if (!req.user.canteen_id) {
    return res.status(400).json({ message: "Admin is not mapped to any canteen" });
  }

  try {
    const [dailyRows] = await pool.query(
      `SELECT DATE(created_at) AS day,
              COUNT(*) AS order_count,
              COALESCE(SUM(total_price), 0) AS revenue
       FROM orders
       WHERE canteen_id = ?
       GROUP BY DATE(created_at)
       ORDER BY day DESC
       LIMIT 7`,
      [req.user.canteen_id]
    );

    const [topItemsRows] = await pool.query(
      `SELECT COALESCE(oi.item_name, p.name, 'Deleted item') AS name, SUM(oi.quantity) AS qty
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       LEFT JOIN products p ON p.id = oi.product_id
       WHERE o.canteen_id = ?
       GROUP BY COALESCE(oi.item_name, p.name, 'Deleted item')
       ORDER BY qty DESC
       LIMIT 5`,
      [req.user.canteen_id]
    );

    const [peakRows] = await pool.query(
      `SELECT HOUR(created_at) AS hour_slot, COUNT(*) AS total
       FROM orders
       WHERE canteen_id = ?
       GROUP BY HOUR(created_at)
       ORDER BY total DESC, hour_slot ASC
       LIMIT 5`,
      [req.user.canteen_id]
    );

    const [completionRows] = await pool.query(
      `SELECT AVG(TIMESTAMPDIFF(MINUTE, created_at, updated_at)) AS avg_minutes
       FROM orders
       WHERE canteen_id = ? AND status IN ('collected', 'cancelled', 'rejected')`,
      [req.user.canteen_id]
    );

    return res.json({
      daily: dailyRows,
      topItems: topItemsRows,
      peakHours: peakRows,
      completion: {
        avg_minutes: completionRows[0]?.avg_minutes == null ? null : Number(completionRows[0].avg_minutes).toFixed(1),
      },
    });
  } catch (error) {
    if (error?.code === "ER_BAD_FIELD_ERROR") {
      try {
        const [dailyRows] = await pool.query(
          `SELECT DATE(created_at) AS day,
                  COUNT(*) AS order_count,
                  COALESCE(SUM(total_price), 0) AS revenue
           FROM orders
           WHERE canteen_id = ?
           GROUP BY DATE(created_at)
           ORDER BY day DESC
           LIMIT 7`,
          [req.user.canteen_id]
        );

        const [topItemsRows] = await pool.query(
          `SELECT COALESCE(oi.item_name, p.name, 'Deleted item') AS name, SUM(oi.quantity) AS qty
           FROM order_items oi
           JOIN orders o ON o.id = oi.order_id
           LEFT JOIN products p ON p.id = oi.product_id
           WHERE o.canteen_id = ?
           GROUP BY COALESCE(oi.item_name, p.name, 'Deleted item')
           ORDER BY qty DESC
           LIMIT 5`,
          [req.user.canteen_id]
        );

        const [peakRows] = await pool.query(
          `SELECT HOUR(created_at) AS hour_slot, COUNT(*) AS total
           FROM orders
           WHERE canteen_id = ?
           GROUP BY HOUR(created_at)
           ORDER BY total DESC, hour_slot ASC
           LIMIT 5`,
          [req.user.canteen_id]
        );

        return res.json({
          daily: dailyRows,
          topItems: topItemsRows,
          peakHours: peakRows,
          completion: { avg_minutes: null },
        });
      } catch (fallbackError) {
        return res.status(500).json({ message: "Failed to fetch analytics", error: fallbackError.message });
      }
    }
    return res.status(500).json({ message: "Failed to fetch analytics", error: error.message });
  }
});

router.patch("/:id", authRequired, adminOnly, async (req, res) => {
  const { status, reason } = req.body;
  const { id } = req.params;

  if (!["placed", "preparing", "ready", "rejected"].includes(status)) {
    return res.status(400).json({ message: "Invalid status" });
  }

  if (status === "rejected" && !String(reason || "").trim()) {
    return res.status(400).json({ message: "Reason is required when rejecting order" });
  }

  if (!req.user.canteen_id) {
    return res.status(400).json({ message: "Admin is not mapped to any canteen" });
  }

  try {
    if (["preparing", "ready"].includes(status)) {
      const [paymentRows] = await pool.query(
        "SELECT COALESCE(payment_status, 'pending') AS payment_status FROM orders WHERE id = ? AND canteen_id = ?",
        [id, req.user.canteen_id]
      );
      if (!paymentRows[0]) {
        return res.status(404).json({ message: "Order not found for your canteen" });
      }
      if (paymentRows[0].payment_status !== "paid") {
        return res.status(400).json({ message: "Payment must be verified before preparing this order" });
      }
    }

    const [result] = await pool.query(
      `UPDATE orders
       SET status = ?, rejection_reason = ?
       WHERE id = ? AND canteen_id = ? AND status NOT IN ('cancelled', 'collected', 'rejected')`,
      [status, status === "rejected" ? String(reason).trim() : null, id, req.user.canteen_id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ message: "Order not found for your canteen" });
    }

    const [rows] = await pool.query("SELECT user_id FROM orders WHERE id = ? AND canteen_id = ?", [id, req.user.canteen_id]);
    const targetUserId = rows[0]?.user_id || null;

    const updatePayload = {
      orderId: Number(id),
      canteen_id: req.user.canteen_id,
      userId: targetUserId,
      status,
      payment_status: null,
      kind: "status_update",
    };

    emitToCanteen(req.user.canteen_id, "orderUpdated", updatePayload);
    if (targetUserId) {
      emitToUser(targetUserId, "orderUpdated", updatePayload);
    }

    return res.json({ message: "Order updated" });
  } catch (error) {
    const errorMsg = String(error?.message || "");
    const missingRejectionReason = error?.code === "ER_BAD_FIELD_ERROR" && errorMsg.includes("rejection_reason");
    const enumMismatch = error?.code === "WARN_DATA_TRUNCATED" || error?.code === "ER_TRUNCATED_WRONG_VALUE_FOR_FIELD";

    if (status === "rejected" && (missingRejectionReason || enumMismatch)) {
      try {
        if (missingRejectionReason) {
          await pool.query("ALTER TABLE orders ADD COLUMN rejection_reason VARCHAR(255) NULL");
        }

        if (enumMismatch) {
          await pool.query(
            "ALTER TABLE orders MODIFY COLUMN status ENUM('placed', 'preparing', 'ready', 'collected', 'cancelled', 'rejected') NOT NULL DEFAULT 'placed'"
          );
        }

        const [retryResult] = await pool.query(
          `UPDATE orders
           SET status = ?, rejection_reason = ?
           WHERE id = ? AND canteen_id = ? AND status NOT IN ('cancelled', 'collected', 'rejected')`,
          [status, String(reason).trim(), id, req.user.canteen_id]
        );

        if (retryResult.affectedRows === 0) {
          return res.status(404).json({ message: "Order not found for your canteen" });
        }

        const [rows] = await pool.query("SELECT user_id FROM orders WHERE id = ? AND canteen_id = ?", [
          id,
          req.user.canteen_id,
        ]);
        const targetUserId = rows[0]?.user_id || null;
        const updatePayload = {
          orderId: Number(id),
          canteen_id: req.user.canteen_id,
          userId: targetUserId,
          status,
          payment_status: null,
          kind: "status_update",
        };

        emitToCanteen(req.user.canteen_id, "orderUpdated", updatePayload);
        if (targetUserId) {
          emitToUser(targetUserId, "orderUpdated", updatePayload);
        }

        return res.json({ message: "Order updated" });
      } catch (autoFixError) {
        return res.status(500).json({
          message: "Reject failed: DB needs upgrade permissions. Please run multi_canteen_upgrade.sql manually.",
          error: autoFixError.message,
        });
      }
    }

    if (missingRejectionReason) {
      if (status === "rejected") {
        return res.status(400).json({ message: "Database is missing rejection_reason column. Run DB upgrade and retry rejection." });
      }

      try {
        const [result] = await pool.query(
          `UPDATE orders
           SET status = ?
           WHERE id = ? AND canteen_id = ? AND status NOT IN ('cancelled', 'collected', 'rejected')`,
          [status, id, req.user.canteen_id]
        );

        if (result.affectedRows === 0) {
          return res.status(404).json({ message: "Order not found for your canteen" });
        }

        const [rows] = await pool.query("SELECT user_id FROM orders WHERE id = ? AND canteen_id = ?", [
          id,
          req.user.canteen_id,
        ]);
        const targetUserId = rows[0]?.user_id || null;
        const updatePayload = {
          orderId: Number(id),
          canteen_id: req.user.canteen_id,
          userId: targetUserId,
          status,
          payment_status: null,
          kind: "status_update",
        };

        emitToCanteen(req.user.canteen_id, "orderUpdated", updatePayload);
        if (targetUserId) {
          emitToUser(targetUserId, "orderUpdated", updatePayload);
        }

        return res.json({ message: "Order updated" });
      } catch (fallbackError) {
        return res.status(500).json({ message: "Failed to update order", error: fallbackError.message });
      }
    }

    if (enumMismatch) {
      return res.status(400).json({ message: "Order status value is not supported by your current DB enum. Run DB upgrade." });
    }

    return res.status(500).json({ message: "Failed to update order", error: error.message });
  }
});

router.patch("/:id/collect", authRequired, async (req, res) => {
  const { id } = req.params;

  try {
    const [result] = await pool.query(
      "UPDATE orders SET status = 'collected' WHERE id = ? AND user_id = ? AND status = 'ready'",
      [id, req.user.id]
    );

    if (result.affectedRows === 0) {
      return res.status(400).json({ message: "Only ready orders can be collected" });
    }

    const [rows] = await pool.query("SELECT canteen_id FROM orders WHERE id = ? AND user_id = ?", [id, req.user.id]);
    if (!rows[0]) {
      return res.status(404).json({ message: "Order not found" });
    }

    emitToUser(req.user.id, "orderUpdated", {
      orderId: Number(id),
      canteen_id: rows[0].canteen_id,
      userId: req.user.id,
      status: "collected",
      payment_status: "paid",
      kind: "status_update",
    });
    emitToCanteen(rows[0].canteen_id, "orderUpdated", {
      orderId: Number(id),
      canteen_id: rows[0].canteen_id,
      userId: req.user.id,
      status: "collected",
      payment_status: "paid",
      kind: "status_update",
    });

    return res.json({ message: "Order collected" });
  } catch (error) {
    return res.status(500).json({ message: "Failed to collect order", error: error.message });
  }
});

module.exports = router;
