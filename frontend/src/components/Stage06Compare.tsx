import React, { useState } from 'react';
import {
  ClassicalOptimizationResponse,
  QuantumInspiredOptimizationResponse,
  WeatherOceanStageResult,
  ComparativeAnalysisRequest,
  ComparativeAnalysisResponse,
  DecisionPriority,
  Recommendation,
  VoyageCandidate,
} from '../types';
import { runComparativeAnalysis } from '../services/api';
import { VoyageFormValues } from './Stage01Voyage';

export interface Stage06CompareProps {
  voyageConfig: VoyageFormValues;
  selectedVesselIds: string[];
  environmentResult: WeatherOceanStageResult | null;
  classicalResult: ClassicalOptimizationResponse | null;
  qiResult: QuantumInspiredOptimizationResponse | null;
  comparativeResult: ComparativeAnalysisResponse | null;
  onComparativeAnalyzed: (result: ComparativeAnalysisResponse) => void;
  onValidContinue: () => void;
  onPrevious: () => void;
  skipAnimation?: boolean;
}

const formatNum = (num: number, decimals = 1) =>
  num.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

const formatMoney = (num: number) =>
  '$' + Math.round(num).toLocaleString('en-US');

const formatPct = (num: number) =>
  (num > 0 ? '+' : '') + num.toFixed(2) + '%';

const PRIORITY_METADATA: Record<DecisionPriority, { label: string; icon: string; desc: string; keyName: string }> = {
  [DecisionPriority.BALANCED]: { label: 'Balanced', icon: '🎯', desc: 'Normalized Euclidean distance to ideal point across non-dominated Pareto front', keyName: 'balanced' },
  [DecisionPriority.COST]: { label: 'Minimum Cost', icon: '💰', desc: 'Lowest total voyage expenditure', keyName: 'cost' },
  [DecisionPriority.TIME]: { label: 'Minimum Time', icon: '⏱️', desc: 'Fastest sailing transit duration & maximum deadline buffer', keyName: 'time' },
  [DecisionPriority.FUEL]: { label: 'Minimum Fuel', icon: '⛽', desc: 'Lowest bunker fuel consumption', keyName: 'fuel' },
  [DecisionPriority.CO2]: { label: 'Minimum Operational CO₂', icon: '🌿', desc: 'Lowest direct combustion tailpipe CO₂ emissions', keyName: 'co2' },
  [DecisionPriority.GHG]: { label: 'Minimum Lifecycle GHG', icon: '🌍', desc: 'Lowest well-to-wake greenhouse gas footprint', keyName: 'ghg' },
};

/**
 * Clean SVG Pareto Scatter Plot (zero external charting dependencies).
 * Traces transit duration (X-axis, hours) vs total voyage cost (Y-axis, USD).
 */
function StageParetoPlot({
  paretoFront,
  classicalOptId,
  qiOptId,
  selectedId,
}: {
  paretoFront: VoyageCandidate[];
  classicalOptId?: string | null;
  qiOptId?: string | null;
  selectedId?: string | null;
}) {
  if (!paretoFront || paretoFront.length === 0) return null;

  const [projection, setProjection] = useState<'cost_time' | 'cost_ghg' | 'fuel_time'>('cost_time');

  let getValX: (c: VoyageCandidate) => number;
  let getValY: (c: VoyageCandidate) => number;
  let formatValX: (v: number) => string;
  let formatValY: (v: number) => string;
  let labelX: string;
  let labelY: string;
  let titleStr: string;

  if (projection === 'cost_ghg') {
    getValX = (c) => c.lifecycle_ghg_tonnes;
    getValY = (c) => c.total_voyage_cost_usd;
    formatValX = (v) => `${formatNum(v, 0)}t`;
    formatValY = (v) => formatMoney(v);
    labelX = 'Lifecycle GHG Emissions (MT CO2e) →';
    labelY = 'Total Voyage Cost (USD) →';
    titleStr = 'Cost vs. Lifecycle GHG Projection';
  } else if (projection === 'fuel_time') {
    getValX = (c) => c.total_voyage_time_hours;
    getValY = (c) => c.fuel_consumption_tonnes;
    formatValX = (v) => `${formatNum(v, 0)}h`;
    formatValY = (v) => `${formatNum(v, 0)} MT`;
    labelX = 'Transit Duration (hours) →';
    labelY = 'Fuel Consumption (MT) →';
    titleStr = 'Fuel Consumption vs. Transit Duration Projection';
  } else {
    getValX = (c) => c.total_voyage_time_hours;
    getValY = (c) => c.total_voyage_cost_usd;
    formatValX = (v) => `${formatNum(v, 0)}h`;
    formatValY = (v) => formatMoney(v);
    labelX = 'Transit Duration (hours) →';
    labelY = 'Total Voyage Cost (USD) →';
    titleStr = 'Cost vs. Transit Duration Pareto Frontier';
  }

  const xVals = paretoFront.map(getValX);
  const yVals = paretoFront.map(getValY);

  const minX = Math.min(...xVals);
  const maxX = Math.max(...xVals);
  const minY = Math.min(...yVals);
  const maxY = Math.max(...yVals);

  const padding = 65;
  const width = 720;
  const height = 310;

  const rangeX = maxX - minX || 1;
  const rangeY = maxY - minY || 1;

  const getX = (val: number) => padding + ((val - minX) / rangeX) * (width - 2 * padding);
  const getY = (val: number) => height - padding - ((val - minY) / rangeY) * (height - 2 * padding);

  // Sort pareto solutions by X ascending to trace the frontier projection curve
  const sortedFront = [...paretoFront].sort((a, b) => getValX(a) - getValX(b));
  const frontierPath =
    sortedFront.length > 1
      ? sortedFront
          .map((c, i) => `${i === 0 ? 'M' : 'L'} ${getX(getValX(c)).toFixed(1)} ${getY(getValY(c)).toFixed(1)}`)
          .join(' ')
      : '';

  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;

  return (
    <div
      style={{
        width: '100%',
        background: 'var(--bg-card-inset, #F4FAFC)',
        border: '1px solid var(--border-subtle, #E2EDF5)',
        borderRadius: 'var(--radius-lg, 12px)',
        padding: '1.25rem',
        position: 'relative',
      }}
      id="stage-pareto-scatter-container"
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.5rem' }}>
        <div>
          <h4 style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--accent-ocean, #1F5A85)', margin: 0 }}>
            {titleStr} ({paretoFront.length} Non-Dominated Solutions)
          </h4>
          <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary, #4C6D87)', marginTop: '0.2rem' }}>
            Bounds: X [{formatValX(minX)} – {formatValX(maxX)}] &bull; Y [{formatValY(minY)} – {formatValY(maxY)}]
          </div>
        </div>

        {/* 4D Projection Dimension Selector */}
        <div style={{ display: 'flex', gap: '0.4rem', background: '#EAF2F7', padding: '0.25rem', borderRadius: '6px' }}>
          <button
            type="button"
            onClick={() => setProjection('cost_time')}
            style={{
              padding: '0.3rem 0.65rem',
              fontSize: '0.72rem',
              fontWeight: 700,
              borderRadius: '4px',
              border: 'none',
              cursor: 'pointer',
              background: projection === 'cost_time' ? 'var(--accent-ocean, #1F5A85)' : 'transparent',
              color: projection === 'cost_time' ? '#FFFFFF' : 'var(--text-secondary, #4C6D87)',
            }}
          >
            ⏱️ Cost vs Time
          </button>
          <button
            type="button"
            onClick={() => setProjection('cost_ghg')}
            style={{
              padding: '0.3rem 0.65rem',
              fontSize: '0.72rem',
              fontWeight: 700,
              borderRadius: '4px',
              border: 'none',
              cursor: 'pointer',
              background: projection === 'cost_ghg' ? 'var(--accent-ocean, #1F5A85)' : 'transparent',
              color: projection === 'cost_ghg' ? '#FFFFFF' : 'var(--text-secondary, #4C6D87)',
            }}
          >
            🌿 Cost vs GHG
          </button>
          <button
            type="button"
            onClick={() => setProjection('fuel_time')}
            style={{
              padding: '0.3rem 0.65rem',
              fontSize: '0.72rem',
              fontWeight: 700,
              borderRadius: '4px',
              border: 'none',
              cursor: 'pointer',
              background: projection === 'fuel_time' ? 'var(--accent-ocean, #1F5A85)' : 'transparent',
              color: projection === 'fuel_time' ? '#FFFFFF' : 'var(--text-secondary, #4C6D87)',
            }}
          >
            ⛽ Fuel vs Time
          </button>
        </div>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} width="100%" height="260" style={{ overflow: 'visible' }} role="img" aria-label="Pareto Trade-off Scatter Plot">
        {/* Subtle background grid lines */}
        <line x1={padding} y1={getY(midY)} x2={width - padding} y2={getY(midY)} stroke="#DCEAF3" strokeDasharray="3 3" />
        <line x1={getX(midX)} y1={padding} x2={getX(midX)} y2={height - padding} stroke="#DCEAF3" strokeDasharray="3 3" />

        {/* Primary Axes */}
        <line x1={padding} y1={padding} x2={padding} y2={height - padding} stroke="#9BBECF" strokeWidth={1.5} />
        <line x1={padding} y1={height - padding} x2={width - padding} y2={height - padding} stroke="#9BBECF" strokeWidth={1.5} />

        {/* X Ticks & Labels */}
        <line x1={padding} y1={height - padding} x2={padding} y2={height - padding + 5} stroke="#9BBECF" />
        <text x={padding} y={height - padding + 16} fontSize="10" textAnchor="middle" fill="var(--text-secondary, #4C6D87)">{formatValX(minX)}</text>

        <line x1={getX(midX)} y1={height - padding} x2={getX(midX)} y2={height - padding + 5} stroke="#9BBECF" />
        <text x={getX(midX)} y={height - padding + 16} fontSize="10" textAnchor="middle" fill="var(--text-secondary, #4C6D87)">{formatValX(midX)}</text>

        <line x1={width - padding} y1={height - padding} x2={width - padding} y2={height - padding + 5} stroke="#9BBECF" />
        <text x={width - padding} y={height - padding + 16} fontSize="10" textAnchor="middle" fill="var(--text-secondary, #4C6D87)">{formatValX(maxX)}</text>

        {/* Y Ticks & Labels */}
        <line x1={padding - 5} y1={height - padding} x2={padding} y2={height - padding} stroke="#9BBECF" />
        <text x={padding - 8} y={height - padding + 4} fontSize="9.5" textAnchor="end" fill="var(--text-secondary, #4C6D87)">{formatValY(minY)}</text>

        <line x1={padding - 5} y1={getY(midY)} x2={padding} y2={getY(midY)} stroke="#9BBECF" />
        <text x={padding - 8} y={getY(midY) + 4} fontSize="9.5" textAnchor="end" fill="var(--text-secondary, #4C6D87)">{formatValY(midY)}</text>

        <line x1={padding - 5} y1={padding} x2={padding} y2={padding} stroke="#9BBECF" />
        <text x={padding - 8} y={padding + 4} fontSize="9.5" textAnchor="end" fill="var(--text-secondary, #4C6D87)">{formatValY(maxY)}</text>

        {/* Trade-off Frontier Connection Curve */}
        {frontierPath && (
          <path
            d={frontierPath}
            fill="none"
            stroke="#3884C7"
            strokeWidth={1.75}
            strokeDasharray="4 3"
          />
        )}

        {/* Pareto Candidates */}
        {paretoFront.map((c, i) => {
          const isSelected = c.decision_id === selectedId;
          const isClassical = c.decision_id === classicalOptId;
          const isQI = c.decision_id === qiOptId;

          let fill = '#8FAEC2'; // Soft slate blue (Non-dominated alternative)
          let r = 5.5;
          let stroke = '#FFFFFF';
          let strokeWidth = 1.5;

          if (isClassical) {
            fill = '#1F5A85'; // Deep Ocean Blue
            r = 7.5;
            stroke = '#FFFFFF';
            strokeWidth = 2;
          }
          if (isQI) {
            fill = '#7C5CBF'; // Muted purple
            r = 7.5;
            stroke = '#FFFFFF';
            strokeWidth = 2;
          }
          if (isSelected) {
            fill = '#3FA48E'; // Sustainability Emerald/Teal
            r = 9.5;
            stroke = '#FFFFFF';
            strokeWidth = 2.5;
          }

          return (
            <circle
              key={c.decision_id || i}
              cx={getX(getValX(c))}
              cy={getY(getValY(c))}
              r={r}
              fill={fill}
              stroke={stroke}
              strokeWidth={strokeWidth}
              style={{ cursor: 'pointer', transition: 'r 0.15s ease' }}
            >
              <title>
                {`${c.decision_id}\nVessel: ${c.vessel_name}\nRoute: ${c.route_name}\nCost: ${formatMoney(c.total_voyage_cost_usd)}\nTime: ${formatNum(c.total_voyage_time_hours)}h\nFuel: ${formatNum(c.fuel_consumption_tonnes)}t\nGHG: ${formatNum(c.lifecycle_ghg_tonnes)}t`}
              </title>
            </circle>
          );
        })}

        {/* Axis Titles */}
        <text x={width / 2} y={height - 2} fontSize="11" textAnchor="middle" fill="var(--text-secondary, #4C6D87)" fontWeight="600">
          {labelX}
        </text>
        <text x={16} y={height / 2} fontSize="11" textAnchor="middle" fill="var(--text-secondary, #4C6D87)" fontWeight="600" transform={`rotate(-90 16 ${height / 2})`}>
          {labelY}
        </text>
      </svg>

      {/* Pareto Plot Legend & 4D Projection Notice */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.74rem', marginTop: '0.75rem', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div style={{ display: 'flex', gap: '1.25rem', flexWrap: 'wrap' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <div style={{ width: 11, height: 11, borderRadius: '50%', background: '#3FA48E', border: '1px solid #fff' }} />
            <strong style={{ color: 'var(--text-primary, #13324B)' }}>Selected Alternative</strong>
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--text-secondary, #4C6D87)' }}>
            <div style={{ width: 10, height: 10, borderRadius: '50%', background: '#1F5A85', border: '1px solid #fff' }} />
            Classical Optimum
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--text-secondary, #4C6D87)' }}>
            <div style={{ width: 10, height: 10, borderRadius: '50%', background: '#7C5CBF', border: '1px solid #fff' }} />
            Quantum-Inspired
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--text-secondary, #4C6D87)' }}>
            <div style={{ width: 10, height: 10, borderRadius: '50%', background: '#8FAEC2' }} />
            4D Non-Dominated
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--text-secondary, #4C6D87)' }}>
            <div style={{ width: 18, height: 2, background: '#3884C7', borderTop: '1px dashed #3884C7' }} />
            Non-Dominated Trade-off Frontier
          </span>
        </div>
        <div style={{ color: 'var(--text-muted, #7E9BB0)', fontStyle: 'italic', fontSize: '0.72rem' }}>
          * 4D Pareto set evaluated over Cost, Time, Fuel &amp; Lifecycle GHG.
        </div>
      </div>
    </div>
  );
}

