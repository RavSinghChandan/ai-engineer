"""GitHub API ingestion."""

def fetch_github_profile(username: str, token: str = "") -> dict:
    """Fetch GitHub user profile and repos."""
    return {"login": username, "repos": []}

def parse_github_profile(data: dict) -> list[dict]:
    """Extract facts from GitHub profile."""
    facts = []
    return facts
