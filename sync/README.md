# Yahoo sync

Pulls the KYS League's data from the Yahoo Fantasy Sports API (read-only) every Tuesday at 9:13 AM Pacific, after Monday Night Football, and saves it to `data/yahoo/`. It can also be run anytime from the **Actions** tab → **Yahoo sync** → **Run workflow**.

What it saves (team names are never saved, only Yahoo's team keys and manager nicknames):

| File | What's in it |
|---|---|
| `league.json` | Season, current week, each team's key, manager, moves, trades and FAAB |
| `standings.json` | Rank, seed, record, points for and against |
| `weeks/wNN.json` | That week's matchups and every roster: starter or bench slot, points, and projections if Yahoo provides them |
| `transactions.json` | Every add, drop, waiver claim and trade, with timestamps |
| `draft.json` | Draft results |
| `sync.json` | When it last ran and whether player projections came through |

## One-time setup

1. **Authorize.** Open this link, signed in to the Yahoo account that's in the league, and click **Allow** (replace `CLIENT_ID` with the app's Client ID):
   `https://api.login.yahoo.com/oauth2/request_auth?client_id=CLIENT_ID&redirect_uri=https://localhost:8080&response_type=code`
   The browser then tries to open `https://localhost:8080/?code=...` and shows an error page. That's expected: copy the `code` value from the address bar.
2. **Trade the code for a refresh token.** In Terminal on your Mac:
   ```
   curl -s -u "CLIENT_ID:CLIENT_SECRET" -d "grant_type=authorization_code&redirect_uri=https://localhost:8080&code=CODE" https://api.login.yahoo.com/oauth2/get_token
   ```
   Copy the `refresh_token` value from the reply. The code only works once and expires in about 10 minutes, so do this right after step 1.
3. **Add three secrets** in GitHub: repo → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**:
   `YAHOO_CLIENT_ID`, `YAHOO_CLIENT_SECRET`, `YAHOO_REFRESH_TOKEN`
4. **Test it:** Actions tab → **Yahoo sync** → **Run workflow**.

Never paste the Client Secret or refresh token into a chat, an issue or a commit.
