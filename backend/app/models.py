from __future__ import annotations

from typing import Literal, Optional
from pydantic import BaseModel, Field


TimeRange = Literal["1h", "24h", "7d", "30d"]
ResourceType = Literal[
    "Web Server",
    "Application Server",
    "Database Server",
    "Storage Instance",
    "Virtual Machine",
]
SeverityLevel = Literal["Critical", "Warning", "Healthy"]


class ResourceCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=64)
    resource_type: ResourceType
    region: str = Field(default="us-east-1", min_length=2, max_length=32)
    cpu_cores: int = Field(default=8, ge=1, le=128)
    memory_total_gb: float = Field(default=32.0, ge=1.0, le=2048.0)
    storage_total_gb: float = Field(default=500.0, ge=10.0, le=50000.0)
    bandwidth_capacity_mbps: float = Field(default=2500.0, ge=100.0, le=100000.0)


class ResourceUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=64)
    availability_state: Optional[Literal["Active", "Inactive"]] = None
    cpu_usage: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    memory_usage: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    storage_usage: Optional[float] = Field(default=None, ge=0.0, le=100.0)


class SettingsPayload(BaseModel):
    cpu_threshold: float = Field(..., ge=10.0, le=100.0)
    memory_threshold: float = Field(..., ge=10.0, le=100.0)
    storage_threshold: float = Field(..., ge=10.0, le=100.0)
    network_threshold_mbps: float = Field(..., ge=50.0, le=50000.0)
    refresh_interval_sec: int = Field(..., ge=2, le=300)
    provider_mode: Literal["simulated", "aws_cloudwatch", "azure_monitor", "gcp_monitoring"] = "simulated"
    auto_alerts_enabled: bool = True


class SimulateSpikeRequest(BaseModel):
    resource_id: Optional[str] = None
    target_metric: Literal["cpu", "memory", "storage", "network", "outage", "recover"] = "cpu"
