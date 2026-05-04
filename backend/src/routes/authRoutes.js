const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const pool = require("../config/db");
const { authRequired } = require("../middleware/auth");

const router = express.Router();

function dbUpgradeHint(error) {
  const msg = String(error && (error.sqlMessage || error.message) || "");
  if (msg.includes("canteens") && msg.includes("doesn't exist")) {
    return "Database migration pending: run backend/sql/multi_canteen_upgrade.sql";
  }
  return null;
}

router.post("/register", async (req, res) => {
  const { name, email, password } = req.body;

  if (!name || !email || !password) {
    return res.status(400).json({ message: "name, email and password are required" });
  }

  try {
    const [existing] = await pool.query("SELECT id FROM users WHERE email = ?", [email]);
    if (existing.length > 0) {
      return res.status(409).json({ message: "Email already registered" });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const safeRole = "user";

    const [result] = await pool.query(
      "INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)",
      [name, email, passwordHash, safeRole]
    );

    return res.status(201).json({ id: result.insertId, message: "Registration successful" });
  } catch (error) {
    const hint = dbUpgradeHint(error);
    return res.status(500).json({
      message: hint || "Registration failed",
      error: error.message,
    });
  }
});

router.post("/login", async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ message: "email and password are required" });
  }

  try {
    const [users] = await pool.query(
      `SELECT u.id, u.name, u.email, u.password, u.role, u.canteen_id, c.name AS canteen_name
       FROM users u
       LEFT JOIN canteens c ON c.id = u.canteen_id
       WHERE u.email = ?`,
      [email]
    );
    const user = users[0];

    if (!user) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    const validPassword = await bcrypt.compare(password, user.password);
    if (!validPassword) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    const token = jwt.sign(
      {
        id: user.id,
        email: user.email,
        role: user.role,
        name: user.name,
        canteen_id: user.canteen_id,
        canteen_name: user.canteen_name,
      },
      process.env.JWT_SECRET || "dev_secret",
      { expiresIn: "7d" }
    );

    return res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        canteen_id: user.canteen_id,
        canteen_name: user.canteen_name,
      },
    });
  } catch (error) {
    const hint = dbUpgradeHint(error);
    return res.status(500).json({
      message: hint || "Login failed",
      error: error.message,
    });
  }
});

router.get("/me", authRequired, async (req, res) => {
  try {
    const [users] = await pool.query(
      `SELECT u.id, u.name, u.email, u.role, u.canteen_id, c.name AS canteen_name
       FROM users u
       LEFT JOIN canteens c ON c.id = u.canteen_id
       WHERE u.id = ?`,
      [req.user.id]
    );

    const user = users[0];
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    return res.json({ user });
  } catch (error) {
    const hint = dbUpgradeHint(error);
    return res.status(500).json({
      message: hint || "Failed to fetch profile",
      error: error.message,
    });
  }
});

module.exports = router;
