from os import environ
from pathlib import Path

from pydantic import AnyHttpUrl

from src.low.config.reader import ConfigReader
from src.low.creds.modules import DatabaseCreds, ModulesCreds, TokenCreds
from src.low.creds.reader import CredsReader


def load_settings(config_dir: Path) -> tuple[ConfigReader, CredsReader]:
    if environ.get("BOOKING_CONFIG_MODE") != "env":
        config = ConfigReader.load(config_dir / "config.json")
        return config, CredsReader.load(config_dir / config.general.creds)

    config = ConfigReader.load(Path("config/example/config.json"))
    origin = AnyHttpUrl(environ["BOOKING_PUBLIC_ORIGIN"])
    config.networking.frontend.origin = [origin]
    config.settings.ENVIRONMENT = "production"
    config.modules.database.server = environ["POSTGRES_HOST"]
    config.modules.database.db_name = environ["POSTGRES_DB"]
    config.modules.files.public_url = f"{str(origin).rstrip('/')}/public"

    creds = CredsReader(
        modules=ModulesCreds(
            database=DatabaseCreds(
                user=environ["POSTGRES_USER"], password=environ["POSTGRES_PASSWORD"]
            ),
            token=TokenCreds(secret_key=environ["BOOKING_JWT_SECRET"]),
        )
    )
    return config, creds
