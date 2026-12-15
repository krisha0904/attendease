import os
from urllib.parse import parse_qs, urlencode, urlparse, urlunparse

from dotenv import load_dotenv
from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
load_dotenv(os.path.join(BASE_DIR, ".env"))
DEFAULT_SQLITE_PATH = os.path.join(BASE_DIR, "attendease_dev.db")
DEFAULT_SQLITE_URL = f"sqlite:///{DEFAULT_SQLITE_PATH.replace(os.sep, '/')}"

if os.getenv("ATTENDEASE_TESTING") == "1":
    DATABASE_URL = "sqlite:///:memory:"
else:
    DATABASE_URL = os.getenv("DATABASE_URL", DEFAULT_SQLITE_URL)


def _normalize_mysql_url(raw_url: str) -> tuple[str, dict]:
    """Convert mysql:// to mysql+pymysql:// and translate ssl-mode query params for PyMySQL."""
    url = raw_url
    if url.startswith("mysql://"):
        url = "mysql+pymysql://" + url[len("mysql://"):]

    connect_args: dict = {"connect_timeout": 10}
    parsed = urlparse(url)
    if parsed.query:
        params = parse_qs(parsed.query, keep_blank_values=True)
        ssl_mode = (params.pop("ssl-mode", [None])[0] or params.pop("sslmode", [None])[0] or "").lower()
        if ssl_mode in {"required", "require", "verify_ca", "verify_full", "preferred"}:
            connect_args["ssl"] = {"check_hostname": False}
        clean_query = urlencode(params, doseq=True)
        url = urlunparse(parsed._replace(query=clean_query))
    return url, connect_args


engine_options = {"pool_pre_ping": True}

if DATABASE_URL.startswith("sqlite"):
    engine_options["connect_args"] = {"check_same_thread": False}
    engine = create_engine(DATABASE_URL, **engine_options)
else:
    try:
        normalized_url, mysql_connect_args = _normalize_mysql_url(DATABASE_URL)
        mysql_options = {"pool_pre_ping": True, "connect_args": mysql_connect_args}
        candidate_engine = create_engine(normalized_url, **mysql_options)
        with candidate_engine.connect():
            pass
        DATABASE_URL = normalized_url
        engine = candidate_engine
        print("Database: Connected to Primary MySQL database.")
    except Exception as e:
        print(f"Notice: Primary database ({DATABASE_URL}) unreachable: {e}. Falling back to SQLite ({DEFAULT_SQLITE_URL}).")
        engine = create_engine(DEFAULT_SQLITE_URL, connect_args={"check_same_thread": False}, pool_pre_ping=True)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
