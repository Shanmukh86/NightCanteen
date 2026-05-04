import { useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "../services/api";
import { useAuth } from "../context/AuthContext";

export default function LoginPage() {
  const navigate = useNavigate();
  const { login } = useAuth();
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  const onChange = (e) => setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));

  const onSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setMessage("");

    try {
      if (mode === "register") {
        await api.post("/auth/register", {
          name: form.name,
          email: form.email,
          password: form.password,
        });
        setMessage("Registration successful. Please login.");
        setMode("login");
      } else {
        const { data } = await api.post("/auth/login", {
          email: form.email,
          password: form.password,
        });
        login(data);
        navigate("/");
      }
    } catch (error) {
      setMessage(error?.response?.data?.message || "Request failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-card">
      <h1>Night Canteen</h1>
      <p>{mode === "login" ? "Login to place orders" : "Create your student account"}</p>
      <form onSubmit={onSubmit}>
        {mode === "register" && (
          <input name="name" placeholder="Full name" value={form.name} onChange={onChange} required />
        )}
        <input name="email" type="email" placeholder="Email" value={form.email} onChange={onChange} required />
        <input
          name="password"
          type="password"
          placeholder="Password"
          value={form.password}
          onChange={onChange}
          required
        />
        <button type="submit" disabled={loading}>
          {loading ? "Please wait..." : mode === "login" ? "Login" : "Register"}
        </button>
      </form>
      <button
        type="button"
        className="ghost"
        onClick={() => setMode((prev) => (prev === "login" ? "register" : "login"))}
      >
        {mode === "login" ? "Need an account? Register" : "Already have an account? Login"}
      </button>
      {message && <p className="message">{message}</p>}
      <p className="hint">
        Seeded admin email exists, but password may be unknown. Register first, then map your account to admin in MySQL.
      </p>
    </div>
  );
}
