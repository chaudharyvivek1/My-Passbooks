# My-Passbooks

A passbook web app: create named passbooks (account books), record **IN** and **OUT**
transactions against each one, and read the running totals at a glance. Deletes are
soft — a passbook goes to a recycle bin first, where it can be restored or removed for
good.

**Docs site:** <https://chaudharyvivek1.github.io/My-Passbooks/>

Built with Next.js 16 (App Router), React 19, Material UI 9 and MySQL.

---

## What it does

- **Dashboard (`/`)** — the list of passbooks as cards, a create dialog, a recycle bin
  for deleted passbooks (restore or delete permanently), and per-passbook totals.
- **Passbook (`/list/[id]`)** — add a transaction (description, amount, type IN/OUT),
  see the table of transactions with IN / OUT chips, and the totals row.
- **Recycle bin** — `isDeleted = TRUE` on the `lists` row instead of a delete; a hard
  delete removes the passbook *and* its transactions.

## Stack

| Piece | What it is |
|---|---|
| Next.js 16, App Router | pages in `app/`, API route handlers in `app/api/` |
| React 19 | client components (`'use client'`) for the dashboard and the passbook page |
| Material UI 9 | `@mui/material`, `@mui/material-nextjs`, `@mui/icons-material` |
| MySQL | `mysql2/promise` connection pool in `app/lib/db.js` |

## Run it

```bash
npm install

# .env.local
MYSQL_URI="mysql://user:password@host:3306/dbname"

npm run dev      # http://localhost:3000
```

`app/lib/db.js` throws at import time if `MYSQL_URI` is missing, so the app will not
start without a database.

### Tables

The queries in `app/api/**` expect these two tables:

```sql
CREATE TABLE lists (
  id        INT AUTO_INCREMENT PRIMARY KEY,
  name      VARCHAR(255) NOT NULL,
  isDeleted BOOLEAN DEFAULT FALSE
);

CREATE TABLE transactions (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  listId      INT NOT NULL,
  date        DATE,
  description VARCHAR(255) NOT NULL,
  amount      DECIMAL(12, 2) NOT NULL,
  type        ENUM('in', 'out') NOT NULL,
  FOREIGN KEY (listId) REFERENCES lists(id)
);
```

## API

| Method | Path | What it does |
|---|---|---|
| `GET` | `/api/lists` | active passbooks (`?deleted=true` returns the recycle bin) |
| `POST` | `/api/lists` | create `{ name }` |
| `PUT` | `/api/lists` | restore `{ ids: [...], restore: true }` |
| `DELETE` | `/api/lists` | soft delete `{ ids }`, or hard delete with `{ ids, hard: true }` |
| `PUT` | `/api/lists/[id]` | rename `{ name }`, or restore `{ restore: true }` |
| `DELETE` | `/api/lists/[id]` | soft delete, or hard delete with `?hard=true` |
| `GET` | `/api/transactions` | all (`?listId=<id>` for one passbook) |
| `POST` | `/api/transactions` | create `{ listId, date, description, amount, type }` |
| `DELETE` | `/api/transactions/[id]` | delete one transaction |

Details and payloads: [docs/API.md](docs/API.md).

## Repository layout

```
app/
  page.js                  dashboard: passbooks, create dialog, recycle bin
  list/[id]/page.js        one passbook: add + list transactions, totals
  api/lists/route.js       GET, POST, PUT (restore), DELETE (soft / hard)
  api/lists/[id]/route.js  PUT (rename, restore), DELETE (soft / hard)
  api/transactions/route.js       GET (?listId=), POST
  api/transactions/[id]/route.js  DELETE
  lib/db.js                mysql2 connection pool (MYSQL_URI)
  lib/mongodb.js           MongoDB client — present, but no route imports it
  componet/                Sidebar, TopNav, AppLayout (the folder name is spelled "componet")
  theme.js, MUIProvider.js Material UI theme + provider
docs/
  index.html, *.html       the docs site (built by `node docs/site/build.mjs`)
  API.md                   endpoint reference
  site/                    the site generator + config
```

## Notes

- `mongodb` is in `package.json` and `app/lib/mongodb.js` is in the tree, but the API
  routes read MySQL through `app/lib/db.js` — the Mongo client is not imported anywhere.
- There is no authentication: anyone who can reach the app can read and change the data.
  Put it behind a private network or add auth before exposing it.
- `app/componet/` is the folder name in the repository (not a typo introduced here).