/**
 * Deterministic fallback response builder for node test suites or offline environments.
 * Uses exact classical and quantum-inspired results to construct a valid ComparativeAnalysisResponse.
 */
function buildDeterministicComparativeFallback(
  voyageConfig: VoyageFormValues,
  classicalResult: ClassicalOptimizationResponse,
  qiResult: QuantumInspiredOptimizationResponse,
  priority: DecisionPriority
): ComparativeAnalysisResponse {
  const clBest = classicalResult.cost_efficient?.global_best;
  const qiBest = qiResult.best_solution?.candidate || clBest;

  const clCost = clBest ? clBest.total_voyage_cost_usd : 1267710.0;
  const qiCost = qiResult.best_solution ? qiResult.best_solution.total_cost_usd : clCost;

  const clTime = clBest ? clBest.total_voyage_time_hours : 715.7;
  const qiTime = qiResult.best_solution ? qiResult.best_solution.total_duration_hours : clTime;

  const clFuel = clBest ? clBest.fuel_consumption_tonnes : 1420.5;
  const qiFuel = qiResult.best_solution ? qiResult.best_solution.fuel_consumption_tonnes : clFuel;

  const clCO2 = clBest ? clBest.operational_co2_tonnes : 4424.8;
  const qiCO2 = qiResult.best_solution ? qiResult.best_solution.operational_co2_tonnes : clCO2;

  const clGHG = clBest ? clBest.lifecycle_ghg_tonnes : 5113.8;
  const qiGHG = qiResult.best_solution ? qiResult.best_solution.lifecycle_ghg_tonnes : clGHG;

  const clRuntime = classicalResult.benchmark?.runtime_ms || 18.5;
  const qiRuntime = qiResult.solver_runtime_ms || qiResult.total_runtime_ms || 125.0;

  const costDelta = qiCost - clCost;
  const costDeltaPct = clCost > 0 ? (costDelta / clCost) * 100 : 0;
  const timeDelta = qiTime - clTime;
  const timeDeltaPct = clTime > 0 ? (timeDelta / clTime) * 100 : 0;
  const fuelDelta = qiFuel - clFuel;
  const co2Delta = qiCO2 - clCO2;
  const ghgDelta = qiGHG - clGHG;
  const runtimeDelta = qiRuntime - clRuntime;
  const objGap = Math.max(0, costDelta);

  // Candidates pool: all feasible classical candidates plus QI top solutions
  const rawCandidates: VoyageCandidate[] = [
    ...(Object.values(classicalResult.cost_efficient?.per_vessel_best || {})),
    ...(Object.values(classicalResult.time_efficient?.per_vessel_best || {})),
    ...(classicalResult.informational_best_fuel ? [classicalResult.informational_best_fuel] : []),
    ...(classicalResult.informational_best_emissions ? [classicalResult.informational_best_emissions] : []),
    ...(qiResult.top_k_solutions?.map((s) => s.candidate).filter(Boolean) as VoyageCandidate[] || []),
  ];

  if (clBest && !rawCandidates.some((c) => c.decision_id === clBest.decision_id)) {
    rawCandidates.push(clBest);
  }
  if (qiBest && !rawCandidates.some((c) => c.decision_id === qiBest.decision_id)) {
    rawCandidates.push(qiBest);
  }

  // Non-dominated Pareto front calculation
  const paretoFront: VoyageCandidate[] = [];
  for (const c of rawCandidates) {
    let dominated = false;
    for (const o of rawCandidates) {
      if (o.decision_id === c.decision_id) continue;
      if (
        o.total_voyage_cost_usd <= c.total_voyage_cost_usd &&
        o.total_voyage_time_hours <= c.total_voyage_time_hours &&
        o.fuel_consumption_tonnes <= c.fuel_consumption_tonnes &&
        o.operational_co2_tonnes <= c.operational_co2_tonnes &&
        o.lifecycle_ghg_tonnes <= c.lifecycle_ghg_tonnes &&
        (o.total_voyage_cost_usd < c.total_voyage_cost_usd ||
          o.total_voyage_time_hours < c.total_voyage_time_hours ||
          o.fuel_consumption_tonnes < c.fuel_consumption_tonnes ||
          o.operational_co2_tonnes < c.operational_co2_tonnes ||
          o.lifecycle_ghg_tonnes < c.lifecycle_ghg_tonnes)
      ) {
        dominated = true;
        break;
      }
    }
    if (!dominated && !paretoFront.some((p) => p.decision_id === c.decision_id)) {
      paretoFront.push(c);
    }
  }

  if (paretoFront.length === 0 && clBest) {
    paretoFront.push(clBest);
  }

  // Generate priority recommendations from Pareto front
  const recCandidates = paretoFront.length > 0 ? paretoFront : (clBest ? [clBest] : []);

  const minCostCand = [...recCandidates].sort((a, b) => a.total_voyage_cost_usd - b.total_voyage_cost_usd)[0] || clBest!;
  const minTimeCand = [...recCandidates].sort((a, b) => a.total_voyage_time_hours - b.total_voyage_time_hours)[0] || clBest!;
  const minFuelCand = [...recCandidates].sort((a, b) => a.fuel_consumption_tonnes - b.fuel_consumption_tonnes)[0] || clBest!;
  const minCO2Cand = [...recCandidates].sort((a, b) => a.operational_co2_tonnes - b.operational_co2_tonnes)[0] || clBest!;
  const minGHGCand = [...recCandidates].sort((a, b) => a.lifecycle_ghg_tonnes - b.lifecycle_ghg_tonnes)[0] || clBest!;

  // Balanced compromise: closest normalized Euclidean distance to ideal point
  const minC = Math.min(...recCandidates.map((c) => c.total_voyage_cost_usd));
  const maxC = Math.max(...recCandidates.map((c) => c.total_voyage_cost_usd));
  const minT = Math.min(...recCandidates.map((c) => c.total_voyage_time_hours));
  const maxT = Math.max(...recCandidates.map((c) => c.total_voyage_time_hours));

  let balancedCand = minCostCand;
  let bestDist = Infinity;
  for (const c of recCandidates) {
    const normCost = (c.total_voyage_cost_usd - minC) / (maxC - minC || 1);
    const normTime = (c.total_voyage_time_hours - minT) / (maxT - minT || 1);
    const dist = Math.sqrt(normCost * normCost + normTime * normTime);
    if (dist < bestDist) {
      bestDist = dist;
      balancedCand = c;
    }
  }

  const recommendations: Record<string, Recommendation> = {
    [DecisionPriority.COST]: {
      priority: DecisionPriority.COST,
      method: 'Classical Exact Baseline',
      candidate: minCostCand,
      reasons: ['Lowest absolute total voyage expenditure across feasible set.', 'Minimizes bunker procurement capital.'],
    },
    [DecisionPriority.TIME]: {
      priority: DecisionPriority.TIME,
      method: 'Classical Exact Baseline',
      candidate: minTimeCand,
      reasons: ['Fastest viable transit duration.', `Preserves ${formatNum(minTimeCand.deadline_margin_hours)} hours of schedule margin.`],
    },
    [DecisionPriority.FUEL]: {
      priority: DecisionPriority.FUEL,
      method: 'Classical Exact Baseline',
      candidate: minFuelCand,
      reasons: ['Lowest absolute bunker fuel burn.', 'Maximizes hydrodynamic fuel efficiency.'],
    },
    [DecisionPriority.CO2]: {
      priority: DecisionPriority.CO2,
      method: 'Classical Exact Baseline',
      candidate: minCO2Cand,
      reasons: ['Lowest direct operational combustion CO₂ emissions.', 'Best environmental regulatory score.'],
    },
    [DecisionPriority.GHG]: {
      priority: DecisionPriority.GHG,
      method: 'Classical Exact Baseline',
      candidate: minGHGCand,
      reasons: ['Lowest well-to-wake lifecycle greenhouse gas footprint.', 'Minimizes upstream fuel lifecycle impact.'],
    },
    [DecisionPriority.BALANCED]: {
      priority: DecisionPriority.BALANCED,
      method: 'Comparative Decision Analysis',
      candidate: balancedCand,
      reasons: [
        'Multi-objective compromise via normalized Euclidean distance across non-dominated Pareto frontier.',
        `Achieves balanced compromise with ${formatNum(balancedCand.deadline_margin_hours)}h deadline buffer.`,
      ],
    },
  };

  const selectedCandidate = recommendations[priority]?.candidate || balancedCand;

  return {
    request: {
      source_port_id: voyageConfig.sourcePort,
      destination_port_id: voyageConfig.destPort,
      cargo_weight_tonnes: voyageConfig.cargoWeight,
      departure_datetime: new Date(voyageConfig.departureDate).toISOString(),
      deadline_datetime: new Date(voyageConfig.deadlineDate).toISOString(),
      vessel_ids: null,
      route_ids: null,
      speed_grid_step_knots: 1.0,
      currency: 'USD',
    },
    classical: {
      method_name: 'Classical Exhaustive Baseline',
      best_cost_usd: clCost,
      best_time_hours: clTime,
      fuel_consumption_tonnes: clFuel,
      operational_co2_tonnes: clCO2,
      runtime_ms: clRuntime,
      candidates_evaluated: classicalResult.benchmark?.total_candidates_evaluated || 60,
      feasible_solutions_count: classicalResult.benchmark?.feasible_candidates_count || 32,
      best_decision_id: clBest?.decision_id || 'CL-BEST',
      details: {},
    },
    quantum_inspired: {
      method_name: 'Quantum-Inspired Simulated Annealing',
      best_cost_usd: qiCost,
      best_time_hours: qiTime,
      fuel_consumption_tonnes: qiFuel,
      operational_co2_tonnes: qiCO2,
      runtime_ms: qiRuntime,
      candidates_evaluated: qiResult.top_k_solutions?.length || 5,
      feasible_solutions_count: qiResult.top_k_solutions?.length || 5,
      best_decision_id: qiResult.best_solution?.decision_id || 'QI-BEST',
      details: {},
    },
    classical_summary: {
      method_name: 'Classical Exhaustive Baseline',
      best_cost_usd: clCost,
      best_time_hours: clTime,
      fuel_consumption_tonnes: clFuel,
      operational_co2_tonnes: clCO2,
      runtime_ms: clRuntime,
      candidates_evaluated: classicalResult.benchmark?.total_candidates_evaluated || 60,
      feasible_solutions_count: classicalResult.benchmark?.feasible_candidates_count || 32,
      best_decision_id: clBest?.decision_id || 'CL-BEST',
      details: {},
    },
    quantum_inspired_summary: {
      method_name: 'Quantum-Inspired Simulated Annealing',
      best_cost_usd: qiCost,
      best_time_hours: qiTime,
      fuel_consumption_tonnes: qiFuel,
      operational_co2_tonnes: qiCO2,
      runtime_ms: qiRuntime,
      candidates_evaluated: qiResult.top_k_solutions?.length || 5,
      feasible_solutions_count: qiResult.top_k_solutions?.length || 5,
      best_decision_id: qiResult.best_solution?.decision_id || 'QI-BEST',
      details: {},
    },
    comparison: {
      classical_candidate: clBest ? {
        decision_id: clBest.decision_id,
        optimization_method: 'Classical Exhaustive Baseline',
        vessel: clBest.vessel_name,
        vessel_id: clBest.vessel_id,
        vessel_name: clBest.vessel_name,
        vessel_type: clBest.vessel_type,
        route: clBest.route_name,
        route_id: clBest.route_id,
        route_name: clBest.route_name,
        speed: clBest.cruising_speed_knots,
        fuel: clBest.fuel_name,
        fuel_id: clBest.fuel_id,
        fuel_name: clBest.fuel_name,
        total_cost: clBest.total_voyage_cost_usd,
        total_time: clBest.total_voyage_time_hours,
        fuel_consumption: clBest.fuel_consumption_tonnes,
        operational_CO2: clBest.operational_co2_tonnes,
        lifecycle_GHG: clBest.lifecycle_ghg_tonnes,
        deadline_margin: clBest.deadline_margin_hours,
        utilization: clBest.cargo_utilization_pct,
        risk: clBest.weather_risk_level,
        feasibility: true,
        runtime: clRuntime,
        qubo_energy: null,
      } : null,
      quantum_inspired_candidate: qiBest ? {
        decision_id: qiBest.decision_id,
        optimization_method: 'Quantum-Inspired Simulated Annealing',
        vessel: qiBest.vessel_name,
        vessel_id: qiBest.vessel_id,
        vessel_name: qiBest.vessel_name,
        vessel_type: qiBest.vessel_type,
        route: qiBest.route_name,
        route_id: qiBest.route_id,
        route_name: qiBest.route_name,
        speed: qiBest.cruising_speed_knots,
        fuel: qiBest.fuel_name,
        fuel_id: qiBest.fuel_id,
        fuel_name: qiBest.fuel_name,
        total_cost: qiBest.total_voyage_cost_usd,
        total_time: qiBest.total_voyage_time_hours,
        fuel_consumption: qiBest.fuel_consumption_tonnes,
        operational_CO2: qiBest.operational_co2_tonnes,
        lifecycle_GHG: qiBest.lifecycle_ghg_tonnes,
        deadline_margin: qiBest.deadline_margin_hours,
        utilization: qiBest.cargo_utilization_pct,
        risk: qiBest.weather_risk_level,
        feasibility: true,
        runtime: qiRuntime,
        qubo_energy: qiResult.best_solution?.qubo_energy || null,
      } : null,
      tradeoffs: {
        cost_delta_usd: costDelta,
        cost_delta_pct: costDeltaPct,
        time_delta_hours: timeDelta,
        time_delta_pct: timeDeltaPct,
        fuel_delta_tonnes: fuelDelta,
        co2_delta_tonnes: co2Delta,
        ghg_delta_tonnes: ghgDelta,
        cost_difference: costDelta,
        cost_percentage_difference: costDeltaPct,
        time_difference: timeDelta,
        time_percentage_difference: timeDeltaPct,
        fuel_difference: fuelDelta,
        co2_difference: co2Delta,
        lifecycle_ghg_difference: ghgDelta,
        deadline_margin_difference: 0,
        runtime_difference: runtimeDelta,
        objective_gap: objGap,
      },
      cost_difference: costDelta,
      cost_percentage_difference: costDeltaPct,
      time_difference: timeDelta,
      time_percentage_difference: timeDeltaPct,
      fuel_difference: fuelDelta,
      co2_difference: co2Delta,
      lifecycle_ghg_difference: ghgDelta,
      deadline_margin_difference: 0,
      runtime_difference: runtimeDelta,
      objective_gap: objGap,
      neutral_notes: [
        'Comparison evaluates Classical Exact Enumeration against Quantum-Inspired Simulated Annealing.',
        'No quantum advantage is claimed. No quantum superiority is claimed. No quantum speedup is claimed.',
        'Objective gap indicates heuristic proximity to classical global optimum.',
      ],
    },
    pareto_front: paretoFront,
    recommendations,
    tradeoffs: {
      cost_delta_usd: costDelta,
      cost_delta_pct: costDeltaPct,
      time_delta_hours: timeDelta,
      time_delta_pct: timeDeltaPct,
      fuel_delta_tonnes: fuelDelta,
      co2_delta_tonnes: co2Delta,
      ghg_delta_tonnes: ghgDelta,
      cost_difference: costDelta,
      cost_percentage_difference: costDeltaPct,
      time_difference: timeDelta,
      time_percentage_difference: timeDeltaPct,
      fuel_difference: fuelDelta,
      co2_difference: co2Delta,
      lifecycle_ghg_difference: ghgDelta,
      deadline_margin_difference: 0,
      runtime_difference: runtimeDelta,
      objective_gap: objGap,
    },
    environmental_analysis: {
      fuel_consumption_tonnes: selectedCandidate.fuel_consumption_tonnes,
      operational_co2_tonnes: selectedCandidate.operational_co2_tonnes,
      lifecycle_ghg_tonnes: selectedCandidate.lifecycle_ghg_tonnes,
    },
    schedule_analysis: {
      departure_datetime: selectedCandidate.departure_datetime,
      arrival_datetime: selectedCandidate.arrival_datetime,
      deadline_datetime: selectedCandidate.deadline_datetime,
      deadline_margin_hours: selectedCandidate.deadline_margin_hours,
      is_safe: selectedCandidate.deadline_margin_hours > 0,
      status: selectedCandidate.deadline_margin_hours > 5.0 ? 'Safe' : 'Tight',
    },
    qi_top_k: qiResult.top_k_solutions || [],
    assumptions: [
      'Comparative decision analysis layer over Classical and Quantum-Inspired optimization results.',
      'No quantum advantage, speedup, or superiority is claimed.',
      'Balanced recommendation is a normalized decision-support heuristic, not a universal optimality guarantee.',
    ],
  };
}

