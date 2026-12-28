export interface Vessel {
  id: string;
  name: string;
  type: string;
  capacity_tonnes: number;
  min_speed_knots: number;
  max_speed_knots: number;
  engine_power_kw: number;
  fuel_options: string[];
  design_draft_m: number;
  imo?: string;
  charter_hire_usd_day?: number;
  aux_fuel_tonnes_day?: number;
  is_custom?: boolean;
}

export interface CustomVesselCreateRequest {
  id?: string;
  name: string;
  type: string;
  imo?: string;
  capacity_tonnes: number;
  min_speed_knots: number;
  max_speed_knots: number;
  engine_power_kw: number;
  fuel_options: string[];
  design_draft_m: number;
  charter_hire_usd_day: number;
  aux_fuel_tonnes_day: number;
}
