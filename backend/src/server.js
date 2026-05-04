require("dotenv").config();

const http = require("http");
const cors = require("cors");
const express = require("express");
const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");

const authRoutes = require("./routes/authRoutes");
const productRoutes = require("./routes/productRoutes");
const orderRoutes = require("./routes/orderRoutes");
const { setIo } = require("./utils/socket");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: process.env.CORS_ORIGIN || "http://localhost:5173",
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
  },
});

setIo(io);

io.use((socket, next) => {
  const token = String(socket.handshake.auth?.token || "").trim();
  if (!token) {
    return next(new Error("Socket auth required"));
  }

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET || "dev_secret");
    socket.user = payload;
    return next();
  } catch (_error) {
    return next(new Error("Invalid socket token"));
  }
});

app.use(cors({ origin: process.env.CORS_ORIGIN || "http://localhost:5173" }));
app.use(express.json());

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", service: "night-canteen-backend" });
});

app.use("/api/auth", authRoutes);
app.use("/api/products", productRoutes);
app.use("/api/orders", orderRoutes);

io.on("connection", (socket) => {
  console.log(`socket connected: ${socket.id}`);

  if (socket.user?.id) {
    socket.join(`user:${socket.user.id}`);
  }

  if (socket.user?.canteen_id) {
    socket.join(`canteen:${socket.user.canteen_id}`);
  }

  socket.on("disconnect", () => {
    console.log(`socket disconnected: ${socket.id}`);
  });
});

const PORT = Number(process.env.PORT || 5000);
server.listen(PORT, () => {
  console.log(`Backend running on http://localhost:${PORT}`);
});
