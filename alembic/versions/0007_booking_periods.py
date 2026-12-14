"""Derive booking intervals from the teaching period and protect used periods.

Revision ID: 0007
Revises: 0006
"""

from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def _protect_periods(*, include_bookings: bool) -> None:
    usage = "EXISTS (SELECT 1 FROM scheduled_lesson WHERE period_id = OLD.id)"
    if include_bookings:
        usage += " OR EXISTS (SELECT 1 FROM booking WHERE period_id = OLD.id)"
    op.execute(f"""
        CREATE OR REPLACE FUNCTION protect_used_teaching_period() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            IF (OLD.start_time, OLD.end_time) IS DISTINCT FROM (NEW.start_time, NEW.end_time)
                AND ({usage}) THEN
                RAISE EXCEPTION 'Cannot change the times of a period in use'
                    USING ERRCODE = '23514', CONSTRAINT = 'ck_teaching_period_in_use';
            END IF;
            RETURN NEW;
        END;
        $$
    """)


def _booking_room_trigger(columns: str) -> None:
    op.execute("DROP TRIGGER booking_room_check ON booking")
    op.execute(f"""
        CREATE TRIGGER booking_room_check
        BEFORE INSERT OR UPDATE OF {columns}
        ON booking FOR EACH ROW EXECUTE FUNCTION check_booking_room()
    """)


def upgrade() -> None:
    op.create_index("ix_booking_period", "booking", ["period_id"])
    op.execute("""
        UPDATE booking
        SET starts_at = (booking.date + period.start_time) AT TIME ZONE 'Asia/Tomsk',
            ends_at = (booking.date + period.end_time) AT TIME ZONE 'Asia/Tomsk'
        FROM teaching_period_template AS period
        WHERE booking.period_id = period.id
    """)
    op.execute("""
        CREATE FUNCTION set_booking_times() RETURNS trigger
        LANGUAGE plpgsql AS $$
        DECLARE period_row teaching_period_template%ROWTYPE;
        BEGIN
            SELECT * INTO period_row FROM teaching_period_template
                WHERE id = NEW.period_id FOR SHARE;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'Unknown teaching period'
                    USING ERRCODE = '23503', CONSTRAINT = 'booking_period_id_fkey';
            END IF;
            NEW.starts_at := (NEW.date + period_row.start_time) AT TIME ZONE 'Asia/Tomsk';
            NEW.ends_at := (NEW.date + period_row.end_time) AT TIME ZONE 'Asia/Tomsk';
            IF NEW.status = 'active' AND NEW.starts_at <= clock_timestamp() THEN
                IF TG_OP = 'INSERT' OR OLD.status <> 'active'
                    OR (OLD.room_id, OLD.date, OLD.period_id)
                        IS DISTINCT FROM (NEW.room_id, NEW.date, NEW.period_id) THEN
                    RAISE EXCEPTION 'Booking period has already started'
                        USING ERRCODE = '23514', CONSTRAINT = 'ck_booking_future_period';
                END IF;
            END IF;
            RETURN NEW;
        END;
        $$
    """)
    op.execute("""
        CREATE TRIGGER booking_period_times
        BEFORE INSERT OR UPDATE OF room_id, date, period_id, starts_at, ends_at, status
        ON booking FOR EACH ROW EXECUTE FUNCTION set_booking_times()
    """)
    # Триггеры одного вида срабатывают по имени: сначала период, затем вместимость.
    _booking_room_trigger("room_id, date, period_id, participants, starts_at, status")
    _protect_periods(include_bookings=True)


def downgrade() -> None:
    _protect_periods(include_bookings=False)
    _booking_room_trigger("room_id, participants, starts_at, status")
    op.execute("DROP TRIGGER booking_period_times ON booking")
    op.execute("DROP FUNCTION set_booking_times()")
    op.drop_index("ix_booking_period", table_name="booking")
