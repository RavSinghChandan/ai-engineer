"""Password hashing with scrypt."""
import hashlib
import os

def hash_password(password: str) -> str:
    """Hash with scrypt."""
    salt = os.urandom(16)
    h = hashlib.scrypt(password.encode(), salt=salt, n=16384, r=8, p=1, dklen=32)
    return f"{salt.hex()}${h.hex()}"

def verify_password(password: str, password_hash: str) -> bool:
    """Verify scrypt hash."""
    try:
        salt_hex, hash_hex = password_hash.split("$")
        salt = bytes.fromhex(salt_hex)
        h = hashlib.scrypt(password.encode(), salt=salt, n=16384, r=8, p=1, dklen=32)
        return h.hex() == hash_hex
    except Exception:
        return False
