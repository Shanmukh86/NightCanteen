import { useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import socket from "../services/socket";

export default function Layout({ children }) {
  const { user, logout, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState([]);
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const lastEventRef = useRef({ key: "", at: 0 });
  const notifWrapRef = useRef(null);

  const unreadCount = useMemo(
    () => notifications.reduce((count, item) => count + (item.read ? 0 : 1), 0),
    [notifications]
  );

  const addNotification = (title, detail) => {
    setNotifications((prev) => [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        title,
        detail,
        read: false,
        createdAt: new Date().toISOString(),
      },
      ...prev,
    ].slice(0, 20));
  };

  const shouldProcessEvent = (payload, eventType) => {
    if (!payload || !user) {
      return false;
    }

    if (user.role === "admin") {
      if (Number(payload.canteen_id) !== Number(user.canteen_id)) {
        return false;
      }
    } else if (Number(payload.userId) !== Number(user.id)) {
      return false;
    }

    const dedupeKey = `${eventType}:${payload.orderId}:${payload.kind || "status_update"}:${payload.status || "placed"}:${payload.payment_status || ""}:${payload.userId || ""}:${payload.canteen_id || ""}`;
    const now = Date.now();
    if (lastEventRef.current.key === dedupeKey && now - lastEventRef.current.at < 1500) {
      return false;
    }

    lastEventRef.current = { key: dedupeKey, at: now };
    return true;
  };

  useEffect(() => {
    if (!isAuthenticated || !user) {
      return;
    }

    const onOrderPlaced = (payload) => {
      if (!shouldProcessEvent(payload, "orderPlaced")) {
        return;
      }

      const summary = payload?.item_summary ? ` Items: ${payload.item_summary}.` : "";

      if (user.role === "admin") {
        addNotification(
          "New order received",
          `Order #${payload.orderId} was placed for your canteen.${summary}`
        );
        return;
      }

      addNotification(
        "Order placed",
        `Your order #${payload.orderId} was placed successfully.${summary}`
      );
    };

    const onOrderUpdated = (payload) => {
      if (!shouldProcessEvent(payload, "orderUpdated")) {
        return;
      }

      if (user.role === "admin") {
        addNotification(
          "Order status updated",
          `Order #${payload.orderId} is now ${payload.status}.`
        );
        return;
      }

      const labelMap = {
        preparing: "Canteen started preparing your order.",
        ready: "Your order is ready for pickup.",
        rejected: "Your order was rejected by canteen.",
        cancelled: "Your order was cancelled.",
        collected: "Order marked as collected.",
      };

      // payment-related notifications removed

      addNotification(
        "Order update",
        labelMap[payload.status] || `Order #${payload.orderId} updated to ${payload.status}.`
      );
    };

    socket.on("orderPlaced", onOrderPlaced);
    socket.on("orderUpdated", onOrderUpdated);

    return () => {
      socket.off("orderPlaced", onOrderPlaced);
      socket.off("orderUpdated", onOrderUpdated);
    };
  }, [isAuthenticated, user]);

  const onLogout = () => {
    logout();
    navigate("/login");
  };

  const openNotifications = () => {
    setIsNotifOpen((prev) => {
      const next = !prev;
      if (next) {
        setNotifications((items) => items.map((item) => ({ ...item, read: true })));
      }
      return next;
    });
  };

  const clearNotifications = () => {
    setNotifications([]);
  };

  useEffect(() => {
    if (!isNotifOpen) {
      return;
    }

    const onDocMouseDown = (event) => {
      if (!notifWrapRef.current?.contains(event.target)) {
        setIsNotifOpen(false);
      }
    };

    const onDocKeyDown = (event) => {
      if (event.key === "Escape") {
        setIsNotifOpen(false);
      }
    };

    document.addEventListener("mousedown", onDocMouseDown);
    document.addEventListener("keydown", onDocKeyDown);

    return () => {
      document.removeEventListener("mousedown", onDocMouseDown);
      document.removeEventListener("keydown", onDocKeyDown);
    };
  }, [isNotifOpen]);

  return (
    <div className="app-shell">
      <header className="topbar">
        <Link to="/" className="brand">
          Night Canteen
        </Link>
        <nav className="navlinks">
          {user?.role === "admin" ? (
            <NavLink to="/admin">Admin Dashboard</NavLink>
          ) : (
            <>
              <NavLink to="/">Menu</NavLink>
              <NavLink to="/orders">My Orders</NavLink>
            </>
          )}
        </nav>
        <div className="actions">
          {isAuthenticated ? (
            <>
              <div className="notif-wrap" ref={notifWrapRef}>
                <button type="button" className="notif-btn" onClick={openNotifications}>
                  Notifications
                  {unreadCount > 0 ? <span className="notif-count">{unreadCount}</span> : null}
                </button>
                {isNotifOpen ? (
                  <div className="notif-menu">
                    <div className="notif-head">
                      <strong>Recent alerts</strong>
                      <button type="button" className="ghost" onClick={clearNotifications}>
                        Clear
                      </button>
                    </div>
                    {notifications.length === 0 ? (
                      <p className="hint">No notifications yet.</p>
                    ) : (
                      <div className="notif-list">
                        {notifications.map((item) => (
                          <article key={item.id} className="notif-item">
                            <h4>{item.title}</h4>
                            <p>{item.detail}</p>
                            <small>{new Date(item.createdAt).toLocaleTimeString()}</small>
                          </article>
                        ))}
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
              <span className="username">
                {user?.name}
                {user?.role === "admin" && user?.canteen_name ? ` (${user.canteen_name})` : ""}
              </span>
              <button type="button" onClick={onLogout}>
                Logout
              </button>
            </>
          ) : (
            <Link to="/login" className="link-btn">
              Login
            </Link>
          )}
        </div>
      </header>
      <main className="container">{children}</main>
    </div>
  );
}
