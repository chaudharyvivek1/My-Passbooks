# API reference

Every endpoint is a Next.js App Router route handler under `app/api/`, and every one of
them talks to MySQL through the `mysql2/promise` pool in `app/lib/db.js`. Rows come back
with `id` as a string and `amount` as a number (mysql2 returns `DECIMAL` as text, so the
transaction routes parse it).

Errors are `{ "error": "..." }` with status `400` for a missing field and `500` for a
database failure.

---

## `GET /api/lists`

Returns the passbooks.

| Query | Effect |
|---|---|
| — | `isDeleted = FALSE OR isDeleted IS NULL` |
| `?deleted=true` | the recycle bin: `isDeleted = TRUE` |

```json
[{ "id": "1", "name": "Home", "isDeleted": 0 }]
```

## `POST /api/lists`

Body `{ "name": "Home" }` → `201` with `{ "id": "1", "name": "Home" }`.
`400` when `name` is missing.

## `PUT /api/lists`

Restore passbooks from the recycle bin.

```json
{ "ids": ["1", "4"], "restore": true }
```

→ `{ "success": true, "count": 2 }`.

## `DELETE /api/lists`

Soft delete by default, hard delete on request.

```json
{ "ids": ["1", "4"] }                 // isDeleted = TRUE
{ "ids": ["1", "4"], "hard": true }   // deletes the passbooks and their transactions
```

→ `{ "success": true, "count": 2 }`.

## `PUT /api/lists/[id]`

Rename, or restore a single passbook.

```json
{ "name": "Home 2026" }
{ "restore": true }
```

→ `{ "success": true }`. `400` when neither `name` nor `restore` is given.

## `DELETE /api/lists/[id]`

| Query | Effect |
|---|---|
| — | soft delete: `isDeleted = TRUE` |
| `?hard=true` | deletes the transactions for this list, then the list itself |

## `GET /api/transactions`

| Query | Effect |
|---|---|
| — | the newest 100 transactions, `ORDER BY id DESC` |
| `?listId=<id>` | every transaction of that passbook |

```json
[{ "id": "9", "listId": 1, "date": "2026-01-14", "description": "Rent", "amount": 12000, "type": "out" }]
```

## `POST /api/transactions`

```json
{ "listId": "1", "date": "2026-01-14", "description": "Rent", "amount": 12000, "type": "out" }
```

`listId`, `description`, `amount` and `type` are required (`type` is `in` or `out`).
`amount` is parsed with `parseFloat`. → `201` with the created row.

## `DELETE /api/transactions/[id]`

Deletes one transaction → `{ "success": true }`.

---

## Data model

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

`isDeleted` is the whole recycle bin: nothing is removed until a hard delete, and a hard
delete of a passbook removes its transactions first.
