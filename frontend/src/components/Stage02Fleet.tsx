import React, { useEffect, useState } from 'react';
import { fetchVessels, createCustomVessel, deleteCustomVessel } from '../services/api';
import { Vessel, CustomVesselCreateRequest } from '../types';
import { VoyageFormValues } from './Stage01Voyage';

export interface Stage02FleetProps {
  voyageConfig: VoyageFormValues;
  selectedVesselIds: string[];
  onSelectionChange: (vesselIds: string[]) => void;
  onValidContinue: () => void;
  onPrevious: () => void;
  skipAnimation?: boolean;
}

const DEFAULT_VESSELS: Vessel[] = [
  {
    id: 'VES-001',
    name: 'Poseidon Leader',
    type: 'Ultra Large Container Vessel (ULCV)',
    capacity_tonnes: 120000.0,
    min_speed_knots: 10.0,
    max_speed_knots: 22.0,
    engine_power_kw: 45000.0,
    fuel_options: ['HFO', 'MDO', 'LNG', 'METHANOL'],
    design_draft_m: 15.5,
    imo: 'IMO 9811002',
  },
  {
    id: 'VES-002',
    name: 'Green Horizon',
    type: 'Post-Panamax Bulk Carrier',
    capacity_tonnes: 82000.0,
    min_speed_knots: 9.0,
    max_speed_knots: 18.0,
    engine_power_kw: 22000.0,
    fuel_options: ['HFO', 'MDO', 'LNG', 'AMMONIA'],
    design_draft_m: 14.0,
    imo: 'IMO 9452381',
  },
  {
    id: 'VES-003',
    name: 'Oceanic Pioneer',
    type: 'Aframax Product Tanker',
    capacity_tonnes: 115000.0,
    min_speed_knots: 9.5,
    max_speed_knots: 16.5,
    engine_power_kw: 18500.0,
    fuel_options: ['HFO', 'MDO', 'LNG'],
    design_draft_m: 14.8,
    imo: 'IMO 9387410',
  },
  {
    id: 'VES-004',
    name: 'Proto Gas Carrier (Ref Profile)',
    type: 'LNG Carrier (Q-Flex Class)',
    capacity_tonnes: 95000.0,
    min_speed_knots: 11.0,
    max_speed_knots: 20.0,
    engine_power_kw: 32000.0,
    fuel_options: ['LNG', 'MDO'],
    design_draft_m: 12.5,
    imo: 'IMO 9621980',
  },
  {
    id: 'VES-005',
    name: 'Proto Ro-Ro Voyager (Ref Profile)',
    type: 'Pure Car & Truck Carrier / Ro-Ro',
    capacity_tonnes: 25000.0,
    min_speed_knots: 10.0,
    max_speed_knots: 19.0,
    engine_power_kw: 15000.0,
    fuel_options: ['MDO', 'HFO'],
    design_draft_m: 9.5,
    imo: 'IMO 9700142',
  },
  {
    id: 'VES-006',
    name: 'Proto Feeder Express (Ref Profile)',
    type: 'Regional Feeder Container Vessel',
    capacity_tonnes: 35000.0,
    min_speed_knots: 10.0,
    max_speed_knots: 19.5,
    engine_power_kw: 18000.0,
    fuel_options: ['MDO', 'METHANOL'],
    design_draft_m: 11.0,
    imo: 'IMO 9548123',
  },
];

