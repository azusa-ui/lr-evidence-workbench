#!/usr/bin/env python3
"""Append GitHub repository traffic to CSV files (GitHub keeps only 14 days).

Usage: log_traffic.py OUTPUT_DIR
Environment: TRAFFIC_TOKEN (fine-grained token, Administration: read), OWNER,
             REPOS (optional comma list; default every public non-fork repo of OWNER), API_URL (tests only).
Files written: daily.csv (upserted by repo+date), referrers.csv, paths.csv, snapshot.csv (one block per run date).
"""
import csv, json, os, sys, urllib.error, urllib.request
from datetime import datetime, timezone

API = os.environ.get("API_URL", "https://api.github.com").rstrip("/")
TOKEN = os.environ.get("TRAFFIC_TOKEN", "").strip()
OWNER = os.environ.get("OWNER", "").strip()
OUT = sys.argv[1] if len(sys.argv) > 1 else "traffic-data"
TODAY = datetime.now(timezone.utc).strftime("%Y-%m-%d")

if not TOKEN:
    sys.exit("TRAFFIC_TOKEN is empty. Add it under Settings, Secrets and variables, Actions (see README).")
if not OWNER:
    sys.exit("OWNER is not set.")


def get(path):
    req = urllib.request.Request(API + path, headers={
        "Authorization": f"Bearer {TOKEN}", "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "traffic-logger"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def list_repos():
    if os.environ.get("REPOS", "").strip():
        return [r.strip() for r in os.environ["REPOS"].split(",") if r.strip()]
    names, page = [], 1
    while True:
        batch = get(f"/users/{OWNER}/repos?type=owner&per_page=100&page={page}")
        names += [r["name"] for r in batch if not r.get("fork")]
        if len(batch) < 100:
            return names
        page += 1


def read_csv(name):
    path = os.path.join(OUT, name)
    if not os.path.exists(path):
        return []
    with open(path, newline="", encoding="utf8") as f:
        return list(csv.DictReader(f))


def write_csv(name, header, rows):
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, name), "w", newline="", encoding="utf8") as f:
        w = csv.DictWriter(f, fieldnames=header, lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


DAILY = ["repo", "date", "views", "unique_views", "clones", "unique_clones"]
REFS = ["snapshot_date", "repo", "referrer", "views", "unique_visitors"]
PATHS = ["snapshot_date", "repo", "path", "title", "views", "unique_visitors"]
SNAP = ["snapshot_date", "repo", "stars", "forks", "watchers", "open_issues_and_prs"]

daily = {(r["repo"], r["date"]): r for r in read_csv("daily.csv")}
refs = read_csv("referrers.csv")
paths = read_csv("paths.csv")
snaps = read_csv("snapshot.csv")
failed, ok = [], []

for repo in list_repos():
    base = f"/repos/{OWNER}/{repo}"
    try:
        views = get(f"{base}/traffic/views?per=day")
        clones = get(f"{base}/traffic/clones?per=day")
        ref = get(f"{base}/traffic/popular/referrers")
        pth = get(f"{base}/traffic/popular/paths")
        meta = get(base)
    except urllib.error.HTTPError as e:
        failed.append(f"{repo}: HTTP {e.code}")
        continue
    except Exception as e:  # network or JSON problem
        failed.append(f"{repo}: {type(e).__name__}")
        continue
    ok.append(repo)
    for item in views.get("views", []):
        d = item["timestamp"][:10]
        row = daily.setdefault((repo, d), {"repo": repo, "date": d, "views": 0, "unique_views": 0, "clones": 0, "unique_clones": 0})
        row["views"], row["unique_views"] = item["count"], item["uniques"]
    for item in clones.get("clones", []):
        d = item["timestamp"][:10]
        row = daily.setdefault((repo, d), {"repo": repo, "date": d, "views": 0, "unique_views": 0, "clones": 0, "unique_clones": 0})
        row["clones"], row["unique_clones"] = item["count"], item["uniques"]
    refs = [r for r in refs if not (r["snapshot_date"] == TODAY and r["repo"] == repo)]
    refs += [{"snapshot_date": TODAY, "repo": repo, "referrer": x["referrer"], "views": x["count"], "unique_visitors": x["uniques"]} for x in ref]
    paths = [r for r in paths if not (r["snapshot_date"] == TODAY and r["repo"] == repo)]
    paths += [{"snapshot_date": TODAY, "repo": repo, "path": x["path"], "title": x.get("title", ""), "views": x["count"], "unique_visitors": x["uniques"]} for x in pth]
    snaps = [r for r in snaps if not (r["snapshot_date"] == TODAY and r["repo"] == repo)]
    snaps.append({"snapshot_date": TODAY, "repo": repo, "stars": meta.get("stargazers_count", 0), "forks": meta.get("forks_count", 0),
                  "watchers": meta.get("subscribers_count", 0), "open_issues_and_prs": meta.get("open_issues_count", 0)})

if not ok:
    sys.exit("No repository could be read. Check that TRAFFIC_TOKEN has Administration: read on these repos. " + "; ".join(failed))

write_csv("daily.csv", DAILY, sorted(daily.values(), key=lambda r: (r["repo"], r["date"])))
write_csv("referrers.csv", REFS, refs)
write_csv("paths.csv", PATHS, paths)
write_csv("snapshot.csv", SNAP, snaps)

lines = [f"Traffic log {TODAY}: {len(ok)} repo(s) read, {len(failed)} failed."]
lines += [f"- failed: {f}" for f in failed]
print("\n".join(lines))
if os.environ.get("GITHUB_STEP_SUMMARY"):
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf8") as f:
        f.write("\n".join(lines) + "\n")
