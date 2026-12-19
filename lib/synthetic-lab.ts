/**
 * Deterministic SYNTHETIC LAB FIXTURE data for Standread Next local interactive labs.
 * These players, clubs, and metrics are strictly synthetic — NOT real footballers or observed match statistics.
 */

export type TacticalPosition = 'GK' | 'CB' | 'FB' | 'DM' | 'CM' | 'AM' | 'WINGER' | 'STRIKER'

export interface LabSquadPlayer {
  player_id: string
  name: string
  shirt: number
  age: number
  preferred_foot: 'Left' | 'Right'
  positions: TacticalPosition[]
  available: boolean
  eligible: boolean
  tactical_suitability: number
  matchup_advantage: number
  collective_chemistry: number
  form_readiness: number
  workload_risk: number
  attack: number
  defense: number
  midfield: number
  pressing: number
  goalkeeping: number
}

export const SYNTHETIC_LAB_SQUAD: LabSquadPlayer[] = [
  { player_id: 'sr-lab-gk-1', name: 'A. Mensah', shirt: 1, age: 27, preferred_foot: 'Right', positions: ['GK'], available: true, eligible: true, tactical_suitability: 82, matchup_advantage: 74, collective_chemistry: 84, form_readiness: 80, workload_risk: 18, attack: 35, defense: 78, midfield: 58, pressing: 40, goalkeeping: 84 },
  { player_id: 'sr-lab-gk-2', name: 'D. Kowalski', shirt: 13, age: 22, preferred_foot: 'Left', positions: ['GK'], available: true, eligible: true, tactical_suitability: 74, matchup_advantage: 69, collective_chemistry: 72, form_readiness: 76, workload_risk: 12, attack: 32, defense: 71, midfield: 62, pressing: 42, goalkeeping: 75 },
  { player_id: 'sr-lab-cb-1', name: 'L. Boateng', shirt: 4, age: 25, preferred_foot: 'Right', positions: ['CB'], available: true, eligible: true, tactical_suitability: 84, matchup_advantage: 81, collective_chemistry: 85, form_readiness: 79, workload_risk: 28, attack: 48, defense: 86, midfield: 68, pressing: 70, goalkeeping: 20 },
  { player_id: 'sr-lab-cb-2', name: 'M. Silva', shirt: 5, age: 23, preferred_foot: 'Left', positions: ['CB'], available: true, eligible: true, tactical_suitability: 81, matchup_advantage: 79, collective_chemistry: 82, form_readiness: 83, workload_risk: 24, attack: 52, defense: 82, midfield: 74, pressing: 72, goalkeeping: 20 },
  { player_id: 'sr-lab-cb-3', name: 'T. Okafor', shirt: 15, age: 20, preferred_foot: 'Left', positions: ['CB', 'FB'], available: true, eligible: true, tactical_suitability: 76, matchup_advantage: 75, collective_chemistry: 74, form_readiness: 84, workload_risk: 16, attack: 55, defense: 77, midfield: 66, pressing: 76, goalkeeping: 20 },
  { player_id: 'sr-lab-fb-1', name: 'R. Alvarez', shirt: 2, age: 24, preferred_foot: 'Right', positions: ['FB'], available: true, eligible: true, tactical_suitability: 80, matchup_advantage: 76, collective_chemistry: 81, form_readiness: 78, workload_risk: 35, attack: 72, defense: 76, midfield: 72, pressing: 81, goalkeeping: 20 },
  { player_id: 'sr-lab-fb-2', name: 'S. Ndiaye', shirt: 3, age: 21, preferred_foot: 'Left', positions: ['FB', 'WINGER'], available: true, eligible: true, tactical_suitability: 79, matchup_advantage: 78, collective_chemistry: 77, form_readiness: 86, workload_risk: 22, attack: 76, defense: 74, midfield: 71, pressing: 83, goalkeeping: 20 },
  { player_id: 'sr-lab-fb-3', name: 'K. Takahashi', shirt: 12, age: 26, preferred_foot: 'Right', positions: ['FB', 'CB'], available: true, eligible: true, tactical_suitability: 75, matchup_advantage: 73, collective_chemistry: 79, form_readiness: 74, workload_risk: 20, attack: 64, defense: 79, midfield: 69, pressing: 75, goalkeeping: 20 },
  { player_id: 'sr-lab-dm-1', name: 'J. Lindqvist', shirt: 6, age: 26, preferred_foot: 'Right', positions: ['DM', 'CM'], available: true, eligible: true, tactical_suitability: 85, matchup_advantage: 80, collective_chemistry: 86, form_readiness: 81, workload_risk: 32, attack: 62, defense: 83, midfield: 85, pressing: 82, goalkeeping: 20 },
  { player_id: 'sr-lab-dm-2', name: 'E. Diallo', shirt: 16, age: 20, preferred_foot: 'Right', positions: ['DM', 'CB'], available: true, eligible: true, tactical_suitability: 77, matchup_advantage: 79, collective_chemistry: 73, form_readiness: 85, workload_risk: 15, attack: 58, defense: 81, midfield: 74, pressing: 84, goalkeeping: 20 },
  { player_id: 'sr-lab-cm-1', name: 'N. Costa', shirt: 8, age: 24, preferred_foot: 'Right', positions: ['CM', 'AM'], available: true, eligible: true, tactical_suitability: 83, matchup_advantage: 78, collective_chemistry: 84, form_readiness: 82, workload_risk: 30, attack: 77, defense: 71, midfield: 86, pressing: 79, goalkeeping: 20 },
  { player_id: 'sr-lab-cm-2', name: 'H. Vermeer', shirt: 14, age: 28, preferred_foot: 'Left', positions: ['CM', 'DM'], available: true, eligible: true, tactical_suitability: 80, matchup_advantage: 74, collective_chemistry: 85, form_readiness: 76, workload_risk: 27, attack: 69, defense: 75, midfield: 83, pressing: 73, goalkeeping: 20 },
  { player_id: 'sr-lab-am-1', name: 'P. Benitez', shirt: 10, age: 22, preferred_foot: 'Left', positions: ['AM', 'WINGER', 'CM'], available: true, eligible: true, tactical_suitability: 86, matchup_advantage: 82, collective_chemistry: 80, form_readiness: 85, workload_risk: 24, attack: 86, defense: 58, midfield: 84, pressing: 76, goalkeeping: 20 },
  { player_id: 'sr-lab-w-1', name: 'C. Appiah', shirt: 7, age: 21, preferred_foot: 'Right', positions: ['WINGER', 'AM'], available: true, eligible: true, tactical_suitability: 82, matchup_advantage: 84, collective_chemistry: 78, form_readiness: 88, workload_risk: 21, attack: 85, defense: 56, midfield: 74, pressing: 85, goalkeeping: 20 },
  { player_id: 'sr-lab-w-2', name: 'F. Moreau', shirt: 11, age: 25, preferred_foot: 'Left', positions: ['WINGER', 'STRIKER'], available: true, eligible: true, tactical_suitability: 81, matchup_advantage: 80, collective_chemistry: 82, form_readiness: 79, workload_risk: 34, attack: 83, defense: 54, midfield: 72, pressing: 78, goalkeeping: 20 },
  { player_id: 'sr-lab-w-3', name: 'Y. Sato', shirt: 17, age: 19, preferred_foot: 'Left', positions: ['WINGER', 'FB'], available: true, eligible: true, tactical_suitability: 76, matchup_advantage: 79, collective_chemistry: 72, form_readiness: 87, workload_risk: 14, attack: 78, defense: 65, midfield: 70, pressing: 86, goalkeeping: 20 },
  { player_id: 'sr-lab-st-1', name: 'G. Rossi', shirt: 9, age: 26, preferred_foot: 'Right', positions: ['STRIKER'], available: true, eligible: true, tactical_suitability: 84, matchup_advantage: 77, collective_chemistry: 83, form_readiness: 80, workload_risk: 31, attack: 86, defense: 49, midfield: 64, pressing: 74, goalkeeping: 20 },
  { player_id: 'sr-lab-st-2', name: 'B. Chukwu', shirt: 19, age: 21, preferred_foot: 'Left', positions: ['STRIKER', 'WINGER'], available: true, eligible: true, tactical_suitability: 80, matchup_advantage: 85, collective_chemistry: 76, form_readiness: 87, workload_risk: 17, attack: 84, defense: 52, midfield: 62, pressing: 84, goalkeeping: 20 },
  { player_id: 'sr-lab-st-3', name: 'I. Petrov', shirt: 21, age: 29, preferred_foot: 'Right', positions: ['STRIKER'], available: true, eligible: true, tactical_suitability: 75, matchup_advantage: 72, collective_chemistry: 78, form_readiness: 71, workload_risk: 29, attack: 79, defense: 46, midfield: 58, pressing: 68, goalkeeping: 20 },
]

