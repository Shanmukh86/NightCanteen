import { useEffect, useState } from "react";
import api from "../services/api";
import socket from "../services/socket";

export default function OrdersPage() {
  const [orders, setOrders] = useState([]);
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const getStudentStatusLabel = (status) => {
    if (status === "collected") {
      return "collected";
    }
    return status;
  };

  const fetchOrders = async () => {
    try {
      const params = {};
      if (statusFilter !== "all") {
        params.status = statusFilter;
      }
      if (search.trim()) {
        params.search = search.trim();
      }

      const { data } = await api.get("/orders/user", { params });
      setOrders(data);
    } catch {
      setMessage("Failed to fetch orders");
    }
  };

  useEffect(() => {
    fetchOrders();

    const onOrderUpdated = () => fetchOrders();
    socket.on("orderUpdated", onOrderUpdated);

    return () => {
      socket.off("orderUpdated", onOrderUpdated);
    };
  }, [statusFilter, search]);

  const collectOrder = async (orderId) => {
    setMessage("");
    try {
      await api.patch(`/orders/${orderId}/collect`);
      setMessage("Order collected successfully");
      fetchOrders();
    } catch (error) {
      setMessage(error?.response?.data?.message || "Failed to collect order");
    }
  };

  const cancelOrder = async (orderId) => {
    setMessage("");
    try {
      await api.patch(`/orders/${orderId}/cancel`);
      setMessage("Order cancelled successfully");
      fetchOrders();
    } catch (error) {
      setMessage(error?.response?.data?.message || "Failed to cancel order");
    }
  };

  return (
    <section className="panel">
      <h2>My Orders</h2>
      <div className="filter-row">
        <input
          placeholder="Search by order code/item/canteen"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="all">All Status</option>
          <option value="placed">placed</option>
          <option value="preparing">preparing</option>
          <option value="ready">ready</option>
          <option value="collected">collected</option>
          <option value="cancelled">cancelled</option>
          <option value="rejected">rejected</option>
        </select>
      </div>
      {message && <p className="message">{message}</p>}
      <div className="orders-list">
        {orders.map((order) => (
          <article key={order.id} className="order-item">
            <div>
              <h3>{order.order_code || `Order #${order.id}`}</h3>
              <p>Canteen: {order.canteen_name}</p>
              <p>Items: {order.item_summary}</p>
              <p>Total: Rs {order.total_price}</p>
              <p>Payment: {order.payment_status || "pending"}</p>
              {order.payment_utr && <p>UTR: {order.payment_utr}</p>}
              <small>{new Date(order.created_at).toLocaleString()}</small>
              {order.status === "rejected" && order.rejection_reason && (
                <p>Reason: {order.rejection_reason}</p>
              )}
              {order.status === "placed" && (
                <div>
                  <button type="button" className="ghost" onClick={() => cancelOrder(order.id)}>
                    Cancel Order
                  </button>
                </div>
              )}
              {order.status === "ready" && (
                <div>
                  <button type="button" onClick={() => collectOrder(order.id)}>
                    Mark As Collected
                  </button>
                </div>
              )}
            </div>
            <span className={`badge ${order.status}`}>{getStudentStatusLabel(order.status)}</span>
          </article>
        ))}
      </div>
    </section>
  );
}