export const Stage02Fleet: React.FC<Stage02FleetProps> = ({
  voyageConfig,
  selectedVesselIds,
  onSelectionChange,
  onValidContinue,
  onPrevious,
  skipAnimation = false,
}) => {
  const [vessels, setVessels] = useState<Vessel[]>(DEFAULT_VESSELS);
  const [processingStatus, setProcessingStatus] = useState<string | null>(null);

  // Custom Ship Onboarding State (Any-Ship Feasibility)
  const [showAddForm, setShowAddForm] = useState<boolean>(false);
  const [isSubmittingVessel, setIsSubmittingVessel] = useState<boolean>(false);
  const [customVesselError, setCustomVesselError] = useState<string | null>(null);
  const [customName, setCustomName] = useState<string>('');
  const [customType, setCustomType] = useState<string>('Container Vessel');
  const [customImo, setCustomImo] = useState<string>('');
  const [customCapacity, setCustomCapacity] = useState<number>(75000);
  const [customMinSpeed, setCustomMinSpeed] = useState<number>(10.0);
  const [customMaxSpeed, setCustomMaxSpeed] = useState<number>(20.0);
  const [customPowerKw, setCustomPowerKw] = useState<number>(26000);
  const [customDraftM, setCustomDraftM] = useState<number>(13.5);
  const [customHireDay, setCustomHireDay] = useState<number>(30000);
  const [customAuxDay, setCustomAuxDay] = useState<number>(3.0);
  const [customFuels, setCustomFuels] = useState<string[]>(['MDO', 'VLSFO', 'LNG']);

  const ALL_SUPPORTED_FUELS = ['HFO', 'MDO', 'VLSFO', 'MGO', 'LNG', 'METHANOL', 'AMMONIA', 'BIO-B20'];

  const applyShipPreset = (preset: 'panamax' | 'tanker' | 'ulcv') => {
    if (preset === 'panamax') {
      setCustomName('MV Custom Panamax');
      setCustomType('Panamax Bulk Carrier');
      setCustomImo('IMO 9842105');
      setCustomCapacity(78000);
      setCustomMinSpeed(9.5);
      setCustomMaxSpeed(16.5);
      setCustomPowerKw(14500);
      setCustomDraftM(13.8);
      setCustomHireDay(19500);
      setCustomAuxDay(2.5);
      setCustomFuels(['MDO', 'VLSFO', 'HFO']);
    } else if (preset === 'tanker') {
      setCustomName('MT Custom MR Tanker');
      setCustomType('MR Product Tanker');
      setCustomImo('IMO 9791442');
      setCustomCapacity(50000);
      setCustomMinSpeed(10.0);
      setCustomMaxSpeed(16.0);
      setCustomPowerKw(12000);
      setCustomDraftM(12.2);
      setCustomHireDay(24000);
      setCustomAuxDay(2.8);
      setCustomFuels(['MDO', 'VLSFO']);
    } else {
      setCustomName('MV Custom Eco-Liner');
      setCustomType('Dual-Fuel Container Vessel');
      setCustomImo('IMO 9910588');
      setCustomCapacity(110000);
      setCustomMinSpeed(10.5);
      setCustomMaxSpeed(22.0);
      setCustomPowerKw(42000);
      setCustomDraftM(15.0);
      setCustomHireDay(44000);
      setCustomAuxDay(4.2);
      setCustomFuels(['MDO', 'VLSFO', 'LNG']);
    }
  };

  const handleToggleCustomFuel = (fuelId: string) => {
    setCustomFuels((prev) =>
      prev.includes(fuelId) ? prev.filter((f) => f !== fuelId) : [...prev, fuelId]
    );
  };

  const handleCreateCustomVessel = async (e: React.FormEvent) => {
    e.preventDefault();
    setCustomVesselError(null);
    if (!customName.trim()) {
      setCustomVesselError('Please enter a vessel name.');
      return;
    }
    if (customMaxSpeed <= customMinSpeed) {
      setCustomVesselError('Max speed must be greater than min speed.');
      return;
    }
    if (customFuels.length === 0) {
      setCustomVesselError('Select at least one compatible fuel.');
      return;
    }

    const payload: CustomVesselCreateRequest = {
      name: customName.trim(),
      type: customType.trim() || 'Commercial Cargo Vessel',
      imo: customImo.trim() || undefined,
      capacity_tonnes: Number(customCapacity),
      min_speed_knots: Number(customMinSpeed),
      max_speed_knots: Number(customMaxSpeed),
      engine_power_kw: Number(customPowerKw),
      design_draft_m: Number(customDraftM),
      charter_hire_usd_day: Number(customHireDay),
      aux_fuel_tonnes_day: Number(customAuxDay),
      fuel_options: customFuels,
    };

    setIsSubmittingVessel(true);
    try {
      let created: Vessel;
      try {
        created = await createCustomVessel(payload);
      } catch (apiErr: any) {
        // Offline / test fallback if backend API is unreachable
        created = {
          id: `VES-CUST-${Date.now().toString().slice(-5)}`,
          ...payload,
          is_custom: true,
        };
      }
      setVessels((prev) => [...prev, created]);
      if (created.capacity_tonnes >= voyageConfig.cargoWeight && !selectedVesselIds.includes(created.id)) {
        onSelectionChange([...selectedVesselIds, created.id]);
      }
      setProcessingStatus(`Onboarded custom ship "${created.name}" (${created.id}) into active fleet.`);
      setShowAddForm(false);
      setCustomName('');
      setCustomImo('');
    } catch (err: any) {
      setCustomVesselError(err.message || 'Failed to register custom vessel.');
    } finally {
      setIsSubmittingVessel(false);
    }
  };

  const handleDeleteCustomVessel = async (e: React.MouseEvent, vesselId: string) => {
    e.stopPropagation();
    try {
      await deleteCustomVessel(vesselId).catch(() => undefined);
      setVessels((prev) => prev.filter((v) => v.id !== vesselId));
      if (selectedVesselIds.includes(vesselId)) {
        onSelectionChange(selectedVesselIds.filter((id) => id !== vesselId));
      }
    } catch (err: any) {
      setCustomVesselError(err.message || 'Could not remove custom vessel.');
    }
  };

  useEffect(() => {
    let mounted = true;
    fetchVessels()
      .then((loaded) => {
        if (mounted && loaded && loaded.length > 0) {
          setVessels(loaded);
        }
      })
      .catch(() => {
        // Fallback to DEFAULT_VESSELS
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Format deadline date for read-only header
  const formattedDeadline = (() => {
    try {
      const d = new Date(voyageConfig.deadlineDate);
      return isNaN(d.getTime()) ? voyageConfig.deadlineDate : d.toLocaleDateString(undefined, {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZoneName: 'short'
      });
    } catch {
      return voyageConfig.deadlineDate;
    }
  })();

  // Format departure date for read-only header
  const formattedDeparture = (() => {
    try {
      const d = new Date(voyageConfig.departureDate);
      return isNaN(d.getTime()) ? voyageConfig.departureDate : d.toLocaleDateString(undefined, {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZoneName: 'short'
      });
    } catch {
      return voyageConfig.departureDate;
    }
  })();

  // Port label helper
  const formatPortName = (portId: string) => {
    if (portId === 'PORT-SG') return 'Singapore (PORT-SG)';
    if (portId === 'PORT-RTM') return 'Rotterdam (PORT-RTM)';
    if (portId === 'SGSIN') return 'Singapore (SGSIN)';
    if (portId === 'NLRTM') return 'Rotterdam (NLRTM)';
    if (portId === 'INBOM') return 'Mumbai (INBOM)';
    if (portId === 'AEDXB') return 'Dubai (AEDXB)';
    if (portId === 'USNYC') return 'New York (USNYC)';
    return portId;
  };

  // Check cargo compatibility
  const checkCompatibility = (vessel: Vessel) => {
    const isCompatible = vessel.capacity_tonnes >= voyageConfig.cargoWeight;
    const utilization = isCompatible && vessel.capacity_tonnes > 0
      ? ((voyageConfig.cargoWeight / vessel.capacity_tonnes) * 100).toFixed(1)
      : null;
    return { isCompatible, utilization };
  };

  const handleToggleVessel = (vessel: Vessel) => {
    const { isCompatible } = checkCompatibility(vessel);
    if (!isCompatible) return; // Incompatible vessels cannot be selected

    if (selectedVesselIds.includes(vessel.id)) {
      onSelectionChange(selectedVesselIds.filter((id) => id !== vessel.id));
    } else {
      onSelectionChange([...selectedVesselIds, vessel.id]);
    }
  };

  const handleUseDemoFleet = () => {
    // Select all vessels that have sufficient capacity for this voyage
    const compatibleIds = vessels
      .filter((v) => v.capacity_tonnes >= voyageConfig.cargoWeight)
      .map((v) => v.id);
    onSelectionChange(compatibleIds);
  };

  // Validation: at least one vessel selected, and all selected vessels must be cargo compatible
  const compatibleVessels = vessels.filter((v) => v.capacity_tonnes >= voyageConfig.cargoWeight);
  const allSelectedAreCompatible =
    selectedVesselIds.length > 0 &&
    selectedVesselIds.every((id) => {
      const v = vessels.find((item) => item.id === id);
      return v && v.capacity_tonnes >= voyageConfig.cargoWeight;
    });

  const canContinue = allSelectedAreCompatible && !processingStatus;

  const handleContinueClick = () => {
    if (!canContinue) return;

    if (skipAnimation) {
      onValidContinue();
      return;
    }

    setProcessingStatus('Evaluating vessel capacity and voyage constraints...');
    setTimeout(() => {
      setProcessingStatus('Fleet options ready.');
      setTimeout(() => {
        setProcessingStatus(null);
        onValidContinue();
      }, 300);
    }, 450);
  };

  return (
    <div className="stage-shell-card" style={{ maxWidth: '980px', margin: '0 auto 2.5rem' }}>
      {/* Stage Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1.25rem', marginBottom: '1.5rem' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', marginBottom: '0.4rem' }}>
            <span className="badge badge-cyan" style={{ fontSize: '0.75rem' }}>
              Stage 02
            </span>
            <span className="badge badge-emerald" style={{ fontSize: '0.75rem' }}>
              Fleet Availability
            </span>
          </div>
          <h2 style={{ fontSize: '2.1rem', fontWeight: 800, margin: 0, color: 'var(--text-primary)', letterSpacing: '-0.02em' }}>
            Fleet
          </h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '1rem', marginTop: '0.35rem', maxWidth: '650px', lineHeight: 1.5 }}>
            Select the vessels available for this voyage and review deadweight cargo capacities.
          </p>
        </div>

        {/* Demo Fleet Button */}
        <div>
          <button
            type="button"
            id="use-demo-fleet-btn"
            onClick={handleUseDemoFleet}
            style={{
              padding: '0.65rem 1.15rem',
              background: 'var(--accent-teal-subtle)',
              border: '1px solid #BCE5D7',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--accent-teal-dark)',
              cursor: 'pointer',
              fontSize: '0.84rem',
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              transition: 'all 0.15s ease',
              boxShadow: 'var(--shadow-sm)',
            }}
            title="Select all supported vessels compatible with the requested cargo"
          >
            <span>🚢</span>
            <span>Use Demo Fleet</span>
          </button>
        </div>
      </div>

      {/* Read-Only Voyage Context Banner */}
      <div style={{
        background: 'var(--bg-card-inset)',
        border: '1px solid var(--border-subtle)',
        borderRadius: 'var(--radius-md)',
        padding: '1rem 1.25rem',
        marginBottom: '1.75rem',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '1rem',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Voyage Corridor</div>
            <div style={{ fontSize: '0.95rem', fontWeight: 800, color: 'var(--text-primary)', marginTop: '0.15rem' }}>
              {formatPortName(voyageConfig.sourcePort)} ➔ {formatPortName(voyageConfig.destPort)}
            </div>
          </div>
          <div style={{ width: '1px', height: '24px', background: 'var(--border-subtle)' }} />
          <div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Cargo Payload</div>
            <div style={{ fontSize: '0.95rem', fontWeight: 800, color: 'var(--accent-ocean)', marginTop: '0.15rem' }}>
              {voyageConfig.cargoWeight.toLocaleString()} MT
            </div>
          </div>
          <div style={{ width: '1px', height: '24px', background: 'var(--border-subtle)' }} />
          <div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Departure Time</div>
            <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
              {formattedDeparture}
            </div>
          </div>
          <div style={{ width: '1px', height: '24px', background: 'var(--border-subtle)' }} />
          <div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Delivery Deadline</div>
            <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
              {formattedDeadline}
            </div>
          </div>
        </div>
        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>
          Read-only context from Stage 01
        </div>
      </div>

      {/* Processing State Banner */}
      {processingStatus && (
        <div style={{
          background: 'var(--accent-blue-subtle)',
          border: '1px solid #BEDDF0',
          borderRadius: 'var(--radius-sm)',
          padding: '0.85rem 1.25rem',
          marginBottom: '1.5rem',
          display: 'flex',
          alignItems: 'center',
          gap: '0.65rem',
          color: 'var(--accent-ocean)',
          fontWeight: 700,
          fontSize: '0.85rem',
        }}>
          <span>⚡</span>
          <span>{processingStatus}</span>
        </div>
      )}

      {/* 2 & 3. Available Vessel Selection Grid */}
      <div style={{ marginBottom: '1.75rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.75rem' }}>
          <div>
            <div style={{ fontSize: '0.82rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-secondary)' }}>
              Available Fleet Catalog ({selectedVesselIds.length} of {vessels.length} Selected)
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
              {compatibleVessels.length} of {vessels.length} vessels compatible with {voyageConfig.cargoWeight.toLocaleString()} MT cargo
            </div>
          </div>

          <button
            type="button"
            id="toggle-add-custom-ship-btn"
            onClick={() => setShowAddForm((prev) => !prev)}
            style={{
              padding: '0.5rem 1rem',
              background: showAddForm ? '#F1F5F9' : 'linear-gradient(135deg, var(--accent-ocean), var(--accent-teal-dark))',
              color: showAddForm ? 'var(--text-primary)' : '#FFFFFF',
              border: showAddForm ? '1px solid var(--border-medium)' : 'none',
              borderRadius: 'var(--radius-sm)',
              fontSize: '0.82rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              boxShadow: showAddForm ? 'none' : '0 2px 8px rgba(31, 90, 133, 0.2)',
            }}
          >
            <span>{showAddForm ? '✕ Close Ship Form' : '+ Add Custom Ship'}</span>
          </button>
        </div>

        {/* Collapsible Custom Ship Onboarding Form */}
        {showAddForm && (
          <form
            id="custom-ship-form"
            onSubmit={handleCreateCustomVessel}
            style={{
              background: '#F8FBFE',
              border: '1px solid #BEDDF0',
              borderRadius: 'var(--radius-md)',
              padding: '1.25rem',
              marginBottom: '1.25rem',
              boxShadow: 'var(--shadow-sm)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div>
                <h4 style={{ margin: 0, fontSize: '0.96rem', fontWeight: 800, color: 'var(--accent-ocean)' }}>
                  Onboard Any Ship into Feasibility &amp; Optimization Pipeline
                </h4>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                  Enter your vessel&apos;s technical specs to evaluate cargo, draft, weather, QUBO, and Pareto trade-offs across Stages 03–07.
                </div>
              </div>
              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                <button type="button" onClick={() => applyShipPreset('panamax')} style={{ fontSize: '0.72rem', padding: '0.28rem 0.6rem', borderRadius: '4px', border: '1px solid var(--border-subtle)', background: '#FFFFFF', cursor: 'pointer', fontWeight: 600 }}>
                  Preset: Panamax Bulker
                </button>
                <button type="button" onClick={() => applyShipPreset('tanker')} style={{ fontSize: '0.72rem', padding: '0.28rem 0.6rem', borderRadius: '4px', border: '1px solid var(--border-subtle)', background: '#FFFFFF', cursor: 'pointer', fontWeight: 600 }}>
                  Preset: MR Tanker
                </button>
                <button type="button" onClick={() => applyShipPreset('ulcv')} style={{ fontSize: '0.72rem', padding: '0.28rem 0.6rem', borderRadius: '4px', border: '1px solid var(--border-subtle)', background: '#FFFFFF', cursor: 'pointer', fontWeight: 600 }}>
                  Preset: Dual-Fuel ULCV
                </button>
              </div>
            </div>

            {customVesselError && (
              <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', padding: '0.55rem 0.85rem', borderRadius: '4px', fontSize: '0.78rem', marginBottom: '0.85rem', fontWeight: 600 }}>
                {customVesselError}
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem', marginBottom: '0.85rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.2rem' }}>Vessel Name *</label>
                <input type="text" value={customName} onChange={(e) => setCustomName(e.target.value)} placeholder="e.g. MV Star Horizon" required style={{ width: '100%', padding: '0.45rem 0.6rem', borderRadius: '4px', border: '1px solid var(--border-medium)', fontSize: '0.82rem' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.2rem' }}>Vessel Class / Type</label>
                <input type="text" value={customType} onChange={(e) => setCustomType(e.target.value)} placeholder="Container / Bulk / Tanker" style={{ width: '100%', padding: '0.45rem 0.6rem', borderRadius: '4px', border: '1px solid var(--border-medium)', fontSize: '0.82rem' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.2rem' }}>IMO Number (Optional)</label>
                <input type="text" value={customImo} onChange={(e) => setCustomImo(e.target.value)} placeholder="e.g. IMO 9876543" style={{ width: '100%', padding: '0.45rem 0.6rem', borderRadius: '4px', border: '1px solid var(--border-medium)', fontSize: '0.82rem' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.2rem' }}>Cargo DWT (MT) *</label>
                <input type="number" min={1000} step={500} value={customCapacity} onChange={(e) => setCustomCapacity(Number(e.target.value))} required style={{ width: '100%', padding: '0.45rem 0.6rem', borderRadius: '4px', border: '1px solid var(--border-medium)', fontSize: '0.82rem' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.2rem' }}>Design Draft (m)</label>
                <input type="number" min={3} max={30} step={0.1} value={customDraftM} onChange={(e) => setCustomDraftM(Number(e.target.value))} required style={{ width: '100%', padding: '0.45rem 0.6rem', borderRadius: '4px', border: '1px solid var(--border-medium)', fontSize: '0.82rem' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.2rem' }}>Min Speed (knots)</label>
                <input type="number" min={4} max={25} step={0.5} value={customMinSpeed} onChange={(e) => setCustomMinSpeed(Number(e.target.value))} required style={{ width: '100%', padding: '0.45rem 0.6rem', borderRadius: '4px', border: '1px solid var(--border-medium)', fontSize: '0.82rem' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.2rem' }}>Max Speed (knots)</label>
                <input type="number" min={6} max={35} step={0.5} value={customMaxSpeed} onChange={(e) => setCustomMaxSpeed(Number(e.target.value))} required style={{ width: '100%', padding: '0.45rem 0.6rem', borderRadius: '4px', border: '1px solid var(--border-medium)', fontSize: '0.82rem' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.2rem' }}>Engine Power (kW)</label>
                <input type="number" min={1000} step={500} value={customPowerKw} onChange={(e) => setCustomPowerKw(Number(e.target.value))} required style={{ width: '100%', padding: '0.45rem 0.6rem', borderRadius: '4px', border: '1px solid var(--border-medium)', fontSize: '0.82rem' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.2rem' }}>Charter Hire ($/day)</label>
                <input type="number" min={0} step={500} value={customHireDay} onChange={(e) => setCustomHireDay(Number(e.target.value))} required style={{ width: '100%', padding: '0.45rem 0.6rem', borderRadius: '4px', border: '1px solid var(--border-medium)', fontSize: '0.82rem' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.2rem' }}>Aux Load (MT/day)</label>
                <input type="number" min={0} step={0.1} value={customAuxDay} onChange={(e) => setCustomAuxDay(Number(e.target.value))} required style={{ width: '100%', padding: '0.45rem 0.6rem', borderRadius: '4px', border: '1px solid var(--border-medium)', fontSize: '0.82rem' }} />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-secondary)', marginRight: '0.25rem' }}>Compatible Fuels:</span>
                {ALL_SUPPORTED_FUELS.map((fid) => {
                  const active = customFuels.includes(fid);
                  return (
                    <button
                      key={fid}
                      type="button"
                      onClick={() => handleToggleCustomFuel(fid)}
                      style={{
                        padding: '0.25rem 0.55rem',
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        borderRadius: '4px',
                        border: `1px solid ${active ? 'var(--accent-ocean)' : 'var(--border-medium)'}`,
                        background: active ? 'var(--accent-ocean)' : '#FFFFFF',
                        color: active ? '#FFFFFF' : 'var(--text-secondary)',
                        cursor: 'pointer',
                      }}
                    >
                      {active ? `✓ ${fid}` : fid}
                    </button>
                  );
                })}
              </div>

              <button
                type="submit"
                id="submit-custom-ship-btn"
                disabled={isSubmittingVessel}
                style={{
                  padding: '0.5rem 1.15rem',
                  background: 'var(--accent-teal-dark)',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  cursor: isSubmittingVessel ? 'not-allowed' : 'pointer',
                }}
              >
                {isSubmittingVessel ? 'Onboarding...' : 'Register & Select Ship'}
              </button>
            </div>
          </form>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '1.25rem' }}>
          {vessels.map((vessel) => {
            const isSelected = selectedVesselIds.includes(vessel.id);
            const { isCompatible, utilization } = checkCompatibility(vessel);

            return (
              <div
                key={vessel.id}
                id={`vessel-card-${vessel.id}`}
                onClick={() => handleToggleVessel(vessel)}
                style={{
                  background: isSelected
                    ? 'var(--accent-blue-subtle)'
                    : isCompatible
                    ? '#FFFFFF'
                    : '#FAFBFD',
                  border: '1px solid',
                  borderColor: isSelected
                    ? 'var(--accent-ocean)'
                    : isCompatible
                    ? 'var(--border-subtle)'
                    : 'var(--border-subtle)',
                  borderRadius: 'var(--radius-md)',
                  padding: '1.25rem',
                  cursor: isCompatible ? 'pointer' : 'not-allowed',
                  opacity: isCompatible ? 1 : 0.65,
                  transition: 'all 0.15s ease',
                  boxShadow: isSelected ? '0 4px 15px rgba(31, 90, 133, 0.12)' : 'var(--shadow-sm)',
                  position: 'relative',
                }}
              >
                {/* Header: Checkbox + Name */}
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '0.75rem', marginBottom: '0.75rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                    <div
                      style={{
                        width: '20px',
                        height: '20px',
                        borderRadius: '4px',
                        border: `1.5px solid ${isSelected ? 'var(--accent-ocean)' : 'var(--border-medium)'}`,
                        background: isSelected ? 'var(--accent-ocean)' : '#FFFFFF',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#FFFFFF',
                        fontWeight: 900,
                        fontSize: '0.75rem',
                        flexShrink: 0,
                      }}
                    >
                      {isSelected && '✓'}
                    </div>
                    <div>
                      <div style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--text-primary)', lineHeight: 1.2 }}>
                        {vessel.name}
                      </div>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontFamily: 'monospace', marginTop: '0.2rem', display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                        <span title="Internal Vessel Identifier">ID: {vessel.id}</span>
                        <span style={{ fontSize: '0.68rem', padding: '0.12rem 0.45rem', background: '#EBF4F9', color: 'var(--accent-ocean)', fontWeight: 700, borderRadius: '3px', border: '1px solid #BEDDF0' }} title="International Maritime Organization Registry Number">{vessel.imo || `IMO 9811${vessel.id.slice(-3)}`}</span>
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    {vessel.is_custom && (
                      <button
                        type="button"
                        onClick={(e) => handleDeleteCustomVessel(e, vessel.id)}
                        title="Remove custom ship from fleet"
                        style={{
                          padding: '0.15rem 0.45rem',
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          color: '#B91C1C',
                          background: '#FEF2F2',
                          border: '1px solid #FECACA',
                          borderRadius: '4px',
                          cursor: 'pointer',
                        }}
                      >
                        Remove
                      </button>
                    )}
                    <span className={`badge ${isCompatible ? (isSelected ? 'badge-cyan' : 'badge-emerald') : 'badge-amber'}`} style={{ fontSize: '0.68rem' }}>
                      {isCompatible ? (isSelected ? 'Selected' : 'Available') : 'Capacity Limit'}
                    </span>
                  </div>
                </div>

                {/* Vessel Type */}
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '0.85rem' }}>
                  {vessel.type}
                </div>

                {/* Cargo Compatibility Indicator */}
                <div style={{
                  padding: '0.65rem 0.85rem',
                  background: isCompatible ? 'var(--accent-teal-subtle)' : 'var(--accent-rose-light)',
                  border: `1px solid ${isCompatible ? '#C2E8DC' : '#F6D0D8'}`,
                  borderRadius: 'var(--radius-sm)',
                  marginBottom: '0.85rem',
                }}>
                  {isCompatible ? (
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '0.75rem', color: 'var(--accent-teal-dark)', fontWeight: 700 }}>
                          ✓ Cargo compatible
                        </span>
                        <span style={{ fontSize: '0.72rem', color: 'var(--text-primary)', fontWeight: 700 }}>
                          {utilization}% Utilization
                        </span>
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                        Capacity: <strong>{vessel.capacity_tonnes.toLocaleString()} MT</strong> &bull; Required: {voyageConfig.cargoWeight.toLocaleString()} MT
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--accent-rose)', fontWeight: 700 }}>
                        ✕ Insufficient capacity
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                        Capacity: <strong>{vessel.capacity_tonnes.toLocaleString()} MT</strong> &bull; Required: {voyageConfig.cargoWeight.toLocaleString()} MT
                      </div>
                    </div>
                  )}
                </div>

                {/* Decision-Relevant Technical Specs */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  <div>
                    <span style={{ color: 'var(--text-muted)' }}>Speed Range: </span>
                    <strong style={{ color: 'var(--text-primary)' }}>{vessel.min_speed_knots}–{vessel.max_speed_knots} kn</strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--text-muted)' }}>Draft: </span>
                    <strong style={{ color: 'var(--text-primary)' }}>{vessel.design_draft_m} m</strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--text-muted)' }}>Engine Power: </span>
                    <strong style={{ color: 'var(--text-primary)' }}>{Math.round(vessel.engine_power_kw).toLocaleString()} kW</strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--text-muted)' }}>Fuels: </span>
                    <strong style={{ color: 'var(--accent-ocean)' }}>{vessel.fuel_options.join(', ')}</strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--text-muted)' }}>Charter Rate: </span>
                    <strong style={{ color: 'var(--text-primary)' }}>
                      {vessel.charter_hire_usd_day ? `$${vessel.charter_hire_usd_day.toLocaleString()}/day` : 'N/A'}
                    </strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--text-muted)' }}>Aux Hotel Load: </span>
                    <strong style={{ color: 'var(--text-primary)' }}>
                      {vessel.aux_fuel_tonnes_day ? `${vessel.aux_fuel_tonnes_day} MT/day` : 'N/A'}
                    </strong>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Selection Summary Warning / Status */}
      <div style={{
        background: selectedVesselIds.length > 0 ? 'var(--accent-teal-subtle)' : 'var(--accent-amber-light)',
        border: `1px solid ${selectedVesselIds.length > 0 ? '#C2E8DC' : '#F5DEBF'}`,
        borderRadius: 'var(--radius-sm)',
        padding: '0.85rem 1.15rem',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '0.75rem',
        marginBottom: '1rem',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <span style={{ fontSize: '1rem' }}>{selectedVesselIds.length > 0 ? '✓' : '⚠️'}</span>
          <span style={{ fontSize: '0.82rem', color: selectedVesselIds.length > 0 ? 'var(--accent-teal-dark)' : 'var(--accent-amber)', fontWeight: 600 }}>
            {selectedVesselIds.length > 0
              ? `${selectedVesselIds.length} vessel${selectedVesselIds.length > 1 ? 's' : ''} assigned to voyage fleet.`
              : 'Select at least one compatible vessel from the fleet above to proceed.'}
          </span>
        </div>
        {selectedVesselIds.length > 0 && (
          <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontFamily: 'monospace' }}>
            IDs: {selectedVesselIds.join(', ')}
          </span>
        )}
      </div>

      {/* Navigation Footer */}
      <div className="stage-nav-bar">
        <button
          type="button"
          id="stage-prev-btn"
          className="stage-nav-btn stage-nav-btn-secondary"
          onClick={onPrevious}
          disabled={!!processingStatus}
        >
          <span>←</span>
          <span>Previous (Voyage)</span>
        </button>

        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--accent-ocean)' }}>
            Stage 02 of 07
          </div>
          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
            Fleet Selection
          </div>
        </div>

        <button
          type="button"
          id="stage-continue-btn"
          className="stage-nav-btn stage-nav-btn-primary"
          onClick={handleContinueClick}
          disabled={!canContinue}
          style={{
            opacity: canContinue ? 1 : 0.45,
            cursor: canContinue ? 'pointer' : 'not-allowed',
          }}
          title={canContinue ? 'Confirm fleet selection and proceed to Stage 03 (Environment)' : 'Select at least one compatible vessel to continue'}
        >
          <span>{processingStatus ? 'Processing...' : 'Continue'}</span>
          {!processingStatus && <span>→</span>}
        </button>
      </div>
    </div>
  );
};
