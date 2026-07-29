"""Redis Streams consumer for auxel:events → mlplatform.events_raw.

Dev/manual only — not started by the Node monolith or default docker-compose.

Effectively-once:
  BEGIN
    INSERT event_id_registry ON CONFLICT DO NOTHING RETURNING
    if inserted: INSERT events_raw
  COMMIT
  XACK

Consumer group is created at '$' (forward-only). Historical data: bootstrap script.
"""

from __future__ import annotations

import asyncio
import json
import logging
from typing import Any, Mapping, Optional

import redis.asyncio as redis
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from mlplatform.etl.config import MlplatformConfig, load_config
from mlplatform.etl.envelope import (
    EnvelopeMappingError,
    envelope_to_events_raw_row,
    is_known_event_type,
    parse_stream_json_field,
)

logger = logging.getLogger(__name__)


class EventConsumer:
    def __init__(self, config: Optional[MlplatformConfig] = None):
        self.config = config or load_config()
        self.engine = create_async_engine(
            self.config.async_database_url, pool_size=5, max_overflow=10
        )
        self.session_factory = async_sessionmaker(
            self.engine, expire_on_commit=False, class_=AsyncSession
        )
        self.redis = redis.from_url(self.config.redis_url, decode_responses=True)

    async def ensure_group(self) -> None:
        try:
            # '$' = tip only; first deploy does NOT replay Redis history.
            await self.redis.xgroup_create(
                self.config.stream_name,
                self.config.stream_group,
                id="$",
                mkstream=True,
            )
            logger.info(
                "Created consumer group %s at $ on %s",
                self.config.stream_group,
                self.config.stream_name,
            )
        except redis.ResponseError as exc:
            if "BUSYGROUP" not in str(exc):
                raise

    async def start(self) -> None:
        await self.ensure_group()
        logger.info(
            "Event consumer started stream=%s group=%s",
            self.config.stream_name,
            self.config.stream_group,
        )
        while True:
            try:
                messages = await self.redis.xreadgroup(
                    groupname=self.config.stream_group,
                    consumername=self.config.consumer_name,
                    streams={self.config.stream_name: ">"},
                    count=self.config.batch_size,
                    block=5000,
                )
                if not messages:
                    continue
                for _stream, stream_messages in messages:
                    for message_id, data in stream_messages:
                        await self._process_message(message_id, data)
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("Consumer loop error")
                await asyncio.sleep(5)

    async def _process_message(self, message_id: str, data: Mapping[str, Any]) -> None:
        try:
            envelope = parse_stream_json_field(data)
            row = envelope_to_events_raw_row(envelope, source_offset=message_id)
            if not is_known_event_type(row["event_type"]):
                logger.warning(
                    "Unknown event type %s (event_id=%s); storing and ACKing",
                    row["event_type"],
                    row["event_id"],
                )
            await self._store_event(row)
            await self.redis.xack(
                self.config.stream_name, self.config.stream_group, message_id
            )
        except EnvelopeMappingError:
            logger.warning(
                "Poison or invalid stream entry %s; ACKing to avoid PEL growth",
                message_id,
                exc_info=True,
            )
            await self.redis.xack(
                self.config.stream_name, self.config.stream_group, message_id
            )
        except Exception:
            logger.exception("Failed to process %s", message_id)
            # Leave unacked for retry / later DLQ.

    async def _store_event(self, row: dict[str, Any]) -> bool:
        """Insert registry+warehouse in one transaction. Returns True if newly stored."""
        async with self.session_factory() as session:
            async with session.begin():
                result = await session.execute(
                    text(
                        """
                        INSERT INTO mlplatform.event_id_registry (event_id, event_timestamp)
                        VALUES (:event_id, :event_timestamp)
                        ON CONFLICT (event_id) DO NOTHING
                        RETURNING event_id
                        """
                    ),
                    {
                        "event_id": row["event_id"],
                        "event_timestamp": row["event_timestamp"],
                    },
                )
                inserted = result.first() is not None
                if not inserted:
                    return False

                await session.execute(
                    text(
                        """
                        INSERT INTO mlplatform.events_raw (
                            event_id, event_type, entity_type, entity_id,
                            event_timestamp, payload, metadata,
                            source_partition, source_offset, dedup_key, processed
                        ) VALUES (
                            :event_id, :event_type, :entity_type, :entity_id,
                            :event_timestamp, CAST(:payload AS jsonb), CAST(:metadata AS jsonb),
                            :source_partition, :source_offset, :dedup_key, FALSE
                        )
                        ON CONFLICT (event_id, event_timestamp) DO NOTHING
                        """
                    ),
                    {
                        "event_id": row["event_id"],
                        "event_type": row["event_type"],
                        "entity_type": row["entity_type"],
                        "entity_id": row["entity_id"],
                        "event_timestamp": row["event_timestamp"],
                        "payload": json.dumps(row["payload"]),
                        "metadata": json.dumps(row.get("metadata") or {}),
                        "source_partition": row.get("source_partition"),
                        "source_offset": row.get("source_offset"),
                        "dedup_key": row.get("dedup_key"),
                    },
                )

                # Best-effort audit (not correctness).
                if row.get("dedup_key"):
                    await session.execute(
                        text(
                            """
                            INSERT INTO mlplatform.event_dedup_log (dedup_key, event_id)
                            VALUES (:k, :e)
                            ON CONFLICT (dedup_key) DO UPDATE
                            SET last_seen_at = NOW(),
                                occurrence_count = mlplatform.event_dedup_log.occurrence_count + 1
                            """
                        ),
                        {"k": row["dedup_key"], "e": row["event_id"]},
                    )
                return True

    async def close(self) -> None:
        await self.redis.aclose()
        await self.engine.dispose()


async def _amain() -> None:
    logging.basicConfig(level=logging.INFO)
    consumer = EventConsumer()
    try:
        await consumer.start()
    finally:
        await consumer.close()


def main() -> None:
    asyncio.run(_amain())


if __name__ == "__main__":
    main()
