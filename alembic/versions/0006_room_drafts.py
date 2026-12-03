"""Persist publication state and protect room capacity against bookings.

Revision ID: 0006
Revises: 0005
"""

from alembic import op
import sqlalchemy as sa

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "room",
        sa.Column("status", sa.String(16), nullable=False, server_default="published"),
    )
    op.alter_column("room", "status", server_default="draft")
    op.alter_column("room", "floor", nullable=True)
    op.alter_column("room", "capacity", nullable=True)
    op.create_check_constraint(
        "ck_room_status", "room", "status IN ('draft', 'published')"
    )
    op.create_check_constraint(
        "ck_room_publication_fields",
        "room",
        "status <> 'published' OR (floor IS NOT NULL AND capacity IS NOT NULL)",
    )

    # Общее хранилище для проверки вместимости; API броней добавляется в BE-07.
    op.create_table(
        "booking",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("owner_id", sa.UUID(), sa.ForeignKey("user.id"), nullable=False),
        sa.Column("room_id", sa.UUID(), sa.ForeignKey("room.id"), nullable=False),
        sa.Column(
            "period_id",
            sa.UUID(),
            sa.ForeignKey("teaching_period_template.id"),
            nullable=False,
        ),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("participants", sa.Integer(), nullable=False),
        sa.Column("comment", sa.String(1000), nullable=True),
        sa.Column("status", sa.String(16), nullable=False, server_default="active"),
        sa.CheckConstraint(
            "status IN ('active', 'cancelled')", name="ck_booking_status"
        ),
        sa.CheckConstraint(
            "participants BETWEEN 1 AND 1000", name="ck_booking_participants"
        ),
        sa.CheckConstraint("starts_at < ends_at", name="ck_booking_times"),
    )
    op.create_index(
        "ix_booking_room_active_start",
        "booking",
        ["room_id", "starts_at"],
        postgresql_where=sa.text("status = 'active'"),
    )
    # Обе операции сериализуются на строке аудитории. FOR SHARE конфликтует
    # с уменьшением вместимости, но не мешает создавать разные брони одновременно.
    op.execute("""
        CREATE FUNCTION check_booking_room() RETURNS trigger
        LANGUAGE plpgsql AS $$
        DECLARE target room%ROWTYPE;
        BEGIN
            SELECT * INTO target FROM room WHERE id = NEW.room_id FOR SHARE;
            IF NOT FOUND THEN
                RETURN NEW; -- отсутствующую аудиторию отклонит внешний ключ
            END IF;
            IF target.status <> 'published' THEN
                RAISE EXCEPTION 'Cannot book an unpublished room'
                    USING ERRCODE = '23514', CONSTRAINT = 'ck_booking_room_published';
            END IF;
            IF NEW.status = 'active' AND NEW.starts_at > clock_timestamp()
                AND NEW.participants > target.capacity THEN
                RAISE EXCEPTION 'Booking exceeds room capacity'
                    USING ERRCODE = '23514', CONSTRAINT = 'ck_booking_room_capacity';
            END IF;
            RETURN NEW;
        END;
        $$
    """)
    op.execute("""
        CREATE TRIGGER booking_room_check
        BEFORE INSERT OR UPDATE OF room_id, participants, starts_at, status
        ON booking FOR EACH ROW EXECUTE FUNCTION check_booking_room()
    """)
    op.execute("""
        CREATE FUNCTION check_room_booking_capacity() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            IF EXISTS (
                SELECT 1 FROM booking
                WHERE room_id = OLD.id AND status = 'active'
                    AND starts_at > clock_timestamp() AND participants > NEW.capacity
            ) THEN
                RAISE EXCEPTION 'Future booking exceeds new room capacity'
                    USING ERRCODE = '23514', CONSTRAINT = 'ck_room_booking_capacity';
            END IF;
            RETURN NEW;
        END;
        $$
    """)
    op.execute("""
        CREATE TRIGGER room_booking_capacity_check
        BEFORE UPDATE OF capacity ON room
        FOR EACH ROW
        WHEN (OLD.status = 'published' AND NEW.capacity < OLD.capacity)
        EXECUTE FUNCTION check_room_booking_capacity()
    """)


def downgrade() -> None:
    op.execute("""
        DO $$
        BEGIN
            LOCK TABLE room, booking IN ACCESS EXCLUSIVE MODE;
            IF EXISTS (SELECT 1 FROM room WHERE status = 'draft')
                OR EXISTS (SELECT 1 FROM booking) THEN
                RAISE EXCEPTION 'Cannot downgrade with saved drafts or bookings';
            END IF;
        END;
        $$
    """)
    op.execute("DROP TRIGGER room_booking_capacity_check ON room")
    op.execute("DROP FUNCTION check_room_booking_capacity()")
    op.drop_table("booking")
    op.execute("DROP FUNCTION check_booking_room()")
    op.drop_constraint("ck_room_publication_fields", "room", type_="check")
    op.drop_constraint("ck_room_status", "room", type_="check")
    op.alter_column("room", "capacity", nullable=False)
    op.alter_column("room", "floor", nullable=False)
    op.drop_column("room", "status")