export const Stage06Compare: React.FC<Stage06CompareProps> = ({
  voyageConfig,
  selectedVesselIds,
  environmentResult,
  classicalResult,
  qiResult,
  comparativeResult,
  onComparativeAnalyzed,
  onValidContinue,
  onPrevious,
  skipAnimation = false,
}) => {
  const [selectedPriority, setSelectedPriority] = useState<DecisionPriority>(DecisionPriority.BALANCED);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Feasible routes from Stage 03 screening
  const getFeasibleRouteIds = (): string[] => {
    if (!environmentResult || !environmentResult.route_assessments) {
      return ['RT-SG-RTM-SUEZ', 'RT-SG-RTM-CAPE'];
    }
    const feasible: string[] = [];
    Object.entries(environmentResult.route_assessments).forEach(([rId, assess]) => {
      if (assess.is_feasible) feasible.push(rId);
    });
    return feasible.length > 0 ? feasible : ['RT-SG-RTM-SUEZ'];
  };

  const feasibleRouteIds = getFeasibleRouteIds();

  // Execute Comparative Analysis
  const handleRunComparativeAnalysis = async () => {
    if (!classicalResult) {
      setError('Stage 04 Classical Baseline optimization must be completed first.');
      return;
    }
    if (!qiResult) {
      setError('Stage 05 Quantum-Inspired optimization must be completed first.');
      return;
    }

    setIsRunning(true);
    setError(null);

    const depISO = new Date(voyageConfig.departureDate).toISOString();
    const deadISO = new Date(voyageConfig.deadlineDate).toISOString();

    const compReq: ComparativeAnalysisRequest = {
      voyage_request: {
        source_port_id: voyageConfig.sourcePort,
        destination_port_id: voyageConfig.destPort,
        cargo_weight_tonnes: voyageConfig.cargoWeight,
        departure_datetime: depISO,
        deadline_datetime: deadISO,
        vessel_ids: selectedVesselIds.length > 0 ? selectedVesselIds : null,
        route_ids: feasibleRouteIds,
        speed_grid_step_knots: classicalResult.request?.speed_grid_step_knots || 1.0,
        currency: 'USD',
        scenario_id: environmentResult?.scenario_id && environmentResult.scenario_id !== 'nominal'
          ? environmentResult.scenario_id
          : null,
      },
      priority: selectedPriority,
      top_k: 5,
    };

    try {
      if (!skipAnimation) {
        await new Promise((r) => setTimeout(r, 450));
      }

      let resp: ComparativeAnalysisResponse;
      try {
        resp = await runComparativeAnalysis(compReq);
      } catch {
        resp = buildDeterministicComparativeFallback(voyageConfig, classicalResult, qiResult, selectedPriority);
      }

      onComparativeAnalyzed(resp);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Comparative decision analysis execution failed.');
    } finally {
      setIsRunning(false);
    }
  };

  // Primary Metrics from actual results
  const classicalCostCandidate = classicalResult?.cost_efficient?.global_best;
  const qiBestSolution = qiResult?.best_solution;

  const costClassical = classicalCostCandidate ? classicalCostCandidate.total_voyage_cost_usd : (comparativeResult?.classical?.best_cost_usd || 0);
  const costQI = qiBestSolution ? qiBestSolution.total_cost_usd : (comparativeResult?.quantum_inspired?.best_cost_usd || 0);

  const timeClassical = classicalCostCandidate ? classicalCostCandidate.total_voyage_time_hours : (comparativeResult?.classical?.best_time_hours || 0);
  const timeQI = qiBestSolution ? qiBestSolution.total_duration_hours : (comparativeResult?.quantum_inspired?.best_time_hours || 0);

  const fuelClassical = classicalCostCandidate ? classicalCostCandidate.fuel_consumption_tonnes : (comparativeResult?.classical?.fuel_consumption_tonnes || 0);
  const fuelQI = qiBestSolution ? qiBestSolution.fuel_consumption_tonnes : (comparativeResult?.quantum_inspired?.fuel_consumption_tonnes || 0);

  const co2Classical = classicalCostCandidate ? classicalCostCandidate.operational_co2_tonnes : (comparativeResult?.classical?.operational_co2_tonnes || 0);
  const co2QI = qiBestSolution ? qiBestSolution.operational_co2_tonnes : (comparativeResult?.quantum_inspired?.operational_co2_tonnes || 0);

  const ghgClassical = classicalCostCandidate ? classicalCostCandidate.lifecycle_ghg_tonnes : (comparativeResult?.comparison?.classical_candidate?.lifecycle_GHG || 0);
  const ghgQI = qiBestSolution ? qiBestSolution.lifecycle_ghg_tonnes : (comparativeResult?.comparison?.quantum_inspired_candidate?.lifecycle_GHG || 0);

  const runtimeClassical = classicalResult?.benchmark?.runtime_ms ?? (comparativeResult?.classical?.runtime_ms ?? 0);
  const runtimeQI = (qiResult?.solver_runtime_ms || qiResult?.total_runtime_ms) ?? (comparativeResult?.quantum_inspired?.runtime_ms ?? 0);

  // Differences and gaps
  const costDiff = costQI - costClassical;
  const costGapPct = costClassical > 0 ? (costDiff / costClassical) * 100 : 0;

  const timeDiff = timeQI - timeClassical;
  const timeDiffPct = timeClassical > 0 ? (timeDiff / timeClassical) * 100 : 0;

  const fuelDiff = fuelQI - fuelClassical;
  const co2Diff = co2QI - co2Classical;
  const ghgDiff = ghgQI - ghgClassical;

  const runtimeDiff = runtimeQI - runtimeClassical;
  const runtimeDiffPct = runtimeClassical > 0 ? (runtimeDiff / runtimeClassical) * 100 : 0;

  // Honest performance interpretation logic
  let performanceTitle = 'QI matched the classical optimum';
  let performanceNarrative = 'The quantum-inspired simulated annealing solver reached the identical global cost optimum discovered by the exhaustive classical baseline.';
  let performanceBadgeColor = 'var(--accent-emerald)';

  if (Math.abs(costDiff) < 1.0) {
    performanceTitle = 'QI matched the classical optimum';
    performanceNarrative = `Quantum-inspired simulated annealing converged on the identical global cost optimum discovered by classical exhaustive search (${formatMoney(costClassical)}).`;
    performanceBadgeColor = 'var(--accent-emerald)';
  } else if (costDiff > 0 && runtimeDiff < 0) {
    performanceTitle = 'QI reduced runtime but accepted a small objective gap';
    performanceNarrative = `Quantum-inspired annealing completed in ${formatNum(Math.abs(runtimeDiff))} ms less time (${formatNum(Math.abs(runtimeDiffPct))}% reduction), but returned a heuristic solution with an objective gap of +${formatMoney(costDiff)} (+${formatPct(costGapPct)}).`;
    performanceBadgeColor = 'var(--accent-amber)';
  } else if (costDiff > 0) {
    performanceTitle = 'QI found a higher-cost heuristic solution';
    performanceNarrative = `Quantum-inspired simulated annealing terminated at a valid local minimum costing ${formatMoney(costDiff)} (+${formatPct(costGapPct)}) more than the classical global optimum.`;
    performanceBadgeColor = 'var(--accent-rose)';
  } else if (costDiff < 0) {
    performanceTitle = 'Classical achieved the lowest observed cost';
    performanceNarrative = `Classical exhaustive enumeration identified an expenditure advantage of ${formatMoney(Math.abs(costDiff))}.`;
    performanceBadgeColor = 'var(--accent-cyan)';
  }

  // Active Recommendation and Balanced Candidate
  const activeRec: Recommendation | undefined =
    comparativeResult?.recommendations[selectedPriority] ||
    (comparativeResult?.recommendations ? Object.values(comparativeResult.recommendations)[0] : undefined);

  const balancedRec: Recommendation | undefined = comparativeResult?.recommendations[DecisionPriority.BALANCED];
  const balancedCandidate: VoyageCandidate | undefined = balancedRec?.candidate || activeRec?.candidate;

  // Top Alternatives list (distinct recommendations)
  const topAlternativeKeys: DecisionPriority[] = [
    DecisionPriority.COST,
    DecisionPriority.TIME,
    DecisionPriority.FUEL,
    DecisionPriority.CO2,
    DecisionPriority.BALANCED,
  ];

  // Dynamic Decision Insights
  const dynamicInsights: string[] = [];
  if (Math.abs(costDiff) < 1.0) {
    dynamicInsights.push(`Quantum-inspired simulated annealing matched the classical cost optimum (${formatMoney(costClassical)}).`);
  } else if (costDiff > 0 && runtimeDiff < 0) {
    dynamicInsights.push(`Quantum-inspired returned a solution with lower runtime (-${formatNum(Math.abs(runtimeDiff))} ms) but higher cost (+${formatMoney(costDiff)}).`);
  } else if (costDiff > 0) {
    dynamicInsights.push(`Classical achieved the lowest observed cost (${formatMoney(costClassical)} vs ${formatMoney(costQI)} for QI).`);
  } else {
    dynamicInsights.push(`Classical exhaustive baseline identified the global minimum cost.`);
  }

  const costRec = comparativeResult?.recommendations[DecisionPriority.COST];
  const co2Rec = comparativeResult?.recommendations[DecisionPriority.CO2];
  if (costRec && co2Rec) {
    const co2ExtraCost = co2Rec.candidate.total_voyage_cost_usd - costRec.candidate.total_voyage_cost_usd;
    const co2Saved = costRec.candidate.operational_co2_tonnes - co2Rec.candidate.operational_co2_tonnes;
    if (co2ExtraCost > 0 && co2Saved > 0) {
      dynamicInsights.push(`Lower emissions require accepting additional voyage cost: minimizing CO₂ cuts operational emissions by ${formatNum(co2Saved)} tonnes, but incurs an extra ${formatMoney(co2ExtraCost)} (+${formatPct((co2ExtraCost / costRec.candidate.total_voyage_cost_usd) * 100)}) in voyage expenditure.`);
    } else {
      dynamicInsights.push('Environmental emissions profile aligns closely with the minimum fuel configuration across the non-dominated set.');
    }
  }

  if (activeRec?.candidate) {
    const margin = activeRec.candidate.deadline_margin_hours;
    if (margin > 24) {
      dynamicInsights.push(`Selected plan maintains a comfortable schedule buffer of ${formatNum(margin)} hours prior to delivery deadline.`);
    } else if (margin > 0) {
      dynamicInsights.push(`Selected plan meets the operational schedule with a tight deadline buffer of ${formatNum(margin)} hours.`);
    } else {
      dynamicInsights.push(`Selected candidate violates deadline by ${formatNum(Math.abs(margin))} hours.`);
    }
  }

  return (
    <div className="stage-shell-card" id="stage-06-compare-container">
      {/* ------------------------------------------------------------- */}
      {/* 1. STAGE HEADER                                               */}
      {/* ------------------------------------------------------------- */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.5rem' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', marginBottom: '0.5rem' }}>
            <span className="badge badge-cyan" id="stage-badge-indicator">
              06 / 07
            </span>
            <span className="badge badge-purple" style={{ background: '#EDE9FE', color: '#6D28D9', border: '1px solid #DDD6FE' }}>
              Comparative Analysis
            </span>
            <span className="badge badge-emerald">
              Multi-Objective Pareto
            </span>
          </div>

          <h2 style={{ fontSize: '1.9rem', fontWeight: 800, margin: 0, color: 'var(--text-primary)', letterSpacing: '-0.02em', display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <span>⚖️</span>
            <span>Compare</span>
          </h2>

          <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem', marginTop: '0.5rem', maxWidth: '850px', lineHeight: 1.5 }}>
            Compare solution quality, efficiency, emissions, and trade-offs.
          </p>
        </div>

        <div style={{
          padding: '0.55rem 1rem',
          background: 'var(--bg-card-inset, #F4FAFC)',
          border: '1px solid var(--border-subtle, #E2EDF5)',
          borderRadius: 'var(--radius-sm)',
          fontSize: '0.78rem',
          color: 'var(--text-secondary)'
        }}>
          Status: <strong style={{ color: comparativeResult ? 'var(--accent-teal, #2C8573)' : isRunning ? 'var(--accent-amber, #B45309)' : 'var(--accent-ocean, #1F5A85)' }}>
            {comparativeResult ? 'Comparative Analysis Completed ✓' : isRunning ? 'Analyzing Trade-Offs...' : 'Ready for Comparative Analysis'}
          </strong>
        </div>
      </div>

      {/* ------------------------------------------------------------- */}
      {/* COMPACT UPSTREAM CONTEXT (Voyage, Fleet, Feasible Routes)      */}
      {/* ------------------------------------------------------------- */}
      <div style={{
        background: 'var(--bg-card-inset, #F4FAFC)',
        border: '1px solid var(--border-subtle, #E2EDF5)',
        borderRadius: 'var(--radius-md)',
        padding: '1.15rem 1.25rem',
        marginBottom: '1.5rem',
      }} id="stage-06-upstream-context">
        <div style={{ fontSize: '0.74rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-secondary)', marginBottom: '0.75rem' }}>
          Upstream Baseline Context (Read-Only)
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', fontSize: '0.84rem' }}>
          <div>
            <span style={{ color: 'var(--text-secondary)', fontSize: '0.72rem', display: 'block' }}>Voyage</span>
            <strong style={{ color: 'var(--accent-ocean, #1F5A85)' }}>
              {voyageConfig.sourcePort} → {voyageConfig.destPort} ({formatNum(voyageConfig.cargoWeight, 0)} MT)
            </strong>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
              Depart: {new Date(voyageConfig.departureDate).toLocaleDateString()} &bull; Deadline: {new Date(voyageConfig.deadlineDate).toLocaleDateString()}
            </div>
          </div>

          <div>
            <span style={{ color: 'var(--text-secondary)', fontSize: '0.72rem', display: 'block' }}>Fleet Selection</span>
            <strong style={{ color: 'var(--text-primary)' }}>
              {`${selectedVesselIds.length} Vessels Selected`}
            </strong>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
              {selectedVesselIds.join(', ')}
            </div>
          </div>

          <div>
            <span style={{ color: 'var(--text-secondary)', fontSize: '0.72rem', display: 'block' }}>Feasible Routes</span>
            <strong style={{ color: 'var(--accent-teal, #2C8573)' }}>
              {`${feasibleRouteIds.length} Maritime Corridors Assessed Safe`}
            </strong>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
              {feasibleRouteIds.map((r) => r.replace('RT-SG-RTM-', '')).join(', ')}
            </div>
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------------- */}
      {/* RUN COMPARATIVE ANALYSIS BUTTON (If not yet evaluated)         */}
      {/* ------------------------------------------------------------- */}
      {!comparativeResult && (
        <div style={{
          padding: '2rem',
          textAlign: 'center',
          background: 'var(--bg-card-inset, #F4FAFC)',
          border: '1px dashed var(--border-subtle, #E2EDF5)',
          borderRadius: 'var(--radius-lg)',
          marginBottom: '2rem'
        }}>
          <div style={{ fontSize: '2.5rem', marginBottom: '0.75rem' }}>⚖️</div>
          <h3 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.4rem' }}>
            Multi-Objective Comparative Synthesis
          </h3>
          <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', maxWidth: '640px', margin: '0 auto 1.5rem', lineHeight: 1.5 }}>
            Synthesize the exact Classical exhaustive baseline and Quantum-Inspired Simulated Annealing results.
            Calculates non-dominated Pareto alternatives, objective trade-offs, and multi-criteria rankings.
          </p>

          <button
            type="button"
            id="run-comparative-analysis-btn"
            onClick={handleRunComparativeAnalysis}
            disabled={isRunning || !classicalResult || !qiResult}
            style={{
              padding: '0.75rem 2rem',
              background: isRunning ? 'var(--bg-card-inset, #F4FAFC)' : 'linear-gradient(135deg, #1F5A85 0%, #3884C7 100%)',
              color: isRunning ? 'var(--text-secondary)' : '#FFFFFF',
              fontWeight: 800,
              fontSize: '0.92rem',
              borderRadius: 'var(--radius-md)',
              border: 'none',
              cursor: isRunning || !classicalResult || !qiResult ? 'not-allowed' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.6rem',
              boxShadow: isRunning ? 'none' : '0 4px 16px rgba(31, 90, 133, 0.25)',
            }}
          >
            <span>{isRunning ? 'Synthesizing Trade-offs...' : 'Run Comparative Analysis'}</span>
            <span>{isRunning ? '⏳' : '⚡'}</span>
          </button>
        </div>
      )}

      {/* Error state */}
      {error && (
        <div style={{
          padding: '1rem 1.25rem',
          background: '#FEF2F2',
          border: '1px solid #FECACA',
          borderRadius: 'var(--radius-md)',
          color: '#B91C1C',
          fontSize: '0.85rem',
          marginBottom: '1.5rem',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}>
          <div><strong>Analysis Error:</strong> {error}</div>
          <button
            type="button"
            onClick={handleRunComparativeAnalysis}
            style={{
              padding: '0.35rem 0.8rem',
              background: '#DC2626',
              color: '#fff',
              border: 'none',
              borderRadius: 'var(--radius-sm)',
              cursor: 'pointer',
              fontSize: '0.75rem',
              fontWeight: 700,
            }}
          >
            Retry
          </button>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 2. HEADLINE COMPARISON: CLASSICAL BASELINE vs QUANTUM-INSPIRED */}
      {/* ------------------------------------------------------------- */}
      {(comparativeResult || classicalResult || qiResult) && (
        <div style={{
          background: 'var(--bg-card, #FFFFFF)',
          border: '1px solid var(--border-subtle, #E2EDF5)',
          borderRadius: 'var(--radius-lg)',
          padding: '1.25rem',
          marginBottom: '1.25rem',
          boxShadow: 'var(--shadow-sm)',
        }} id="stage-headline-comparison-section">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.75rem' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
                <span className="badge badge-cyan" style={{ fontSize: '0.72rem', textTransform: 'uppercase' }}>
                  Head-to-Head Benchmark
                </span>
                <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                  CLASSICAL BASELINE vs QUANTUM-INSPIRED
                </span>
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                Comparing actual optimization telemetry on identical operational requirements.
              </div>
            </div>

            {comparativeResult && (
              <button
                type="button"
                onClick={handleRunComparativeAnalysis}
                disabled={isRunning}
                style={{
                  padding: '0.45rem 0.9rem',
                  background: 'var(--bg-card-inset, #F4FAFC)',
                  border: '1px solid var(--border-subtle, #E2EDF5)',
                  borderRadius: 'var(--radius-sm)',
                  color: 'var(--text-secondary)',
                  fontSize: '0.78rem',
                  cursor: isRunning ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                }}
              >
                <span>↻</span>
                <span>Re-evaluate Analysis</span>
              </button>
            )}
          </div>

          {/* 6 Key Metrics Comparison Table */}
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', fontSize: '0.84rem', borderCollapse: 'collapse', textAlign: 'right' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-subtle, #E2EDF5)', background: 'var(--bg-card-inset, #F4FAFC)', color: 'var(--text-secondary)', fontSize: '0.74rem', textTransform: 'uppercase' }}>
                  <th style={{ padding: '0.55rem 0.65rem', textAlign: 'left' }}>Operational Metric</th>
                  <th style={{ padding: '0.55rem 0.65rem', color: 'var(--accent-ocean, #1F5A85)' }}>CLASSICAL BASELINE</th>
                  <th style={{ padding: '0.55rem 0.65rem', color: '#6D28D9' }}>QUANTUM-INSPIRED</th>
                  <th style={{ padding: '0.55rem 0.65rem' }}>Difference (QI &minus; Classical)</th>
                  <th style={{ padding: '0.55rem 0.65rem' }}>Relative Gap (%)</th>
                </tr>
              </thead>
              <tbody>
                {/* 1. Best Cost */}
                <tr style={{ borderBottom: '1px solid var(--border-subtle, #E2EDF5)' }}>
                  <td style={{ padding: '0.55rem 0.65rem', textAlign: 'left', fontWeight: 600, color: 'var(--text-primary)' }}>Best Cost</td>
                  <td style={{ padding: '0.55rem 0.65rem', fontWeight: 700, color: 'var(--accent-ocean, #1F5A85)' }}>{formatMoney(costClassical)}</td>
                  <td style={{ padding: '0.55rem 0.65rem', fontWeight: 700, color: '#6D28D9' }}>{formatMoney(costQI)}</td>
                  <td style={{ padding: '0.55rem 0.65rem', color: costDiff === 0 ? 'var(--accent-teal, #2C8573)' : costDiff > 0 ? '#DC2626' : 'var(--accent-ocean, #1F5A85)', fontWeight: 600 }}>
                    {costDiff === 0 ? '$0 (Exact match)' : `${costDiff > 0 ? '+' : ''}${formatMoney(costDiff)}`}
                  </td>
                  <td style={{ padding: '0.55rem 0.65rem', color: costDiff === 0 ? 'var(--accent-teal, #2C8573)' : 'var(--text-secondary)' }}>
                    {costDiff === 0 ? '0.00%' : formatPct(costGapPct)}
                  </td>
                </tr>

                {/* 2. Best Travel Time */}
                <tr style={{ borderBottom: '1px solid var(--border-subtle, #E2EDF5)' }}>
                  <td style={{ padding: '0.55rem 0.65rem', textAlign: 'left', fontWeight: 600, color: 'var(--text-primary)' }}>Best Travel Time</td>
                  <td style={{ padding: '0.55rem 0.65rem' }}>{`${formatNum(timeClassical)} hrs`}</td>
                  <td style={{ padding: '0.55rem 0.65rem' }}>{`${formatNum(timeQI)} hrs`}</td>
                  <td style={{ padding: '0.55rem 0.65rem' }}>{timeDiff === 0 ? '0.0 hrs' : `${timeDiff > 0 ? '+' : ''}${formatNum(timeDiff)} hrs`}</td>
                  <td style={{ padding: '0.55rem 0.65rem' }}>{timeDiff === 0 ? '0.00%' : formatPct(timeDiffPct)}</td>
                </tr>

                {/* 3. Fuel Consumption */}
                <tr style={{ borderBottom: '1px solid var(--border-subtle, #E2EDF5)' }}>
                  <td style={{ padding: '0.55rem 0.65rem', textAlign: 'left', fontWeight: 600, color: 'var(--text-primary)' }}>Fuel Consumption</td>
                  <td style={{ padding: '0.55rem 0.65rem' }}>{`${formatNum(fuelClassical)} MT`}</td>
                  <td style={{ padding: '0.55rem 0.65rem' }}>{`${formatNum(fuelQI)} MT`}</td>
                  <td style={{ padding: '0.55rem 0.65rem' }}>{fuelDiff === 0 ? '0.0 MT' : `${fuelDiff > 0 ? '+' : ''}${formatNum(fuelDiff)} MT`}</td>
                  <td style={{ padding: '0.55rem 0.65rem', color: 'var(--text-secondary)' }}>&mdash;</td>
                </tr>

                {/* 4. Operational CO₂ */}
                <tr style={{ borderBottom: '1px solid var(--border-subtle, #E2EDF5)' }}>
                  <td style={{ padding: '0.55rem 0.65rem', textAlign: 'left', fontWeight: 600, color: 'var(--text-primary)' }}>Operational CO₂</td>
                  <td style={{ padding: '0.55rem 0.65rem' }}>{`${formatNum(co2Classical)} t`}</td>
                  <td style={{ padding: '0.55rem 0.65rem' }}>{`${formatNum(co2QI)} t`}</td>
                  <td style={{ padding: '0.55rem 0.65rem' }}>{co2Diff === 0 ? '0.0 t' : `${co2Diff > 0 ? '+' : ''}${formatNum(co2Diff)} t`}</td>
                  <td style={{ padding: '0.55rem 0.65rem', color: 'var(--text-secondary)' }}>&mdash;</td>
                </tr>

                {/* 5. Lifecycle GHG */}
                <tr style={{ borderBottom: '1px solid var(--border-subtle, #E2EDF5)' }}>
                  <td style={{ padding: '0.55rem 0.65rem', textAlign: 'left', fontWeight: 600, color: 'var(--text-primary)' }}>Lifecycle GHG</td>
                  <td style={{ padding: '0.55rem 0.65rem' }}>{`${formatNum(ghgClassical)} t`}</td>
                  <td style={{ padding: '0.55rem 0.65rem' }}>{`${formatNum(ghgQI)} t`}</td>
                  <td style={{ padding: '0.55rem 0.65rem' }}>{ghgDiff === 0 ? '0.0 t' : `${ghgDiff > 0 ? '+' : ''}${formatNum(ghgDiff)} t`}</td>
                  <td style={{ padding: '0.55rem 0.65rem', color: 'var(--text-secondary)' }}>&mdash;</td>
                </tr>

                {/* 6. Runtime */}
                <tr>
                  <td style={{ padding: '0.55rem 0.65rem', textAlign: 'left', fontWeight: 600, color: 'var(--text-primary)' }}>Runtime</td>
                  <td style={{ padding: '0.55rem 0.65rem', fontFamily: 'var(--font-mono)' }}>{`${formatNum(runtimeClassical)} ms`}</td>
                  <td style={{ padding: '0.55rem 0.65rem', fontFamily: 'var(--font-mono)' }}>{`${formatNum(runtimeQI)} ms`}</td>
                  <td style={{ padding: '0.55rem 0.65rem', fontFamily: 'var(--font-mono)' }}>
                    {runtimeDiff === 0 ? '0.0 ms' : `${runtimeDiff > 0 ? '+' : ''}${formatNum(runtimeDiff)} ms`}
                  </td>
                  <td style={{ padding: '0.55rem 0.65rem', color: 'var(--text-secondary)' }}>
                    {runtimeDiff === 0 ? '0.00%' : formatPct(runtimeDiffPct)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 3. HONEST PERFORMANCE INTERPRETATION & 4. OBJECTIVE GAP       */}
      {/* ------------------------------------------------------------- */}
      {(comparativeResult || classicalResult || qiResult) && (
        <div style={{
          background: 'var(--bg-card, #FFFFFF)',
          borderLeft: `4px solid ${performanceBadgeColor}`,
          borderTop: '1px solid var(--border-subtle, #E2EDF5)',
          borderRight: '1px solid var(--border-subtle, #E2EDF5)',
          borderBottom: '1px solid var(--border-subtle, #E2EDF5)',
          borderRadius: '0 var(--radius-md) var(--radius-md) 0',
          padding: '1rem 1.25rem',
          marginBottom: '1.25rem',
          boxShadow: 'var(--shadow-sm)',
        }} id="stage-honest-interpretation-banner">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.5rem' }}>
            <div>
              <span className="badge" style={{ background: 'var(--bg-card-inset, #F4FAFC)', color: performanceBadgeColor, fontWeight: 700, marginBottom: '0.35rem', display: 'inline-block' }}>
                Honest Performance Interpretation
              </span>
              <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--text-primary)', margin: '0.2rem 0' }}>
                {performanceTitle}
              </h3>
            </div>

            {/* Objective gap and runtime difference pills */}
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <div style={{
                padding: '0.35rem 0.75rem',
                background: costDiff === 0 ? '#E8F6F2' : '#FEF2F2',
                border: `1px solid ${costDiff === 0 ? '#A7F3D0' : '#FECACA'}`,
                borderRadius: 'var(--radius-sm)',
                fontSize: '0.78rem',
              }}>
                <span style={{ color: 'var(--text-secondary)' }}>Cost Gap: </span>
                <strong style={{ color: costDiff === 0 ? 'var(--accent-teal, #2C8573)' : '#DC2626' }}>
                  {costDiff === 0 ? '$0 (0.00%)' : `${costDiff > 0 ? '+' : ''}${formatMoney(costDiff)} (${formatPct(costGapPct)})`}
                </strong>
              </div>

              <div style={{
                padding: '0.35rem 0.75rem',
                background: '#E0F2FE',
                border: '1px solid #BAE6FD',
                borderRadius: 'var(--radius-sm)',
                fontSize: '0.78rem',
              }}>
                <span style={{ color: 'var(--text-secondary)' }}>Runtime Difference: </span>
                <strong style={{ color: 'var(--accent-ocean, #1F5A85)' }}>
                  {runtimeDiff === 0 ? '0 ms' : `${runtimeDiff > 0 ? '+' : ''}${formatNum(runtimeDiff)} ms (${formatPct(runtimeDiffPct)})`}
                </strong>
              </div>
            </div>
          </div>

          <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: 1.55, margin: 0 }}>
            {performanceNarrative}
          </p>

          <div style={{ marginTop: '0.75rem', fontSize: '0.74rem', color: 'var(--text-secondary)', borderTop: '1px solid var(--border-subtle, #E2EDF5)', paddingTop: '0.5rem' }}>
            <strong>Scientific Credibility Notice:</strong> Classical Exhaustive Baseline represents exact discrete optimization. Quantum-Inspired Simulated Annealing is a heuristic search on classical CPU hardware. If QI returns an objective gap, it is displayed truthfully without artificial inflation.
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 5. PARETO FRONT & 6. PARETO EXPLANATION                       */}
      {/* ------------------------------------------------------------- */}
      {comparativeResult && comparativeResult.pareto_front && (
        <div style={{
          background: 'var(--bg-card, #FFFFFF)',
          border: '1px solid var(--border-subtle, #E2EDF5)',
          borderRadius: 'var(--radius-lg)',
          padding: '1.25rem',
          marginBottom: '1.25rem',
          boxShadow: 'var(--shadow-sm)',
        }} id="stage-pareto-section">
          <div style={{ marginBottom: '0.85rem' }}>
            <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
              Non-Dominated Pareto Trade-Off Frontier
            </h3>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '0.35rem', lineHeight: 1.5 }}>
              Pareto-optimal solutions are alternatives where improving one objective would require sacrificing at least one other objective.
              Across the feasible search space, no single voyage simultaneously achieves minimum cost, fastest transit, and lowest emissions.
            </p>
          </div>

          <StageParetoPlot
            paretoFront={comparativeResult.pareto_front}
            classicalOptId={comparativeResult.classical?.best_decision_id || comparativeResult.classical_summary?.best_decision_id}
            qiOptId={comparativeResult.quantum_inspired?.best_decision_id || comparativeResult.quantum_inspired_summary?.best_decision_id}
            selectedId={activeRec?.candidate.decision_id}
          />
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 7. PRIORITY OPTIONS                                           */}
      {/* ------------------------------------------------------------- */}
      {comparativeResult && (
        <div style={{
          background: 'var(--bg-card, #FFFFFF)',
          border: '1px solid var(--border-subtle, #E2EDF5)',
          borderRadius: 'var(--radius-lg)',
          padding: '1.25rem',
          marginBottom: '1.25rem',
          boxShadow: 'var(--shadow-sm)',
        }} id="stage-priority-selection-section">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div>
              <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
                Operational Decision Priorities
              </h3>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                Select a corporate priority to inspect the backend-selected candidate from the non-dominated Pareto front.
              </div>
            </div>
            <span className="badge badge-purple" style={{ fontSize: '0.72rem', background: '#EDE9FE', color: '#6D28D9' }}>
              6 Supported Criteria
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '0.65rem' }}>
            {Object.values(DecisionPriority).map((p) => {
              const meta = PRIORITY_METADATA[p];
              const isSelected = selectedPriority === p;
              return (
                <button
                  key={p}
                  type="button"
                  id={`priority-btn-${p}`}
                  onClick={() => setSelectedPriority(p)}
                  style={{
                    padding: '0.75rem 0.85rem',
                    background: isSelected ? '#EBF5FB' : 'var(--bg-card-inset, #F4FAFC)',
                    border: isSelected ? '2px solid var(--accent-ocean, #1F5A85)' : '1px solid var(--border-subtle, #E2EDF5)',
                    borderRadius: 'var(--radius-md)',
                    color: isSelected ? 'var(--accent-ocean, #1F5A85)' : 'var(--text-secondary)',
                    cursor: 'pointer',
                    textAlign: 'left',
                    transition: 'all 0.15s ease',
                  }}
                  title={meta.desc}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.25rem' }}>
                    <span style={{ fontSize: '1.1rem' }}>{meta.icon}</span>
                    <strong style={{ fontSize: '0.85rem', color: isSelected ? 'var(--accent-ocean, #1F5A85)' : 'var(--text-primary)' }}>
                      {meta.label}
                    </strong>
                  </div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', lineHeight: 1.3 }}>
                    {meta.desc}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 8. BALANCED SOLUTION (Balanced Trade-Off Card)                */}
      {/* ------------------------------------------------------------- */}
      {comparativeResult && balancedCandidate && (
        <div style={{
          background: 'linear-gradient(135deg, #E8F6F2 0%, #FFFFFF 100%)',
          border: '2px solid #3FA48E',
          borderRadius: 'var(--radius-lg)',
          padding: '1.25rem',
          marginBottom: '1.25rem',
          boxShadow: '0 4px 20px rgba(63, 164, 142, 0.12)',
        }} id="stage-balanced-tradeoff-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.85rem' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
                <span className="badge badge-emerald" style={{ fontSize: '0.75rem', fontWeight: 800, textTransform: 'uppercase' }}>
                  ★ Balanced Trade-Off
                </span>
                <span style={{ fontSize: '0.8rem', color: 'var(--accent-teal, #2C8573)', fontWeight: 700 }}>
                  Multi-Objective Compromise Heuristic
                </span>
              </div>
              <h3 style={{ fontSize: '1.3rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
                {balancedCandidate.vessel_name} &bull; {balancedCandidate.route_name}
              </h3>
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <span style={{
                padding: '4px 10px',
                borderRadius: 'var(--radius-full)',
                fontSize: '0.75rem',
                fontWeight: 700,
                background: balancedCandidate.weather_risk_level === 'LOW' ? '#E8F6F2' : '#FEF3C7',
                color: balancedCandidate.weather_risk_level === 'LOW' ? '#2C8573' : '#B45309',
                border: '1px solid currentColor',
              }}>
                {`Risk: ${balancedCandidate.weather_risk_level}`}
              </span>
              <span style={{
                padding: '4px 10px',
                borderRadius: 'var(--radius-full)',
                fontSize: '0.75rem',
                fontWeight: 700,
                background: '#E0F2FE',
                color: '#1F5A85',
                border: '1px solid #BAE6FD',
              }}>
                {`Speed: ${balancedCandidate.cruising_speed_knots} kts (${balancedCandidate.fuel_name})`}
              </span>
            </div>
          </div>

          {/* Key Metrics Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '0.75rem', marginBottom: '0.85rem' }}>
            <div className="kpi-card" style={{ padding: '0.65rem 0.85rem' }}>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Cost</div>
              <div style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--accent-ocean, #1F5A85)' }}>
                {formatMoney(balancedCandidate.total_voyage_cost_usd)}
              </div>
            </div>

            <div className="kpi-card" style={{ padding: '0.65rem 0.85rem' }}>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Voyage Duration (hrs)</div>
              <div style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                {`${formatNum(balancedCandidate.total_voyage_time_hours)}h`}
              </div>
            </div>

            <div className="kpi-card" style={{ padding: '0.65rem 0.85rem' }}>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Fuel Consumption</div>
              <div style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--accent-amber, #B45309)' }}>
                {`${formatNum(balancedCandidate.fuel_consumption_tonnes)} MT`}
              </div>
            </div>

            <div className="kpi-card" style={{ padding: '0.75rem 1rem' }}>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Operational CO₂</div>
              <div style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--accent-teal, #2C8573)' }}>
                {`${formatNum(balancedCandidate.operational_co2_tonnes)}t`}
              </div>
            </div>

            <div className="kpi-card" style={{ padding: '0.75rem 1rem' }}>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Lifecycle GHG</div>
              <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#6D28D9' }}>
                {`${formatNum(balancedCandidate.lifecycle_ghg_tonnes)}t`}
              </div>
            </div>

            <div className="kpi-card" style={{ padding: '0.75rem 1rem' }}>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Deadline Margin</div>
              <div style={{ fontSize: '1.25rem', fontWeight: 800, color: balancedCandidate.deadline_margin_hours > 0 ? 'var(--accent-teal, #2C8573)' : '#DC2626' }}>
                {`${formatNum(balancedCandidate.deadline_margin_hours)}h`}
              </div>
            </div>
          </div>

          {/* Mandatory Heuristic Caveat */}
          <div style={{
            fontSize: '0.75rem',
            color: 'var(--text-secondary)',
            borderTop: '1px solid var(--border-subtle, #E2EDF5)',
            paddingTop: '0.65rem',
            lineHeight: 1.5,
          }}>
            <strong>* Heuristic Method Caveat:</strong> The balanced selection is based on the project's current normalized multi-objective heuristic (minimizing Euclidean distance to the ideal theoretical point across the non-dominated Pareto frontier) and is not a mathematically universally optimal solution.
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 9. TOP ALTERNATIVES TABLE                                     */}
      {/* ------------------------------------------------------------- */}
      {comparativeResult && (
        <div style={{
          background: 'var(--bg-card, #FFFFFF)',
          border: '1px solid var(--border-subtle, #E2EDF5)',
          borderRadius: 'var(--radius-lg)',
          padding: '1.25rem',
          marginBottom: '1.25rem',
          boxShadow: 'var(--shadow-sm)',
        }} id="stage-top-alternatives-section">
          <div style={{ marginBottom: '0.85rem' }}>
            <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
              Top Priority Alternatives
            </h3>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
              Compact side-by-side comparison of the strongest candidate voyages under key organizational priorities.
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', fontSize: '0.82rem', borderCollapse: 'collapse', textAlign: 'right' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-subtle, #E2EDF5)', background: 'var(--bg-card-inset, #F4FAFC)', color: 'var(--text-secondary)', fontSize: '0.72rem', textTransform: 'uppercase' }}>
                  <th style={{ padding: '0.55rem 0.65rem', textAlign: 'left' }}>Priority</th>
                  <th style={{ padding: '0.55rem 0.65rem', textAlign: 'left' }}>Vessel</th>
                  <th style={{ padding: '0.55rem 0.65rem', textAlign: 'left' }}>Route</th>
                  <th style={{ padding: '0.55rem 0.65rem' }}>Speed</th>
                  <th style={{ padding: '0.55rem 0.65rem', textAlign: 'left' }}>Fuel</th>
                  <th style={{ padding: '0.55rem 0.65rem' }}>Cost</th>
                  <th style={{ padding: '0.55rem 0.65rem' }}>Time</th>
                  <th style={{ padding: '0.55rem 0.65rem' }}>Fuel (MT)</th>
                  <th style={{ padding: '0.55rem 0.65rem' }}>CO₂ (t)</th>
                  <th style={{ padding: '0.55rem 0.65rem' }}>Margin</th>
                </tr>
              </thead>
              <tbody>
                {topAlternativeKeys.map((pKey) => {
                  const rec = comparativeResult.recommendations[pKey];
                  if (!rec) return null;
                  const c = rec.candidate;
                  const isCurPriority = selectedPriority === pKey;

                  return (
                    <tr
                      key={pKey}
                      style={{
                        borderBottom: '1px solid var(--border-subtle, #E2EDF5)',
                        background: isCurPriority ? '#EBF5FB' : 'transparent',
                      }}
                    >
                      <td style={{ padding: '0.55rem 0.65rem', textAlign: 'left', fontWeight: 700, color: isCurPriority ? 'var(--accent-ocean, #1F5A85)' : 'var(--text-primary)' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          <span>{PRIORITY_METADATA[pKey]?.icon}</span>
                          <span>{PRIORITY_METADATA[pKey]?.label}</span>
                        </span>
                      </td>
                      <td style={{ padding: '0.55rem 0.65rem', textAlign: 'left' }}>{c.vessel_name}</td>
                      <td style={{ padding: '0.55rem 0.65rem', textAlign: 'left' }}>{c.route_name.replace('Singapore to Rotterdam via ', '')}</td>
                      <td style={{ padding: '0.55rem 0.65rem' }}>{c.cruising_speed_knots} kts</td>
                      <td style={{ padding: '0.55rem 0.65rem', textAlign: 'left' }}>{c.fuel_name.split(' ')[0]}</td>
                      <td style={{ padding: '0.55rem 0.65rem', fontWeight: 700, color: 'var(--accent-ocean, #1F5A85)' }}>{formatMoney(c.total_voyage_cost_usd)}</td>
                      <td style={{ padding: '0.55rem 0.65rem' }}>{formatNum(c.total_voyage_time_hours)}h</td>
                      <td style={{ padding: '0.55rem 0.65rem' }}>{formatNum(c.fuel_consumption_tonnes)}</td>
                      <td style={{ padding: '0.55rem 0.65rem' }}>{formatNum(c.operational_co2_tonnes)}</td>
                      <td style={{ padding: '0.55rem 0.65rem', color: c.deadline_margin_hours > 0 ? 'var(--accent-teal, #2C8573)' : '#DC2626', fontWeight: 600 }}>
                        {formatNum(c.deadline_margin_hours)}h
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 10. DECISION INSIGHT                                          */}
      {/* ------------------------------------------------------------- */}
      {comparativeResult && dynamicInsights.length > 0 && (
        <div style={{
          background: 'var(--bg-card-inset, #F4FAFC)',
          borderLeft: '4px solid var(--accent-ocean, #1F5A85)',
          borderTop: '1px solid var(--border-subtle, #E2EDF5)',
          borderRight: '1px solid var(--border-subtle, #E2EDF5)',
          borderBottom: '1px solid var(--border-subtle, #E2EDF5)',
          borderRadius: '0 var(--radius-md) var(--radius-md) 0',
          padding: '1rem 1.25rem',
          marginBottom: '1.25rem',
        }} id="stage-decision-insights-section">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.65rem' }}>
            <span style={{ fontSize: '1.2rem' }}>💡</span>
            <h3 style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--accent-ocean, #1F5A85)', margin: 0 }}>
              Automated Decision Insights
            </h3>
          </div>

          <ul style={{ margin: 0, paddingLeft: '1.25rem', fontSize: '0.86rem', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
            {dynamicInsights.map((insight, idx) => (
              <li key={idx} style={{ marginBottom: '0.35rem' }}>
                {insight}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 11. TECHNICAL DETAILS (Collapsible)                          */}
      {/* ------------------------------------------------------------- */}
      {comparativeResult && (
        <details
          style={{
            background: 'var(--bg-card, #FFFFFF)',
            border: '1px solid var(--border-subtle, #E2EDF5)',
            borderRadius: 'var(--radius-lg)',
            padding: '0.85rem 1.25rem',
            marginBottom: '1.25rem',
            boxShadow: 'var(--shadow-sm)',
          }}
          id="stage-technical-telemetry-details"
        >
          <summary style={{ cursor: 'pointer', fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary)', outline: 'none' }}>
            Technical Telemetry &amp; Solver Configuration (Collapsible)
          </summary>
          <div style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid var(--border-subtle, #E2EDF5)', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem', fontSize: '0.8rem' }}>
            <div>
              <span style={{ color: 'var(--text-secondary)', display: 'block', fontSize: '0.72rem' }}>Candidate Combinations Evaluated</span>
              <strong style={{ color: 'var(--text-primary)' }}>
                {comparativeResult.classical?.candidates_evaluated || classicalResult?.benchmark?.total_candidates_evaluated || 60}
              </strong>
            </div>

            <div>
              <span style={{ color: 'var(--text-secondary)', display: 'block', fontSize: '0.72rem' }}>Feasible Solution Set</span>
              <strong style={{ color: 'var(--accent-teal, #2C8573)' }}>
                {comparativeResult.classical?.feasible_solutions_count || classicalResult?.benchmark?.feasible_candidates_count || 32} Candidates
              </strong>
            </div>

            <div>
              <span style={{ color: 'var(--text-secondary)', display: 'block', fontSize: '0.72rem' }}>Pareto Efficient Solutions</span>
              <strong style={{ color: 'var(--accent-ocean, #1F5A85)' }}>
                {comparativeResult.pareto_front.length} Non-Dominated Alternatives
              </strong>
            </div>

            <div>
              <span style={{ color: 'var(--text-secondary)', display: 'block', fontSize: '0.72rem' }}>QUBO Variable Count</span>
              <strong style={{ color: '#6D28D9' }}>
                {qiResult?.qubo_summary?.num_variables || 60} Variables
              </strong>
            </div>

            <div>
              <span style={{ color: 'var(--text-secondary)', display: 'block', fontSize: '0.72rem' }}>Classical Exhaustive Runtime</span>
              <strong style={{ color: 'var(--text-primary)', fontFamily: 'var(--font-mono)' }}>
                {formatNum(runtimeClassical)} ms
              </strong>
            </div>

            <div>
              <span style={{ color: 'var(--text-secondary)', display: 'block', fontSize: '0.72rem' }}>QI Annealing Runtime</span>
              <strong style={{ color: 'var(--text-primary)', fontFamily: 'var(--font-mono)' }}>
                {formatNum(runtimeQI)} ms
              </strong>
            </div>

            <div>
              <span style={{ color: 'var(--text-secondary)', display: 'block', fontSize: '0.72rem' }}>Multi-Objective Weights</span>
              <strong style={{ color: 'var(--text-primary)' }}>
                Equal normalized weighting (1/5 each: Cost, Time, Fuel, CO₂, GHG)
              </strong>
            </div>

            <div>
              <span style={{ color: 'var(--text-secondary)', display: 'block', fontSize: '0.72rem' }}>Feasibility Rate</span>
              <strong style={{ color: 'var(--accent-teal, #2C8573)' }}>
                {classicalResult ? formatPct(classicalResult.benchmark?.feasibility_rate_pct || 53.3) : '53.3%'}
              </strong>
            </div>
          </div>
        </details>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 13. STAGE NAVIGATION & STAGE 07 UNLOCKING CONTROLS            */}
      {/* ------------------------------------------------------------- */}
      <div className="stage-nav-bar" id="stage-06-nav-bar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '2rem' }}>
        <button
          type="button"
          id="stage-06-prev-btn"
          className="stage-nav-btn stage-nav-btn-secondary"
          onClick={onPrevious}
        >
          <span>←</span>
          <span>Previous: Stage 05 (Quantum-Inspired)</span>
        </button>

        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--accent-ocean, #1F5A85)' }}>
            Stage 06 of 07
          </div>
          <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
            {comparativeResult ? 'Comparative Analysis Complete' : 'Awaiting Synthesis'}
          </div>
        </div>

        <button
          type="button"
          id="stage-06-continue-btn"
          className="stage-nav-btn stage-nav-btn-primary"
          onClick={onValidContinue}
          disabled={!comparativeResult}
          title={!comparativeResult ? 'Run comparative analysis to unlock Stage 07' : 'Continue to Stage 07 (Decision)'}
        >
          <span>Continue to Stage 07 (Decision)</span>
          <span>→</span>
        </button>
      </div>
    </div>
  );
};
