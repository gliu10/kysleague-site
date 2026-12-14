"""Weekly read-only sync of the KYS League from the Yahoo Fantasy Sports API.

Runs in GitHub Actions (see .github/workflows/yahoo-sync.yml). Needs three secrets:
  YAHOO_CLIENT_ID, YAHOO_CLIENT_SECRET, YAHOO_REFRESH_TOKEN
Writes plain JSON files to data/yahoo/. Team names are never written anywhere:
the site only ever shows managers' real names.
"""
import base64, json, os, sys, time, pathlib
import requests

LEAGUE_ID = os.environ.get('YAHOO_LEAGUE_ID', '266587')
LEAGUE_KEY = f'nfl.l.{LEAGUE_ID}'
API = 'https://fantasysports.yahooapis.com/fantasy/v2'
TOKEN_URL = 'https://api.login.yahoo.com/oauth2/get_token'
REDIRECT = 'https://localhost:8080'
OUT = pathlib.Path(__file__).resolve().parent.parent / 'data' / 'yahoo'
RAW = pathlib.Path(os.environ.get('RAW_DIR', '/tmp/yahoo-raw'))


# ---------- auth
def access_token():
    cid, sec, ref = (os.environ.get(k) for k in ('YAHOO_CLIENT_ID', 'YAHOO_CLIENT_SECRET', 'YAHOO_REFRESH_TOKEN'))
    if not (cid and sec and ref):
        print('Yahoo secrets are not set up yet, so there is nothing to sync.')
        sys.exit(0)
    basic = base64.b64encode(f'{cid}:{sec}'.encode()).decode()
    r = requests.post(TOKEN_URL, headers={'Authorization': f'Basic {basic}'},
                      data={'grant_type': 'refresh_token', 'redirect_uri': REDIRECT, 'refresh_token': ref}, timeout=30)
    if r.status_code != 200:
        sys.exit(f'Token refresh failed ({r.status_code}): {r.text[:300]}')
    tok = r.json()
    if tok.get('refresh_token') and tok['refresh_token'] != ref:
        print('NOTE: Yahoo issued a new refresh token. Update the YAHOO_REFRESH_TOKEN secret if the next run fails.')
    return tok['access_token']


class Yahoo:
    def __init__(self, token):
        self.s = requests.Session()
        self.s.headers['Authorization'] = f'Bearer {token}'
        self.calls = 0

    def get(self, path, raw_name=None):
        for attempt in range(4):
            r = self.s.get(f'{API}/{path}', params={'format': 'json'}, timeout=30)
            self.calls += 1
            if r.status_code == 999 or r.status_code == 429:      # Yahoo's rate-limit code
                time.sleep(20 * (attempt + 1)); continue
            if r.status_code != 200:
                raise RuntimeError(f'{path} -> {r.status_code}: {r.text[:300]}')
            data = r.json()
            if raw_name:
                RAW.mkdir(parents=True, exist_ok=True)
                (RAW / f'{raw_name}.json').write_text(json.dumps(data, indent=1))
            return norm(data['fantasy_content'])
        raise RuntimeError(f'{path}: rate limited too many times')


# ---------- Yahoo's JSON is lists of one-key dicts and {"0":..,"count":n} collections; flatten it
def norm(o):
    if isinstance(o, dict):
        keys = [k for k in o if k != 'count']
        if keys and all(k.isdigit() for k in keys):
            return [norm(o[k]) for k in sorted(keys, key=int)]
        return {k: norm(v) for k, v in o.items()}
    if isinstance(o, list):
        if o and all(isinstance(e, (dict, list)) for e in o):
            merged, ok = {}, True
            for e in o:
                e2 = norm(e)
                if isinstance(e2, dict):
                    merged.update(e2)
                elif isinstance(e2, list) and all(isinstance(x, dict) for x in e2):
                    for x in e2: merged.update(x)
                else:
                    ok = False
            if ok:
                return merged
        return [norm(e) for e in o]
    return o


