# Night Canteen Management System

Full-stack implementation based on the project plan document.

## Stack
- Frontend: React + Vite
- Backend: Node.js + Express
- Database: MySQL
- Realtime: Socket.io
- Auth: JWT

## Folder Structure
- `frontend/` React app for student/admin UI
- `backend/` API server and Socket.io events
- `backend/sql/schema.sql` DB schema and seed data

## Features Implemented
- JWT auth: register/login
- Role-based access (student/admin)
- Multi-canteen product menu with availability windows
- Cart and order placement
- User order history
- Admin product management scoped to admin canteen
- Admin order status updates scoped to admin canteen
- Real-time events (`orderPlaced`, `orderUpdated`)

## Multi-Canteen Behavior
- Students see products from all canteens in one menu.
- If cart has items from multiple canteens, backend auto-splits into separate orders per canteen.
- Admin can only view/update orders for their own canteen.
- Admin can only create/delete/update products for their own canteen.

## Existing DB Upgrade (Important)
If you already ran the old schema earlier, run:
- `backend/sql/multi_canteen_upgrade.sql`

This script adds canteen mapping columns and seeds all canteens.

## Backend Setup
1. Open terminal in `backend/`
2. Copy `.env.example` to `.env` and set DB values
3. Create DB tables by running `sql/schema.sql`
4. Run:
   - `npm run dev` (development)
   - or `npm start`

## Frontend Setup
1. Open terminal in `frontend/`
2. Copy `.env.example` to `.env` (optional)
3. Run:
   - `npm run dev`

## Default Seeded Admin
- Email: `admin@canteen.com`
- Password hash is seeded in SQL. If login fails, register a normal user first and then update role + canteen.

Example admin mapping:
```sql
USE night_canteen;
UPDATE users
SET role = 'admin', canteen_id = (SELECT id FROM canteens WHERE name = 'H1 Canteen' LIMIT 1)
WHERE email = 'your_email@example.com';
```

## API Endpoints
- Auth
  - `POST /api/auth/register`
  - `POST /api/auth/login`
- Products
  - `GET /api/products`
  - `POST /api/products` (admin)
  - `PUT /api/products/:id` (admin)
  - `DELETE /api/products/:id` (admin)
- Orders
  - `POST /api/orders`
  - `GET /api/orders/user`
  - `GET /api/orders/admin` (admin)
  - `PATCH /api/orders/:id` (admin)
