"""Use one exclusion constraint for lessons and active bookings.

Revision ID: 0008
Revises: 0007
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None

SOURCES = {"lesson": "scheduled_lesson", "booking": "booking"}


def upgrade() -> None:
    op.create_index("ix_booking_date", "booking", ["date"])
    op.create_table(
        "room_occupancy",
        sa.Column("kind", sa.String(16), primary_key=True),
        sa.Column("source_id", sa.UUID(), primary_key=True),
        sa.Column("room_id", sa.UUID(), sa.ForeignKey("room.id"), nullable=False),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        postgresql.ExcludeConstraint(
            ("room_id", "="),
            (sa.text("tstzrange(starts_at, ends_at, '[)')"), "&&"),
            name="ex_room_occupancy_overlap",
            using="gist",
        ),
    )
    op.execute("""
        CREATE FUNCTION sync_room_occupancy() RETURNS trigger
        LANGUAGE plpgsql AS $$
        DECLARE source_kind text := TG_ARGV[0];
        BEGIN
            IF TG_OP = 'TRUNCATE' THEN
                DELETE FROM room_occupancy WHERE kind = source_kind;
                RETURN NULL;
            END IF;
            IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND NEW.id <> OLD.id) THEN
                DELETE FROM room_occupancy WHERE kind = source_kind AND source_id = OLD.id;
            END IF;
            IF TG_OP = 'DELETE' THEN
                RETURN NULL;
            END IF;
            IF source_kind = 'booking' THEN
                IF NEW.status = 'cancelled' THEN
                    DELETE FROM room_occupancy WHERE kind = source_kind AND source_id = NEW.id;
                    RETURN NULL;
                END IF;
            END IF;
            INSERT INTO room_occupancy(kind, source_id, room_id, starts_at, ends_at)
                VALUES (source_kind, NEW.id, NEW.room_id, NEW.starts_at, NEW.ends_at)
            ON CONFLICT (kind, source_id) DO UPDATE
                SET room_id = EXCLUDED.room_id,
                    starts_at = EXCLUDED.starts_at,
                    ends_at = EXCLUDED.ends_at;
            RETURN NULL;
        END;
        $$
    """)
    # Hold write locks on both sources before copying existing intervals.
    op.execute("LOCK TABLE scheduled_lesson, booking IN SHARE ROW EXCLUSIVE MODE")
    for kind, table in SOURCES.items():
        columns = "id, room_id, date, period_id, starts_at, ends_at"
        if kind == "booking":
            columns += ", status"
        op.execute(f"""
            CREATE TRIGGER {table}_sync_occupancy
            AFTER INSERT OR UPDATE OF {columns} OR DELETE ON {table}
            FOR EACH ROW EXECUTE FUNCTION sync_room_occupancy('{kind}')
        """)
        op.execute(f"""
            CREATE TRIGGER {table}_truncate_occupancy
            AFTER TRUNCATE ON {table}
            FOR EACH STATEMENT EXECUTE FUNCTION sync_room_occupancy('{kind}')
        """)
    op.execute("""
        INSERT INTO room_occupancy(kind, source_id, room_id, starts_at, ends_at)
        SELECT 'lesson', id, room_id, starts_at, ends_at FROM scheduled_lesson
        UNION ALL
        SELECT 'booking', id, room_id, starts_at, ends_at FROM booking WHERE status = 'active'
    """)
    op.drop_constraint("ex_scheduled_lesson_overlap", "scheduled_lesson")


def downgrade() -> None:
    op.create_exclude_constraint(
        "ex_scheduled_lesson_overlap",
        "scheduled_lesson",
        ("room_id", "="),
        (sa.text("tstzrange(starts_at, ends_at, '[)')"), "&&"),
        using="gist",
    )
    for table in SOURCES.values():
        op.execute(f"DROP TRIGGER {table}_sync_occupancy ON {table}")
        op.execute(f"DROP TRIGGER {table}_truncate_occupancy ON {table}")
    op.execute("DROP FUNCTION sync_room_occupancy()")
    op.drop_table("room_occupancy")
    op.drop_index("ix_booking_date", table_name="booking")