export const FORMATION_SLOTS_UI: Record<
  '4-3-3' | '4-2-3-1' | '3-5-2' | '4-4-2',
  Array<{ slotIndex: number; pos: TacticalPosition; label: string; x: number; y: number }>
> = {
  '4-3-3': [
    { slotIndex: 0, pos: 'GK', label: 'GK', x: 7, y: 34 },
    { slotIndex: 1, pos: 'FB', label: 'LB', x: 24, y: 11 },
    { slotIndex: 2, pos: 'CB', label: 'LCB', x: 21, y: 25 },
    { slotIndex: 3, pos: 'CB', label: 'RCB', x: 21, y: 43 },
    { slotIndex: 4, pos: 'FB', label: 'RB', x: 24, y: 57 },
    { slotIndex: 5, pos: 'DM', label: 'DM', x: 42, y: 34 },
    { slotIndex: 6, pos: 'CM', label: 'LCM', x: 54, y: 19 },
    { slotIndex: 7, pos: 'CM', label: 'RCM', x: 54, y: 49 },
    { slotIndex: 8, pos: 'WINGER', label: 'LW', x: 74, y: 13 },
    { slotIndex: 9, pos: 'STRIKER', label: 'ST', x: 82, y: 34 },
    { slotIndex: 10, pos: 'WINGER', label: 'RW', x: 74, y: 55 },
  ],
  '4-2-3-1': [
    { slotIndex: 0, pos: 'GK', label: 'GK', x: 7, y: 34 },
    { slotIndex: 1, pos: 'FB', label: 'LB', x: 24, y: 11 },
    { slotIndex: 2, pos: 'CB', label: 'LCB', x: 21, y: 25 },
    { slotIndex: 3, pos: 'CB', label: 'RCB', x: 21, y: 43 },
    { slotIndex: 4, pos: 'FB', label: 'RB', x: 24, y: 57 },
    { slotIndex: 5, pos: 'DM', label: 'LDM', x: 41, y: 24 },
    { slotIndex: 6, pos: 'DM', label: 'RDM', x: 41, y: 44 },
    { slotIndex: 7, pos: 'WINGER', label: 'LAM', x: 64, y: 13 },
    { slotIndex: 8, pos: 'AM', label: 'CAM', x: 64, y: 34 },
    { slotIndex: 9, pos: 'WINGER', label: 'RAM', x: 64, y: 55 },
    { slotIndex: 10, pos: 'STRIKER', label: 'ST', x: 83, y: 34 },
  ],
  '3-5-2': [
    { slotIndex: 0, pos: 'GK', label: 'GK', x: 7, y: 34 },
    { slotIndex: 1, pos: 'CB', label: 'LCB', x: 21, y: 18 },
    { slotIndex: 2, pos: 'CB', label: 'CB', x: 19, y: 34 },
    { slotIndex: 3, pos: 'CB', label: 'RCB', x: 21, y: 50 },
    { slotIndex: 4, pos: 'FB', label: 'LWB', x: 48, y: 8 },
    { slotIndex: 5, pos: 'DM', label: 'DM', x: 39, y: 34 },
    { slotIndex: 6, pos: 'CM', label: 'CM', x: 52, y: 23 },
    { slotIndex: 7, pos: 'AM', label: 'AM', x: 59, y: 44 },
    { slotIndex: 8, pos: 'FB', label: 'RWB', x: 48, y: 60 },
    { slotIndex: 9, pos: 'STRIKER', label: 'LS', x: 80, y: 25 },
    { slotIndex: 10, pos: 'STRIKER', label: 'RS', x: 80, y: 43 },
  ],
  '4-4-2': [
    { slotIndex: 0, pos: 'GK', label: 'GK', x: 7, y: 34 },
    { slotIndex: 1, pos: 'FB', label: 'LB', x: 24, y: 11 },
    { slotIndex: 2, pos: 'CB', label: 'LCB', x: 21, y: 25 },
    { slotIndex: 3, pos: 'CB', label: 'RCB', x: 21, y: 43 },
    { slotIndex: 4, pos: 'FB', label: 'RB', x: 24, y: 57 },
    { slotIndex: 5, pos: 'WINGER', label: 'LM', x: 52, y: 11 },
    { slotIndex: 6, pos: 'CM', label: 'LCM', x: 49, y: 26 },
    { slotIndex: 7, pos: 'CM', label: 'RCM', x: 49, y: 42 },
    { slotIndex: 8, pos: 'WINGER', label: 'RM', x: 52, y: 57 },
    { slotIndex: 9, pos: 'STRIKER', label: 'LS', x: 79, y: 25 },
    { slotIndex: 10, pos: 'STRIKER', label: 'RS', x: 79, y: 43 },
  ],
}

