import { useEffect, useMemo, useState } from "react";
import api from "../services/api";
import { useAuth } from "../context/AuthContext";
import socket from "../services/socket";

export default function MenuPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [products, setProducts] = useState([]);
  const [cart, setCart] = useState([]);
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [canteenFilter, setCanteenFilter] = useState("all");
  const [hideOutOfStock, setHideOutOfStock] = useState(true);
  const [lastRequestKey, setLastRequestKey] = useState("");

  const loadProducts = async () => {
    try {
      const { data } = await api.get("/products");
      setProducts(data);
    } catch {
      setMessage("Failed to load menu");
    }
  };

  useEffect(() => {
    loadProducts();
  }, []);

  useEffect(() => {
    // noop: removed payment update handling
  }, []);

  const addToCart = (product) => {
    if (!product.available || Number(product.stock_quantity) <= 0) {
      setMessage(`${product.name} is out of stock`);
      return;
    }

    setCart((prev) => {
      const idx = prev.findIndex((item) => item.product_id === product.id);
      if (idx === -1) {
        return [
          ...prev,
          {
            product_id: product.id,
            name: product.name,
            canteen_name: product.canteen_name,
            price: Number(product.price),
            quantity: 1,
            stock_quantity: Number(product.stock_quantity),
          },
        ];
      }

      if (prev[idx].quantity >= Number(product.stock_quantity)) {
        setMessage(`Only ${product.stock_quantity} ${product.name} left in stock`);
        return prev;
      }

      const next = [...prev];
      next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
      return next;
    });
  };

  const changeQty = (productId, delta) => {
    setCart((prev) => {
      const next = prev
        .map((item) => {
          if (item.product_id !== productId) {
            return item;
          }

          const nextQty = item.quantity + delta;
          if (delta > 0 && nextQty > item.stock_quantity) {
            setMessage(`Only ${item.stock_quantity} ${item.name} left in stock`);
            return item;
          }

          return { ...item, quantity: nextQty };
        })
        .filter((item) => item.quantity > 0);

      return next;
    });
  };

  const total = useMemo(
    () => cart.reduce((sum, item) => sum + item.price * item.quantity, 0).toFixed(2),
    [cart]
  );

  const canteenOptions = useMemo(() => {
    return Array.from(new Set(products.map((p) => p.canteen_name))).sort();
  }, [products]);

  const filteredProducts = useMemo(() => {
    const term = search.trim().toLowerCase();
    return products.filter((product) => {
      if (hideOutOfStock && Number(product.stock_quantity) <= 0) {
        return false;
      }

      if (canteenFilter !== "all" && product.canteen_name !== canteenFilter) {
        return false;
      }

      if (!term) {
        return true;
      }

      const haystack = `${product.name} ${product.canteen_name}`.toLowerCase();
      return haystack.includes(term);
    });
  }, [products, search, canteenFilter, hideOutOfStock]);

  const placeOrder = async () => {
    setMessage("");
    if (cart.length === 0) {
      setMessage("Cart is empty");
      return;
    }

    const requestKey = lastRequestKey || `ord-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    setLastRequestKey(requestKey);

    try {
      const { data } = await api.post("/orders", {
        items: cart.map((item) => ({ product_id: item.product_id, quantity: item.quantity })),
      }, {
        headers: {
          "x-idempotency-key": requestKey,
        },
      });
      setMessage(data?.idempotent ? "Duplicate submit avoided. Existing order returned." : data?.message || "Order placed successfully");
      setCart([]);
      setLastRequestKey("");
      loadProducts();
    } catch (error) {
      setMessage(error?.response?.data?.message || "Could not place order");
      loadProducts();
    }
  };

  // payment submission removed

  return (
    <div className="grid">
      <section className="panel">
        <h2>Menu</h2>
        <div className="filter-row">
          <input
            placeholder="Search by item/canteen"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select value={canteenFilter} onChange={(e) => setCanteenFilter(e.target.value)}>
            <option value="all">All Canteens</option>
            {canteenOptions.map((canteen) => (
              <option key={canteen} value={canteen}>
                {canteen}
              </option>
            ))}
          </select>
          <label className="check">
            <input
              type="checkbox"
              checked={hideOutOfStock}
              onChange={(e) => setHideOutOfStock(e.target.checked)}
            />
            Hide Out Of Stock
          </label>
        </div>
        <div className="menu-list">
          {filteredProducts.map((product) => (
            <article key={product.id} className="menu-item">
              <div>
                <h3>{product.name}</h3>
                <p>Rs {product.price}</p>
                <p>{product.canteen_name}</p>
                <p>Stock: {product.stock_quantity}</p>
                <small>
                  {product.available ? "Available" : "Unavailable"} | {String(product.start_time).slice(0, 5)} - {String(product.end_time).slice(0, 5)}
                </small>
              </div>
              {!isAdmin && (
                <button
                  type="button"
                  onClick={() => addToCart(product)}
                  disabled={!product.available || Number(product.stock_quantity) <= 0}
                >
                  Add
                </button>
              )}
            </article>
          ))}
        </div>
      </section>

      {!isAdmin && (
        <section className="panel">
          <h2>Cart</h2>
          {cart.length === 0 ? (
            <p>No items in cart yet.</p>
          ) : (
            <div className="cart-list">
              {cart.map((item) => (
                <div key={item.product_id} className="cart-item">
                  <span>
                    {item.name} ({item.canteen_name})
                  </span>
                  <div className="qty">
                    <button type="button" onClick={() => changeQty(item.product_id, -1)}>
                      -
                    </button>
                    <strong>{item.quantity}</strong>
                    <button type="button" onClick={() => changeQty(item.product_id, 1)}>
                      +
                    </button>
                  </div>
                  <span>Rs {(item.price * item.quantity).toFixed(2)}</span>
                </div>
              ))}
            </div>
          )}
          <p className="total">Total: Rs {total}</p>
          <button type="button" onClick={placeOrder}>
            Place Order
          </button>
          {message && <p className="message">{message}</p>}

          {/* payment UI removed */}
        </section>
      )}

      {isAdmin && (
        <section className="panel">
          <h2>Admin View</h2>
          <p>Order placement is disabled for admins. Use Admin Dashboard to manage products and student orders.</p>
        </section>
      )}
    </div>
  );
}
