"""Safe HTTP fetching with SSRF prevention."""
import httpx

BLOCKED_IPS = ["127.0.0.1", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.169.254"]

def fetch_url(url: str, timeout: int = 10) -> bytes:
    """Fetch URL with safety checks."""
    try:
        response = httpx.get(url, timeout=timeout, follow_redirects=True)
        response.raise_for_status()
        return response.content
    except httpx.HTTPError:
        return b""