def items(coll, key):
    """[{key: {...}}, ...] -> [{...}, ...] (also accepts a single dict)."""
    if isinstance(coll, dict):
        coll = [coll]
    return [x[key] for x in (coll or []) if isinstance(x, dict) and key in x]


def num(x):
    try:
        return round(float(x), 2)
    except (TypeError, ValueError):
        return None


# ---------- readers
def read_league(y):
    lg = y.get(f'league/{LEAGUE_KEY}/settings', 'settings')['league']
    teams = y.get(f'league/{LEAGUE_KEY}/teams', 'teams')['league']['teams']
    out = []
    for t in items(teams, 'team'):
        mgr = items(t.get('managers'), 'manager')
        m = mgr[0] if mgr else {}
        out.append({'team_key': t['team_key'], 'team_id': t.get('team_id'),
                    'manager': m.get('nickname'), 'manager_guid': m.get('guid'),
                    'is_commissioner': m.get('is_commissioner') == '1',
                    'moves': int(t.get('number_of_moves') or 0), 'trades': int(t.get('number_of_trades') or 0),
                    'faab': t.get('faab_balance')})
    return {'league_key': LEAGUE_KEY, 'season': lg.get('season'), 'current_week': int(lg.get('current_week') or 1),
            'start_week': int(lg.get('start_week') or 1), 'end_week': int(lg.get('end_week') or 17),
            'is_finished': lg.get('is_finished') == 1 or lg.get('is_finished') == '1',
            'num_teams': lg.get('num_teams'), 'teams': out}


def read_standings(y):
    teams = y.get(f'league/{LEAGUE_KEY}/standings', 'standings')['league']['standings']
    if isinstance(teams, list): teams = teams[0]
    out = []
    for t in items(teams.get('teams') if isinstance(teams, dict) else teams, 'team'):
        st = t.get('team_standings', {}); ot = st.get('outcome_totals', {})
        out.append({'team_key': t['team_key'], 'rank': num(st.get('rank')), 'seed': num(st.get('playoff_seed')),
                    'w': int(ot.get('wins') or 0), 'l': int(ot.get('losses') or 0), 't': int(ot.get('ties') or 0),
                    'pf': num(st.get('points_for')), 'pa': num(st.get('points_against')),
                    'streak': st.get('streak')})
    return out


def read_scoreboard(y, w):
    sb = y.get(f'league/{LEAGUE_KEY}/scoreboard;week={w}', f'scoreboard_w{w:02d}')['league']['scoreboard']
    ms = sb.get('0', {}).get('matchups') if isinstance(sb, dict) else None
    out = []
    for m in items(ms, 'matchup'):
        teams = m.get('0', {}).get('teams') if '0' in m else m.get('teams')
        side = [{'team_key': t['team_key'], 'pts': num(t.get('team_points', {}).get('total')),
                 'proj': num(t.get('team_projected_points', {}).get('total'))} for t in items(teams, 'team')]
        out.append({'week': w, 'status': m.get('status'), 'is_playoffs': m.get('is_playoffs') == '1',
                    'winner': m.get('winner_team_key'), 'teams': side})
    return out


def read_roster(y, team_key, w):
    path = f'team/{team_key}/roster;week={w}/players/stats;type=week;week={w}'
    roster = y.get(path, f'roster_{team_key}_w{w:02d}')['team']['roster']
    players = roster.get('0', {}).get('players') if isinstance(roster, dict) else roster
    out = []
    for p in items(players, 'player'):
        sel = p.get('selected_position', {})
        out.append({'player_key': p.get('player_key'), 'name': (p.get('name') or {}).get('full'),
                    'nfl_team': p.get('editorial_team_abbr'), 'pos': p.get('display_position'),
                    'slot': sel.get('position'), 'status': p.get('status'),
                    'pts': num((p.get('player_points') or {}).get('total'))})
    return out


