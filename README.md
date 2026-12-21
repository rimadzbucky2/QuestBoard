# QuestBoard

QuestBoard is a productivity web app with lightweight RPG progression. Users create quests, complete them, and earn experience points (XP) and coins.

## Current stage

**Phase 2 — UI refinement complete (frontend prototype).**

Current stack:
- HTML
- CSS
- Vanilla JavaScript

Current features:
- Landing, login, and registration screens
- Responsive navy-blue dashboard
- Collapsible sidebar and dashboard navigation
- Quest creation and completion
- XP, level, and coin rewards
- Progress bar and completion feedback

## Important limitations

This is currently a frontend prototype, not a production authentication system.

- Login and registration do not securely authenticate users yet.
- Quest and progression data are held in JavaScript memory and reset when the page is reloaded or the user logs in again.
- No PHP API or MySQL database has been connected yet.

Do not use real passwords or sensitive personal data in this prototype.

## Run locally

You can open `index.html` directly in a browser, or use the VS Code Live Server extension.

When PHP integration begins, the project will be served through PHP's local development server or a local stack such as XAMPP.

## Planned Phase 3 — Backend and persistence

Planned implementation:
1. PHP backend and MySQL connection
2. User registration with securely hashed passwords
3. Server-side login and session handling
4. User-owned quest records
5. Persistent XP, levels, and coins
6. Authorization checks so users can only access their own data

## Repository workflow

Use GitHub Desktop to review changes, commit a milestone, and push it to GitHub.

Suggested commit message for this baseline:

`chore: save Phase 2 UI refinement`

Never commit database passwords, API keys, real user credentials, or local environment files.
