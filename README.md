# QuestBoard — Node.js Backend Upgrade

QuestBoard is a web-based productivity application with RPG-style progression. This upgrade continues the existing Node.js + Express + MySQL backend and preserves the original `users` and `quests` data model.

## Stack

- Frontend: HTML, CSS, vanilla JavaScript
- Backend: Node.js 18+ and Express 5
- Database: MySQL
- Driver: mysql2
- Password hashing: Node.js `crypto.scrypt`
- Authentication: opaque random session cookie, stored as a SHA-256 hash in MySQL
- CSRF protection: per-session token for state-changing requests

No new npm dependency was added. `node_modules` is intentionally excluded; install dependencies with `npm ci`.

## Project structure

```text
QuestBoard/
├── frontend/
│   ├── index.html
│   ├── style.css
│   └── app.js
├── backend/
│   ├── server.js
│   ├── db.js
│   ├── package.json
│   ├── package-lock.json
│   └── scripts/
│       └── set-legacy-password.js
├── database/
│   ├── schema.sql
│   └── migrations/
│       └── 001_add_password_and_sessions.sql
├── .gitignore
└── README.md
```

## Existing database upgrade (preserve existing data)

If the existing `questboard` database was created from the original `questboard.sql`:

1. Start MySQL in XAMPP.
2. Open phpMyAdmin and select the `questboard` database.
3. Open the **Import** tab and run `database/migrations/001_add_password_and_sessions.sql`.
4. Run the migration only once. It adds `users.password_hash` and creates the `sessions` table. Existing users, quests, XP, levels, and coins remain in place.

For a brand-new installation, import `database/schema.sql` instead. Do not import the full schema over an existing installation as a substitute for the migration.

### Existing username-only accounts

The old prototype stored usernames without passwords. These rows are retained, but they cannot use secure password login until a password is set.

From the `backend` folder, run:

```bash
node scripts/set-legacy-password.js your_existing_username
```

Enter a new password when prompted. The script updates only that legacy user's `password_hash`; their existing quest and progression data remain unchanged.

New accounts can register normally through the application.

## Configure MySQL

The backend reads these environment variables:

| Variable | Default | Description |
|---|---|---|
| `DB_HOST` | `127.0.0.1` | MySQL host |
| `DB_PORT` | `3306` | MySQL port |
| `DB_USER` | `root` | MySQL user |
| `DB_PASSWORD` | empty | MySQL password |
| `DB_NAME` | `questboard` | Database name |
| `PORT` | `3000` | Node server port |
| `NODE_ENV` | development | Set to `production` to enable Secure cookies |

The defaults match a common local XAMPP setup. Change them if your MySQL credentials differ.

## Install and run

1. Start **MySQL** in XAMPP. Apache is not required because Express serves the frontend.
2. Open a terminal in the `backend` folder.
3. Install the exact dependencies from the lockfile:

```bash
npm ci
```

4. Start the application:

```bash
npm start
```

5. Open:

```text
http://localhost:3000
```

Do not open `frontend/index.html` directly or use a separate Live Server port. The frontend and API should share the same Express origin so the HttpOnly session cookie works correctly.

## API endpoints

| Method | Endpoint | Authentication | Purpose |
|---|---|---|---|
| POST | `/api/auth/register` | No | Create account and start session |
| POST | `/api/auth/login` | No | Authenticate and start session |
| GET | `/api/auth/me` | Optional | Restore current session |
| POST | `/api/auth/logout` | Yes + CSRF | Revoke current session |
| GET | `/api/quests?completed=0` | Yes | List active quests |
| GET | `/api/quests?completed=1` | Yes | List completed quests |
| GET | `/api/quests?completed=all` | Yes | List all owned quests |
| POST | `/api/quests` | Yes + CSRF | Create a quest |
| PATCH | `/api/quests/:id/complete` | Yes + CSRF | Complete quest and award rewards |
| DELETE | `/api/quests/:id` | Yes + CSRF | Delete an active quest |

Quest operations use the authenticated session's user ID. The client cannot choose another user's ID.

Quest completion locks the quest and user rows in a database transaction, checks that the quest is not already completed, updates rewards, and marks the quest completed atomically.

The current progression rule is preserved from the existing UI: when XP reaches `current level × 100`, the level increases by one and XP resets to zero.

## Security notes and current limits

- Passwords are hashed using Node.js scrypt with a unique random salt.
- Session tokens are random, stored only as hashes in the database, and sent through an HttpOnly, SameSite=Lax cookie.
- State-changing authenticated API requests require a session-specific CSRF token.
- SQL queries use parameter placeholders.
- Quest ownership is enforced on the server.
- Sessions expire after seven days.
- This is a local academic project baseline, not a complete production deployment. Add HTTPS, rate limiting, operational logging, backups, and a production secrets manager before public deployment.
- The existing `cors` package is retained in package metadata for compatibility, but cross-origin access is not enabled; serve the frontend through this Express application.

## Verification checklist

Test locally with XAMPP:

1. `/api/health` reports `database: connected`.
2. Register a new account.
3. Refresh the page; the session and dashboard should restore.
4. Add a quest; confirm it appears in the `quests` table.
5. Complete the quest; confirm XP/coins and `completed=1` update.
6. Refresh; confirm progression and active quests persist.
7. Log out and sign in again.
8. Create a second account; verify it cannot see or complete the first user's quests.
9. Try completing the same quest twice; the second attempt must be rejected.

## GitHub

Commit source code, SQL migrations, and documentation. Do not commit `node_modules`, database exports containing personal data, or real credentials.
