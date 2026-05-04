import { useEffect, useState } from "react";
import api from "../services/api";
import socket from "../services/socket";
import { useAuth } from "../context/AuthContext";

const defaultProduct = {
  name: "",
  price: "",
  stock_quantity: "",
  available: true,
};

export default function AdminPage() {
  const { user } = useAuth();
  const [orders, setOrders] = useState([]);
  const [products, setProducts] = useState([]);
  const [productForm, setProductForm] = useState(defaultProduct);
  const [message, setMessage] = useState("");
  const [orderSearch, setOrderSearch] = useState("");
  const [orderStatusFilter, setOrderStatusFilter] = useState("all");
  const [productSearch, setProductSearch] = useState("");
  const [hideOutOfStock, setHideOutOfStock] = useState(false);
  const [inventoryInsights, setInventoryInsights] = useState({ lowStock: [], recentRestocks: [] });
  const [analytics, setAnalytics] = useState({ daily: [], topItems: [], peakHours: [], completion: { avg_minutes: null } });

  const getAdminStatusLabel = (status) => {
    if (status === "collected") {
      return "delivered";
    }
    if (status === "cancelled") {
      return "cancelled by student";
    }
    if (status === "rejected") {
      return "rejected by canteen";
    }
    return status;
  };

  const fetchOrders = async () => {
    try {
      const params = {};
      if (orderStatusFilter !== "all") {
        params.status = orderStatusFilter;
      }
      if (orderSearch.trim()) {
        params.search = orderSearch.trim();
      }

      const { data } = await api.get("/orders/admin", { params });
      setOrders(data);
    } catch {
      setMessage("Failed to fetch admin orders");
    }
  };

  const fetchProducts = async () => {
    try {
      const { data } = await api.get("/products/mine");
      setProducts(data);
    } catch {
      setMessage("Failed to fetch products");
    }
  };

  const fetchInventoryInsights = async () => {
    try {
      const { data } = await api.get("/products/mine/inventory-insights");
      setInventoryInsights(data);
    } catch {
      setMessage("Failed to fetch inventory insights");
    }
  };

  const fetchAnalytics = async () => {
    try {
      const { data } = await api.get("/orders/admin/analytics");
      setAnalytics(data);
    } catch {
      setMessage("Failed to fetch analytics");
    }
  };

  useEffect(() => {
    fetchOrders();
    fetchProducts();
    fetchInventoryInsights();
    fetchAnalytics();

    const refresh = () => {
      fetchOrders();
      fetchProducts();
      fetchInventoryInsights();
      fetchAnalytics();
    };

    socket.on("orderPlaced", refresh);
    socket.on("orderUpdated", refresh);

    return () => {
      socket.off("orderPlaced", refresh);
      socket.off("orderUpdated", refresh);
    };
  }, []);

  useEffect(() => {
    fetchOrders();
  }, [orderStatusFilter, orderSearch]);

  const createProduct = async (e) => {
    e.preventDefault();
    setMessage("");
    try {
      await api.post("/products", {
        ...productForm,
        price: Number(productForm.price),
        stock_quantity: Number(productForm.stock_quantity),
        start_time: "19:00",
        end_time: "23:59",
      });
      setProductForm(defaultProduct);
      setMessage("Product created");
      fetchProducts();
    } catch (error) {
      const apiMessage = error?.response?.data?.message;
      const apiError = error?.response?.data?.error;
      setMessage(apiError ? `${apiMessage}: ${apiError}` : apiMessage || "Failed to create product");
    }
  };

  const updateStatus = async (orderId, status) => {
    setMessage("");
    try {
      let reason = undefined;
      if (status === "rejected") {
        reason = window.prompt("Enter rejection reason", "Item unavailable") || "";
        if (!reason.trim()) {
          setMessage("Rejection reason is required");
          return;
        }
      }

      await api.patch(`/orders/${orderId}`, { status, reason });
      fetchOrders();
    } catch (error) {
      const apiMessage = error?.response?.data?.message;
      const apiError = error?.response?.data?.error;
      setMessage(apiError ? `${apiMessage}: ${apiError}` : apiMessage || "Failed to update status");
    }
  };

  // payment verification disabled

  const deleteProduct = async (id) => {
    try {
      const { data } = await api.delete(`/products/${id}`);
      setMessage(data?.message || "Product deleted");
      fetchProducts();
    } catch (error) {
      const apiMessage = error?.response?.data?.message;
      const apiError = error?.response?.data?.error;
      setMessage(apiError ? `${apiMessage}: ${apiError}` : apiMessage || "Failed to delete product");
    }
  };

  const filteredProducts = products.filter((product) => {
    if (hideOutOfStock && Number(product.stock_quantity) <= 0) {
      return false;
    }

    if (!productSearch.trim()) {
      return true;
    }

    return product.name.toLowerCase().includes(productSearch.trim().toLowerCase());
  });

  return (
    <div className="grid">
      <section className="panel">
        <h2>Manage Products</h2>
        <p>Your canteen: {user?.canteen_name || "Not assigned"}</p>
        <form onSubmit={createProduct} className="product-form">
          <input
            placeholder="Name"
            value={productForm.name}
            onChange={(e) => setProductForm((prev) => ({ ...prev, name: e.target.value }))}
            required
          />
          <input
            placeholder="Price"
            type="number"
            min="1"
            value={productForm.price}
            onChange={(e) => setProductForm((prev) => ({ ...prev, price: e.target.value }))}
            required
          />
          <input
            placeholder="Stock Quantity"
            type="number"
            min="0"
            value={productForm.stock_quantity}
            onChange={(e) => setProductForm((prev) => ({ ...prev, stock_quantity: e.target.value }))}
            required
          />
          <label className="check">
            <input
              type="checkbox"
              checked={productForm.available}
              onChange={(e) => setProductForm((prev) => ({ ...prev, available: e.target.checked }))}
            />
            Available
          </label>
          <button type="submit">Add Product</button>
        </form>

        <div className="filter-row">
          <input
            placeholder="Search product"
            value={productSearch}
            onChange={(e) => setProductSearch(e.target.value)}
          />
          <label className="check">
            <input type="checkbox" checked={hideOutOfStock} onChange={(e) => setHideOutOfStock(e.target.checked)} />
            Hide Out Of Stock
          </label>
        </div>

        <div className="orders-list">
          {filteredProducts.map((product) => (
            <article key={product.id} className="order-item">
              <div>
                <h3>{product.name}</h3>
                <p>Rs {product.price}</p>
                <p>Stock: {product.stock_quantity}</p>
                <small>{product.canteen_name}</small>
              </div>
              <button type="button" onClick={() => deleteProduct(product.id)}>
                Delete
              </button>
            </article>
          ))}
        </div>

        <h3>Low Stock Alerts</h3>
        <div className="orders-list">
          {inventoryInsights.lowStock.length === 0 && <p className="hint">No low stock items.</p>}
          {inventoryInsights.lowStock.map((item) => (
            <article key={item.id} className="order-item">
              <div>
                <strong>{item.name}</strong>
                <p>Only {item.stock_quantity} left</p>
              </div>
              <span className="badge cancelled">low</span>
            </article>
          ))}
        </div>

        <h3>Recent Restocks</h3>
        <div className="orders-list">
          {inventoryInsights.recentRestocks.length === 0 && <p className="hint">No restock logs yet.</p>}
          {inventoryInsights.recentRestocks.slice(0, 5).map((entry) => (
            <article key={entry.id} className="order-item">
              <div>
                <strong>{entry.product_name}</strong>
                <p>
                  {entry.previous_stock} to {entry.new_stock} ({entry.change_qty > 0 ? `+${entry.change_qty}` : entry.change_qty})
                </p>
                <small>{new Date(entry.created_at).toLocaleString()}</small>
              </div>
              <span className="badge ready">restocked</span>
            </article>
          ))}
        </div>
      </section>

      <section className="panel">
        <h2>Manage Orders</h2>
        <div className="filter-row">
          <input
            placeholder="Search order code/student/item"
            value={orderSearch}
            onChange={(e) => setOrderSearch(e.target.value)}
          />
          <select value={orderStatusFilter} onChange={(e) => setOrderStatusFilter(e.target.value)}>
            <option value="all">All Status</option>
            <option value="placed">placed</option>
            <option value="preparing">preparing</option>
            <option value="ready">ready</option>
            <option value="collected">delivered</option>
            <option value="cancelled">cancelled</option>
            <option value="rejected">rejected</option>
          </select>
        </div>
        <div className="orders-list">
          {orders.map((order) => (
            <article key={order.id} className="order-item">
              <div>
                <h3>{order.order_code || `Order #${order.id}`}</h3>
                <p>{order.user_name}</p>
                <p>{order.canteen_name}</p>
                <p>Items: {order.item_summary}</p>
                <p>Rs {order.total_price}</p>
                <p>Status: {getAdminStatusLabel(order.status)}</p>
                <p>Payment: {order.payment_status || "pending"}</p>
                {order.payment_utr && <p>UTR: {order.payment_utr}</p>}
                {order.status === "rejected" && order.rejection_reason && <p>Reason: {order.rejection_reason}</p>}
              </div>
              <div>
                {order.payment_status === "verification_pending" && (
                  <div className="qty">
                    <button type="button" onClick={() => verifyPayment(order.id, true)}>
                      Verify Payment
                    </button>
                    <button type="button" className="ghost" onClick={() => verifyPayment(order.id, false)}>
                      Reject Payment
                    </button>
                  </div>
                )}
                {["collected", "cancelled", "rejected"].includes(order.status) ? (
                  <span className={`badge ${order.status}`}>{getAdminStatusLabel(order.status)}</span>
                ) : (
                  <select
                    value={order.status}
                    onChange={(e) => updateStatus(order.id, e.target.value)}
                    className={`badge ${order.status}`}
                  >
                    <option value="placed">placed</option>
                    <option value="preparing">preparing</option>
                    <option value="ready">ready</option>
                    <option value="rejected">rejected</option>
                  </select>
                )}
              </div>
            </article>
          ))}
        </div>

        <h3>Analytics (Last 7 Days)</h3>
        <div className="orders-list">
          <article className="order-item">
            <div>
              <strong>Average Completion Time</strong>
              <p>{analytics.completion.avg_minutes ?? "N/A"} minutes</p>
            </div>
          </article>
          <article className="order-item">
            <div>
              <strong>Daily Sales</strong>
              {analytics.daily.length === 0 && <p>No data</p>}
              {analytics.daily.slice(0, 5).map((row) => (
                <p key={row.day}>{row.day}: {row.order_count} orders, Rs {row.revenue}</p>
              ))}
            </div>
          </article>
          <article className="order-item">
            <div>
              <strong>Top Items</strong>
              {analytics.topItems.length === 0 && <p>No data</p>}
              {analytics.topItems.map((item) => (
                <p key={item.name}>{item.name}: {item.qty}</p>
              ))}
            </div>
          </article>
          <article className="order-item">
            <div>
              <strong>Peak Hours</strong>
              {analytics.peakHours.length === 0 && <p>No data</p>}
              {analytics.peakHours.map((slot) => (
                <p key={slot.hour_slot}>{String(slot.hour_slot).padStart(2, "0")}:00 - {slot.total} orders</p>
              ))}
            </div>
          </article>
        </div>
        {message && <p className="message">{message}</p>}
      </section>
    </div>
  );
}