export interface LabScoutingCandidate {
  player_id: string
  name: string
  club: string
  position: TacticalPosition
  preferred_foot: 'Left' | 'Right'
  age: number
  estimated_value_gbp: number
  league_code: string
  league_strength_factor: number
  possession_adjustment: number
  opponent_adjustment: number
  minutes_played: number
  data_coverage: number
  tactical_fit: number
  raw_percentiles: Record<string, number>
  supporting_clip_ids: string[]
}

export const SYNTHETIC_LAB_SCOUTING_POOL: LabScoutingCandidate[] = [
  // CB (4 candidates, including 1 insufficient_evidence)
  { player_id: 'sr-sc-cb-1', name: 'K. Mensah-Addo', club: 'Antwerp Lab FC', position: 'CB', preferred_foot: 'Left', age: 21, estimated_value_gbp: 3_800_000, league_code: 'BEL-1', league_strength_factor: 0.94, possession_adjustment: 1.02, opponent_adjustment: 1.01, minutes_played: 2430, data_coverage: 0.92, tactical_fit: 0.89, raw_percentiles: { defensive_positioning: 86, aerial_ability: 84, progressive_passing: 88, recovery: 82, tackling: 79 }, supporting_clip_ids: ['clip-cb1-01', 'clip-cb1-02'] },
  { player_id: 'sr-sc-cb-2', name: 'M. Delgado', club: 'Girona Lab B', position: 'CB', preferred_foot: 'Left', age: 23, estimated_value_gbp: 4_600_000, league_code: 'ESP-1', league_strength_factor: 1.0, possession_adjustment: 0.99, opponent_adjustment: 1.02, minutes_played: 1980, data_coverage: 0.89, tactical_fit: 0.83, raw_percentiles: { defensive_positioning: 82, aerial_ability: 76, progressive_passing: 85, recovery: 78, tackling: 77 }, supporting_clip_ids: ['clip-cb2-01'] },
  { player_id: 'sr-sc-cb-3', name: 'O. Adeyemi', club: 'Lagos City Lab', position: 'CB', preferred_foot: 'Left', age: 19, estimated_value_gbp: 1_200_000, league_code: 'NGA-1', league_strength_factor: 0.78, possession_adjustment: 1.01, opponent_adjustment: 1.0, minutes_played: 270, data_coverage: 0.52, tactical_fit: 0.81, raw_percentiles: { defensive_positioning: 84, aerial_ability: 90, progressive_passing: 79, recovery: 91, tackling: 80 }, supporting_clip_ids: ['clip-cb3-01'] },
  { player_id: 'sr-sc-cb-4', name: 'H. Gallagher', club: 'Bristol Lab Town', position: 'CB', preferred_foot: 'Right', age: 24, estimated_value_gbp: 5_200_000, league_code: 'ENG-2', league_strength_factor: 0.91, possession_adjustment: 1.0, opponent_adjustment: 1.01, minutes_played: 2880, data_coverage: 0.94, tactical_fit: 0.76, raw_percentiles: { defensive_positioning: 85, aerial_ability: 88, progressive_passing: 68, recovery: 74, tackling: 83 }, supporting_clip_ids: ['clip-cb4-01'] },
  // GK
  { player_id: 'sr-sc-gk-1', name: 'R. Oliveira', club: 'Curitiba Lab SC', position: 'GK', preferred_foot: 'Right', age: 24, estimated_value_gbp: 3_400_000, league_code: 'BRA-1', league_strength_factor: 0.92, possession_adjustment: 1.0, opponent_adjustment: 1.01, minutes_played: 2610, data_coverage: 0.90, tactical_fit: 0.84, raw_percentiles: { shot_stopping: 87, distribution: 80, positioning: 82, sweeping: 79, aerial_control: 77 }, supporting_clip_ids: ['clip-gk1-01'] },
  { player_id: 'sr-sc-gk-2', name: 'K. Watanabe', club: 'Osaka Lab Utd', position: 'GK', preferred_foot: 'Left', age: 20, estimated_value_gbp: 950_000, league_code: 'JPN-1', league_strength_factor: 0.86, possession_adjustment: 1.0, opponent_adjustment: 1.0, minutes_played: 310, data_coverage: 0.56, tactical_fit: 0.78, raw_percentiles: { shot_stopping: 84, distribution: 86, positioning: 76, sweeping: 83, aerial_control: 72 }, supporting_clip_ids: ['clip-gk2-01'] },
  // FB
  { player_id: 'sr-sc-fb-1', name: 'L. Ferreira', club: 'Braga Lab II', position: 'FB', preferred_foot: 'Left', age: 22, estimated_value_gbp: 4_100_000, league_code: 'BEL-1', league_strength_factor: 0.94, possession_adjustment: 1.01, opponent_adjustment: 1.0, minutes_played: 2150, data_coverage: 0.88, tactical_fit: 0.86, raw_percentiles: { overlapping_runs: 88, crossing: 82, defensive_transitions: 79, recovery_speed: 87, passing: 81 }, supporting_clip_ids: ['clip-fb1-01'] },
  { player_id: 'sr-sc-fb-2', name: 'S. Bamba', club: 'Sheffield Lab FC', position: 'FB', preferred_foot: 'Right', age: 19, estimated_value_gbp: 1_900_000, league_code: 'ENG-2', league_strength_factor: 0.91, possession_adjustment: 1.0, opponent_adjustment: 1.0, minutes_played: 320, data_coverage: 0.54, tactical_fit: 0.80, raw_percentiles: { overlapping_runs: 85, crossing: 77, defensive_transitions: 76, recovery_speed: 92, passing: 74 }, supporting_clip_ids: ['clip-fb2-01'] },
  // DM
  { player_id: 'sr-sc-dm-1', name: 'A. Kone', club: 'Ghent Lab AC', position: 'DM', preferred_foot: 'Right', age: 22, estimated_value_gbp: 6_400_000, league_code: 'BEL-1', league_strength_factor: 0.94, possession_adjustment: 1.01, opponent_adjustment: 1.02, minutes_played: 2520, data_coverage: 0.93, tactical_fit: 0.91, raw_percentiles: { press_resistance: 89, interceptions: 84, distribution: 83, positional_discipline: 85, aerial: 74 }, supporting_clip_ids: ['clip-dm1-01'] },
  { player_id: 'sr-sc-dm-2', name: 'T. Morales', club: 'Zaragoza Lab CF', position: 'DM', preferred_foot: 'Left', age: 20, estimated_value_gbp: 2_300_000, league_code: 'ESP-1', league_strength_factor: 1.0, possession_adjustment: 0.98, opponent_adjustment: 1.0, minutes_played: 290, data_coverage: 0.49, tactical_fit: 0.79, raw_percentiles: { press_resistance: 82, interceptions: 78, distribution: 85, positional_discipline: 79, aerial: 68 }, supporting_clip_ids: ['clip-dm2-01'] },
  // CM
  { player_id: 'sr-sc-cm-1', name: 'P. Henriksson', club: 'Leeds Lab Rovers', position: 'CM', preferred_foot: 'Right', age: 23, estimated_value_gbp: 5_800_000, league_code: 'ENG-2', league_strength_factor: 0.91, possession_adjustment: 1.01, opponent_adjustment: 1.0, minutes_played: 2740, data_coverage: 0.95, tactical_fit: 0.87, raw_percentiles: { tempo_control: 86, progression: 88, passing_range: 84, spatial_awareness: 82, work_rate: 80 }, supporting_clip_ids: ['clip-cm1-01'] },
  { player_id: 'sr-sc-cm-2', name: 'N. Ibrahim', club: 'Kano Lab Stars', position: 'CM', preferred_foot: 'Left', age: 18, estimated_value_gbp: 750_000, league_code: 'NGA-1', league_strength_factor: 0.78, possession_adjustment: 1.0, opponent_adjustment: 1.0, minutes_played: 225, data_coverage: 0.48, tactical_fit: 0.82, raw_percentiles: { tempo_control: 83, progression: 86, passing_range: 81, spatial_awareness: 77, work_rate: 88 }, supporting_clip_ids: ['clip-cm2-01'] },
  // AM
  { player_id: 'sr-sc-am-1', name: 'E. Navarro', club: 'Seville Lab Utd', position: 'AM', preferred_foot: 'Left', age: 21, estimated_value_gbp: 7_200_000, league_code: 'ESP-1', league_strength_factor: 1.0, possession_adjustment: 1.0, opponent_adjustment: 1.01, minutes_played: 2040, data_coverage: 0.91, tactical_fit: 0.88, raw_percentiles: { creativity: 90, chance_creation: 87, between_lines_movement: 86, finishing: 78, pressing: 74 }, supporting_clip_ids: ['clip-am1-01'] },
  { player_id: 'sr-sc-am-2', name: 'R. Tanaka', club: 'Yokohama Lab FC', position: 'AM', preferred_foot: 'Right', age: 20, estimated_value_gbp: 2_100_000, league_code: 'JPN-1', league_strength_factor: 0.86, possession_adjustment: 1.01, opponent_adjustment: 1.0, minutes_played: 360, data_coverage: 0.58, tactical_fit: 0.83, raw_percentiles: { creativity: 85, chance_creation: 84, between_lines_movement: 88, finishing: 75, pressing: 81 }, supporting_clip_ids: ['clip-am2-01'] },
  // WINGER
  { player_id: 'sr-sc-w-1', name: 'V. Santos', club: 'Santos Lab Ath', position: 'WINGER', preferred_foot: 'Right', age: 20, estimated_value_gbp: 4_800_000, league_code: 'BRA-1', league_strength_factor: 0.92, possession_adjustment: 1.02, opponent_adjustment: 1.0, minutes_played: 2210, data_coverage: 0.89, tactical_fit: 0.88, raw_percentiles: { one_v_one: 91, acceleration: 90, crossing: 79, attacking_movement: 84, defensive_tracking: 70 }, supporting_clip_ids: ['clip-w1-01'] },
  { player_id: 'sr-sc-w-2', name: 'J. Opoku', club: 'Bruges Lab Youth', position: 'WINGER', preferred_foot: 'Left', age: 19, estimated_value_gbp: 1_800_000, league_code: 'BEL-1', league_strength_factor: 0.94, possession_adjustment: 1.0, opponent_adjustment: 1.0, minutes_played: 295, data_coverage: 0.55, tactical_fit: 0.84, raw_percentiles: { one_v_one: 88, acceleration: 93, crossing: 76, attacking_movement: 81, defensive_tracking: 74 }, supporting_clip_ids: ['clip-w2-01'] },
  // STRIKER
  { player_id: 'sr-sc-st-1', name: 'D. Eze', club: 'Coventry Lab FC', position: 'STRIKER', preferred_foot: 'Right', age: 23, estimated_value_gbp: 4_900_000, league_code: 'ENG-2', league_strength_factor: 0.91, possession_adjustment: 1.01, opponent_adjustment: 1.02, minutes_played: 2340, data_coverage: 0.93, tactical_fit: 0.87, raw_percentiles: { finishing: 86, movement: 88, hold_up_play: 78, pressing: 84, chance_conversion: 85 }, supporting_clip_ids: ['clip-st1-01'] },
  { player_id: 'sr-sc-st-2', name: 'F. Rocha', club: 'Recife Lab FC', position: 'STRIKER', preferred_foot: 'Left', age: 20, estimated_value_gbp: 2_600_000, league_code: 'BRA-1', league_strength_factor: 0.92, possession_adjustment: 1.0, opponent_adjustment: 1.0, minutes_played: 340, data_coverage: 0.57, tactical_fit: 0.83, raw_percentiles: { finishing: 88, movement: 85, hold_up_play: 72, pressing: 79, chance_conversion: 86 }, supporting_clip_ids: ['clip-st2-01'] },
]

