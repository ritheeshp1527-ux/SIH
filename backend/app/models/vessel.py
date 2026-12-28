from typing import List, Optional
from pydantic import BaseModel, Field, model_validator

class Vessel(BaseModel):
    """
    Vessel specifications for fleet intelligence and propulsion calculations.
    All physical units are explicitly declared.
    """
    id: str = Field(..., description="Unique vessel IMO or identifier", examples=["IMO-9811000"])
    name: str = Field(..., description="Vessel display name", examples=["Pacific Voyager"])
    type: str = Field(..., description="Vessel category: Container, Bulk Carrier, Tanker", examples=["Container"])
    capacity_tonnes: float = Field(..., gt=0, description="Deadweight (DWT) cargo capacity in metric tons", examples=[65000.0])
    min_speed_knots: float = Field(..., gt=0, description="Minimum safe eco-steaming speed in knots", examples=[10.0])
    max_speed_knots: float = Field(..., gt=0, description="Maximum operational speed in knots", examples=[22.0])
    engine_power_kw: float = Field(default=25000.0, gt=0, description="Installed main engine shaft power in kilowatts (kW)", examples=[25000.0])
    fuel_options: List[str] = Field(..., description="Compatible bunker fuel identifiers", examples=[["VLSFO", "LNG"]])
    design_draft_m: float = Field(default=14.5, gt=0, description="Design summer draft in meters (m)", examples=[14.5])
    imo: Optional[str] = Field(default=None, description="International Maritime Organization 7-digit identifier", examples=["IMO 9811002"])
    charter_hire_usd_day: float = Field(default=25000.0, ge=0, description="Daily vessel charter hire / operating expenditure rate (USD/day)", examples=[25000.0])
    aux_fuel_tonnes_day: float = Field(default=3.0, ge=0, description="Baseline auxiliary engine & boiler fuel consumption (metric tons/day)", examples=[3.0])
    is_custom: bool = Field(default=False, description="True if registered by a user/client rather than built-in reference fleet")

    @property
    def hourly_hire_rate(self) -> float:
        """Charter hire rate converted to USD per hour ($/hr)."""
        return self.charter_hire_usd_day / 24.0

    @property
    def hourly_aux_fuel(self) -> float:
        """Auxiliary and hotel boiler load converted to metric tons per hour (MT/hr)."""
        return self.aux_fuel_tonnes_day / 24.0

    # Backward compatibility properties for Phase 0 aliases
    @property
    def capacity(self) -> float:
        return self.capacity_tonnes

    @property
    def min_speed(self) -> float:
        return self.min_speed_knots

    @property
    def max_speed(self) -> float:
        return self.max_speed_knots

    @property
    def design_draft(self) -> float:
        return self.design_draft_m

    @model_validator(mode="before")
    @classmethod
    def handle_phase0_aliases(cls, data: dict):
        if isinstance(data, dict):
            if "capacity" in data and "capacity_tonnes" not in data:
                data["capacity_tonnes"] = data["capacity"]
            if "min_speed" in data and "min_speed_knots" not in data:
                data["min_speed_knots"] = data["min_speed"]
            if "max_speed" in data and "max_speed_knots" not in data:
                data["max_speed_knots"] = data["max_speed"]
            if "design_draft" in data and "design_draft_m" not in data:
                data["design_draft_m"] = data["design_draft"]
            if "imo" not in data or not data["imo"]:
                imo_map = {
                    "VES-001": "IMO 9811002",
                    "VES-002": "IMO 9452381",
                    "VES-003": "IMO 9387410",
                    "VES-004": "IMO 9621980",
                    "VES-005": "IMO 9700142",
                    "VES-006": "IMO 9548123",
                }
                v_id = data.get("id", "")
                if v_id in imo_map:
                    data["imo"] = imo_map[v_id]
            hire_map = {
                "VES-001": 45000.0,
                "VES-002": 20000.0,
                "VES-003": 30000.0,
                "VES-004": 55000.0,
                "VES-005": 22000.0,
                "VES-006": 14000.0,
            }
            aux_map = {
                "VES-001": 4.5,
                "VES-002": 2.5,
                "VES-003": 3.0,
                "VES-004": 4.0,
                "VES-005": 2.5,
                "VES-006": 2.0,
            }
            v_id = data.get("id", "")
            if "charter_hire_usd_day" not in data or not data["charter_hire_usd_day"]:
                if v_id in hire_map:
                    data["charter_hire_usd_day"] = hire_map[v_id]
            if "aux_fuel_tonnes_day" not in data or not data["aux_fuel_tonnes_day"]:
                if v_id in aux_map:
                    data["aux_fuel_tonnes_day"] = aux_map[v_id]
        return data


class CustomVesselCreateRequest(BaseModel):
    """
    Request payload for onboarding any custom ship into the active optimization fleet.
    """
    id: Optional[str] = Field(default=None, description="Optional custom vessel ID; auto-generated if omitted")
    name: str = Field(..., min_length=2, max_length=100, description="Vessel display name")
    type: str = Field(default="Commercial Cargo Vessel", min_length=2, max_length=100, description="Vessel class or type")
    imo: Optional[str] = Field(default=None, description="Optional IMO registry number (e.g. 'IMO 9876543')")
    capacity_tonnes: float = Field(..., gt=0, description="Deadweight (DWT) cargo capacity in metric tons")
    min_speed_knots: float = Field(..., gt=0, le=40, description="Minimum eco-steaming speed in knots")
    max_speed_knots: float = Field(..., gt=0, le=45, description="Maximum operational speed in knots")
    engine_power_kw: float = Field(default=25000.0, gt=0, description="Installed main engine power in kW")
    fuel_options: List[str] = Field(..., min_length=1, description="Compatible bunker fuel IDs (e.g. ['VLSFO', 'MGO', 'LNG'])")
    design_draft_m: float = Field(default=13.5, gt=0, le=35, description="Design summer draft in meters")
    charter_hire_usd_day: float = Field(default=28000.0, ge=0, description="Daily charter hire / OPEX rate in USD/day")
    aux_fuel_tonnes_day: float = Field(default=3.0, ge=0, description="Auxiliary generator & boiler load in MT/day")

    @model_validator(mode="after")
    def validate_speed_envelope(self):
        if self.max_speed_knots <= self.min_speed_knots:
            raise ValueError("max_speed_knots must be strictly greater than min_speed_knots.")
        return self

