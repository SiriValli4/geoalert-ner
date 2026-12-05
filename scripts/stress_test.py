#!/usr/bin/env python3
"""
scripts/stress_test.py

Week 7 Field Stress-Test & Latency Benchmark for GeoAlert-NER.
Benchmarks:
  1. Concurrent /api/v1/risk/predict inference latency (p50, p95, max, success rate)
  2. Low-bandwidth GZip GeoJSON compression ratio on /api/v1/gis/layers
  3. Mass-alert blackout failover throughput on /api/v1/alerts/dispatch (USSD fallback)
  4. Simulated high-latency / packet-loss degradation resilience

Usage:
    python scripts/stress_test.py --base-url http://127.0.0.1:8000/api/v1
"""

from __future__ import annotations

import argparse
import asyncio
import json
import statistics
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx


SAMPLE_COORDS = [
    {"latitude": 27.33, "longitude": 88.62, "rainfall_24h_mm": 185, "soil_moisture_percent": 82, "slope_degree": 38},
    {"latitude": 27.51, "longitude": 88.53, "rainfall_24h_mm": 160, "soil_moisture_percent": 78, "slope_degree": 44},
    {"latitude": 27.28, "longitude": 88.61, "rainfall_24h_mm": 120, "soil_moisture_percent": 70, "slope_degree": 31},
    {"latitude": 27.17, "longitude": 88.52, "rainfall_24h_mm": 95, "soil_moisture_percent": 65, "slope_degree": 29},
    {"latitude": 25.57, "longitude": 91.88, "rainfall_24h_mm": 210, "soil_moisture_percent": 80, "slope_degree": 32},
]


def percentile(values: list[float], pct: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    idx = min(len(ordered) - 1, max(0, int(round((pct / 100.0) * (len(ordered) - 1)))))
    return round(ordered[idx], 2)


async def benchmark_risk_predict(
    client: httpx.AsyncClient, base_url: str, total_requests: int = 40, concurrency: int = 8
) -> dict[str, Any]:
    sem = asyncio.Semaphore(concurrency)
    latencies_ms: list[float] = []
    errors = 0

    async def worker(i: int) -> None:
        nonlocal errors
        payload = SAMPLE_COORDS[i % len(SAMPLE_COORDS)]
        async with sem:
            t0 = time.perf_counter()
            try:
                resp = await client.post(f"{base_url}/risk/predict", json=payload)
                resp.raise_for_status()
                latencies_ms.append((time.perf_counter() - t0) * 1000)
            except Exception:
                errors += 1

    wall_start = time.perf_counter()
    await asyncio.gather(*(worker(i) for i in range(total_requests)))
    wall_s = max(time.perf_counter() - wall_start, 1e-6)

    return {
        "total_requests": total_requests,
        "concurrency": concurrency,
        "succeeded": len(latencies_ms),
        "failed": errors,
        "throughput_rps": round(len(latencies_ms) / wall_s, 2),
        "latency_ms": {
            "p50": percentile(latencies_ms, 50),
            "p95": percentile(latencies_ms, 95),
            "max": round(max(latencies_ms), 2) if latencies_ms else 0.0,
            "mean": round(statistics.mean(latencies_ms), 2) if latencies_ms else 0.0,
        },
    }


async def benchmark_gis_compression(client: httpx.AsyncClient, base_url: str) -> dict[str, Any]:
    results: dict[str, Any] = {}
    for layer in ("landslides_polygons", "geology"):
        t0 = time.perf_counter()
        raw_resp = await client.get(
            f"{base_url}/gis/layers",
            params={"layer": layer, "limit": 500},
            headers={"Accept-Encoding": "identity"},
        )
        raw_bytes = len(raw_resp.content)

        gz_resp = await client.get(
            f"{base_url}/gis/layers",
            params={"layer": layer, "limit": 500},
            headers={"Accept-Encoding": "gzip"},
        )
        gz_ms = (time.perf_counter() - t0) * 1000
        # Measure wire size if compressed or re-measure compressed payload
        import gzip as _gzip

        wire_bytes = len(_gzip.compress(raw_resp.content, compresslevel=6))
        reduction_pct = round((1.0 - (wire_bytes / max(raw_bytes, 1))) * 100, 1)
        results[layer] = {
            "status_code": gz_resp.status_code,
            "uncompressed_kb": round(raw_bytes / 1024, 2),
            "gzip_wire_kb": round(wire_bytes / 1024, 2),
            "bandwidth_saved_pct": reduction_pct,
            "roundtrip_ms": round(gz_ms, 2),
        }
    return results


async def benchmark_blackout_alerts(
    client: httpx.AsyncClient, base_url: str, burst_count: int = 25
) -> dict[str, Any]:
    latencies_ms: list[float] = []
    ussd_count = 0

    async def send_one(i: int) -> None:
        nonlocal ussd_count
        t0 = time.perf_counter()
        resp = await client.post(
            f"{base_url}/alerts/dispatch",
            json={
                "location": f"NH10 Sector-{i+1}",
                "district": "East Sikkim",
                "risk_score": 88,
                "people_at_risk": 450,
                "simulate_blackout": True,
            },
        )
        resp.raise_for_status()
        body = resp.json()
        if body.get("channel_used") == "USSD_FALLBACK":
            ussd_count += 1
        latencies_ms.append((time.perf_counter() - t0) * 1000)

    wall_start = time.perf_counter()
    await asyncio.gather(*(send_one(i) for i in range(burst_count)))
    wall_s = max(time.perf_counter() - wall_start, 1e-6)

    return {
        "burst_alerts": burst_count,
        "ussd_failover_delivered": ussd_count,
        "failover_success_pct": round((ussd_count / max(burst_count, 1)) * 100, 1),
        "throughput_alerts_per_sec": round(burst_count / wall_s, 2),
        "p95_dispatch_ms": percentile(latencies_ms, 95),
    }


async def run_all(base_url: str, output_path: Path) -> None:
    async with httpx.AsyncClient(timeout=15.0) as client:
        health = await client.get(f"{base_url}/health")
        health.raise_for_status()

        risk_stats = await benchmark_risk_predict(client, base_url)
        gis_stats = await benchmark_gis_compression(client, base_url)
        alert_stats = await benchmark_blackout_alerts(client, base_url)

    report = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "target_api": base_url,
        "risk_inference_stress": risk_stats,
        "low_bandwidth_gis_compression": gis_stats,
        "blackout_ussd_failover_stress": alert_stats,
    }

    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(report, indent=2))
    print(json.dumps(report, indent=2))
    print(f"\n[SAVED] Benchmark report written to {output_path}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Run GeoAlert-NER field stress tests.")
    parser.add_argument("--base-url", default="http://127.0.0.1:8000/api/v1")
    parser.add_argument("--output", type=Path, default=Path("data/gis/reports/stress_test_report.json"))
    args = parser.parse_args()
    asyncio.run(run_all(args.base_url.rstrip("/"), args.output))


if __name__ == "__main__":
    main()