def try_projections(y, team_key, w):
    """Weekly player projections aren't documented; try the known variants and keep whatever works."""
    for path in (f'team/{team_key}/roster;week={w}/players/stats;type=week;week={w};is_projected=1',
                 f'team/{team_key}/roster;week={w}/players/projected_stats;type=week;week={w}'):
        try:
            roster = y.get(path, f'proj_{team_key}_w{w:02d}')['team']['roster']
        except RuntimeError:
            continue
        players = roster.get('0', {}).get('players') if isinstance(roster, dict) else roster
        got = {}
        for p in items(players, 'player'):
            pp = p.get('player_projected_points') or p.get('player_points') if 'is_projected' in path else p.get('player_projected_points')
            if pp and num(pp.get('total')) is not None:
                got[p.get('player_key')] = num(pp.get('total'))
        if got:
            return got
    return {}


def read_transactions(y):
    tx = y.get(f'league/{LEAGUE_KEY}/transactions', 'transactions')['league']['transactions']
    out = []
    for t in items(tx, 'transaction'):
        moves = []
        for p in items(t.get('players'), 'player'):
            d = p.get('transaction_data', {})
            if isinstance(d, list): d = d[0] if d else {}
            moves.append({'player': (p.get('name') or {}).get('full'), 'player_key': p.get('player_key'),
                          'pos': p.get('display_position'), 'type': d.get('type'),
                          'from': d.get('source_team_key') or d.get('source_type'),
                          'to': d.get('destination_team_key') or d.get('destination_type')})
        out.append({'key': t.get('transaction_key'), 'type': t.get('type'), 'status': t.get('status'),
                    'ts': int(t.get('timestamp') or 0), 'faab_bid': t.get('faab_bid'),
                    'trader': t.get('trader_team_key'), 'tradee': t.get('tradee_team_key'), 'moves': moves})
    return sorted(out, key=lambda x: x['ts'])


def read_draft(y):
    dr = y.get(f'league/{LEAGUE_KEY}/draftresults/players', 'draft')['league']['draft_results']
    out = []
    for d in items(dr, 'draft_result'):
        pl = d.get('players')
        p = items(pl, 'player')[0] if pl else {}
        out.append({'pick': int(d.get('pick') or 0), 'round': int(d.get('round') or 0), 'team_key': d.get('team_key'),
                    'player': (p.get('name') or {}).get('full'), 'pos': p.get('display_position')})
    return sorted(out, key=lambda x: x['pick'])


def write(name, obj):
    path = OUT / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, indent=1, ensure_ascii=False) + '\n')


def main():
    y = Yahoo(access_token())
    league = read_league(y)
    write('league.json', league)
    write('standings.json', read_standings(y))
    write('transactions.json', read_transactions(y))
    try:
        write('draft.json', read_draft(y))
    except Exception as e:                         # draft results are nice-to-have
        print('draft skipped:', e)

    last = league['end_week'] if league['is_finished'] else max(league['start_week'], league['current_week'] - 1)
    only = os.environ.get('WEEKS')                 # e.g. "14" or "1-17" for a manual re-run
    if only:
        a, _, b = only.partition('-'); weeks = range(int(a), int(b or a) + 1)
    else:
        weeks = range(league['start_week'], last + 1)
    proj_ok = None
    for w in weeks:
        wk = {'week': w, 'matchups': read_scoreboard(y, w), 'rosters': {}}
        for t in league['teams']:
            ro = read_roster(y, t['team_key'], w)
            if proj_ok is not False:
                pj = try_projections(y, t['team_key'], w)
                proj_ok = bool(pj) if proj_ok is None else proj_ok
                for p in ro: p['proj'] = pj.get(p['player_key'])
            wk['rosters'][t['team_key']] = ro
        write(f'weeks/w{w:02d}.json', wk)
        print(f'week {w}: {len(wk["matchups"])} matchups, {sum(len(r) for r in wk["rosters"].values())} roster spots')
    write('sync.json', {'synced_at': int(time.time()), 'weeks': [weeks.start, weeks.stop - 1],
                        'player_projections': bool(proj_ok), 'api_calls': y.calls})
    print(f'done: {y.calls} API calls, player projections available: {bool(proj_ok)}')


if __name__ == '__main__':
    main()
