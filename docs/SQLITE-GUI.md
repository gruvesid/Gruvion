# Viewing the SQLite database with a GUI

The app stores all data in a single SQLite file. You can open it with any SQLite GUI tool to browse tables and run queries.

## Database file location

- **Path:** `apps/api/data/sf2d365.db`
- **Full path (example):**  
  `C:\Users\<You>\OneDrive - Gruve AI\Desktop\2026\GAI - Cursor\apps\api\data\sf2d365.db`

The file is created on first API run. The `apps/api/data/` folder is in `.gitignore`, so the database is not committed to git.

## Recommended GUI tools

### 1. **DB Browser for SQLite** (free, cross‑platform)

- Download: https://sqlitebrowser.org/
- Open the app → **Open Database** → select `apps/api/data/sf2d365.db`.
- You can browse tables, run SQL, and edit data.

### 2. **SQLite Studio** (free, cross‑platform)

- Download: https://sqlitestudio.pl/
- **Database** → **Add database** → choose the file `sf2d365.db`.
- Browse, query, and export data.

### 3. **Beekeeper Studio** (free tier, cross‑platform)

- Download: https://www.beekeeperstudio.io/
- **New connection** → **SQLite** → point to `apps/api/data/sf2d365.db`.

### 4. **VS Code / Cursor extension**

- Install **SQLite Viewer** or **SQLite** from the marketplace.
- Open `apps/api/data/sf2d365.db` in the editor to view (and sometimes query) the database.

## Tips

- **Close the API** before copying or moving the file, to avoid “database is locked” or corruption.
- Main tables: `users`, `salesforce_orgs`, `org_metadata`, `org_synced_data`, `chat_sessions`, `chat_messages`, `vector_configs`, `llm_configs`, etc.
