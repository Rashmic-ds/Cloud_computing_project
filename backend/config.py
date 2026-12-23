"""Application configuration loaded from environment variables and defaults."""

import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


class Config:
    """Central configuration for database, API server, and data directories."""

    BASE_DIR = BASE_DIR
    DB_BACKEND = os.getenv(
        "DB_BACKEND",
        "sqlite" if os.getenv("VERCEL") else "mysql",
    ).lower()
    SQLITE_CORE_GZ = Path(
        os.getenv(
            "SQLITE_CORE_GZ",
            str(Path(__file__).resolve().parent / "data" / "cloud_monitor_core.sqlite.gz"),
        )
    )
    BLOB_BASE_URL = os.getenv("BLOB_BASE_URL", "").rstrip("/")

    DB_HOST = os.getenv("DB_HOST", "127.0.0.1")
    DB_PORT = int(os.getenv("DB_PORT", "3306"))
    DB_USER = os.getenv("DB_USER", "root")
    DB_PASSWORD = os.getenv("DB_PASSWORD", "")
    DB_NAME = os.getenv("DB_NAME", "cloud_monitor")

    FLASK_HOST = os.getenv("FLASK_HOST", "127.0.0.1")
    FLASK_PORT = int(os.getenv("FLASK_PORT", "5000"))
    FLASK_DEBUG = os.getenv("FLASK_DEBUG", "0") == "1"

    RAW_DATA_DIR = BASE_DIR / os.getenv("RAW_DATA_DIR", "data/raw")
    EXTRACTED_DATA_DIR = BASE_DIR / os.getenv("EXTRACTED_DATA_DIR", "data/extracted")
    PROCESSED_DATA_DIR = BASE_DIR / os.getenv("PROCESSED_DATA_DIR", "processed")
