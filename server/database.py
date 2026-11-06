import os
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, declarative_base

# Uses SQLite for local zero-dependency offline setup, easily swapped for PostgreSQL
# e.g., DATABASE_URL = "postgresql://user:password@localhost/literacy"
DATABASE_URL = os.environ.get("DATABASE_URL", "sqlite:///./literacy.db")

connect_args = (
    {"check_same_thread": False, "timeout": 30}
    if DATABASE_URL.startswith("sqlite")
    else {}
)

engine = create_engine(
    DATABASE_URL,
    connect_args=connect_args,
    pool_pre_ping=True,
)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
